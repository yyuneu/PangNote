//! 실제 SQLite 파일을 사용하는 저장소 통합 테스트다.

use std::path::PathBuf;

use pangnote_lib::storage::{SaveNote, Storage, StorageError, db};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

fn temp_db() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().expect("임시 디렉터리 생성 실패");
    let path = dir.path().join("pangnote.db");
    (dir, path)
}

fn save_input(id: &str, base_revision: i64, text: &str) -> SaveNote {
    SaveNote {
        id: id.to_string(),
        base_revision,
        title: format!("제목 {text}"),
        doc: format!(r#"{{"type":"doc","text":"{text}"}}"#),
    }
}

#[test]
fn 쓰기_연결에_영속성_pragma가_적용된다() {
    let (_dir, path) = temp_db();
    let conn = db::open_write_connection(&path).unwrap();

    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |row| row.get(0))
        .unwrap();
    let synchronous: i64 = conn
        .query_row("PRAGMA synchronous", [], |row| row.get(0))
        .unwrap();
    let foreign_keys: i64 = conn
        .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
        .unwrap();
    let busy_timeout: i64 = conn
        .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
        .unwrap();

    assert_eq!(journal_mode, "wal");
    assert_eq!(synchronous, 2, "synchronous = FULL");
    assert_eq!(foreign_keys, 1);
    assert_eq!(busy_timeout, 5000);
}

#[test]
fn 마이그레이션은_여러_번_실행해도_한_번만_적용된다() {
    let (_dir, path) = temp_db();
    let mut conn = db::open_write_connection(&path).unwrap();

    let count = |conn: &rusqlite::Connection| -> i64 {
        conn.query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .unwrap()
    };

    db::migrate(&mut conn).unwrap();
    let applied = count(&conn);
    db::migrate(&mut conn).unwrap();

    assert!(applied >= 1);
    assert_eq!(count(&conn), applied);
}

#[test]
fn 이전_형식의_빈_문서를_빈_문단이_있는_문서로_바꾼다() {
    let (_dir, path) = temp_db();
    let mut conn = db::open_write_connection(&path).unwrap();
    db::migrate(&mut conn).unwrap();

    // 초기 빌드가 만든 메모와 내용이 있는 메모를 넣고 두 번째 마이그레이션을 다시 적용한다.
    conn.execute_batch(
        r#"INSERT INTO notes (id, title, doc, revision, created_at, updated_at) VALUES
            ('old-empty', '', '{"type":"doc","content":[]}', 0, 't', 't'),
            ('with-text', '', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 3, 't', 't');
           -- 두 번째 이후의 마이그레이션을 적용 전 상태로 되돌린다.
           DROP TABLE settings;
           DELETE FROM schema_migrations WHERE version >= 2;"#,
    )
    .unwrap();
    db::migrate(&mut conn).unwrap();

    let doc = |id: &str| -> String {
        conn.query_row("SELECT doc FROM notes WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(
        doc("old-empty"),
        r#"{"type":"doc","content":[{"type":"paragraph"}]}"#
    );
    // 내용이 있는 메모는 바뀌지 않는다.
    assert!(doc("with-text").contains("내용"));
}

#[test]
fn 메모를_생성하고_저장한_뒤_조회한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();

    let note = block_on(storage.create_note()).unwrap();
    assert_eq!(note.revision, 0);

    let saved = block_on(storage.save_note(save_input(&note.id, 0, "첫 저장"))).unwrap();
    assert_eq!(saved.revision, 1);

    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.revision, 1);
    assert_eq!(loaded.title, "제목 첫 저장");
    assert_eq!(loaded.doc, r#"{"type":"doc","text":"첫 저장"}"#);
    assert_eq!(loaded.updated_at, saved.saved_at);

    storage.shutdown();
}

#[test]
fn 기준_리비전이_다르면_저장을_거부하고_기존_내용을_유지한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note()).unwrap();
    block_on(storage.save_note(save_input(&note.id, 0, "먼저 저장"))).unwrap();

    // 리비전 0을 기준으로 한 오래된 변경이다.
    let result = block_on(storage.save_note(save_input(&note.id, 0, "오래된 변경")));

    match result {
        Err(StorageError::RevisionConflict { current }) => assert_eq!(current, 1),
        other => panic!("REVISION_CONFLICT를 기대했으나 {other:?}"),
    }
    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.revision, 1);
    assert_eq!(loaded.title, "제목 먼저 저장");

    storage.shutdown();
}

#[test]
fn 이미_반영된_리비전의_요청을_다시_보내면_거부한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note()).unwrap();
    let input = save_input(&note.id, 0, "같은 요청");

    block_on(storage.save_note(input.clone())).unwrap();
    let duplicate = block_on(storage.save_note(input));

    assert!(matches!(
        duplicate,
        Err(StorageError::RevisionConflict { current: 1 })
    ));

    storage.shutdown();
}

