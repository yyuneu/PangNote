//! 실제 SQLite 파일을 사용하는 저장소 통합 테스트다.

use std::path::PathBuf;

use pangnote_lib::storage::{
    BackupKind, KEEP_BACKUPS, ListFilter, NoteView, SaveNote, Storage, StorageError,
    WindowGeometry, db, latest_backup,
};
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

/// 첫 번째 마이그레이션만 적용된 DB를 만든다.
fn version_1_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = db::open_write_connection(path).unwrap();
    conn.execute_batch(
        "CREATE TABLE schema_migrations (
            version     INTEGER PRIMARY KEY,
            applied_at  TEXT    NOT NULL
        ) STRICT;",
    )
    .unwrap();
    conn.execute_batch(include_str!("../migrations/0001_notes.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (1, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 이전_형식의_빈_문서를_빈_문단이_있는_문서로_바꾼다() {
    let (_dir, path) = temp_db();
    let mut conn = version_1_db(&path);
    conn.execute_batch(
        r#"INSERT INTO notes (id, title, doc, revision, created_at, updated_at) VALUES
            ('old-empty', '', '{"type":"doc","content":[]}', 0, 't', 't'),
            ('with-text', '', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 3, 't', 't');"#,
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

/// 다섯 번째 마이그레이션까지 적용된 DB를 만든다. 내 색 칸이 생기기 전의 형식이다.
fn version_5_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_1_db(path);
    for (version, sql) in [
        (2, include_str!("../migrations/0002_empty_doc.sql")),
        (3, include_str!("../migrations/0003_settings.sql")),
        (4, include_str!("../migrations/0004_note_index.sql")),
        (
            5,
            include_str!("../migrations/0005_folders_versions_search.sql"),
        ),
    ] {
        conn.execute_batch(sql).unwrap();
        conn.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, 't')",
            [version],
        )
        .unwrap();
    }
    conn
}

#[test]
fn 내_색_칸을_더해도_기존_메모와_버전_기록과_창_상태가_남는다() {
    let (_dir, path) = temp_db();
    let mut conn = version_5_db(&path);
    conn.execute_batch(
        r#"INSERT INTO folders (id, name, color, position, created_at) VALUES ('f', '업무', 'sky', 0, 't');
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, favorite, color, folder_id) VALUES
            ('a', '첫째', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 4, 't', 't', 1, 'sage', 'f');
           INSERT INTO note_versions (note_id, revision, title, doc, created_at) VALUES
            ('a', 3, '첫째', '{"type":"doc","content":[{"type":"paragraph"}]}', 't');
           INSERT INTO note_windows (note_id, x, y, width, height, pinned, is_open) VALUES ('a', 10, 20, 300, 400, 1, 1);"#,
    )
    .unwrap();
    db::migrate(&mut conn).unwrap();

    let count = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(count("notes"), 1);
    assert_eq!(count("note_versions"), 1);
    assert_eq!(count("note_windows"), 1);
    assert_eq!(count("folders"), 1);
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    let note = storage.get_note("a").unwrap();
    // 색과 내용, 리비전, 폴더는 그대로다.
    assert_eq!(note.color, "sage");
    assert_eq!(note.revision, 4);
    assert!(note.favorite);
    assert_eq!(note.folder_id.as_deref(), Some("f"));
    assert!(note.doc.contains("내용"));
    // 올린 뒤에는 내 색 칸을 정할 수 있다.
    block_on(storage.set_note_color("a".into(), "custom1".into())).unwrap();
    assert_eq!(storage.get_note("a").unwrap().color, "custom1");
    storage.shutdown();
}

/// 여섯 번째 마이그레이션까지 적용된 DB를 만든다. 메모별 글꼴이 생기기 전의 형식이다.
fn version_6_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_5_db(path);
    conn.execute_batch(include_str!("../migrations/0006_note_custom_color.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (6, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 글꼴_열을_더해도_기존_메모와_버전_기록과_창_상태가_남는다() {
    let (_dir, path) = temp_db();
    let mut conn = version_6_db(&path);
    conn.execute_batch(
        r#"INSERT INTO folders (id, name, color, position, created_at) VALUES ('f', '업무', 'sky', 0, 't');
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, favorite, color, custom_color, folder_id) VALUES
            ('a', '첫째', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 4, 't', 'u', 1, 'sage', 'custom2', 'f');
           INSERT INTO note_versions (note_id, revision, title, doc, created_at) VALUES
            ('a', 3, '첫째', '{"type":"doc","content":[{"type":"paragraph"}]}', 't');
           INSERT INTO note_windows (note_id, x, y, width, height, pinned, is_open) VALUES ('a', 10, 20, 300, 400, 1, 1);"#,
    )
    .unwrap();
    db::migrate(&mut conn).unwrap();

    let count = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(count("notes"), 1);
    assert_eq!(count("note_versions"), 1);
    assert_eq!(count("note_windows"), 1);
    assert_eq!(count("folders"), 1);
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    let note = storage.get_note("a").unwrap();
    // 기존 메모는 글꼴이 없고 나머지는 그대로다.
    assert_eq!(note.font_family, None);
    assert_eq!(note.color, "custom2");
    assert_eq!(note.revision, 4);
    assert_eq!(note.updated_at, "u");
    assert!(note.favorite);
    assert_eq!(note.folder_id.as_deref(), Some("f"));
    assert!(note.doc.contains("내용"));
    storage.shutdown();
}

/// 일곱 번째 마이그레이션까지 적용된 DB를 만든다. 캘린더가 생기기 전의 형식이다.
fn version_7_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_6_db(path);
    conn.execute_batch(include_str!("../migrations/0007_note_font.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (7, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 캘린더를_더하면_기존_메모는_그대로이고_마감일_문단이_색인에_채워진다() {
    let (_dir, path) = temp_db();
    let mut conn = version_7_db(&path);
    conn.execute_batch(
        r#"INSERT INTO folders (id, name, color, position, created_at) VALUES ('f', '업무', 'sky', 0, 't');
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, favorite, color, custom_color, folder_id, font_family) VALUES
            ('a', '출간 준비', '{"type":"doc","content":[
                {"type":"paragraph","attrs":{"id":"p1","checked":false,"due":"2026-12-18"},"content":[{"type":"text","text":"콘텐츠 정리"}]},
                {"type":"paragraph","attrs":{"id":"p2","checked":true,"due":"2026-12-07"},"content":[{"type":"text","text":"자료 정리"}]},
                {"type":"paragraph","attrs":{"id":"p3","checked":false,"due":null},"content":[{"type":"text","text":"마감일 없음"}]},
                {"type":"paragraph","attrs":{"checked":false,"due":"2026-12-09"},"content":[{"type":"text","text":"식별자 없음"}]}]}', 4, 't', 'u', 1, 'sage', 'custom2', 'f', '나눔고딕'),
            ('b', '빈 메모', '{"type":"doc","content":[{"type":"paragraph"}]}', 0, 't', 'u', 0, 'lavender', NULL, NULL, NULL);
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, deleted_at) VALUES
            ('c', '휴지통', '{"type":"doc","content":[
                {"type":"paragraph","attrs":{"id":"p9","checked":false,"due":"2026-12-20"},"content":[{"type":"text","text":"지운 메모의 할 일"}]}]}', 2, 't', 'u', 'd');
           INSERT INTO note_versions (note_id, revision, title, doc, created_at) VALUES
            ('a', 3, '출간 준비', '{"type":"doc","content":[{"type":"paragraph"}]}', 't');
           INSERT INTO note_windows (note_id, x, y, width, height, pinned, is_open) VALUES ('a', 10, 20, 300, 400, 1, 1);
           INSERT INTO settings (key, value) VALUES ('taskbar', '{"note":true,"grouping":"kind"}');"#,
    )
    .unwrap();
    let doc_before: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    db::migrate(&mut conn).unwrap();

    let count = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(count("notes"), 3);
    assert_eq!(count("note_versions"), 1);
    assert_eq!(count("note_windows"), 1);
    assert_eq!(count("folders"), 1);
    assert_eq!(count("settings"), 1);
    // 일정과 위젯 창은 비어 있고, 색인에는 식별자와 마감일이 있는 문단만 들어간다. 지운 메모도 색인한다.
    assert_eq!(count("events"), 0);
    assert_eq!(count("event_exceptions"), 0);
    assert_eq!(count("widget_windows"), 0);
    assert_eq!(count("note_tasks"), 3);
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    // 문서는 바꾸지 않는다.
    let doc_after: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    assert_eq!(doc_after, doc_before);
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    let note = storage.get_note("a").unwrap();
    assert_eq!(note.revision, 4);
    assert_eq!(note.updated_at, "u");
    assert_eq!(note.color, "custom2");
    assert_eq!(note.font_family.as_deref(), Some("나눔고딕"));
    assert_eq!(note.folder_id.as_deref(), Some("f"));
    assert!(note.favorite);
    assert_eq!(storage.deleted_notes().unwrap().total, 1);

    // 지우지 않은 메모의 할 일만 캘린더에 보인다.
    let items = storage.list_calendar("2026-12-01", "2026-12-31").unwrap();
    let found: Vec<_> = items
        .iter()
        .map(|item| (item.date.as_str(), item.title.as_str(), item.done))
        .collect();
    assert_eq!(
        found,
        [
            ("2026-12-07", "자료 정리", Some(true)),
            ("2026-12-18", "콘텐츠 정리", Some(false)),
        ]
    );
    assert_eq!(items[0].color, "custom2");

    // 지운 메모를 되돌리면 그 메모의 할 일도 보인다.
    block_on(storage.restore_notes(vec!["c".into()])).unwrap();
    assert_eq!(
        storage
            .list_calendar("2026-12-01", "2026-12-31")
            .unwrap()
            .len(),
        3
    );
    storage.shutdown();
}

