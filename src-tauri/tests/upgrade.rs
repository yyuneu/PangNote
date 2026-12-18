//! v0.1.0이 만든 메모 DB를 지금 코드로 열 때 내용이 그대로 남는지 확인한다.
//!
//! `fixtures/v0.1.0.db`는 `v0.1.0` 태그의 저장소 코드로 만든 파일이다. 지어낸 메모 세 개
//! (폴더 안의 할 일 메모, 폴더 없는 메모, 휴지통의 메모), 폴더 하나, 메모 창 하나, 설정 하나가 들어 있다.

use std::path::{Path, PathBuf};

use pangnote_lib::storage::{BackupKind, ItemKind, ListFilter, NoteSummary, NoteView, Storage};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/v0.1.0.db");
const LATEST_VERSION: i64 = 14;

/// 원본 파일을 바꾸지 않도록 임시 디렉터리에 복사한다.
fn copy_fixture() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().expect("임시 디렉터리 생성 실패");
    let path = dir.path().join("pangnote.db");
    std::fs::copy(FIXTURE, &path).expect("시험용 DB 복사 실패");
    (dir, path)
}

/// 읽기 전용으로 열어 시험용 DB 원본을 바꾸지 않는다.
fn schema_version(path: &Path) -> i64 {
    let conn =
        rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .unwrap();
    conn.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
        row.get(0)
    })
    .unwrap()
}

fn find_note<'a>(notes: &'a [NoteSummary], title: &str) -> &'a NoteSummary {
    notes
        .iter()
        .find(|note| note.title == title)
        .unwrap_or_else(|| panic!("{title} 메모가 없다"))
}

#[test]
fn 시험용_db는_v010의_구조다() {
    assert_eq!(schema_version(Path::new(FIXTURE)), 5);
}

#[test]
fn v010_db를_열면_구조를_올리고_메모를_그대로_둔다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();

    let notes = storage
        .list_notes(&ListFilter::view(NoteView::All), 100, 0)
        .unwrap();
    assert_eq!(notes.len(), 2, "휴지통의 메모는 목록에 나오지 않는다");

    let folders = storage.list_folders().unwrap();
    assert_eq!(folders.len(), 1);
    assert_eq!(folders[0].name, "업무");
    assert_eq!(folders[0].color, "sage");

    let meeting = find_note(&notes, "회의 준비");
    assert!(meeting.favorite);
    assert_eq!(meeting.color, "rose");
    assert_eq!(meeting.folder_id.as_deref(), Some(folders[0].id.as_str()));
    let doc = storage.get_note(&meeting.id).unwrap().doc;
    assert!(
        doc.contains("견적 요청하고 답 기다리기"),
        "마지막에 저장한 본문이다"
    );
    assert!(doc.contains(r#""id":"p-open""#), "문단 식별자가 남는다");
    assert!(!storage.list_note_versions(&meeting.id).unwrap().is_empty());

    let shopping = find_note(&notes, "장보기");
    assert_eq!(shopping.color, "sky");
    assert_eq!(shopping.folder_id, None);
    assert!(
        storage
            .get_note(&shopping.id)
            .unwrap()
            .doc
            .contains("두 번째 줄")
    );

    assert_eq!(
        storage.get_setting("help.seen").unwrap().as_deref(),
        Some("1")
    );

    storage.shutdown();
    drop(storage);
    assert_eq!(schema_version(&path), LATEST_VERSION);
}

#[test]
fn v010의_휴지통_메모는_자동으로_지우지_않는다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();

    let deleted = storage.deleted_notes().unwrap();
    assert_eq!((deleted.total, deleted.kept), (1, 1));
    assert_eq!(block_on(storage.purge_expired_notes()).unwrap(), 0);
    assert_eq!(storage.deleted_notes().unwrap().total, 1);

    let restored = block_on(storage.restore_deleted_notes()).unwrap();
    assert_eq!(restored.len(), 1);
    let note = storage.get_note(&restored[0]).unwrap();
    assert_eq!(note.title, "지운 메모");
    assert!(note.doc.contains("휴지통 안의 할 일"));
}

