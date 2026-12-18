//! 끌어서 정한 폴더와 메모의 순서를 실제 SQLite 파일로 확인한다.

use std::path::PathBuf;

use pangnote_lib::storage::{ListFilter, NoteOrder, NoteView, SaveNote, Storage, StorageError};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

fn temp_db() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().expect("임시 디렉터리 생성 실패");
    let path = dir.path().join("pangnote.db");
    (dir, path)
}

fn filter(order: NoteOrder) -> ListFilter {
    ListFilter {
        order,
        ..ListFilter::view(NoteView::All)
    }
}

/// 목록에 나오는 메모의 제목이다.
fn titles(storage: &Storage, order: NoteOrder) -> Vec<String> {
    storage
        .list_notes(&filter(order), 100, 0)
        .unwrap()
        .into_iter()
        .map(|note| note.title)
        .collect()
}

/// 제목이 `title`인 메모를 만든다. ID를 돌려준다.
fn note(storage: &Storage, title: &str) -> String {
    let created = block_on(storage.create_note(None)).unwrap();
    block_on(storage.save_note(SaveNote {
        id: created.id.clone(),
        base_revision: created.revision,
        title: title.to_string(),
        doc: r#"{"type":"doc","content":[{"type":"paragraph"}]}"#.to_string(),
    }))
    .unwrap();
    created.id
}

/// 저장소를 닫고 DB를 직접 고친다. 수정 시각처럼 화면이 정할 수 없는 값을 맞출 때 쓴다.
fn edit_db(storage: Storage, path: &std::path::Path, sql: &str) -> Storage {
    storage.shutdown();
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute_batch(sql).unwrap();
    drop(conn);
    Storage::open(path).unwrap()
}

#[test]
fn 순서_열을_더하면_기존_메모는_최근_수정순으로_놓이고_내용은_그대로다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let before = storage.get_note(&b).unwrap();

    // 순서 열이 없던 버전의 DB로 되돌린 뒤 다시 연다. 수정 시각은 나, 다, 가의 순서로 최근이다.
    let storage = edit_db(
        storage,
        &path,
        &format!(
            "ALTER TABLE notes DROP COLUMN position;
             DROP TABLE images;
             DELETE FROM schema_migrations WHERE version >= 13;
             UPDATE notes SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = '{a}';
             UPDATE notes SET updated_at = '2026-01-03T00:00:00.000Z' WHERE id = '{b}';
             UPDATE notes SET updated_at = '2026-01-02T00:00:00.000Z' WHERE id = '{c}';"
        ),
    );

    assert_eq!(titles(&storage, NoteOrder::Updated), ["나", "다", "가"]);
    assert_eq!(titles(&storage, NoteOrder::Manual), ["나", "다", "가"]);
    let after = storage.get_note(&b).unwrap();
    assert_eq!(after.revision, before.revision);
    assert_eq!(after.doc, before.doc);
    assert_eq!(after.updated_at, "2026-01-03T00:00:00.000Z");
    storage.shutdown();
}

#[test]
fn 끌어서_정한_메모의_순서는_저장해도_다시_열어도_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    // 새 메모는 맨 위에 놓인다.
    assert_eq!(titles(&storage, NoteOrder::Manual), ["다", "나", "가"]);

    let before = storage.get_note(&a).unwrap();
    block_on(storage.reorder_notes(
        vec![a.clone(), c.clone(), b.clone()],
        filter(NoteOrder::Manual),
    ))
    .unwrap();
    assert_eq!(titles(&storage, NoteOrder::Manual), ["가", "다", "나"]);
    // 순서를 바꿔도 리비전과 수정 시각은 그대로다. 편집 중인 창의 저장이 거부되지 않는다.
    let after = storage.get_note(&a).unwrap();
    assert_eq!(after.revision, before.revision);
    assert_eq!(after.updated_at, before.updated_at);

    // 메모를 고쳐도 직접 정한 순서는 바뀌지 않는다.
    block_on(storage.save_note(SaveNote {
        id: b.clone(),
        base_revision: storage.get_note(&b).unwrap().revision,
        title: "나".into(),
        doc: r#"{"type":"doc","content":[{"type":"paragraph"}]}"#.into(),
    }))
    .unwrap();
    assert_eq!(titles(&storage, NoteOrder::Manual), ["가", "다", "나"]);

    let d = note(&storage, "라");
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "가", "다", "나"]
    );

    // 목록에 보이던 메모만 보내면 보내지 않은 메모는 제자리에 남는다.
    block_on(storage.reorder_notes(vec![b.clone(), a.clone()], filter(NoteOrder::Manual))).unwrap();
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "나", "다", "가"]
    );
    let _ = d;

    storage.shutdown();
    let storage = Storage::open(&path).unwrap();
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "나", "다", "가"]
    );
    storage.shutdown();
}