#[test]
fn 메모의_글꼴은_메모마다_따로_저장되고_다시_열어도_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let first = block_on(storage.create_note(None)).unwrap();
    let second = block_on(storage.create_note(None)).unwrap();
    assert_eq!(first.font_family, None);
    block_on(storage.save_note(save_input(&first.id, first.revision, "본문"))).unwrap();
    let before = storage.get_note(&first.id).unwrap();

    let stored = block_on(storage.set_note_font(first.id.clone(), Some("  나눔고딕 ".into())));
    assert_eq!(stored.unwrap().as_deref(), Some("나눔고딕"));

    let after = storage.get_note(&first.id).unwrap();
    assert_eq!(after.font_family.as_deref(), Some("나눔고딕"));
    // 본문, 리비전, 수정 시각은 바뀌지 않는다.
    assert_eq!(after.doc, before.doc);
    assert_eq!(after.revision, before.revision);
    assert_eq!(after.updated_at, before.updated_at);
    // 다른 메모에는 적용되지 않는다.
    assert_eq!(storage.get_note(&second.id).unwrap().font_family, None);
    storage.shutdown();

    // 앱을 다시 켜도 남는다. PC에 없는 글꼴 이름이어도 지우지 않는다.
    let storage = Storage::open(&path).unwrap();
    assert_eq!(
        storage.get_note(&first.id).unwrap().font_family.as_deref(),
        Some("나눔고딕")
    );
    // 저장해도 글꼴은 그대로다.
    block_on(storage.save_note(save_input(&first.id, before.revision, "고친 본문"))).unwrap();
    assert_eq!(
        storage.get_note(&first.id).unwrap().font_family.as_deref(),
        Some("나눔고딕")
    );

    // 기본 글꼴로 되돌린다.
    let cleared = block_on(storage.set_note_font(first.id.clone(), None)).unwrap();
    assert_eq!(cleared, None);
    assert_eq!(storage.get_note(&first.id).unwrap().font_family, None);

    // 올바르지 않은 이름과 없는 메모는 거부한다.
    assert!(block_on(storage.set_note_font(first.id.clone(), Some("a\nb".into()))).is_err());
    assert!(matches!(
        block_on(storage.set_note_font("없는-메모".into(), Some("Arial".into()))),
        Err(StorageError::NotFound)
    ));
    storage.shutdown();
}

#[test]
fn 이전_버전의_메모는_올릴_때_목록용_값이_채워진다() {
    let (_dir, path) = temp_db();
    let mut conn = version_1_db(&path);
    conn.execute_batch(
        r#"INSERT INTO notes (id, title, doc, revision, created_at, updated_at) VALUES
            ('tasks', '장보기', '{"type":"doc","content":[
                {"type":"paragraph","attrs":{"checked":false,"due":"2026-12-06"},"content":[{"type":"text","text":"우유"}]},
                {"type":"paragraph","attrs":{"checked":true,"due":"2026-11-01"},"content":[{"type":"text","text":"빵"}]}]}', 2, 't', 't');"#,
    )
    .unwrap();
    db::migrate(&mut conn).unwrap();
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    let list = storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].preview, "우유\n빵");
    assert_eq!(list[0].open_tasks, 1);
    assert_eq!(list[0].next_due.as_deref(), Some("2026-12-06"));
    assert_eq!(list[0].color, "lavender");
    assert!(!list[0].favorite);
    // 내용과 리비전은 바뀌지 않는다.
    assert_eq!(list[0].revision, 2);
    storage.shutdown();
}

#[test]
fn 메모를_생성하고_저장한_뒤_조회한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();

    let note = block_on(storage.create_note(None)).unwrap();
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
    let note = block_on(storage.create_note(None)).unwrap();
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
    let note = block_on(storage.create_note(None)).unwrap();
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
    let note = block_on(storage.create_note(None)).unwrap();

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
    let note = block_on(storage.create_note(None)).unwrap();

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
        let note = block_on(storage.create_note(None)).unwrap();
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
        let note = block_on(storage.create_note(None)).unwrap();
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
    let note = block_on(storage.create_note(None)).unwrap();

    storage.shutdown();
    let result = block_on(storage.save_note(save_input(&note.id, 0, "종료 후")));

    assert!(matches!(result, Err(StorageError::WriterStopped)));
}

#[test]
fn 목록은_최근_수정순이며_본문을_포함하지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let first = block_on(storage.create_note(None)).unwrap();
    let second = block_on(storage.create_note(None)).unwrap();
    // 시각 문자열은 밀리초 단위이므로 수정 시각이 구분되도록 간격을 둔다.
    std::thread::sleep(std::time::Duration::from_millis(5));
    block_on(storage.save_note(save_input(&first.id, 0, "나중에 수정"))).unwrap();

    let list = storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap();

    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, first.id);
    assert_eq!(list[0].title, "제목 나중에 수정");
    assert_eq!(list[1].id, second.id);

    let limited = storage
        .list_notes(&ListFilter::view(NoteView::All), 1, 1)
        .unwrap();
    assert_eq!(limited.len(), 1);
    assert_eq!(limited[0].id, second.id);

    // 목록이 읽지 않은 메모도 한 건의 요약으로 조회할 수 있다. 목록의 항목과 같은 값이다.
    assert_eq!(storage.get_note_summary(&second.id).unwrap(), limited[0]);
    assert!(matches!(
        storage.get_note_summary("없는 메모"),
        Err(StorageError::NotFound)
    ));
    block_on(storage.delete_notes(vec![second.id.clone()], vec![])).unwrap();
    assert!(matches!(
        storage.get_note_summary(&second.id),
        Err(StorageError::NotFound)
    ));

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

fn task_doc(checked: &str, due: &str, text: &str) -> String {
    format!(
        r#"{{"type":"doc","content":[{{"type":"paragraph","attrs":{{"checked":{checked},"due":{due}}},"content":[{{"type":"text","text":"{text}"}}]}}]}}"#
    )
}

fn save_doc(storage: &Storage, id: &str, base_revision: i64, doc: String) {
    block_on(storage.save_note(SaveNote {
        id: id.to_string(),
        base_revision,
        title: String::new(),
        doc,
    }))
    .unwrap();
}

