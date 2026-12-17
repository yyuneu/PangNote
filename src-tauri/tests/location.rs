//! 설치 파일판과 스토어판을 오갈 때 메모와 설정, 백업이 그대로 남는지 확인한다.

use std::path::{Path, PathBuf};

use pangnote_lib::storage::{ListFilter, NoteView, Storage, resolve_data_dir};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

const DB: &str = "pangnote.db";

struct Dirs {
    _root: TempDir,
    shared: PathBuf,
    original: PathBuf,
}

fn dirs() -> Dirs {
    let root = tempfile::tempdir().unwrap();
    Dirs {
        shared: root.path().join(".pangnote"),
        original: root.path().join("com.pangnote.desktop"),
        _root: root,
    }
}

impl Dirs {
    fn resolve(&self, packaged: bool) -> PathBuf {
        resolve_data_dir(&self.shared, &self.original, DB, packaged).unwrap()
    }

    fn open(&self, packaged: bool) -> Storage {
        Storage::open(&self.resolve(packaged).join(DB)).unwrap()
    }
}

fn add_note(storage: &Storage) -> String {
    block_on(storage.create_note(None)).unwrap().id
}

fn has_note(storage: &Storage, id: &str) -> bool {
    storage
        .list_notes(&ListFilter::view(NoteView::All), 100, 0)
        .unwrap()
        .iter()
        .any(|note| note.id == id)
}

/// 공용 폴더를 모르는 이전 버전(v0.1.0~v0.2.2)이 DB를 열 때 하는 일이다. v0.3.0은 여기에 더 높은 버전을 거절하는
/// 확인만 더한다. 열었으면 참이다.
fn old_version_opens(path: &Path) -> bool {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version     INTEGER PRIMARY KEY,
            applied_at  TEXT    NOT NULL
        ) STRICT;",
    )
    .unwrap();
    let current: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .unwrap();
    current > 0
        || conn
            .execute_batch(include_str!("../migrations/0001_notes.sql"))
            .is_ok()
}

#[test]
fn 설치_파일판만_쓰면_폴더를_옮기지_않는다() {
    let dirs = dirs();
    let storage = dirs.open(false);
    add_note(&storage);
    storage.shutdown();
    assert_eq!(dirs.resolve(false), dirs.original);
    assert!(!dirs.shared.exists());
}

#[test]
fn 스토어판을_먼저_쓰면_설치_파일판이_같은_폴더를_쓴다() {
    let dirs = dirs();
    let storage = dirs.open(true);
    let id = add_note(&storage);
    storage.shutdown();
    drop(storage);
    assert!(!dirs.original.exists());

    assert_eq!(dirs.resolve(false), dirs.shared);
    assert!(has_note(&dirs.open(false), &id));
}

#[test]
fn 두_판을_오가도_메모와_설정과_백업이_남는다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let first = add_note(&exe);
    block_on(exe.set_setting("theme".into(), "값".into())).unwrap();
    let backup = block_on(exe.create_backup()).unwrap();
    exe.shutdown();
    drop(exe);

    let store = dirs.open(true);
    assert!(has_note(&store, &first));
    assert_eq!(store.get_setting("theme").unwrap().as_deref(), Some("값"));
    assert_eq!(store.list_backups().unwrap(), vec![backup]);
    let second = add_note(&store);
    store.shutdown();
    drop(store);

    let exe = dirs.open(false);
    assert!(has_note(&exe, &first) && has_note(&exe, &second));
    let third = add_note(&exe);
    exe.shutdown();
    drop(exe);

    let store = dirs.open(true);
    for id in [&first, &second, &third] {
        assert!(has_note(&store, id));
    }
}