#[test]
fn 없는_메모는_not_found를_반환한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();

    let saved = block_on(storage.save_note(save_input("없는-id", 0, "내용")));
    let loaded = storage.get_note("없는-id");

    assert!(matches!(saved, Err(StorageError::NotFound)));
    assert!(matches!(loaded, Err(StorageError::NotFound)));

    storage.shutdown();
}

#[test]
fn 유효하지_않은_json_본문은_저장하지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note()).unwrap();

    let result = block_on(storage.save_note(SaveNote {
        id: note.id.clone(),
        base_revision: 0,
        title: "제목".into(),
        doc: "{잘못된 JSON".into(),
    }));

    assert!(result.is_err());
    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.revision, 0, "실패한 저장은 리비전을 올리지 않는다");

    storage.shutdown();
}

#[test]
fn 연속_저장은_요청한_순서대로_반영된다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note()).unwrap();

    for revision in 0..50 {
        let saved = block_on(storage.save_note(save_input(
            &note.id,
            revision,
            &format!("변경 {revision}"),
        )))
        .unwrap();
        assert_eq!(saved.revision, revision + 1);
    }

    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.revision, 50);
    assert_eq!(loaded.title, "제목 변경 49");

    storage.shutdown();
}

#[test]
fn 저장소를_닫고_다시_열어도_저장한_내용이_남아_있다() {
    let (_dir, path) = temp_db();
    let note_id = {
        let storage = Storage::open(&path).unwrap();
        let note = block_on(storage.create_note()).unwrap();
        block_on(storage.save_note(save_input(&note.id, 0, "닫기 전 저장"))).unwrap();
        storage.shutdown();
        note.id
    };

    let reopened = Storage::open(&path).unwrap();
    let loaded = reopened.get_note(&note_id).unwrap();

    assert_eq!(loaded.revision, 1);
    assert_eq!(loaded.title, "제목 닫기 전 저장");

    reopened.shutdown();
}

#[test]
fn 종료_절차_없이_저장소를_버려도_커밋된_내용이_남아_있다() {
    let (_dir, path) = temp_db();
    let note_id = {
        let storage = Storage::open(&path).unwrap();
        let note = block_on(storage.create_note()).unwrap();
        block_on(storage.save_note(save_input(&note.id, 0, "종료 절차 없음"))).unwrap();
        // shutdown을 호출하지 않는다. WAL 체크포인트 없이 연결이 사라진다.
        std::mem::forget(storage);
        note.id
    };

    let reopened = Storage::open(&path).unwrap();
    let loaded = reopened.get_note(&note_id).unwrap();

    assert_eq!(loaded.revision, 1);
    assert_eq!(loaded.title, "제목 종료 절차 없음");

    reopened.shutdown();
}

#[test]
fn 종료한_뒤의_저장_요청은_실패한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note()).unwrap();

    storage.shutdown();
    let result = block_on(storage.save_note(save_input(&note.id, 0, "종료 후")));

    assert!(matches!(result, Err(StorageError::WriterStopped)));
}

#[test]
fn 목록은_최근_수정순이며_본문을_포함하지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let first = block_on(storage.create_note()).unwrap();
    let second = block_on(storage.create_note()).unwrap();
    // 시각 문자열은 밀리초 단위이므로 수정 시각이 구분되도록 간격을 둔다.
    std::thread::sleep(std::time::Duration::from_millis(5));
    block_on(storage.save_note(save_input(&first.id, 0, "나중에 수정"))).unwrap();

    let list = storage.list_notes(10, 0).unwrap();

    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, first.id);
    assert_eq!(list[0].title, "제목 나중에 수정");
    assert_eq!(list[1].id, second.id);

    let limited = storage.list_notes(1, 1).unwrap();
    assert_eq!(limited.len(), 1);
    assert_eq!(limited[0].id, second.id);

    storage.shutdown();
}

#[test]
fn 설정을_저장하고_조회하며_다시_열어도_남아_있다() {
    let (_dir, path) = temp_db();
    {
        let storage = Storage::open(&path).unwrap();
        assert_eq!(storage.get_setting("help.seen").unwrap(), None);

        block_on(storage.set_setting("help.seen".into(), "1".into())).unwrap();
        block_on(storage.set_setting("help.seen".into(), "2".into())).unwrap();
        assert_eq!(
            storage.get_setting("help.seen").unwrap().as_deref(),
            Some("2")
        );
        storage.shutdown();
    }

    let reopened = Storage::open(&path).unwrap();
    assert_eq!(
        reopened.get_setting("help.seen").unwrap().as_deref(),
        Some("2")
    );
    reopened.shutdown();
}

#[test]
fn 형식에_맞지_않는_설정_키와_너무_긴_값은_거부한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();

    for key in ["", "Help.Seen", "help seen", "설정", &"k".repeat(65)] {
        assert!(storage.get_setting(key).is_err(), "키 {key:?}");
        assert!(block_on(storage.set_setting(key.to_string(), "1".into())).is_err());
    }
    let too_long = "v".repeat(4097);
    assert!(block_on(storage.set_setting("help.seen".into(), too_long)).is_err());
    assert_eq!(storage.get_setting("help.seen").unwrap(), None);

    storage.shutdown();
}