#[test]
fn 저장하면_미리보기와_할_일과_마감일이_함께_갱신된다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();

    save_doc(
        &storage,
        &note.id,
        0,
        task_doc("false", r#""2026-12-06""#, "포스터 인쇄"),
    );
    let summary = &storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap()[0];
    assert_eq!(summary.preview, "포스터 인쇄");
    assert_eq!(summary.open_tasks, 1);
    assert_eq!(summary.next_due.as_deref(), Some("2026-12-06"));

    // 완료하면 남은 할 일과 예정된 마감일이 사라진다.
    save_doc(
        &storage,
        &note.id,
        1,
        task_doc("true", r#""2026-12-06""#, "포스터 인쇄"),
    );
    let summary = &storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap()[0];
    assert_eq!(summary.open_tasks, 0);
    assert_eq!(summary.next_due, None);

    storage.shutdown();
}

#[test]
fn 목록의_종류에_따라_메모를_가려_조회하고_개수를_센다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let plain = block_on(storage.create_note(None)).unwrap();
    let task = block_on(storage.create_note(None)).unwrap();
    let later = block_on(storage.create_note(None)).unwrap();
    let sooner = block_on(storage.create_note(None)).unwrap();
    let deleted = block_on(storage.create_note(None)).unwrap();

    save_doc(&storage, &task.id, 0, task_doc("false", "null", "할 일"));
    save_doc(
        &storage,
        &later.id,
        0,
        task_doc("null", r#""2026-12-24""#, "나중"),
    );
    save_doc(
        &storage,
        &sooner.id,
        0,
        task_doc("false", r#""2026-12-01""#, "먼저"),
    );
    block_on(storage.set_note_favorite(plain.id.clone(), true)).unwrap();
    block_on(storage.delete_notes(vec![deleted.id.clone()], vec![])).unwrap();

    let ids = |view: NoteView| -> Vec<String> {
        storage
            .list_notes(&ListFilter::view(view), 10, 0)
            .unwrap()
            .into_iter()
            .map(|summary| summary.id)
            .collect()
    };
    assert_eq!(ids(NoteView::All).len(), 4);
    assert!(!ids(NoteView::All).contains(&deleted.id));
    let mut tasks = ids(NoteView::Tasks);
    tasks.sort();
    let mut expected = vec![task.id.clone(), sooner.id.clone()];
    expected.sort();
    assert_eq!(tasks, expected);
    // 예정된 항목은 마감일이 이른 순서다.
    assert_eq!(
        ids(NoteView::Scheduled),
        vec![sooner.id.clone(), later.id.clone()]
    );
    assert_eq!(ids(NoteView::Favorites), vec![plain.id.clone()]);

    let counts = storage.count_notes().unwrap();
    assert_eq!(
        (counts.all, counts.tasks, counts.scheduled, counts.favorites),
        (4, 2, 2, 1)
    );
    // 지운 메모는 어느 목록에도 나오지 않고 보관 중인 메모로만 센다.
    assert_eq!(storage.deleted_notes().unwrap().total, 1);

    storage.shutdown();
}

#[test]
fn 즐겨찾기와_색상은_리비전을_바꾸지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();

    block_on(storage.set_note_favorite(note.id.clone(), true)).unwrap();
    block_on(storage.set_note_color(note.id.clone(), "butter".into())).unwrap();

    let loaded = storage.get_note(&note.id).unwrap();
    assert!(loaded.favorite);
    assert_eq!(loaded.color, "butter");
    assert_eq!(loaded.revision, 0);
    assert_eq!(loaded.updated_at, note.updated_at);
    // 편집 중인 창의 저장이 충돌하지 않는다.
    block_on(storage.save_note(save_input(&note.id, 0, "이어서 저장"))).unwrap();

    let invalid = block_on(storage.set_note_color(note.id.clone(), "red".into()));
    assert!(invalid.is_err());
    // 사용자가 만든 색을 담는 칸은 여섯 개다. 목록과 조회 모두 칸의 이름을 돌려준다.
    block_on(storage.set_note_color(note.id.clone(), "custom6".into())).unwrap();
    assert_eq!(storage.get_note(&note.id).unwrap().color, "custom6");
    let list = storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap();
    assert_eq!(list[0].color, "custom6");
    assert!(block_on(storage.set_note_color(note.id.clone(), "custom7".into())).is_err());
    // 기본 색을 고르면 칸에서 벗어난다.
    block_on(storage.set_note_color(note.id.clone(), "sky".into())).unwrap();
    assert_eq!(storage.get_note(&note.id).unwrap().color, "sky");
    // 나중에 더한 기본 색도 고를 수 있다. 내 색 칸을 쓰던 메모는 칸에서 벗어난다.
    block_on(storage.set_note_color(note.id.clone(), "custom3".into())).unwrap();
    block_on(storage.set_note_color(note.id.clone(), "whiteblue".into())).unwrap();
    assert_eq!(storage.get_note(&note.id).unwrap().color, "whiteblue");
    let list = storage
        .list_notes(&ListFilter::view(NoteView::All), 10, 0)
        .unwrap();
    assert_eq!(list[0].color, "whiteblue");
    // 그 위에 내 색 칸을 정하면 칸의 색이 먼저다.
    block_on(storage.set_note_color(note.id.clone(), "custom3".into())).unwrap();
    assert_eq!(storage.get_note(&note.id).unwrap().color, "custom3");
    // 처음부터 있던 기본 색을 고르면 둘 다 비운다.
    block_on(storage.set_note_color(note.id.clone(), "rose".into())).unwrap();
    assert_eq!(storage.get_note(&note.id).unwrap().color, "rose");
    // 색을 바꿔도 리비전은 그대로다.
    assert_eq!(storage.get_note(&note.id).unwrap().revision, 1);
    let missing = block_on(storage.set_note_favorite("없는-id".into(), true));
    assert!(matches!(missing, Err(StorageError::NotFound)));

    storage.shutdown();
}

#[test]
fn 독립_창의_상태를_항목별로_저장하고_열려_있던_창을_조회한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let open = block_on(storage.create_note(None)).unwrap();
    let closed = block_on(storage.create_note(None)).unwrap();
    let deleted = block_on(storage.create_note(None)).unwrap();
    let geometry = WindowGeometry {
        x: -1200,
        y: 80,
        width: 420,
        height: 520,
    };

    block_on(storage.set_note_window_open(open.id.clone(), true)).unwrap();
    block_on(storage.set_note_window_pinned(open.id.clone(), true)).unwrap();
    block_on(storage.set_note_window_geometry(open.id.clone(), geometry)).unwrap();
    block_on(storage.set_note_window_open(closed.id.clone(), true)).unwrap();
    block_on(storage.set_note_window_open(closed.id.clone(), false)).unwrap();
    block_on(storage.set_note_window_open(deleted.id.clone(), true)).unwrap();
    block_on(storage.delete_notes(vec![deleted.id.clone()], vec![])).unwrap();

    // 항목을 따로 저장해도 다른 항목이 지워지지 않는다.
    let state = storage.get_note_window(&open.id).unwrap().unwrap();
    assert!(state.is_open);
    assert!(state.pinned);
    assert_eq!(state.geometry, Some(geometry));
    // 위치를 저장한 적이 없는 창은 위치가 없다.
    assert_eq!(
        storage
            .get_note_window(&closed.id)
            .unwrap()
            .unwrap()
            .geometry,
        None
    );

    let reopened: Vec<String> = storage
        .list_open_note_windows()
        .unwrap()
        .into_iter()
        .map(|state| state.note_id)
        .collect();
    assert_eq!(reopened, vec![open.id.clone()]);

    // 없는 메모의 창 상태는 저장하지 않는다.
    assert!(block_on(storage.set_note_window_open("없는-id".into(), true)).is_err());

    storage.shutdown();
}

fn text_doc(text: &str) -> String {
    format!(
        r#"{{"type":"doc","content":[{{"type":"paragraph","attrs":{{"checked":null,"due":null}},"content":[{{"type":"text","text":"{text}"}}]}}]}}"#
    )
}

fn save_text(storage: &Storage, id: &str, base_revision: i64, title: &str, text: &str) -> i64 {
    block_on(storage.save_note(SaveNote {
        id: id.to_string(),
        base_revision,
        title: title.to_string(),
        doc: text_doc(text),
    }))
    .unwrap()
    .revision
}

fn search(storage: &Storage, query: &str) -> Vec<String> {
    let filter = ListFilter {
        folder_id: None,
        query: Some(query.to_string()),
        ..ListFilter::view(NoteView::All)
    };
    storage
        .list_notes(&filter, 50, 0)
        .unwrap()
        .into_iter()
        .map(|summary| summary.title)
        .collect()
}

#[test]
fn 제목과_본문에서_한두_글자_한글도_찾는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = block_on(storage.create_note(None)).unwrap();
    let b = block_on(storage.create_note(None)).unwrap();
    save_text(&storage, &a.id, 0, "장보기", "포스터 20부 인쇄");
    save_text(
        &storage,
        &b.id,
        0,
        "Marathon plan",
        "Sign up before February",
    );

    assert_eq!(search(&storage, "장"), vec!["장보기"]);
    assert_eq!(search(&storage, "인쇄"), vec!["장보기"]);
    // 영문은 대소문자를 가리지 않는다
    assert_eq!(search(&storage, "FEBRUARY"), vec!["Marathon plan"]);
    // 앞뒤 공백은 지운다. 빈 검색어는 전체를 돌려준다
    assert_eq!(search(&storage, "  포스터  ").len(), 1);
    assert_eq!(search(&storage, "   ").len(), 2);
    // 특수문자는 글자 그대로 찾는다
    assert!(search(&storage, "%").is_empty());
    assert!(search(&storage, "없는 말").is_empty());

    // 본문에서 찾으면 주변 글자를 돌려준다
    let filter = ListFilter {
        folder_id: None,
        query: Some("인쇄".into()),
        ..ListFilter::view(NoteView::All)
    };
    let found = storage.list_notes(&filter, 10, 0).unwrap();
    assert_eq!(found[0].snippet.as_deref(), Some("포스터 20부 인쇄"));
    storage.shutdown();
}