#[test]
fn 최근_수정순에서_끌면_보이던_순서에서_끈_메모만_옮겨진다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let d = note(&storage, "라");
    // 직접 정한 순서는 라, 가, 나, 다이고, 최근 수정순은 나, 가, 다, 라이다.
    block_on(storage.reorder_notes(
        vec![d.clone(), a.clone(), b.clone(), c.clone()],
        filter(NoteOrder::Manual),
    ))
    .unwrap();
    let storage = edit_db(
        storage,
        &path,
        &format!(
            "UPDATE notes SET updated_at = '2026-01-02T00:00:00.000Z' WHERE id = '{a}';
             UPDATE notes SET updated_at = '2026-01-03T00:00:00.000Z' WHERE id = '{b}';
             UPDATE notes SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = '{c}';
             UPDATE notes SET updated_at = '2025-01-01T00:00:00.000Z' WHERE id = '{d}';"
        ),
    );
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "가", "나", "다"]
    );
    assert_eq!(
        titles(&storage, NoteOrder::Updated),
        ["나", "가", "다", "라"]
    );

    // 라는 목록에 보이지 않았다. 최근 수정순 목록의 나, 가, 다에서 다를 맨 위로 끌었다.
    block_on(storage.reorder_notes(vec![c, b, a], filter(NoteOrder::Updated))).unwrap();
    // 번호를 최근 수정순으로 다시 매기지 않으면 라가 직접 정한 순서의 맨 위에 남는다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["다", "나", "가", "라"]
    );
    storage.shutdown();
}

#[test]
fn 만든_날짜순과_제목순으로_조회한다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "banana");
    let b = note(&storage, "Apple");
    let c = note(&storage, "");
    let d = note(&storage, "가나다");
    let storage = edit_db(
        storage,
        &path,
        &format!(
            "UPDATE notes SET created_at = '2026-01-01T00:00:00.000Z', updated_at = '2026-02-04T00:00:00.000Z' WHERE id = '{a}';
             UPDATE notes SET created_at = '2026-01-02T00:00:00.000Z', updated_at = '2026-02-03T00:00:00.000Z' WHERE id = '{b}';
             UPDATE notes SET created_at = '2026-01-03T00:00:00.000Z', updated_at = '2026-02-02T00:00:00.000Z' WHERE id = '{c}';
             UPDATE notes SET created_at = '2026-01-04T00:00:00.000Z', updated_at = '2026-02-01T00:00:00.000Z' WHERE id = '{d}';"
        ),
    );
    assert_eq!(
        titles(&storage, NoteOrder::Updated),
        ["banana", "Apple", "", "가나다"]
    );
    assert_eq!(
        titles(&storage, NoteOrder::Created),
        ["가나다", "", "Apple", "banana"]
    );
    // 영문은 대소문자를 가리지 않고, 제목이 없는 메모는 맨 뒤에 온다.
    assert_eq!(
        titles(&storage, NoteOrder::Title),
        ["Apple", "banana", "가나다", ""]
    );
    storage.shutdown();
}

#[test]
fn 제목순에서_끌면_보이던_순서에서_끈_메모만_옮겨진다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let c = note(&storage, "다");
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    note(&storage, "라");
    // 새 메모가 위에 오므로 직접 정한 순서는 라, 나, 가, 다이다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "나", "가", "다"]
    );
    assert_eq!(titles(&storage, NoteOrder::Title), ["가", "나", "다", "라"]);

    // 라는 목록에 보이지 않았다. 제목순 목록의 가, 나, 다에서 다를 맨 위로 끌었다.
    block_on(storage.reorder_notes(vec![c, a, b], filter(NoteOrder::Title))).unwrap();
    // 번호를 제목순으로 다시 매기지 않으면 라가 직접 정한 순서의 맨 위에 남는다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["다", "가", "나", "라"]
    );
    // 제목순으로 보는 목록은 그대로다.
    assert_eq!(titles(&storage, NoteOrder::Title), ["가", "나", "다", "라"]);
    storage.shutdown();
}