#[test]
fn 갑자기_꺼져_wal에만_남은_내용도_옮긴다() {
    let dirs = dirs();
    // 열어 둔 채 파일을 복사해, DB에 합치기 전에 꺼진 상태를 만든다.
    let live = tempfile::tempdir().unwrap();
    let storage = Storage::open(&live.path().join(DB)).unwrap();
    let id = add_note(&storage);
    std::fs::create_dir_all(&dirs.original).unwrap();
    for name in ["pangnote.db", "pangnote.db-wal"] {
        std::fs::copy(live.path().join(name), dirs.original.join(name)).unwrap();
    }
    let wal = dirs.original.join("pangnote.db-wal");
    assert!(std::fs::metadata(wal).unwrap().len() > 0);

    assert!(has_note(&dirs.open(true), &id));
}

#[test]
fn 옮긴_원본은_이전_버전이_열지_못하고_내용은_남는다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let id = add_note(&exe);
    exe.shutdown();
    drop(exe);
    assert!(old_version_opens(&dirs.original.join(DB)));
    dirs.resolve(true);

    assert!(!old_version_opens(&dirs.original.join(DB)));
    assert!(old_version_opens(&dirs.shared.join(DB)));

    // 공용 폴더가 없어지면 설치 파일판이 원본을 다시 연다. 이전 버전이 열려고 한 뒤여도 된다.
    std::fs::remove_dir_all(&dirs.shared).unwrap();
    let exe = dirs.open(false);
    assert!(has_note(&exe, &id));
    exe.shutdown();
    drop(exe);
    assert!(old_version_opens(&dirs.original.join(DB)));
}

#[test]
fn 다른_프로세스가_원본을_열고_있으면_옮기지_않는다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let id = add_note(&exe);
    assert!(resolve_data_dir(&dirs.shared, &dirs.original, DB, true).is_err());
    assert!(!dirs.shared.join(DB).exists());
    // 쓰던 앱은 그대로 쓸 수 있고, 끝난 뒤에는 옮긴다.
    let later = add_note(&exe);
    exe.shutdown();
    drop(exe);
    let store = dirs.open(true);
    assert!(has_note(&store, &id) && has_note(&store, &later));
}

#[test]
fn 읽기_전용_백업이_있어도_옮긴다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let id = add_note(&exe);
    let backup = block_on(exe.create_backup()).unwrap();
    exe.shutdown();
    drop(exe);
    let file = dirs.original.join("backups").join(&backup.file_name);
    let mut permissions = std::fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    std::fs::set_permissions(&file, permissions.clone()).unwrap();

    let store = dirs.open(true);
    assert!(has_note(&store, &id));
    assert_eq!(store.list_backups().unwrap(), vec![backup]);

    // 임시 폴더를 지울 수 있게 되돌린다.
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&file, permissions).unwrap();
}

#[test]
fn 공용_폴더가_없어진_뒤_스토어판이_원본에서_다시_옮긴다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let id = add_note(&exe);
    exe.shutdown();
    drop(exe);
    dirs.resolve(true);
    std::fs::remove_dir_all(&dirs.shared).unwrap();
    assert!(has_note(&dirs.open(true), &id));
}

#[test]
fn 복사하다_끊겼으면_처음부터_다시_한다() {
    let dirs = dirs();
    let exe = dirs.open(false);
    let id = add_note(&exe);
    exe.shutdown();
    drop(exe);
    std::fs::create_dir_all(&dirs.shared).unwrap();
    for name in ["moving.db", "moving.db-wal", "pangnote.db-wal"] {
        std::fs::write(dirs.shared.join(name), b"broken").unwrap();
    }
    // 끝나지 않은 복사본은 쓰지 않는다.
    assert_eq!(dirs.resolve(false), dirs.original);
    assert!(has_note(&dirs.open(true), &id));
    assert!(!dirs.shared.join("moving.db").exists());
}

#[test]
fn 손상된_원본은_옮기지_않고_그대로_둔다() {
    let dirs = dirs();
    std::fs::create_dir_all(&dirs.original).unwrap();
    let broken = vec![7u8; 8192];
    std::fs::write(dirs.original.join(DB), &broken).unwrap();
    assert!(resolve_data_dir(&dirs.shared, &dirs.original, DB, true).is_err());
    assert!(!dirs.shared.join(DB).exists());
    assert_eq!(std::fs::read(dirs.original.join(DB)).unwrap(), broken);
}