#[test]
fn 낱말이_여럿이면_모두_들어_있는_메모만_찾는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = block_on(storage.create_note(None)).unwrap();
    let b = block_on(storage.create_note(None)).unwrap();
    let c = block_on(storage.create_note(None)).unwrap();
    save_text(&storage, &a.id, 0, "장보기", "포스터 20부 인쇄");
    save_text(&storage, &b.id, 0, "인쇄소 연락", "표지 견적 받기");
    save_text(&storage, &c.id, 0, "Print shop", "Order 20 posters");

    // 낱말의 순서나 떨어진 자리와 관계없이 찾는다.
    assert_eq!(search(&storage, "인쇄 포스터"), vec!["장보기"]);
    // 제목과 본문에 나뉘어 있어도 찾는다.
    assert_eq!(search(&storage, "견적 인쇄소"), vec!["인쇄소 연락"]);
    assert_eq!(search(&storage, "ORDER print"), vec!["Print shop"]);
    // 하나라도 없으면 찾지 않는다.
    assert!(search(&storage, "인쇄 없는말").is_empty());
    let mut both = search(&storage, "인쇄");
    both.sort();
    assert_eq!(both, vec!["인쇄소 연락", "장보기"]);

    // 본문에 있는 낱말의 주변 글자를 돌려준다. 제목에만 있는 낱말은 건너뛴다.
    let filter = ListFilter {
        query: Some("인쇄소 견적".into()),
        ..ListFilter::view(NoteView::All)
    };
    let found = storage.list_notes(&filter, 10, 0).unwrap();
    assert_eq!(found[0].snippet.as_deref(), Some("표지 견적 받기"));
    storage.shutdown();
}

#[test]
fn 색상으로_가려서_조회한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = block_on(storage.create_note(None)).unwrap();
    let b = block_on(storage.create_note(None)).unwrap();
    let c = block_on(storage.create_note(None)).unwrap();
    save_text(&storage, &a.id, 0, "가", "인쇄");
    save_text(&storage, &b.id, 0, "나", "인쇄");
    save_text(&storage, &c.id, 0, "다", "본문");
    block_on(storage.set_note_color(a.id.clone(), "rose".into())).unwrap();
    block_on(storage.set_note_color(b.id.clone(), "whiteblue".into())).unwrap();

    let listed = |colors: &[&str], query: Option<&str>| -> Vec<String> {
        let filter = ListFilter {
            colors: colors.iter().map(|color| (*color).to_string()).collect(),
            query: query.map(str::to_string),
            ..ListFilter::view(NoteView::All)
        };
        let mut titles: Vec<String> = storage
            .list_notes(&filter, 50, 0)
            .unwrap()
            .into_iter()
            .map(|summary| summary.title)
            .collect();
        titles.sort();
        titles
    };
    assert_eq!(listed(&[], None), ["가", "나", "다"]);
    assert_eq!(listed(&["rose"], None), ["가"]);
    // 나중에 더한 기본 색도 보이는 색으로 가린다.
    assert_eq!(listed(&["whiteblue"], None), ["나"]);
    assert_eq!(listed(&["rose", "whiteblue"], None), ["가", "나"]);
    assert_eq!(listed(&["lavender"], None), ["다"]);
    // 검색어와 함께 쓰면 둘 다 맞아야 한다.
    assert_eq!(listed(&["lavender", "rose"], Some("인쇄")), ["가"]);
    // 모르는 색상 이름은 아무 메모와도 맞지 않는다.
    assert!(listed(&["없는-색"], None).is_empty());
    storage.shutdown();
}

#[test]
fn 폴더를_만들고_메모를_옮기고_폴더를_지워도_메모는_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let work = block_on(storage.create_folder("  업무 ".into(), "sky".into())).unwrap();
    let home = block_on(storage.create_folder("개인".into(), "rose".into())).unwrap();
    assert_eq!(work.name, "업무");
    assert!(work.position < home.position);

    let in_folder = block_on(storage.create_note(Some(work.id.clone()))).unwrap();
    let loose = block_on(storage.create_note(None)).unwrap();
    assert_eq!(in_folder.folder_id.as_deref(), Some(work.id.as_str()));
    block_on(storage.set_note_folder(loose.id.clone(), Some(home.id.clone()))).unwrap();

    let in_work = ListFilter {
        folder_id: Some(work.id.clone()),
        query: None,
        ..ListFilter::view(NoteView::All)
    };
    let listed: Vec<String> = storage
        .list_notes(&in_work, 10, 0)
        .unwrap()
        .into_iter()
        .map(|n| n.id)
        .collect();
    assert_eq!(listed, vec![in_folder.id.clone()]);
    let counts: Vec<i64> = storage
        .list_folders()
        .unwrap()
        .iter()
        .map(|f| f.note_count)
        .collect();
    assert_eq!(counts, vec![1, 1]);

    block_on(storage.rename_folder(work.id.clone(), "회사".into())).unwrap();
    block_on(storage.set_folder_color(work.id.clone(), "sage".into())).unwrap();
    assert!(block_on(storage.rename_folder(work.id.clone(), "  ".into())).is_err());
    assert!(block_on(storage.set_folder_color(work.id.clone(), "red".into())).is_err());
    // 폴더는 처음부터 있던 기본 색만 받는다.
    assert!(block_on(storage.set_folder_color(work.id.clone(), "custom1".into())).is_err());
    assert!(block_on(storage.set_folder_color(work.id.clone(), "whiteblue".into())).is_err());
    // 없는 폴더로는 옮기지 않는다
    assert!(block_on(storage.set_note_folder(loose.id.clone(), Some("없는-id".into()))).is_err());

    block_on(storage.delete_folder(work.id.clone())).unwrap();
    let kept = storage.get_note(&in_folder.id).unwrap();
    assert_eq!(kept.folder_id, None);
    assert_eq!(storage.list_folders().unwrap().len(), 1);
    // 폴더를 옮겨도 리비전은 그대로다
    assert_eq!(storage.get_note(&loose.id).unwrap().revision, 0);
    storage.shutdown();
}

#[test]
fn 덮어쓰기_전의_내용을_버전으로_남기고_짧은_간격의_저장은_남기지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let r1 = save_text(&storage, &note.id, 0, "제목", "첫 내용");
    let r2 = save_text(&storage, &note.id, r1, "제목", "두 번째 내용");
    save_text(&storage, &note.id, r2, "제목", "세 번째 내용");

    // 막 만든 빈 메모는 남기지 않고, 첫 내용을 덮어쓸 때 그 내용을 남긴다
    let versions = storage.list_note_versions(&note.id).unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(versions[0].preview, "첫 내용");
    storage.shutdown();
}

#[test]
fn 오래_지나_고치면_고치기_전의_내용을_버전으로_남긴다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let r1 = save_text(&storage, &note.id, 0, "제목", "어제 내용");
    let r2 = save_text(&storage, &note.id, r1, "제목", "어제 마지막 내용");
    // 마지막 버전을 오래전에 남긴 것으로 바꾼다
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute(
            "UPDATE note_versions SET created_at = '2000-01-01T00:00:00.000Z'",
            [],
        )
        .unwrap();

    save_text(&storage, &note.id, r2, "제목", "실수로 덮어쓴 내용");
    let versions = storage.list_note_versions(&note.id).unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0].preview, "어제 마지막 내용");
    assert_eq!(versions[0].revision, r2);
    storage.shutdown();
}

#[test]
fn 미래_시각의_버전이_있어도_버전을_계속_남긴다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let r1 = save_text(&storage, &note.id, 0, "제목", "첫 내용");
    let r2 = save_text(&storage, &note.id, r1, "제목", "두 번째 내용");
    // 시계가 1년 앞서 있던 때에 남긴 버전으로 바꾼다
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute(
            "UPDATE note_versions SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 years')",
            [],
        )
        .unwrap();

    let r3 = save_text(&storage, &note.id, r2, "제목", "세 번째 내용");
    let versions = storage.list_note_versions(&note.id).unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0].preview, "두 번째 내용");
    // 그다음부터는 다시 정해진 간격으로 남긴다
    save_text(&storage, &note.id, r3, "제목", "네 번째 내용");
    assert_eq!(storage.list_note_versions(&note.id).unwrap().len(), 2);
    storage.shutdown();
}