#[test]
fn v010_메모의_마감일이_캘린더에_보인다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();

    let items = storage.list_calendar("2026-11-01", "2027-01-31").unwrap();
    let tasks: Vec<_> = items
        .iter()
        .filter(|item| item.kind == ItemKind::Task)
        .map(|item| (item.date.as_str(), item.block_id.as_deref(), item.done))
        .collect();
    assert_eq!(
        tasks,
        vec![
            ("2026-11-30", Some("p-done"), Some(true)),
            ("2026-12-24", Some("p-open"), Some(false)),
            ("2026-12-31", Some("p-list"), Some(false)),
        ],
        "마감일 없는 할 일과 휴지통 메모의 할 일은 나오지 않는다"
    );

    let counts = storage.count_notes().unwrap();
    assert_eq!(counts.tasks, 1, "완료하지 않은 할 일이 있는 메모");
    assert_eq!(counts.scheduled, 1);
    assert_eq!(counts.favorites, 1);
}

#[test]
fn v010의_메모_창_상태가_남는다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();

    let windows = storage.list_open_note_windows().unwrap();
    assert_eq!(windows.len(), 1);
    let window = &windows[0];
    assert!(window.pinned);
    let geometry = window.geometry.as_ref().expect("창 위치가 있다");
    assert_eq!(
        (geometry.x, geometry.y, geometry.width, geometry.height),
        (120, 80, 320, 360)
    );
    assert_eq!(
        storage.get_note(&window.note_id).unwrap().title,
        "회의 준비"
    );
}

#[test]
fn v010이_만든_백업으로_복원한다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();
    let backup_dir = storage.backup_dir().to_path_buf();
    std::fs::create_dir_all(&backup_dir).unwrap();
    let name = "pangnote-20261201-090000-000.db";
    std::fs::copy(FIXTURE, backup_dir.join(name)).unwrap();

    // 지금 버전에서 메모를 하나 더 만든 뒤 v0.1.0의 백업으로 되돌린다.
    let extra = block_on(storage.create_note(None)).unwrap();
    let backups = storage.list_backups().unwrap();
    assert!(
        backups
            .iter()
            .any(|backup| backup.file_name == name && backup.kind == BackupKind::Regular)
    );

    block_on(storage.restore_backup(name.into())).unwrap();
    assert!(
        storage.get_note(&extra.id).is_err(),
        "복원하면 백업 뒤에 만든 메모가 없다"
    );
    let notes = storage
        .list_notes(&ListFilter::view(NoteView::All), 100, 0)
        .unwrap();
    assert_eq!(notes.len(), 2);
    assert_eq!(
        storage
            .list_calendar("2026-12-01", "2026-12-31")
            .unwrap()
            .len(),
        2
    );

    storage.shutdown();
    drop(storage);
    assert_eq!(schema_version(&path), LATEST_VERSION);
}

fn backups_of(storage: &Storage, kind: BackupKind) -> Vec<String> {
    let mut names: Vec<String> = storage
        .list_backups()
        .unwrap()
        .into_iter()
        .filter(|backup| backup.kind == kind)
        .map(|backup| backup.file_name)
        .collect();
    names.sort();
    names
}