#[test]
fn 만든_날짜순에서_끌면_보이던_순서에서_끈_메모만_옮겨진다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let d = note(&storage, "라");
    // 직접 정한 순서는 가, 나, 다, 라이고, 만든 날짜순은 라, 다, 나, 가이다.
    block_on(storage.reorder_notes(
        vec![a.clone(), b.clone(), c.clone(), d.clone()],
        filter(NoteOrder::Manual),
    ))
    .unwrap();
    let storage = edit_db(
        storage,
        &path,
        &format!(
            "UPDATE notes SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = '{a}';
             UPDATE notes SET created_at = '2026-01-02T00:00:00.000Z' WHERE id = '{b}';
             UPDATE notes SET created_at = '2026-01-03T00:00:00.000Z' WHERE id = '{c}';
             UPDATE notes SET created_at = '2026-01-04T00:00:00.000Z' WHERE id = '{d}';"
        ),
    );
    assert_eq!(
        titles(&storage, NoteOrder::Created),
        ["라", "다", "나", "가"]
    );

    // 나는 목록에 보이지 않았다. 만든 날짜순 목록의 라, 다, 가에서 가를 맨 위로 끌었다.
    block_on(storage.reorder_notes(vec![a, d, c], filter(NoteOrder::Created))).unwrap();
    // 번호를 만든 날짜순으로 다시 매기지 않으면 나가 가 바로 아래에 남는다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["가", "라", "나", "다"]
    );
    storage.shutdown();
}

/// 직접 정한 순서를 `ids`대로 둔다.
fn arrange(storage: &Storage, ids: &[&String]) {
    let ids = ids.iter().map(|id| (*id).clone()).collect();
    block_on(storage.reorder_notes(ids, filter(NoteOrder::Manual))).unwrap();
}

#[test]
fn 폴더에서_끌면_다른_폴더의_순서는_그대로다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let work = block_on(storage.create_folder("업무".into(), "sage".into())).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let d = note(&storage, "라");
    let e = note(&storage, "마");
    for id in [&a, &b, &c] {
        block_on(storage.set_note_folder(id.clone(), Some(work.id.clone()))).unwrap();
    }
    // 직접 정한 순서는 마, 다, 라, 가, 나이다. 업무 폴더는 다, 가, 나이고 폴더 밖은 마, 라이다.
    arrange(&storage, &[&e, &c, &d, &a, &b]);
    let in_work = |order| ListFilter {
        folder_id: Some(work.id.clone()),
        ..filter(order)
    };
    let work_titles = |order| -> Vec<String> {
        storage
            .list_notes(&in_work(order), 100, 0)
            .unwrap()
            .into_iter()
            .map(|note| note.title)
            .collect()
    };
    assert_eq!(work_titles(NoteOrder::Title), ["가", "나", "다"]);

    // 업무 폴더를 제목순으로 보다가 다를 가운데로 끌었다.
    block_on(storage.reorder_notes(vec![a, c, b], in_work(NoteOrder::Title))).unwrap();
    assert_eq!(work_titles(NoteOrder::Manual), ["가", "다", "나"]);
    // 폴더 밖의 마와 라는 자리와 순서가 그대로다. 모든 메모의 번호를 제목순으로 다시 매기면 라가 마보다 위에 온다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["마", "가", "라", "다", "나"]
    );
    storage.shutdown();
}

#[test]
fn 즐겨찾기에서_끌면_즐겨찾기가_아닌_메모의_순서는_그대로다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let d = note(&storage, "라");
    for id in [&a, &c] {
        block_on(storage.set_note_favorite(id.clone(), true)).unwrap();
    }
    // 직접 정한 순서는 라, 다, 나, 가이다. 즐겨찾기는 다, 가이다.
    arrange(&storage, &[&d, &c, &b, &a]);
    let favorites = |order| ListFilter {
        order,
        ..ListFilter::view(NoteView::Favorites)
    };

    // 즐겨찾기를 제목순(가, 다)으로 보다가 그대로 놓았다. 즐겨찾기만 제목순으로 놓인다.
    block_on(storage.reorder_notes(vec![a, c], favorites(NoteOrder::Title))).unwrap();
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["라", "가", "나", "다"]
    );
    storage.shutdown();
}

#[test]
fn 번호가_같은_메모가_있어도_보던_순서에서_끈_메모만_옮겨진다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let c = note(&storage, "다");
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    note(&storage, "라");
    let storage = edit_db(storage, &path, "UPDATE notes SET position = 0;");

    // 라는 목록에 보이지 않았다. 제목순 목록의 가, 나, 다에서 나를 맨 위로 끌었다.
    block_on(storage.reorder_notes(vec![b, a, c], filter(NoteOrder::Title))).unwrap();
    // 같은 번호를 그대로 나누면 순서가 정해지지 않아 가장 최근에 고친 라가 맨 위에 남는다.
    assert_eq!(
        titles(&storage, NoteOrder::Manual),
        ["나", "가", "다", "라"]
    );
    storage.shutdown();
}