#[test]
fn 버전으로_되돌리면_지금_내용을_버전으로_남긴다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let r1 = save_text(&storage, &note.id, 0, "처음", "처음 내용");
    save_text(&storage, &note.id, r1, "나중", "나중 내용");
    let first = storage.list_note_versions(&note.id).unwrap()[0].clone();

    let restored = block_on(storage.restore_note_version(note.id.clone(), first.id)).unwrap();
    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.title, "처음");
    assert!(loaded.doc.contains("처음 내용"));
    assert_eq!(loaded.revision, restored.revision);
    assert_eq!(restored.revision, 3);

    // 되돌리기 직전의 내용이 가장 최근 버전으로 남는다
    let versions = storage.list_note_versions(&note.id).unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0].title, "나중");
    let detail = storage.get_note_version(versions[0].id).unwrap();
    assert!(detail.doc.contains("나중 내용"));
    // 검색용 본문도 되돌린 내용으로 바뀐다
    assert_eq!(search(&storage, "처음 내용"), vec!["처음"]);

    // 다른 메모의 버전으로는 되돌리지 않는다
    let other = block_on(storage.create_note(None)).unwrap();
    assert!(block_on(storage.restore_note_version(other.id.clone(), first.id)).is_err());
    storage.shutdown();
}

#[test]
fn 백업을_만들고_목록을_보고_백업으로_되돌린다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let r1 = save_text(&storage, &note.id, 0, "백업 전", "백업할 내용");

    let made = block_on(storage.create_backup()).unwrap();
    assert!(made.file_name.starts_with("pangnote-"));
    assert!(storage.backup_dir().join(&made.file_name).is_file());
    assert!(storage.since_last_backup().unwrap().is_some());

    // 백업 뒤에 바꾸고 지운 내용
    save_text(&storage, &note.id, r1, "백업 뒤", "바뀐 내용");
    let later = block_on(storage.create_note(None)).unwrap();

    block_on(storage.restore_backup(made.file_name.clone())).unwrap();
    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.title, "백업 전");
    assert!(matches!(
        storage.get_note(&later.id),
        Err(StorageError::NotFound)
    ));

    // 복원 직전의 내용이 따로 남는다
    let backups = storage.list_backups().unwrap();
    assert!(backups.iter().any(|b| b.kind == BackupKind::BeforeRestore));
    // 복원한 뒤에도 저장이 이어진다
    save_text(&storage, &note.id, loaded.revision, "복원 뒤", "계속 쓰기");
    // 이름이 올바르지 않은 파일로는 복원하지 않는다
    assert!(block_on(storage.restore_backup("../pangnote.db".into())).is_err());
    storage.shutdown();
}

#[test]
fn 백업은_정해진_개수만_남긴다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    for _ in 0..(KEEP_BACKUPS + 2) {
        block_on(storage.create_backup()).unwrap();
        // 이름의 시각이 밀리초 단위이므로 겹치지 않게 간격을 둔다
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let regular = storage
        .list_backups()
        .unwrap()
        .into_iter()
        .filter(|b| b.kind == BackupKind::Regular)
        .count();
    assert_eq!(regular, KEEP_BACKUPS);
    storage.shutdown();
}

/// 지금으로부터 `modifier`(SQLite 날짜 수정자)만큼 떨어진 시각을 백업 이름의 시각 형식(UTC)으로 만든다.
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

/// 이미 있는 백업 파일을 다른 이름으로 복사해 백업 폴더에 둔다. 앞선 날이나 미래에 만든 백업을 흉내 낸다.
fn plant_backup(storage: &Storage, source: &str, name: &str) {
    let dir = storage.backup_dir();
    std::fs::copy(dir.join(source), dir.join(name)).unwrap();
}

fn backup_names(storage: &Storage, kind: BackupKind) -> Vec<String> {
    storage
        .list_backups()
        .unwrap()
        .into_iter()
        .filter(|b| b.kind == kind)
        .map(|b| b.file_name)
        .collect()
}

#[test]
fn 지금_백업을_여러_번_해도_앞선_날의_백업은_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let first = block_on(storage.create_backup()).unwrap().file_name;
    let earlier: Vec<String> = ["-1 days", "-2 days", "-3 days"]
        .iter()
        .map(|days| format!("pangnote-{}.db", backup_stamp(days)))
        .collect();
    let too_old = format!("pangnote-{}.db", backup_stamp("-10 days"));
    for name in earlier.iter().chain([&too_old]) {
        plant_backup(&storage, &first, name);
    }

    for _ in 0..=KEEP_BACKUPS {
        std::thread::sleep(std::time::Duration::from_millis(5));
        block_on(storage.create_backup()).unwrap();
    }

    let names = backup_names(&storage, BackupKind::Regular);
    // 오늘의 최근 7개와 앞선 세 날의 백업이 남고, 7일보다 오래된 백업과 오늘의 오래된 백업은 지운다
    assert_eq!(names.len(), KEEP_BACKUPS + earlier.len());
    for name in &earlier {
        assert!(names.contains(name), "{name}이 남아 있어야 한다");
    }
    assert!(!names.contains(&too_old));
    assert!(!names.contains(&first));
    storage.shutdown();
}

#[test]
fn 여러_번_이어서_되돌려도_처음_되돌리기_직전의_내용이_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    save_text(&storage, &note.id, 0, "원래", "원래 내용");
    let made = block_on(storage.create_backup()).unwrap().file_name;

    for _ in 0..4 {
        std::thread::sleep(std::time::Duration::from_millis(5));
        block_on(storage.restore_backup(made.clone())).unwrap();
    }
    assert_eq!(backup_names(&storage, BackupKind::BeforeRestore).len(), 4);

    // 오래되어 정리 대상인 복원 직전 백업으로 되돌린다. 되돌리는 동안 그 파일을 지우려다 실패하지 않는다
    let old = format!("before-restore-{}.db", backup_stamp("-10 days"));
    plant_backup(&storage, &made, &old);
    block_on(storage.restore_backup(old.clone())).unwrap();
    assert!(storage.backup_dir().join(&old).is_file());
    assert_eq!(storage.get_note(&note.id).unwrap().title, "원래");
    storage.shutdown();
}

#[test]
fn 미래_시각의_백업은_마지막_백업으로_보지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let made = block_on(storage.create_backup()).unwrap().file_name;
    let future = format!("pangnote-{}.db", backup_stamp("+1 years"));
    plant_backup(&storage, &made, &future);
    std::fs::remove_file(storage.backup_dir().join(&made)).unwrap();

    assert_eq!(storage.since_last_backup().unwrap(), None);
    block_on(storage.create_backup()).unwrap();
    let elapsed = storage.since_last_backup().unwrap().unwrap();
    assert!(elapsed < std::time::Duration::from_secs(60));
    storage.shutdown();
}

#[test]
fn 백업할_때_남은_임시_파일만_지운다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let dir = storage.backup_dir().to_path_buf();
    std::fs::create_dir_all(&dir).unwrap();
    let leftover = dir.join("pangnote-20200101-000000-000.db.tmp");
    let other = dir.join("메모.txt");
    std::fs::write(&leftover, b"x").unwrap();
    std::fs::write(&other, b"x").unwrap();

    block_on(storage.create_backup()).unwrap();
    assert!(!leftover.exists());
    assert!(other.exists());
    storage.shutdown();
}

#[test]
fn 되돌릴_때_백업_옆에_생긴_파일을_지우고_내용이_있는_wal은_남긴다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let dir = storage.backup_dir().to_path_buf();
    let made = block_on(storage.create_backup()).unwrap().file_name;
    // 이전 버전의 앱이 남긴 파일과, 다른 도구로 백업을 고쳐 내용이 남은 파일이다
    let old = "pangnote-20200101-000000-000.db";
    let edited = "pangnote-20200102-000000-000.db";
    std::fs::write(dir.join(format!("{old}-wal")), b"").unwrap();
    std::fs::write(dir.join(format!("{old}-shm")), b"x").unwrap();
    std::fs::write(dir.join(format!("{edited}-wal")), b"x").unwrap();
    std::fs::write(dir.join(format!("{edited}-shm")), b"x").unwrap();

    block_on(storage.restore_backup(made.clone())).unwrap();
    for name in [made.as_str(), old] {
        assert!(!dir.join(format!("{name}-wal")).exists(), "{name}");
        assert!(!dir.join(format!("{name}-shm")).exists(), "{name}");
    }
    assert!(dir.join(&made).is_file());
    assert!(dir.join(format!("{edited}-wal")).exists());
    assert!(dir.join(format!("{edited}-shm")).exists());
    storage.shutdown();
}