/// 지금 시각에서 `modifier`만큼 옮긴 백업 이름의 시각(UTC)이다.
fn backup_stamp(modifier: &str) -> String {
    rusqlite::Connection::open_in_memory()
        .unwrap()
        .query_row(
            "SELECT strftime('%Y%m%d-%H%M%S-000', 'now', ?1)",
            [modifier],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn 구조를_올리기_직전의_내용을_업데이트_직전_백업으로_남긴다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();

    let saved = backups_of(&storage, BackupKind::BeforeUpdate);
    assert_eq!(saved.len(), 1);
    assert!(saved[0].starts_with("before-update-"));
    let saved_path = storage.backup_dir().join(&saved[0]);
    assert_eq!(schema_version(&saved_path), 5, "올리기 전의 구조 그대로다");
    let conn = rusqlite::Connection::open_with_flags(
        &saved_path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .unwrap();
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 3);
    drop(conn);

    // 이미 올린 DB를 다시 열 때는 만들지 않는다.
    storage.shutdown();
    drop(storage);
    let storage = Storage::open(&path).unwrap();
    assert_eq!(backups_of(&storage, BackupKind::BeforeUpdate), saved);

    // 업데이트 직전 백업으로도 되돌릴 수 있다.
    block_on(storage.create_note(None)).unwrap();
    block_on(storage.restore_backup(saved[0].clone())).unwrap();
    let notes = storage
        .list_notes(&ListFilter::view(NoteView::All), 100, 0)
        .unwrap();
    assert_eq!(notes.len(), 2);
    storage.shutdown();
    drop(storage);
    assert_eq!(schema_version(&path), LATEST_VERSION);
}

#[test]
fn 새로_만든_db는_업데이트_직전_백업을_만들지_않는다() {
    let dir = tempfile::tempdir().unwrap();
    let storage = Storage::open(&dir.path().join("pangnote.db")).unwrap();
    assert!(storage.list_backups().unwrap().is_empty());
    storage.shutdown();
}

#[test]
fn 업데이트_직전_백업을_만들지_못하면_구조를_올리지_않는다() {
    let (dir, path) = copy_fixture();
    // 백업 폴더 자리에 파일이 있어 폴더를 만들 수 없게 한다.
    std::fs::write(dir.path().join("backups"), b"").unwrap();

    assert!(Storage::open(&path).is_err());
    assert_eq!(schema_version(&path), 5);
}

#[test]
fn 업데이트_직전_백업은_최근_3개와_7일치를_남긴다() {
    let (dir, path) = copy_fixture();
    let backup_dir = dir.path().join("backups");
    std::fs::create_dir(&backup_dir).unwrap();
    let old: Vec<String> = ["-10 days", "-11 days", "-12 days", "-13 days"]
        .iter()
        .map(|modifier| format!("before-update-{}.db", backup_stamp(modifier)))
        .collect();
    for name in &old {
        std::fs::copy(FIXTURE, backup_dir.join(name)).unwrap();
    }

    let storage = Storage::open(&path).unwrap();
    let kept = backups_of(&storage, BackupKind::BeforeUpdate);
    assert_eq!(kept.len(), 3);
    assert!(kept.contains(&old[0]) && kept.contains(&old[1]));
    assert!(!kept.contains(&old[2]) && !kept.contains(&old[3]));
    storage.shutdown();
}

/// 지금 구조의 DB에 이 앱이 모르는 버전을 적어 더 새로운 앱이 만든 DB를 흉내 낸다.
fn mark_newer(path: &Path) {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, '2026-12-15T00:00:00.000Z')",
        [LATEST_VERSION + 1],
    )
    .unwrap();
}

#[test]
fn 더_새로운_앱이_만든_db는_열지_않는다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();
    storage.shutdown();
    drop(storage);
    mark_newer(&path);

    let error = Storage::open(&path).err().expect("열리면 안 된다");
    assert!(error.to_string().contains("더 새로운 버전"));
    assert_eq!(
        schema_version(&path),
        LATEST_VERSION + 1,
        "열지 못한 DB는 바꾸지 않는다"
    );
}

#[test]
fn 더_새로운_앱이_만든_백업으로는_되돌리지_않는다() {
    let (_dir, path) = copy_fixture();
    let storage = Storage::open(&path).unwrap();
    let kept = block_on(storage.create_note(None)).unwrap();
    let made = block_on(storage.create_backup()).unwrap();
    let backup_path = storage.backup_dir().join(&made.file_name);
    mark_newer(&backup_path);

    let error =
        block_on(storage.restore_backup(made.file_name.clone())).expect_err("되돌리면 안 된다");
    assert!(error.error.to_string().contains("더 새로운 버전"));
    assert!(!error.overwritten);
    assert!(
        storage.get_note(&kept.id).is_ok(),
        "되돌리지 않았으면 지금 내용이 그대로다"
    );
    assert!(
        backups_of(&storage, BackupKind::BeforeRestore).is_empty(),
        "덮어쓰지 않으므로 복원 직전 백업도 만들지 않는다"
    );
}