#[test]
fn 예정된_항목과_가린_목록은_순서를_바꾸지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let order = titles(&storage, NoteOrder::Manual);
    let ids = vec![a, b];

    let scheduled = ListFilter::view(NoteView::Scheduled);
    assert!(block_on(storage.reorder_notes(ids.clone(), scheduled)).is_err());
    let searched = ListFilter {
        query: Some("가".into()),
        ..filter(NoteOrder::Title)
    };
    assert!(block_on(storage.reorder_notes(ids.clone(), searched)).is_err());
    let colored = ListFilter {
        colors: vec!["rose".into()],
        ..filter(NoteOrder::Manual)
    };
    assert!(block_on(storage.reorder_notes(ids, colored)).is_err());

    assert_eq!(titles(&storage, NoteOrder::Manual), order);
    storage.shutdown();
}

#[test]
fn 올바르지_않은_순서는_거부하고_아무것도_바꾸지_않는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    // 직접 정한 순서를 최근 수정순과 다르게 둔다. 번호를 다시 매긴 것이 남으면 순서가 달라진다.
    block_on(storage.reorder_notes(
        vec![a.clone(), b.clone(), c.clone()],
        filter(NoteOrder::Manual),
    ))
    .unwrap();
    let order = titles(&storage, NoteOrder::Manual);
    assert_eq!(order, ["가", "나", "다"]);
    assert_eq!(titles(&storage, NoteOrder::Updated), ["다", "나", "가"]);

    let missing = block_on(storage.reorder_notes(
        vec![a.clone(), "없는-메모".into()],
        filter(NoteOrder::Manual),
    ));
    assert!(matches!(missing, Err(StorageError::NotFound)));
    let twice = block_on(storage.reorder_notes(
        vec![a.clone(), b.clone(), a.clone()],
        filter(NoteOrder::Manual),
    ));
    assert!(twice.is_err());
    // 지운 메모는 순서를 바꾸지 않는다. 최근 수정순에서 끌었더라도 번호를 다시 나눈 것까지 되돌린다.
    block_on(storage.delete_notes(vec![c.clone()], Vec::new())).unwrap();
    let deleted =
        block_on(storage.reorder_notes(vec![c.clone(), a.clone()], filter(NoteOrder::Updated)));
    assert!(matches!(deleted, Err(StorageError::NotFound)));
    block_on(storage.restore_notes(vec![c])).unwrap();

    assert_eq!(titles(&storage, NoteOrder::Manual), order);
    storage.shutdown();
}

#[test]
fn 번호가_같은_메모도_끌어서_순서를_정할_수_있다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let a = note(&storage, "가");
    let b = note(&storage, "나");
    let c = note(&storage, "다");
    let storage = edit_db(storage, &path, "UPDATE notes SET position = 0;");

    block_on(storage.reorder_notes(vec![b, c, a], filter(NoteOrder::Manual))).unwrap();
    assert_eq!(titles(&storage, NoteOrder::Manual), ["나", "다", "가"]);
    storage.shutdown();
}

#[test]
fn 끌어서_정한_폴더의_순서는_다시_열어도_남는다() {
    let (_dir, path) = temp_db();
    let storage = Storage::open(&path).unwrap();
    let names = |storage: &Storage| -> Vec<String> {
        storage
            .list_folders()
            .unwrap()
            .into_iter()
            .map(|folder| folder.name)
            .collect()
    };
    let work = block_on(storage.create_folder("업무".into(), "sage".into())).unwrap();
    let home = block_on(storage.create_folder("개인".into(), "rose".into())).unwrap();
    let keep = block_on(storage.create_folder("보관".into(), "sky".into())).unwrap();
    assert_eq!(names(&storage), ["업무", "개인", "보관"]);

    block_on(storage.reorder_folders(vec![keep.id.clone(), work.id.clone(), home.id.clone()]))
        .unwrap();
    assert_eq!(names(&storage), ["보관", "업무", "개인"]);

    // 새 폴더는 맨 뒤에 놓인다.
    block_on(storage.create_folder("새 폴더".into(), "butter".into())).unwrap();
    assert_eq!(names(&storage), ["보관", "업무", "개인", "새 폴더"]);

    let missing = block_on(storage.reorder_folders(vec![work.id, "없는-폴더".into()]));
    assert!(matches!(missing, Err(StorageError::NotFound)));
    assert_eq!(names(&storage), ["보관", "업무", "개인", "새 폴더"]);

    storage.shutdown();
    let storage = Storage::open(&path).unwrap();
    assert_eq!(names(&storage), ["보관", "업무", "개인", "새 폴더"]);
    storage.shutdown();
}