#[test]
fn 구조가_없는_백업으로는_되돌리지_않고_지금_내용을_지킨다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    save_text(&storage, &note.id, 0, "지금", "지금 내용");
    // 복사가 끊겨 0바이트로 남은 백업이다
    let empty = "pangnote-20261201-000000-000.db";
    std::fs::create_dir_all(storage.backup_dir()).unwrap();
    std::fs::write(storage.backup_dir().join(empty), b"").unwrap();

    let failure = block_on(storage.restore_backup(empty.into())).unwrap_err();
    assert!(failure.error.to_string().contains("손상"));
    assert!(!failure.overwritten);
    assert_eq!(storage.get_note(&note.id).unwrap().title, "지금");
    assert!(backup_names(&storage, BackupKind::BeforeRestore).is_empty());
    storage.shutdown();
}

#[test]
fn 되돌리기에_실패하면_덮어쓴_뒤인지_알린다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let missing = "pangnote-20261201-000000-000.db";
    let failure = block_on(storage.restore_backup(missing.into())).unwrap_err();
    assert!(!failure.overwritten);

    // 마지막 구조 변경의 기록만 지운 백업이다. 무결성 검사는 통과하고 덮어쓴 뒤 구조를 올리다 실패한다
    let made = block_on(storage.create_backup()).unwrap().file_name;
    rusqlite::Connection::open(storage.backup_dir().join(&made))
        .unwrap()
        .execute(
            "DELETE FROM schema_migrations
             WHERE version = (SELECT MAX(version) FROM schema_migrations)",
            [],
        )
        .unwrap();
    let failure = block_on(storage.restore_backup(made)).unwrap_err();
    assert!(failure.overwritten);
    storage.shutdown();
}

#[test]
fn 저장소를_열지_못해도_최근_정기_백업의_시각과_폴더를_찾는다() {
    let (_dir, path) = temp_db();
    assert_eq!(latest_backup(&path), None);
    let storage = Storage::open(&path).unwrap();
    let dir = storage.backup_dir().to_path_buf();
    block_on(storage.create_backup()).unwrap();
    storage.shutdown();
    drop(storage);
    // 더 늦게 만든 복원 직전 백업은 정기 백업이 아니다
    let before_restore = format!("before-restore-{}.db", backup_stamp("+1 days"));
    std::fs::write(dir.join(before_restore), b"x").unwrap();
    std::fs::write(&path, b"broken").unwrap();
    assert!(Storage::open(&path).is_err());

    let local = |modifier: &str| -> String {
        rusqlite::Connection::open_in_memory()
            .unwrap()
            .query_row(
                "SELECT strftime('%Y년 %m월 %d일 %H:%M', 'now', ?1, 'localtime')",
                [modifier],
                |row| row.get(0),
            )
            .unwrap()
    };
    let (created, found) = latest_backup(&path).unwrap();
    assert_eq!(found, dir);
    assert!(
        [local("-1 minutes"), local("+0 minutes")].contains(&created),
        "{created}"
    );
}

#[test]
fn 되돌린_뒤에는_휴지통의_메모를_바로_완전히_지우지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    block_on(storage.delete_notes(vec![note.id.clone()], vec![])).unwrap();
    let made = block_on(storage.create_backup()).unwrap().file_name;
    // 백업 안의 지운 메모는 보관 기간이 이미 지났다
    rusqlite::Connection::open(storage.backup_dir().join(&made))
        .unwrap()
        .execute("UPDATE notes SET purge_at = '2000-01-01T00:00:00.000Z'", [])
        .unwrap();

    block_on(storage.restore_backup(made)).unwrap();
    assert_eq!(block_on(storage.purge_expired_notes()).unwrap(), 0);
    assert_eq!(storage.deleted_notes().unwrap().total, 1);
    storage.shutdown();
}

/// 여덟 번째 마이그레이션까지 적용된 DB를 만든다. 휴지통 화면이 있던 때의 형식이다.
fn version_8_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_7_db(path);
    conn.execute_batch(include_str!("../migrations/0008_calendar.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (8, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 휴지통을_없애도_휴지통에_있던_메모는_남고_자동으로_지워지지_않는다() {
    let (_dir, path) = temp_db();
    let mut conn = version_8_db(&path);
    conn.execute_batch(
        r#"INSERT INTO notes (id, title, doc, revision, created_at, updated_at) VALUES
            ('a', '남은 메모', '{"type":"doc","content":[{"type":"paragraph"}]}', 1, 't', 'u');
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, deleted_at) VALUES
            ('c', '오래전에 버린 메모', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 3, 't', 'u', '2020-01-01T00:00:00.000Z');
           INSERT INTO note_versions (note_id, revision, title, doc, created_at) VALUES
            ('c', 2, '오래전에 버린 메모', '{"type":"doc","content":[{"type":"paragraph"}]}', 't');"#,
    )
    .unwrap();
    db::migrate(&mut conn).unwrap();
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    // 휴지통에 있던 메모는 보관 중인 메모로 남고, 완전히 지울 시각이 없다.
    let kept = storage.deleted_notes().unwrap();
    assert_eq!((kept.total, kept.kept), (1, 1));
    assert_eq!(block_on(storage.purge_expired_notes()).unwrap(), 0);
    let note = storage.get_note("c").unwrap();
    assert_eq!(note.title, "오래전에 버린 메모");
    assert_eq!(note.revision, 3);
    assert!(note.doc.contains("내용"));
    assert_eq!(storage.list_note_versions("c").unwrap().len(), 1);

    // 모두 되돌리면 목록에 다시 나온다.
    assert_eq!(
        block_on(storage.restore_deleted_notes()).unwrap(),
        vec!["c".to_string()]
    );
    assert_eq!(storage.count_notes().unwrap().all, 2);
    assert_eq!(storage.deleted_notes().unwrap().total, 0);
    storage.shutdown();
}

#[test]
fn 메모를_지우면_내용은_남고_늦게_온_저장이_되살리지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    block_on(storage.save_note(save_input(&note.id, 0, "지울 메모"))).unwrap();

    block_on(storage.delete_notes(vec![note.id.clone()], vec![])).unwrap();

    // 내용은 그대로 남고 목록에서만 빠진다.
    let loaded = storage.get_note(&note.id).unwrap();
    assert_eq!(loaded.title, "제목 지울 메모");
    assert!(loaded.deleted_at.is_some());
    assert_eq!(storage.count_notes().unwrap().all, 0);
    let kept = storage.deleted_notes().unwrap();
    assert_eq!((kept.total, kept.kept), (1, 0));

    // 지우기 전에 보낸 저장이 늦게 도착해도 메모를 되살리거나 내용을 바꾸지 않는다.
    let late = block_on(storage.save_note(save_input(&note.id, 1, "늦은 저장")));
    assert!(matches!(late, Err(StorageError::NotFound)));
    assert_eq!(storage.get_note(&note.id).unwrap().title, "제목 지울 메모");
    assert_eq!(storage.count_notes().unwrap().all, 0);
    // 이미 지운 메모는 다시 지울 수 없다.
    let again = block_on(storage.delete_notes(vec![note.id.clone()], vec![]));
    assert!(matches!(again, Err(StorageError::NotFound)));

    // 되돌리면 지우기 전의 내용과 리비전 그대로이고, 이어서 저장할 수 있다.
    assert_eq!(
        block_on(storage.restore_notes(vec![note.id.clone()])).unwrap(),
        vec![note.id.clone()]
    );
    let restored = storage.get_note(&note.id).unwrap();
    assert_eq!(restored.deleted_at, None);
    assert_eq!(restored.title, "제목 지울 메모");
    assert_eq!(restored.revision, 1);
    block_on(storage.save_note(save_input(&note.id, 1, "이어서 저장"))).unwrap();
    // 같은 되돌리기를 다시 받아도 바뀌는 것이 없다.
    assert!(
        block_on(storage.restore_notes(vec![note.id.clone()]))
            .unwrap()
            .is_empty()
    );
    assert_eq!(storage.deleted_notes().unwrap().total, 0);

    storage.shutdown();
}

#[test]
fn 여러_메모를_지울_때_하나라도_지울_수_없으면_아무것도_지우지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let first = block_on(storage.create_note(None)).unwrap();
    let second = block_on(storage.create_note(None)).unwrap();
    let third = block_on(storage.create_note(None)).unwrap();

    // 없는 메모가 섞여 있으면 앞의 메모도 지우지 않는다.
    let failed = block_on(storage.delete_notes(
        vec![first.id.clone(), "없는-id".into(), second.id.clone()],
        vec![],
    ));
    assert!(matches!(failed, Err(StorageError::NotFound)));
    assert_eq!(storage.count_notes().unwrap().all, 3);
    assert_eq!(storage.deleted_notes().unwrap().total, 0);
    assert!(block_on(storage.delete_notes(vec![], vec![])).is_err());

    // 같은 식별자가 두 번 들어 있어도 한 번만 지운다.
    block_on(storage.delete_notes(
        vec![first.id.clone(), second.id.clone(), first.id.clone()],
        vec![],
    ))
    .unwrap();
    assert_eq!(storage.count_notes().unwrap().all, 1);
    assert_eq!(storage.deleted_notes().unwrap().total, 2);

    // 이미 지운 메모가 섞여 있으면 남은 메모도 지우지 않는다.
    let mixed = block_on(storage.delete_notes(vec![third.id.clone(), first.id.clone()], vec![]));
    assert!(matches!(mixed, Err(StorageError::NotFound)));
    assert_eq!(storage.count_notes().unwrap().all, 1);

    // 지운 메모 가운데 일부만 되돌릴 수 있다.
    let restored =
        block_on(storage.restore_notes(vec![second.id.clone(), third.id.clone()])).unwrap();
    assert_eq!(restored, vec![second.id.clone()]);
    assert_eq!(storage.count_notes().unwrap().all, 2);

    storage.shutdown();
}

#[test]
fn 지우면서_닫은_메모_창은_되돌리면_다시_여는_창으로_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let floating = block_on(storage.create_note(None)).unwrap();
    let stale = block_on(storage.create_note(None)).unwrap();
    let geometry = WindowGeometry {
        x: 40,
        y: 60,
        width: 420,
        height: 520,
    };
    block_on(storage.set_note_window_geometry(floating.id.clone(), geometry)).unwrap();
    block_on(storage.set_note_window_pinned(floating.id.clone(), true)).unwrap();
    // 창을 닫으면 닫힌 것으로 기록된다. 지우는 명령은 창을 닫은 뒤에 저장소를 부른다.
    block_on(storage.set_note_window_open(floating.id.clone(), false)).unwrap();
    // 창이 없는데 열린 것으로 남아 있던 기록이다.
    block_on(storage.set_note_window_open(stale.id.clone(), true)).unwrap();

    block_on(storage.delete_notes(
        vec![floating.id.clone(), stale.id.clone()],
        vec![floating.id.clone()],
    ))
    .unwrap();
    // 지운 메모의 창은 다음 실행 때 열지 않는다.
    assert!(storage.list_open_note_windows().unwrap().is_empty());

    block_on(storage.restore_notes(vec![floating.id.clone(), stale.id.clone()])).unwrap();
    let reopened = storage.list_open_note_windows().unwrap();
    assert_eq!(reopened.len(), 1);
    assert_eq!(reopened[0].note_id, floating.id);
    assert_eq!(reopened[0].geometry, Some(geometry));
    assert!(reopened[0].pinned);

    storage.shutdown();
}

#[test]
fn 보관_기간이_지난_메모만_완전히_지운다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let expired = block_on(storage.create_note(None)).unwrap();
    let recent = block_on(storage.create_note(None)).unwrap();
    let legacy = block_on(storage.create_note(None)).unwrap();
    let live = block_on(storage.create_note(None)).unwrap();
    block_on(storage.save_note(save_input(&expired.id, 0, "기한이 지난 메모"))).unwrap();
    block_on(storage.set_note_window_pinned(expired.id.clone(), true)).unwrap();
    block_on(storage.delete_notes(
        vec![expired.id.clone(), recent.id.clone(), legacy.id.clone()],
        vec![],
    ))
    .unwrap();

    let conn = rusqlite::Connection::open(&path).unwrap();
    // 지운 때부터 30일 뒤가 완전히 지울 시각이다.
    let days: f64 = conn
        .query_row(
            "SELECT julianday(purge_at) - julianday(deleted_at) FROM notes WHERE id = ?1",
            [&recent.id],
            |row| row.get(0),
        )
        .unwrap();
    assert!((days - 30.0).abs() < 0.001, "보관 기간 {days}일");
    // 한 메모는 기한이 지난 것으로, 한 메모는 이전 휴지통의 메모처럼 기한이 없는 것으로 바꾼다.
    conn.execute(
        "UPDATE notes SET purge_at = '2020-01-01T00:00:00.000Z' WHERE id = ?1",
        [&expired.id],
    )
    .unwrap();
    conn.execute(
        "UPDATE notes SET deleted_at = '2019-01-01T00:00:00.000Z', purge_at = NULL WHERE id = ?1",
        [&legacy.id],
    )
    .unwrap();
    drop(conn);

    assert_eq!(block_on(storage.purge_expired_notes()).unwrap(), 1);
    assert!(matches!(
        storage.get_note(&expired.id),
        Err(StorageError::NotFound)
    ));
    // 메모와 함께 버전 기록과 창 상태도 지워진다.
    assert!(storage.list_note_versions(&expired.id).unwrap().is_empty());
    assert_eq!(storage.get_note_window(&expired.id).unwrap(), None);
    // 기한이 남은 메모와 기한이 없는 메모는 남는다.
    let kept = storage.deleted_notes().unwrap();
    assert_eq!((kept.total, kept.kept), (2, 1));
    assert_eq!(block_on(storage.purge_expired_notes()).unwrap(), 0);

    // 사용자가 확인하여 모두 지울 때도 지우지 않은 메모는 남는다.
    assert_eq!(block_on(storage.purge_deleted_notes()).unwrap(), 2);
    assert_eq!(storage.deleted_notes().unwrap().total, 0);
    assert!(storage.get_note(&live.id).is_ok());
    assert_eq!(storage.count_notes().unwrap().all, 1);

    storage.shutdown();
}

/// 아홉 번째 마이그레이션까지 적용된 DB를 만든다. 세네카 계산기가 생기기 전의 형식이다.
fn version_9_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_8_db(path);
    conn.execute_batch(include_str!("../migrations/0009_note_purge.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (9, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 세네카_계산기의_표를_더해도_위젯_창의_상태와_메모는_그대로다() {
    let (_dir, path) = temp_db();
    let mut conn = version_9_db(&path);
    conn.execute_batch(
        r#"INSERT INTO notes (id, title, doc, revision, created_at, updated_at) VALUES
            ('a', '남은 메모', '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"p1","checked":false,"due":"2026-12-20"},"content":[{"type":"text","text":"할 일"}]}]}', 4, 't', 'u');
           INSERT INTO note_tasks (note_id, block_id, position, title, due, checked) VALUES ('a', 'p1', 0, '할 일', '2026-12-20', 0);
           INSERT INTO events (id, title, date, created_at, updated_at) VALUES ('e', '행사', '2026-12-24', 't', 'u');
           INSERT INTO widget_windows (kind, x, y, width, height, pinned, is_open) VALUES ('calendar', -1200, 40, 420, 520, 1, 1);
           INSERT INTO settings (key, value) VALUES ('calendar.widget', '{"type":"mini","opacity":80}');"#,
    )
    .unwrap();
    let doc_before: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    db::migrate(&mut conn).unwrap();

    let count = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(count("notes"), 1);
    assert_eq!(count("note_tasks"), 1);
    assert_eq!(count("events"), 1);
    assert_eq!(count("settings"), 1);
    assert_eq!(count("widget_windows"), 1);
    for table in [
        "seneca_papers",
        "seneca_presets",
        "seneca_favorites",
        "seneca_recents",
        "seneca_history",
    ] {
        assert_eq!(count(table), 0, "{table}");
    }
    let doc_after: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    assert_eq!(doc_after, doc_before);
    let revision: i64 = conn
        .query_row("SELECT revision FROM notes WHERE id = 'a'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(revision, 4);
    // 옮긴 표에도 종류 제약이 있다. 모르는 종류는 받지 않는다.
    assert!(
        conn.execute("INSERT INTO widget_windows (kind) VALUES ('other')", [])
            .is_err()
    );
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .unwrap();
    assert_eq!(integrity, "ok");
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    // 캘린더 위젯의 위치, 크기, 고정, 열림 상태가 그대로다.
    let calendar = storage.get_widget_window("calendar").unwrap();
    assert_eq!(
        calendar.geometry,
        Some(WindowGeometry {
            x: -1200,
            y: 40,
            width: 420,
            height: 520,
        })
    );
    assert!(calendar.pinned);
    assert!(calendar.is_open);
    // 세네카 계산기는 연 적이 없는 상태다.
    let seneca = storage.get_widget_window("seneca").unwrap();
    assert_eq!(seneca.geometry, None);
    assert!(!seneca.is_open);
    block_on(storage.set_widget_window_open("seneca", true)).unwrap();
    assert!(storage.get_widget_window("seneca").unwrap().is_open);
    assert_eq!(
        storage.get_setting("calendar.widget").unwrap().as_deref(),
        Some(r#"{"type":"mini","opacity":80}"#)
    );
    storage.shutdown();
}

/// 열 번째 마이그레이션까지 적용된 DB를 만든다. 화이트 블루가 메모 색에 생기기 전의 형식이다.
fn version_10_db(path: &std::path::Path) -> rusqlite::Connection {
    let conn = version_9_db(path);
    conn.execute_batch(include_str!("../migrations/0010_seneca.sql"))
        .unwrap();
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (10, 't')",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn 더한_기본_색의_열을_더해도_기존_메모의_색과_내용은_그대로다() {
    let (_dir, path) = temp_db();
    let mut conn = version_10_db(&path);
    conn.execute_batch(
        r#"INSERT INTO folders (id, name, color, position, created_at) VALUES ('f', '업무', 'sky', 0, 't');
           INSERT INTO notes (id, title, doc, revision, created_at, updated_at, favorite, color, custom_color, folder_id, font_family) VALUES
            ('a', '첫째', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"내용"}]}]}', 4, 't', 'u', 1, 'sage', NULL, 'f', '맑은 고딕'),
            ('b', '둘째', '{"type":"doc","content":[{"type":"paragraph"}]}', 2, 't', 'u', 0, 'white', 'custom2', NULL, NULL);
           INSERT INTO note_versions (note_id, revision, title, doc, created_at) VALUES
            ('a', 3, '첫째', '{"type":"doc","content":[{"type":"paragraph"}]}', 't');
           INSERT INTO note_windows (note_id, x, y, width, height, pinned, is_open) VALUES ('a', 10, 20, 300, 400, 1, 1);"#,
    )
    .unwrap();
    let doc_before: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    db::migrate(&mut conn).unwrap();

    let count = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    };
    assert_eq!(count("notes"), 2);
    assert_eq!(count("note_versions"), 1);
    assert_eq!(count("note_windows"), 1);
    assert_eq!(count("folders"), 1);
    let doc_after: String = conn
        .query_row("SELECT doc FROM notes WHERE id = 'a'", [], |row| row.get(0))
        .unwrap();
    assert_eq!(doc_after, doc_before);
    // 새 열은 정해 둔 이름만 받는다.
    assert!(
        conn.execute("UPDATE notes SET extra_color = 'red' WHERE id = 'a'", [])
            .is_err()
    );
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(violations, 0);
    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .unwrap();
    assert_eq!(integrity, "ok");
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    // 색, 리비전, 수정 시각, 글꼴, 폴더가 그대로다.
    let first = storage.get_note("a").unwrap();
    assert_eq!(first.color, "sage");
    assert_eq!(first.revision, 4);
    assert_eq!(first.updated_at, "u");
    assert!(first.favorite);
    assert_eq!(first.folder_id.as_deref(), Some("f"));
    assert_eq!(first.font_family.as_deref(), Some("맑은 고딕"));
    assert_eq!(storage.get_note("b").unwrap().color, "custom2");
    // 올린 뒤에는 화이트 블루를 정할 수 있다. 리비전과 수정 시각은 바뀌지 않는다.
    block_on(storage.set_note_color("b".into(), "whiteblue".into())).unwrap();
    let second = storage.get_note("b").unwrap();
    assert_eq!(second.color, "whiteblue");
    assert_eq!(second.revision, 2);
    assert_eq!(second.updated_at, "u");
    storage.shutdown();
}

fn sample_image(seed: u8) -> pangnote_lib::image::Prepared {
    pangnote_lib::image::Prepared {
        bytes: vec![seed; 64],
        mime: "image/png",
        width: 8,
        height: 4,
    }
}

fn image_doc(id: &str) -> String {
    format!(
        r#"{{"type":"doc","content":[{{"type":"paragraph","content":[{{"type":"image","attrs":{{"id":"{id}","width":8,"height":4}}}}]}}]}}"#
    )
}

/// 정리 대상으로 표시한 시각을 며칠 전으로 옮긴다.
fn age_unused(path: &std::path::Path, days: u32) {
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute(
        "UPDATE images SET unused_since = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?1)
         WHERE unused_since IS NOT NULL",
        [format!("-{days} days")],
    )
    .unwrap();
}

#[test]
fn 같은_이미지는_한_번만_저장하고_내용을_바꾸지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let id = "ab".repeat(32);

    let first = block_on(storage.store_image(id.clone(), sample_image(1))).unwrap();
    assert_eq!((first.width, first.height, first.bytes), (8, 4, 64));
    let again = block_on(storage.store_image(id.clone(), sample_image(2))).unwrap();
    assert_eq!(again, first);
    let stored = storage.read_image(&id).unwrap().unwrap();
    assert_eq!(
        (stored.mime.as_str(), stored.data),
        ("image/png", vec![1; 64])
    );
    let usage = storage.image_usage().unwrap();
    assert_eq!((usage.count, usage.bytes), (1, 64));

    // 식별자 모양이 아니면 읽지도 저장하지도 않는다.
    assert!(storage.read_image("../pangnote.db").is_err());
    assert!(block_on(storage.store_image("zz".into(), sample_image(1))).is_err());
    assert_eq!(storage.read_image(&"cd".repeat(32)).unwrap(), None);
    storage.shutdown();
}

#[test]
fn 쓰지_않는_이미지는_보관_기간이_지난_뒤에만_지운다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let used = "11".repeat(32);
    let unused = "22".repeat(32);
    block_on(storage.store_image(used.clone(), sample_image(1))).unwrap();
    block_on(storage.store_image(unused.clone(), sample_image(2))).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    block_on(storage.save_note(SaveNote {
        id: note.id.clone(),
        base_revision: note.revision,
        title: String::new(),
        doc: image_doc(&used),
    }))
    .unwrap();

    // 처음 확인했을 때는 표시만 한다.
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    assert!(storage.image_meta(&unused).unwrap().is_some());
    // 보관 기간이 지나기 전에는 지우지 않는다.
    age_unused(&path, pangnote_lib::storage::KEEP_UNUSED_DAYS - 1);
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    age_unused(&path, pangnote_lib::storage::KEEP_UNUSED_DAYS + 1);
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 1);
    assert_eq!(storage.image_meta(&unused).unwrap(), None);
    assert!(storage.image_meta(&used).unwrap().is_some());
    storage.shutdown();
}

#[test]
fn 다시_쓰거나_버전_기록에_남은_이미지는_지우지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let id = "33".repeat(32);
    block_on(storage.store_image(id.clone(), sample_image(3))).unwrap();
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    age_unused(&path, pangnote_lib::storage::KEEP_UNUSED_DAYS + 1);

    // 표시된 뒤에 메모가 다시 쓰면 표시를 지운다.
    let note = block_on(storage.create_note(None)).unwrap();
    let saved = block_on(storage.save_note(SaveNote {
        id: note.id.clone(),
        base_revision: note.revision,
        title: String::new(),
        doc: image_doc(&id),
    }))
    .unwrap();
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    assert!(storage.image_meta(&id).unwrap().is_some());

    // 메모에서 뺐어도 버전 기록에 남아 있으면 쓰는 것이다.
    block_on(storage.save_note(SaveNote {
        id: note.id.clone(),
        base_revision: saved.revision,
        title: String::new(),
        doc: r#"{"type":"doc","content":[{"type":"paragraph"}]}"#.into(),
    }))
    .unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let versions: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM note_versions WHERE instr(doc, ?1) > 0",
            [&id],
            |row| row.get(0),
        )
        .unwrap();
    drop(conn);
    // 이미지만 있던 메모도 버전을 남겨 되돌릴 수 있다.
    assert_eq!(versions, 1);
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    age_unused(&path, pangnote_lib::storage::KEEP_UNUSED_DAYS + 1);
    assert_eq!(block_on(storage.sweep_images()).unwrap(), 0);
    assert!(storage.image_meta(&id).unwrap().is_some());
    storage.shutdown();
}
