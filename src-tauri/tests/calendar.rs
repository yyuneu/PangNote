//! 실제 SQLite 파일을 사용하는 캘린더 통합 테스트다. 할 일 색인, 부분 변경, 일반 일정, 반복 일정을 확인한다.

use std::path::PathBuf;

use pangnote_lib::storage::{
    CALENDAR_WIDGET, CalendarItem, EventInput, Freq, ItemKind, Repeat, SaveNote, Scope, Storage,
    StorageError, TaskChange, WindowGeometry,
};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

fn open() -> (TempDir, PathBuf, Storage) {
    let dir = tempfile::tempdir().expect("임시 디렉터리 생성 실패");
    let path = dir.path().join("pangnote.db");
    let storage = Storage::open(&path).unwrap();
    (dir, path, storage)
}

fn paragraph(id: &str, checked: &str, due: &str, text: &str) -> String {
    format!(
        r#"{{"type":"paragraph","attrs":{{"id":"{id}","checked":{checked},"due":{due}}},"content":[{{"type":"text","text":"{text}"}}]}}"#
    )
}

fn doc(blocks: &[String]) -> String {
    format!(r#"{{"type":"doc","content":[{}]}}"#, blocks.join(","))
}

/// 메모를 저장하고 캘린더에 보이는 문단이 바뀌었는지 돌려준다.
fn save(storage: &Storage, id: &str, base_revision: i64, title: &str, doc: String) -> bool {
    block_on(storage.save_note(SaveNote {
        id: id.to_string(),
        base_revision,
        title: title.to_string(),
        doc,
    }))
    .unwrap()
    .calendar_changed
}

fn december(storage: &Storage) -> Vec<CalendarItem> {
    storage.list_calendar("2026-12-01", "2026-12-31").unwrap()
}

fn event(title: &str, date: &str) -> EventInput {
    EventInput {
        title: title.into(),
        description: String::new(),
        date: date.into(),
        start_time: None,
        end_time: None,
        color: "lavender".into(),
        note_id: None,
        repeat: None,
    }
}

fn repeat(freq: Freq) -> Repeat {
    Repeat {
        freq,
        interval: 1,
        weekdays: 0,
        until: None,
        count: None,
    }
}

fn repeating(title: &str, date: &str, repeat: Repeat) -> EventInput {
    EventInput {
        repeat: Some(repeat),
        ..event(title, date)
    }
}

fn dates(items: &[CalendarItem]) -> Vec<&str> {
    items.iter().map(|item| item.date.as_str()).collect()
}

fn titled(items: &[CalendarItem]) -> Vec<(&str, &str)> {
    items
        .iter()
        .map(|item| (item.date.as_str(), item.title.as_str()))
        .collect()
}

#[test]
fn 마감일이_있는_문단은_저장할_때_캘린더에_나타나고_마감일을_지우면_사라진다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    assert!(december(&storage).is_empty());

    let changed = save(
        &storage,
        &note.id,
        0,
        "출간 준비",
        doc(&[
            paragraph("a", "false", r#""2026-12-18""#, "콘텐츠 정리"),
            paragraph("b", "true", r#""2026-12-07""#, "자료 정리"),
            paragraph("c", "null", r#""2026-12-25""#, "발표"),
            paragraph("d", "false", "null", "마감일 없음"),
        ]),
    );
    assert!(changed);

    let items = december(&storage);
    assert_eq!(
        titled(&items),
        [
            ("2026-12-07", "자료 정리"),
            ("2026-12-18", "콘텐츠 정리"),
            ("2026-12-25", "발표"),
        ]
    );
    let first = &items[0];
    assert_eq!(first.kind, ItemKind::Task);
    assert_eq!(first.done, Some(true));
    assert_eq!(first.note_id.as_deref(), Some(note.id.as_str()));
    assert_eq!(first.block_id.as_deref(), Some("b"));
    assert_eq!(first.note_title.as_deref(), Some("출간 준비"));
    assert_eq!(first.color, "lavender");
    assert_eq!(items[1].done, Some(false));
    // 체크박스가 아닌 문단은 완료 여부가 없다.
    assert_eq!(items[2].done, None);

    // 마감일과 상관없는 글자만 바꾸면 색인은 그대로다.
    let same = doc(&[
        paragraph("a", "false", r#""2026-12-18""#, "콘텐츠 정리"),
        paragraph("b", "true", r#""2026-12-07""#, "자료 정리"),
        paragraph("c", "null", r#""2026-12-25""#, "발표"),
        paragraph("d", "false", "null", "마감일이 없는 문단"),
    ]);
    assert!(!save(&storage, &note.id, 1, "출간 준비", same));

    // 마감일을 지우거나 문단을 지우면 캘린더에서 사라진다.
    let changed = save(
        &storage,
        &note.id,
        2,
        "출간 준비",
        doc(&[paragraph("a", "false", "null", "콘텐츠 정리")]),
    );
    assert!(changed);
    assert!(december(&storage).is_empty());

    // 기간 밖의 항목은 조회하지 않는다.
    save(
        &storage,
        &note.id,
        3,
        "출간 준비",
        doc(&[paragraph("a", "false", r#""2027-01-01""#, "새해")]),
    );
    assert!(december(&storage).is_empty());
    assert_eq!(
        dates(&storage.list_calendar("2027-01-01", "2027-01-01").unwrap()),
        ["2027-01-01"]
    );
    storage.shutdown();
}

#[test]
fn 캘린더에서_완료와_마감일을_바꾸면_메모의_문단이_바뀌고_리비전은_그대로다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    save(
        &storage,
        &note.id,
        0,
        "할 일",
        doc(&[
            paragraph("a", "false", r#""2026-12-18""#, "콘텐츠 정리"),
            paragraph("b", "false", r#""2026-12-20""#, "교정"),
        ]),
    );

    let patch = block_on(storage.change_task(
        Some(note.id.clone()),
        Some("a".into()),
        TaskChange::Done { done: true },
    ))
    .unwrap();
    assert_eq!(patch.note_id, note.id);
    assert_eq!(patch.block_id, "a");
    assert_eq!(december(&storage)[0].done, Some(true));

    block_on(storage.change_task(
        Some(note.id.clone()),
        Some("b".into()),
        TaskChange::Due {
            due: Some("2026-12-24".into()),
        },
    ))
    .unwrap();

    // 메모의 문서가 바뀌었고 목록용 값도 함께 바뀌었다. 리비전은 그대로다.
    let saved = storage.get_note(&note.id).unwrap();
    assert_eq!(saved.revision, 1);
    let root: serde_json::Value = serde_json::from_str(&saved.doc).unwrap();
    assert_eq!(root["content"][0]["attrs"]["checked"], true);
    assert_eq!(root["content"][1]["attrs"]["due"], "2026-12-24");
    assert_eq!(root["content"][1]["content"][0]["text"], "교정");
    let summary = &storage
        .list_notes(
            &pangnote_lib::storage::ListFilter::view(pangnote_lib::storage::NoteView::All),
            10,
            0,
        )
        .unwrap()[0];
    assert_eq!(summary.open_tasks, 1);
    assert_eq!(summary.next_due.as_deref(), Some("2026-12-24"));

    // 편집 중이던 창은 알고 있던 리비전으로 그대로 저장할 수 있다.
    save(&storage, &note.id, 1, "할 일", saved.doc.clone());
    assert_eq!(storage.get_note(&note.id).unwrap().revision, 2);

    // 마감일을 지우면 문단은 메모에 남고 캘린더에서만 사라진다.
    block_on(storage.change_task(
        Some(note.id.clone()),
        Some("b".into()),
        TaskChange::Due { due: None },
    ))
    .unwrap();
    assert_eq!(titled(&december(&storage)), [("2026-12-18", "콘텐츠 정리")]);
    assert!(storage.get_note(&note.id).unwrap().doc.contains("교정"));

    // 없는 문단과 올바르지 않은 날짜는 거부하고 아무것도 바꾸지 않는다.
    let missing = block_on(storage.change_task(
        Some(note.id.clone()),
        Some("없는 문단".into()),
        TaskChange::Done { done: true },
    ));
    assert!(matches!(missing, Err(StorageError::NotFound)));
    let invalid = block_on(storage.change_task(
        Some(note.id.clone()),
        Some("a".into()),
        TaskChange::Due {
            due: Some("2026-02-30".into()),
        },
    ));
    assert!(invalid.is_err());
    assert_eq!(titled(&december(&storage)), [("2026-12-18", "콘텐츠 정리")]);
    storage.shutdown();
}

#[test]
fn 메모에_더한_글은_일반_문단으로_저장되고_캘린더에_나오지_않는다() {
    let (_dir, path, storage) = open();

    // 메모를 정하지 않으면 새 메모를 만들어 거기에 넣는다.
    let created = block_on(storage.change_task(
        None,
        None,
        TaskChange::Text {
            lines: vec![
                "세네카 계산".into(),
                " ".into(),
                "예상 책등 두께: 12.50 mm".into(),
            ],
        },
    ))
    .unwrap();
    assert_eq!(
        created.change,
        TaskChange::Text {
            lines: vec!["세네카 계산".into(), "예상 책등 두께: 12.50 mm".into()]
        }
    );
    let note = storage.get_note(&created.note_id).unwrap();
    let root: serde_json::Value = serde_json::from_str(&note.doc).unwrap();
    assert_eq!(root["content"].as_array().unwrap().len(), 1);
    assert_eq!(root["content"][0]["attrs"]["id"], created.block_id.as_str());
    assert_eq!(
        root["content"][0]["attrs"]["checked"],
        serde_json::Value::Null
    );
    assert_eq!(root["content"][0]["content"][1]["type"], "hardBreak");
    assert_eq!(
        root["content"][0]["content"][2]["text"],
        "예상 책등 두께: 12.50 mm"
    );
    // 부분 변경이므로 리비전은 그대로다. 편집기의 저장이 막히지 않는다.
    assert_eq!(note.revision, 0);

    // 메모를 정하면 그 메모의 끝에 더한다. 앞의 내용은 그대로다.
    let second = block_on(storage.change_task(
        Some(created.note_id.clone()),
        None,
        TaskChange::Text {
            lines: vec!["표지 작업 크기: 314.50 × 216.00 mm".into()],
        },
    ))
    .unwrap();
    assert_eq!(second.note_id, created.note_id);
    storage.shutdown();
    let storage = Storage::open(&path).unwrap();
    let note = storage.get_note(&created.note_id).unwrap();
    let root: serde_json::Value = serde_json::from_str(&note.doc).unwrap();
    assert_eq!(root["content"].as_array().unwrap().len(), 2);
    assert_eq!(root["content"][0]["content"][0]["text"], "세네카 계산");
    assert_eq!(root["content"][1]["attrs"]["id"], second.block_id.as_str());
    assert!(december(&storage).is_empty());
    assert_eq!(storage.count_notes().unwrap().all, 1);

    // 빈 글과 없는 메모는 거부하고 메모를 만들지 않는다.
    let empty = block_on(storage.change_task(
        None,
        None,
        TaskChange::Text {
            lines: vec!["  ".into()],
        },
    ));
    assert!(empty.is_err());
    let missing = block_on(storage.change_task(
        Some("없는 메모".into()),
        None,
        TaskChange::Text {
            lines: vec!["글".into()],
        },
    ));
    assert!(matches!(missing, Err(StorageError::NotFound)));
    assert_eq!(storage.count_notes().unwrap().all, 1);
    storage.shutdown();
}

#[test]
fn 캘린더에서_더한_할_일은_메모의_문단으로_저장된다() {
    let (_dir, path, storage) = open();

    // 메모를 정하지 않으면 새 메모를 만들고 빈 문단을 할 일로 바꾼다.
    let created = block_on(storage.change_task(
        None,
        None,
        TaskChange::Append {
            title: "  콘텐츠\n정리 ".into(),
            due: "2026-12-18".into(),
        },
    ))
    .unwrap();
    let note = storage.get_note(&created.note_id).unwrap();
    let root: serde_json::Value = serde_json::from_str(&note.doc).unwrap();
    assert_eq!(root["content"].as_array().unwrap().len(), 1);
    assert_eq!(root["content"][0]["attrs"]["id"], created.block_id.as_str());
    assert_eq!(root["content"][0]["attrs"]["checked"], false);
    assert_eq!(root["content"][0]["content"][0]["text"], "콘텐츠 정리");

    // 메모를 정하면 그 메모의 끝에 더한다.
    let second = block_on(storage.change_task(
        Some(created.note_id.clone()),
        None,
        TaskChange::Append {
            title: "발표 준비".into(),
            due: "2026-12-07".into(),
        },
    ))
    .unwrap();
    assert_eq!(second.note_id, created.note_id);
    assert_ne!(second.block_id, created.block_id);
    assert_eq!(
        titled(&december(&storage)),
        [("2026-12-07", "발표 준비"), ("2026-12-18", "콘텐츠 정리")]
    );
    assert_eq!(storage.count_notes().unwrap().all, 1);

    // 더한 할 일도 완료할 수 있고 다시 열어도 남는다.
    block_on(storage.change_task(
        Some(second.note_id.clone()),
        Some(second.block_id.clone()),
        TaskChange::Done { done: true },
    ))
    .unwrap();
    storage.shutdown();
    let storage = Storage::open(&path).unwrap();
    let items = december(&storage);
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].done, Some(true));
    assert_eq!(items[1].done, Some(false));

    // 완료나 마감일 변경은 메모 없이 할 수 없고, 없는 메모에는 더할 수 없다.
    let no_note = block_on(storage.change_task(None, None, TaskChange::Done { done: true }));
    assert!(matches!(no_note, Err(StorageError::NotFound)));
    let missing = block_on(storage.change_task(
        Some("없는 메모".into()),
        None,
        TaskChange::Append {
            title: "할 일".into(),
            due: "2026-12-07".into(),
        },
    ));
    assert!(matches!(missing, Err(StorageError::NotFound)));
    assert_eq!(storage.count_notes().unwrap().all, 1);
    storage.shutdown();
}

#[test]
fn 지운_메모는_캘린더에_보이지_않고_되돌리면_다시_보인다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    save(
        &storage,
        &note.id,
        0,
        "할 일",
        doc(&[paragraph("a", "false", r#""2026-12-18""#, "콘텐츠 정리")]),
    );
    let linked = block_on(storage.create_event(EventInput {
        note_id: Some(note.id.clone()),
        ..event("회의", "2026-12-10")
    }))
    .unwrap();
    assert_eq!(linked.note_id.as_deref(), Some(note.id.as_str()));

    block_on(storage.delete_notes(vec![note.id.clone()], vec![])).unwrap();
    let items = december(&storage);
    // 할 일은 사라지고 일정은 남는다. 일정의 메모 연결은 보이지 않는다.
    assert_eq!(titled(&items), [("2026-12-10", "회의")]);
    assert_eq!(items[0].note_id, None);
    let patch = block_on(storage.change_task(
        Some(note.id.clone()),
        Some("a".into()),
        TaskChange::Done { done: true },
    ));
    assert!(matches!(patch, Err(StorageError::NotFound)));
    // 지운 메모에는 일정을 연결할 수 없다.
    let invalid = block_on(storage.create_event(EventInput {
        note_id: Some(note.id.clone()),
        ..event("새 일정", "2026-12-11")
    }));
    assert!(matches!(invalid, Err(StorageError::NotFound)));

    block_on(storage.restore_notes(vec![note.id.clone()])).unwrap();
    let items = december(&storage);
    assert_eq!(
        titled(&items),
        [("2026-12-10", "회의"), ("2026-12-18", "콘텐츠 정리")]
    );
    assert_eq!(items[0].note_id.as_deref(), Some(note.id.as_str()));
    assert_eq!(items[1].done, Some(false));

    // 메모를 완전히 지우면 할 일은 함께 지워지고 일정은 연결만 끊긴 채 남는다.
    block_on(storage.delete_notes(vec![note.id.clone()], vec![])).unwrap();
    assert_eq!(block_on(storage.purge_deleted_notes()).unwrap(), 1);
    let items = december(&storage);
    assert_eq!(titled(&items), [("2026-12-10", "회의")]);
    assert_eq!(storage.get_event(&linked.id, None).unwrap().note_id, None);
    storage.shutdown();
}

#[test]
fn 일정을_만들고_고치고_지우며_다시_열어도_남는다() {
    let (_dir, path, storage) = open();
    let created = block_on(storage.create_event(EventInput {
        description: "  2층 회의실 ".into(),
        start_time: Some("14:00".into()),
        end_time: Some("15:30".into()),
        color: "sky".into(),
        ..event("  디자인 리뷰 ", "2026-12-10")
    }))
    .unwrap();
    assert_eq!(created.title, "디자인 리뷰");
    assert_eq!(created.description, "2층 회의실");
    assert_eq!(created.repeat, None);
    block_on(storage.create_event(event("종일 행사", "2026-12-10"))).unwrap();
    block_on(storage.create_event(EventInput {
        start_time: Some("09:00".into()),
        ..event("아침 회의", "2026-12-10")
    }))
    .unwrap();

    // 같은 날짜에서는 종일 일정이 먼저 오고 시각이 있는 일정은 시각순이다.
    let items = december(&storage);
    assert_eq!(
        items
            .iter()
            .map(|item| item.title.as_str())
            .collect::<Vec<_>>(),
        ["종일 행사", "아침 회의", "디자인 리뷰"]
    );
    let review = &items[2];
    assert_eq!(review.kind, ItemKind::Event);
    assert_eq!(review.event_id.as_deref(), Some(created.id.as_str()));
    assert_eq!(review.start_time.as_deref(), Some("14:00"));
    assert_eq!(review.end_time.as_deref(), Some("15:30"));
    assert_eq!(review.color, "sky");
    assert_eq!(review.done, None);
    assert!(!review.repeats);
    assert_eq!(review.occurrence, None);

    // 반복하지 않는 일정은 범위와 상관없이 그 일정을 고친다.
    block_on(storage.update_event(
        created.id.clone(),
        None,
        Scope::One,
        EventInput {
            color: "rose".into(),
            ..event("디자인 리뷰 (연기)", "2026-12-11")
        },
    ))
    .unwrap();
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    let saved = storage.get_event(&created.id, None).unwrap();
    assert_eq!(saved.title, "디자인 리뷰 (연기)");
    assert_eq!(saved.date, "2026-12-11");
    assert_eq!(saved.start_time, None);
    assert_eq!(saved.description, "");
    assert_eq!(saved.color, "rose");

    block_on(storage.delete_event(created.id.clone(), None, Scope::One)).unwrap();
    assert_eq!(dates(&december(&storage)), ["2026-12-10", "2026-12-10"]);
    assert!(matches!(
        storage.get_event(&created.id, None),
        Err(StorageError::NotFound)
    ));
    let again = block_on(storage.delete_event(created.id.clone(), None, Scope::All));
    assert!(matches!(again, Err(StorageError::NotFound)));
    storage.shutdown();
}

#[test]
fn 올바르지_않은_일정은_저장하지_않는다() {
    let (_dir, _path, storage) = open();
    let rejected = |input: EventInput| block_on(storage.create_event(input)).is_err();

    assert!(rejected(event("   ", "2026-12-10")));
    assert!(rejected(event(&"가".repeat(201), "2026-12-10")));
    assert!(rejected(event("없는 날짜", "2026-02-30")));
    assert!(rejected(event("형식이 다른 날짜", "2026-2-3")));
    assert!(rejected(EventInput {
        color: "purple".into(),
        ..event("없는 색", "2026-12-10")
    }));
    assert!(rejected(EventInput {
        end_time: Some("10:00".into()),
        ..event("끝 시각만", "2026-12-10")
    }));
    assert!(rejected(EventInput {
        start_time: Some("10:00".into()),
        end_time: Some("09:00".into()),
        ..event("끝이 더 이름", "2026-12-10")
    }));
    assert!(rejected(EventInput {
        start_time: Some("25:00".into()),
        ..event("없는 시각", "2026-12-10")
    }));
    assert!(rejected(EventInput {
        note_id: Some("없는 메모".into()),
        ..event("없는 메모", "2026-12-10")
    }));
    assert!(rejected(repeating(
        "간격 0",
        "2026-12-10",
        Repeat {
            interval: 0,
            ..repeat(Freq::Daily)
        }
    )));
    assert!(rejected(repeating(
        "종료 조건 둘",
        "2026-12-10",
        Repeat {
            until: Some("2026-12-31".into()),
            count: Some(3),
            ..repeat(Freq::Daily)
        }
    )));
    assert!(rejected(repeating(
        "시작보다 이른 종료일",
        "2026-12-10",
        Repeat {
            until: Some("2026-12-09".into()),
            ..repeat(Freq::Daily)
        }
    )));
    assert!(rejected(repeating(
        "횟수 0",
        "2026-12-10",
        Repeat {
            count: Some(0),
            ..repeat(Freq::Daily)
        }
    )));
    assert!(december(&storage).is_empty());

    // 조회 기간도 확인한다.
    assert!(storage.list_calendar("2026-12-31", "2026-12-01").is_err());
    assert!(storage.list_calendar("2026-01-01", "2027-12-31").is_err());
    assert!(storage.list_calendar("2026-12-01", "내일").is_err());
    storage.shutdown();
}

#[test]
fn 반복_일정은_규칙만_저장하고_조회하는_기간의_날짜를_계산한다() {
    let (_dir, path, storage) = open();
    // 2026-12-04는 금요일이다.
    let weekly =
        block_on(storage.create_event(repeating("주간 회의", "2026-12-04", repeat(Freq::Weekly))))
            .unwrap();

    let items = december(&storage);
    assert_eq!(
        dates(&items),
        ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"]
    );
    assert!(items.iter().all(|item| item.repeats));
    assert_eq!(items[1].occurrence.as_deref(), Some("2026-12-11"));
    // 시작일보다 앞선 기간에는 없고, 몇 년 뒤의 기간도 그 기간만 계산한다.
    assert!(
        storage
            .list_calendar("2026-11-01", "2026-11-30")
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        dates(&storage.list_calendar("2031-12-01", "2031-12-14").unwrap()),
        ["2031-12-05", "2031-12-12"]
    );

    // 날짜를 행으로 만들지 않는다. 일정은 한 행이다.
    storage.shutdown();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let rows: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert_eq!(rows, 1);
    drop(conn);

    let storage = Storage::open(&path).unwrap();
    assert_eq!(december(&storage).len(), 4);
    let saved = storage.get_event(&weekly.id, None).unwrap();
    assert_eq!(saved.repeat, Some(repeat(Freq::Weekly)));
    storage.shutdown();
}

#[test]
fn 반복_일정은_요일과_간격과_종료_조건을_따른다() {
    let (_dir, _path, storage) = open();
    let list = |from: &str, to: &str| {
        storage
            .list_calendar(from, to)
            .unwrap()
            .into_iter()
            .map(|item| item.date)
            .collect::<Vec<_>>()
    };

    // 격주 월요일과 수요일이다. 2026-12-07은 월요일이다.
    let biweekly = block_on(storage.create_event(repeating(
        "격주",
        "2026-12-07",
        Repeat {
            interval: 2,
            weekdays: 0b000_0101,
            ..repeat(Freq::Weekly)
        },
    )))
    .unwrap();
    assert_eq!(
        list("2026-12-01", "2026-12-31"),
        ["2026-12-07", "2026-12-09", "2026-12-21", "2026-12-23"]
    );
    block_on(storage.delete_event(biweekly.id, None, Scope::All)).unwrap();

    // 요일을 골랐으면 시작일의 요일도 반복하는 날이다. 2026-12-04는 금요일이다.
    let weekdays = block_on(storage.create_event(repeating(
        "월요일과 시작일",
        "2026-12-04",
        Repeat {
            weekdays: 0b000_0001,
            ..repeat(Freq::Weekly)
        },
    )))
    .unwrap();
    assert_eq!(weekdays.repeat.as_ref().unwrap().weekdays, 0b001_0001);
    assert_eq!(
        list("2026-12-01", "2026-12-14"),
        ["2026-12-04", "2026-12-07", "2026-12-11", "2026-12-14"]
    );
    block_on(storage.delete_event(weekdays.id, None, Scope::All)).unwrap();

    // 종료일은 그 날짜를 포함한다.
    let until = block_on(storage.create_event(repeating(
        "종료일",
        "2026-12-01",
        Repeat {
            until: Some("2026-12-03".into()),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    assert_eq!(
        list("2026-11-01", "2026-12-31"),
        ["2026-12-01", "2026-12-02", "2026-12-03"]
    );
    block_on(storage.delete_event(until.id, None, Scope::All)).unwrap();

    // 횟수는 시작일의 일정도 한 번으로 센다. 사흘 간격이다.
    let count = block_on(storage.create_event(repeating(
        "횟수",
        "2026-12-01",
        Repeat {
            interval: 3,
            count: Some(4),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    assert_eq!(
        list("2026-12-01", "2026-12-31"),
        ["2026-12-01", "2026-12-04", "2026-12-07", "2026-12-10"]
    );
    assert!(list("2027-01-01", "2027-01-31").is_empty());
    block_on(storage.delete_event(count.id, None, Scope::All)).unwrap();
    storage.shutdown();
}

#[test]
fn 매월과_매년_반복은_없는_날을_그_달의_마지막_날로_한다() {
    let (_dir, _path, storage) = open();
    let list = |from: &str, to: &str| {
        storage
            .list_calendar(from, to)
            .unwrap()
            .into_iter()
            .map(|item| item.date)
            .collect::<Vec<_>>()
    };

    let monthly =
        block_on(storage.create_event(repeating("월말 정산", "2026-01-31", repeat(Freq::Monthly))))
            .unwrap();
    assert_eq!(
        list("2026-01-01", "2026-04-30"),
        ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]
    );
    // 윤년의 2월은 29일이다.
    assert_eq!(list("2028-02-01", "2028-02-29"), ["2028-02-29"]);
    block_on(storage.delete_event(monthly.id, None, Scope::All)).unwrap();

    let yearly =
        block_on(storage.create_event(repeating("윤일", "2024-02-29", repeat(Freq::Yearly))))
            .unwrap();
    assert_eq!(list("2025-02-01", "2025-03-31"), ["2025-02-28"]);
    assert_eq!(list("2028-02-01", "2028-03-31"), ["2028-02-29"]);
    block_on(storage.delete_event(yearly.id, None, Scope::All)).unwrap();

    // 두 달마다 반복한다.
    block_on(storage.create_event(repeating(
        "격월",
        "2026-12-31",
        Repeat {
            interval: 2,
            ..repeat(Freq::Monthly)
        },
    )))
    .unwrap();
    assert_eq!(
        list("2026-12-01", "2027-06-30"),
        ["2026-12-31", "2027-02-28", "2027-04-30", "2027-06-30"]
    );
    storage.shutdown();
}

#[test]
fn 반복_일정_하나만_고치거나_지우면_예외로_저장한다() {
    let (_dir, path, storage) = open();
    let weekly =
        block_on(storage.create_event(repeating("주간 회의", "2026-12-04", repeat(Freq::Weekly))))
            .unwrap();

    // 12월 11일의 일정만 제목을 바꾸고 다음 날로 옮긴다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-11".into()),
        Scope::One,
        EventInput {
            start_time: Some("10:00".into()),
            ..repeating("주간 회의 (하루 미룸)", "2026-12-12", repeat(Freq::Weekly))
        },
    ))
    .unwrap();
    let items = december(&storage);
    assert_eq!(
        titled(&items),
        [
            ("2026-12-04", "주간 회의"),
            ("2026-12-12", "주간 회의 (하루 미룸)"),
            ("2026-12-18", "주간 회의"),
            ("2026-12-25", "주간 회의"),
        ]
    );
    assert_eq!(items[1].occurrence.as_deref(), Some("2026-12-11"));
    assert_eq!(items[1].start_time.as_deref(), Some("10:00"));
    let one = storage.get_event(&weekly.id, Some("2026-12-11")).unwrap();
    assert_eq!(one.date, "2026-12-12");
    assert_eq!(one.title, "주간 회의 (하루 미룸)");
    assert_eq!(one.occurrence.as_deref(), Some("2026-12-11"));
    // 반복 규칙은 전체 일정의 것이다.
    assert_eq!(one.repeat, Some(repeat(Freq::Weekly)));

    // 12월 18일의 일정만 지운다.
    block_on(storage.delete_event(weekly.id.clone(), Some("2026-12-18".into()), Scope::One))
        .unwrap();
    assert_eq!(
        dates(&december(&storage)),
        ["2026-12-04", "2026-12-12", "2026-12-25"]
    );
    assert!(matches!(
        storage.get_event(&weekly.id, Some("2026-12-18")),
        Err(StorageError::NotFound)
    ));

    // 12월 25일의 일정을 다음 달로 옮기면 이번 달에서 사라지고 다음 달에 나온다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-25".into()),
        Scope::One,
        repeating("주간 회의", "2027-01-02", repeat(Freq::Weekly)),
    ))
    .unwrap();
    assert_eq!(dates(&december(&storage)), ["2026-12-04", "2026-12-12"]);
    let january = storage.list_calendar("2027-01-01", "2027-01-10").unwrap();
    assert_eq!(
        january
            .iter()
            .map(|item| (item.date.as_str(), item.occurrence.as_deref()))
            .collect::<Vec<_>>(),
        [
            ("2027-01-01", Some("2027-01-01")),
            ("2027-01-02", Some("2026-12-25")),
            ("2027-01-08", Some("2027-01-08")),
        ]
    );

    // 규칙에 없는 날짜의 일정은 고칠 수 없다.
    let invalid = block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-05".into()),
        Scope::One,
        repeating("주간 회의", "2026-12-05", repeat(Freq::Weekly)),
    ));
    assert!(matches!(invalid, Err(StorageError::NotFound)));

    // 모든 일정의 제목을 고쳐도 따로 바꾼 일정의 제목과 지운 일정은 그대로다. 다시 열어도 남는다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-04".into()),
        Scope::All,
        repeating("팀 회의", "2026-12-04", repeat(Freq::Weekly)),
    ))
    .unwrap();
    storage.shutdown();
    let storage = Storage::open(&path).unwrap();
    assert_eq!(
        titled(&december(&storage)),
        [
            ("2026-12-04", "팀 회의"),
            ("2026-12-12", "주간 회의 (하루 미룸)"),
        ]
    );
    assert_eq!(
        titled(&storage.list_calendar("2027-01-01", "2027-01-02").unwrap()),
        [("2027-01-01", "팀 회의"), ("2027-01-02", "팀 회의")]
    );

    // 일정을 지우면 예외도 함께 지워진다.
    block_on(storage.delete_event(weekly.id.clone(), None, Scope::All)).unwrap();
    storage.shutdown();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let rows: i64 = conn
        .query_row("SELECT COUNT(*) FROM event_exceptions", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(rows, 0);
}

#[test]
fn 이후의_반복_일정을_고치면_일정을_둘로_나눈다() {
    let (_dir, _path, storage) = open();
    let daily = block_on(storage.create_event(repeating(
        "운동",
        "2026-12-01",
        Repeat {
            count: Some(10),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    // 앞쪽의 예외는 남고 뒤쪽의 예외는 나눌 때 지워진다.
    block_on(storage.delete_event(daily.id.clone(), Some("2026-12-02".into()), Scope::One))
        .unwrap();
    block_on(storage.delete_event(daily.id.clone(), Some("2026-12-08".into()), Scope::One))
        .unwrap();

    block_on(storage.update_event(
        daily.id.clone(),
        Some("2026-12-06".into()),
        Scope::Following,
        repeating(
            "저녁 운동",
            "2026-12-06",
            Repeat {
                count: Some(10),
                ..repeat(Freq::Daily)
            },
        ),
    ))
    .unwrap();

    let items = december(&storage);
    assert_eq!(
        titled(&items),
        [
            ("2026-12-01", "운동"),
            ("2026-12-03", "운동"),
            ("2026-12-04", "운동"),
            ("2026-12-05", "운동"),
            // 원래 열 번이던 반복의 남은 다섯 번이다.
            ("2026-12-06", "저녁 운동"),
            ("2026-12-07", "저녁 운동"),
            ("2026-12-08", "저녁 운동"),
            ("2026-12-09", "저녁 운동"),
            ("2026-12-10", "저녁 운동"),
        ]
    );
    let later_id = items[4].event_id.clone().unwrap();
    assert_ne!(later_id, daily.id);
    let earlier = storage.get_event(&daily.id, None).unwrap();
    assert_eq!(
        earlier.repeat.as_ref().unwrap().until.as_deref(),
        Some("2026-12-05")
    );
    assert_eq!(earlier.repeat.as_ref().unwrap().count, None);

    // 이후의 일정을 지우면 그 전날까지만 남는다.
    block_on(storage.delete_event(
        later_id.clone(),
        Some("2026-12-08".into()),
        Scope::Following,
    ))
    .unwrap();
    assert_eq!(
        dates(&december(&storage)),
        [
            "2026-12-01",
            "2026-12-03",
            "2026-12-04",
            "2026-12-05",
            "2026-12-06",
            "2026-12-07",
        ]
    );

    // 첫 일정부터 이후를 지우면 일정 전체를 지운다.
    block_on(storage.delete_event(
        later_id.clone(),
        Some("2026-12-06".into()),
        Scope::Following,
    ))
    .unwrap();
    assert!(matches!(
        storage.get_event(&later_id, None),
        Err(StorageError::NotFound)
    ));
    assert_eq!(december(&storage).len(), 4);
    storage.shutdown();
}

#[test]
fn 모든_반복_일정의_날짜를_옮기면_첫_일정이_같은_만큼_옮겨진다() {
    let (_dir, _path, storage) = open();
    let weekly =
        block_on(storage.create_event(repeating("주간 회의", "2026-12-04", repeat(Freq::Weekly))))
            .unwrap();
    block_on(storage.delete_event(weekly.id.clone(), Some("2026-12-11".into()), Scope::One))
        .unwrap();

    // 12월 18일(금)의 일정을 열어 하루 뒤로 옮기고 모든 일정에 적용한다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-18".into()),
        Scope::All,
        repeating("주간 회의", "2026-12-19", repeat(Freq::Weekly)),
    ))
    .unwrap();
    // 날짜가 바뀌면 원래 날짜로 저장한 예외는 맞지 않으므로 지운다.
    assert_eq!(
        dates(&december(&storage)),
        ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"]
    );
    assert_eq!(
        storage.get_event(&weekly.id, None).unwrap().date,
        "2026-12-05"
    );

    // 반복을 없애면 일정 하나가 된다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-05".into()),
        Scope::All,
        event("한 번만", "2026-12-05"),
    ))
    .unwrap();
    let items = december(&storage);
    assert_eq!(titled(&items), [("2026-12-05", "한 번만")]);
    assert!(!items[0].repeats);
    storage.shutdown();
}

/// 월요일과 수요일에 반복하는 규칙이다. 월요일이 가장 낮은 비트다.
fn monday_wednesday() -> Repeat {
    Repeat {
        weekdays: 0b101,
        ..repeat(Freq::Weekly)
    }
}

#[test]
fn 하루만_옮겨_둔_일정에서_모든_일정을_고쳐도_반복의_날짜와_요일은_그대로다() {
    let (_dir, _path, storage) = open();
    // 2026-12-07이 월요일이다.
    let lesson =
        block_on(storage.create_event(repeating("수업", "2026-12-07", monday_wednesday())))
            .unwrap();
    // 첫 일정(월)을 화요일로, 12월 16일(수)의 일정을 목요일로 하루씩만 옮긴다.
    for (occurrence, moved) in [("2026-12-07", "2026-12-08"), ("2026-12-16", "2026-12-17")] {
        block_on(storage.update_event(
            lesson.id.clone(),
            Some(occurrence.into()),
            Scope::One,
            repeating("수업", moved, monday_wednesday()),
        ))
        .unwrap();
    }

    // 옮겨 둔 일정을 열어 제목만 고치고 모든 일정에 적용한다. 화면은 옮겨 둔 날짜를 보낸다.
    for (occurrence, shown) in [("2026-12-07", "2026-12-08"), ("2026-12-16", "2026-12-17")] {
        block_on(storage.update_event(
            lesson.id.clone(),
            Some(occurrence.into()),
            Scope::All,
            repeating("영어 수업", shown, monday_wednesday()),
        ))
        .unwrap();
    }
    let stored = storage.get_event(&lesson.id, None).unwrap();
    assert_eq!(stored.date, "2026-12-07");
    assert_eq!(stored.repeat, Some(monday_wednesday()));
    // 하루씩 옮겨 둔 것도 그대로 남는다.
    assert_eq!(
        titled(&storage.list_calendar("2026-12-07", "2026-12-20").unwrap()),
        [
            ("2026-12-08", "영어 수업"),
            ("2026-12-09", "영어 수업"),
            ("2026-12-14", "영어 수업"),
            ("2026-12-17", "영어 수업"),
        ]
    );

    // 옮겨 둔 일정에서 날짜를 하루 더 옮겨 모든 일정에 적용하면 모든 일정이 하루씩 옮겨진다.
    // 화면은 요일도 같은 만큼 돌려 화요일과 목요일을 보낸다.
    block_on(storage.update_event(
        lesson.id.clone(),
        Some("2026-12-16".into()),
        Scope::All,
        repeating(
            "영어 수업",
            "2026-12-18",
            Repeat {
                weekdays: 0b1010,
                ..repeat(Freq::Weekly)
            },
        ),
    ))
    .unwrap();
    assert_eq!(
        storage.get_event(&lesson.id, None).unwrap().date,
        "2026-12-08"
    );
    assert_eq!(
        dates(&storage.list_calendar("2026-12-07", "2026-12-20").unwrap()),
        ["2026-12-08", "2026-12-10", "2026-12-15", "2026-12-17"]
    );
    storage.shutdown();
}

#[test]
fn 뒤쪽_일정에서_요일을_빼거나_반복을_없애면_그_날짜를_기준으로_한다() {
    let (_dir, _path, storage) = open();
    let lesson =
        block_on(storage.create_event(repeating("수업", "2026-12-07", monday_wednesday())))
            .unwrap();

    // 수요일의 일정을 열어 월요일을 빼고 모든 일정에 적용한다. 화면은 그 날의 요일만 남으면 요일을 비워 보낸다.
    block_on(storage.update_event(
        lesson.id.clone(),
        Some("2026-12-09".into()),
        Scope::All,
        repeating("수업", "2026-12-09", repeat(Freq::Weekly)),
    ))
    .unwrap();
    let stored = storage.get_event(&lesson.id, None).unwrap();
    // 첫 일정이 수요일로 옮겨지고 매주 수요일에 반복한다.
    assert_eq!(stored.date, "2026-12-09");
    assert_eq!(stored.repeat, Some(repeat(Freq::Weekly)));
    assert_eq!(
        dates(&storage.list_calendar("2026-12-07", "2026-12-20").unwrap()),
        ["2026-12-09", "2026-12-16"]
    );

    // 12월 16일의 일정을 열어 반복을 없애면 그 날의 일정 하나가 남는다.
    block_on(storage.update_event(
        lesson.id.clone(),
        Some("2026-12-16".into()),
        Scope::All,
        event("한 번만", "2026-12-16"),
    ))
    .unwrap();
    let items = december(&storage);
    assert_eq!(titled(&items), [("2026-12-16", "한 번만")]);
    assert!(!items[0].repeats);
    storage.shutdown();
}

#[test]
fn 하루만_옮겨_둔_일정부터_이후를_고치면_새_반복은_원래_요일을_따른다() {
    let (_dir, _path, storage) = open();
    let weekly =
        block_on(storage.create_event(repeating("주간 회의", "2026-12-04", repeat(Freq::Weekly))))
            .unwrap();
    // 12월 11일(금)의 일정만 토요일로 옮긴다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-11".into()),
        Scope::One,
        repeating("주간 회의", "2026-12-12", repeat(Freq::Weekly)),
    ))
    .unwrap();

    // 그 일정을 열어 제목만 고치고 이후의 일정에 적용한다.
    block_on(storage.update_event(
        weekly.id.clone(),
        Some("2026-12-11".into()),
        Scope::Following,
        repeating("새 회의", "2026-12-12", repeat(Freq::Weekly)),
    ))
    .unwrap();
    let items = december(&storage);
    // 옮겨 둔 일정은 그 날에 남고, 그 뒤의 일정은 금요일에 반복한다.
    assert_eq!(
        titled(&items),
        [
            ("2026-12-04", "주간 회의"),
            ("2026-12-12", "새 회의"),
            ("2026-12-18", "새 회의"),
            ("2026-12-25", "새 회의"),
        ]
    );
    assert_eq!(items[1].occurrence.as_deref(), Some("2026-12-11"));
    let later = storage
        .get_event(items[1].event_id.as_deref().unwrap(), None)
        .unwrap();
    assert_eq!(later.date, "2026-12-11");
    storage.shutdown();
}

#[test]
fn 지운_메모와_연결된_일정을_고쳐도_연결은_남는다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    let linked = block_on(storage.create_event(EventInput {
        note_id: Some(note.id.clone()),
        ..event("자료 준비", "2026-12-10")
    }))
    .unwrap();
    block_on(storage.delete_notes(vec![note.id.clone()], vec![])).unwrap();
    // 지운 동안에는 연결이 보이지 않는다. 화면은 연결이 없는 것으로 보낸다.
    assert_eq!(storage.get_event(&linked.id, None).unwrap().note_id, None);
    block_on(storage.update_event(
        linked.id.clone(),
        None,
        Scope::All,
        event("자료 준비 (수정)", "2026-12-10"),
    ))
    .unwrap();

    block_on(storage.restore_notes(vec![note.id.clone()])).unwrap();
    let restored = storage.get_event(&linked.id, None).unwrap();
    assert_eq!(restored.title, "자료 준비 (수정)");
    assert_eq!(restored.note_id.as_deref(), Some(note.id.as_str()));
    storage.shutdown();
}

#[test]
fn 끝이_있는_반복의_일정을_하나씩_모두_지우면_일정도_지워진다() {
    let (_dir, _path, storage) = open();
    let twice = block_on(storage.create_event(repeating(
        "두 번",
        "2026-12-01",
        Repeat {
            count: Some(2),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    let until = block_on(storage.create_event(repeating(
        "종료일까지",
        "2026-12-04",
        Repeat {
            until: Some("2026-12-11".into()),
            ..repeat(Freq::Weekly)
        },
    )))
    .unwrap();
    let endless =
        block_on(storage.create_event(repeating("계속", "2026-12-01", repeat(Freq::Monthly))))
            .unwrap();

    block_on(storage.delete_event(twice.id.clone(), Some("2026-12-01".into()), Scope::One))
        .unwrap();
    // 하나가 남아 있으면 일정은 남는다.
    assert!(storage.get_event(&twice.id, None).is_ok());
    block_on(storage.delete_event(twice.id.clone(), Some("2026-12-02".into()), Scope::One))
        .unwrap();
    assert!(matches!(
        storage.get_event(&twice.id, None),
        Err(StorageError::NotFound)
    ));

    for date in ["2026-12-04", "2026-12-11"] {
        block_on(storage.delete_event(until.id.clone(), Some(date.into()), Scope::One)).unwrap();
    }
    assert!(matches!(
        storage.get_event(&until.id, None),
        Err(StorageError::NotFound)
    ));

    // 끝이 없는 반복은 지운 날만 빠진다.
    block_on(storage.delete_event(endless.id.clone(), Some("2026-12-01".into()), Scope::One))
        .unwrap();
    assert!(storage.get_event(&endless.id, None).is_ok());
    assert!(december(&storage).is_empty());
    storage.shutdown();
}

#[test]
fn 일정과_할_일은_같은_기간에서_함께_조회된다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    save(
        &storage,
        &note.id,
        0,
        "할 일",
        doc(&[paragraph("a", "false", r#""2026-12-10""#, "원고 보내기")]),
    );
    block_on(storage.create_event(EventInput {
        start_time: Some("09:00".into()),
        ..event("아침 회의", "2026-12-10")
    }))
    .unwrap();
    block_on(storage.create_event(event("종일 행사", "2026-12-10"))).unwrap();
    block_on(storage.create_event(event("전날", "2026-12-09"))).unwrap();

    let items = december(&storage);
    assert_eq!(
        items
            .iter()
            .map(|item| (item.kind, item.title.as_str()))
            .collect::<Vec<_>>(),
        [
            (ItemKind::Event, "전날"),
            (ItemKind::Event, "종일 행사"),
            (ItemKind::Task, "원고 보내기"),
            (ItemKind::Event, "아침 회의"),
        ]
    );
    storage.shutdown();
}

#[test]
fn 캘린더_위젯_창의_상태를_저장하고_다시_열어도_남는다() {
    let (_dir, path, storage) = open();
    let state = storage.get_widget_window(CALENDAR_WIDGET).unwrap();
    assert_eq!(state.geometry, None);
    assert!(!state.pinned);
    assert!(!state.is_open);

    let geometry = WindowGeometry {
        x: -1200,
        y: 40,
        width: 420,
        height: 520,
    };
    block_on(storage.set_widget_window_open(CALENDAR_WIDGET, true)).unwrap();
    block_on(storage.set_widget_window_pinned(CALENDAR_WIDGET, true)).unwrap();
    block_on(storage.set_widget_window_geometry(CALENDAR_WIDGET, geometry)).unwrap();
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    let state = storage.get_widget_window(CALENDAR_WIDGET).unwrap();
    assert_eq!(state.geometry, Some(geometry));
    assert!(state.pinned);
    assert!(state.is_open);
    // 항목별로 저장하므로 하나를 바꿔도 나머지는 그대로다.
    block_on(storage.set_widget_window_open(CALENDAR_WIDGET, false)).unwrap();
    let state = storage.get_widget_window(CALENDAR_WIDGET).unwrap();
    assert_eq!(state.geometry, Some(geometry));
    assert!(state.pinned);
    assert!(!state.is_open);
    assert!(storage.get_widget_window("계산기").is_err());
    storage.shutdown();
}

#[test]
fn 월말에서_이후의_일정을_고쳐도_다음_달부터_원래의_날로_돌아간다() {
    let (_dir, _path, storage) = open();
    let list = |from: &str, to: &str| {
        storage
            .list_calendar(from, to)
            .unwrap()
            .into_iter()
            .map(|item| (item.date, item.title))
            .collect::<Vec<_>>()
    };
    let monthly =
        block_on(storage.create_event(repeating("월말 정산", "2027-01-31", repeat(Freq::Monthly))))
            .unwrap();

    // 줄어든 날(2월 28일)에서 나눈다.
    block_on(storage.update_event(
        monthly.id.clone(),
        Some("2027-02-28".into()),
        Scope::Following,
        repeating("새 정산", "2027-02-28", repeat(Freq::Monthly)),
    ))
    .unwrap();
    let expected = |title: &str| {
        vec![
            ("2027-01-31".to_string(), "월말 정산".to_string()),
            ("2027-02-28".to_string(), title.to_string()),
            ("2027-03-31".to_string(), title.to_string()),
            ("2027-04-30".to_string(), title.to_string()),
            ("2027-05-31".to_string(), title.to_string()),
        ]
    };
    assert_eq!(list("2027-01-01", "2027-05-31"), expected("새 정산"));

    // 나눈 반복의 모든 일정을 날짜를 그대로 두고 고쳐도 기준 날은 그대로다.
    let later = storage.list_calendar("2027-03-01", "2027-03-31").unwrap()[0]
        .event_id
        .clone()
        .unwrap();
    block_on(storage.update_event(
        later,
        Some("2027-03-31".into()),
        Scope::All,
        repeating("정산", "2027-03-31", repeat(Freq::Monthly)),
    ))
    .unwrap();
    assert_eq!(list("2027-01-01", "2027-05-31"), expected("정산"));

    // 윤일의 매년 반복도 평년에서 나눈 뒤 윤년에는 29일이다.
    let yearly =
        block_on(storage.create_event(repeating("윤일", "2024-02-29", repeat(Freq::Yearly))))
            .unwrap();
    block_on(storage.update_event(
        yearly.id,
        Some("2027-02-28".into()),
        Scope::Following,
        repeating("새 윤일", "2027-02-28", repeat(Freq::Yearly)),
    ))
    .unwrap();
    // 매월 반복도 윤년의 2월에는 29일이다.
    assert_eq!(
        list("2028-02-01", "2028-02-29"),
        [
            ("2028-02-29".to_string(), "새 윤일".to_string()),
            ("2028-02-29".to_string(), "정산".to_string()),
        ]
    );
    storage.shutdown();
}

#[test]
fn 모든_일정의_끝나는_조건만_바꾸면_하나만_고친_일정이_남는다() {
    let (_dir, _path, storage) = open();
    let daily = block_on(storage.create_event(repeating(
        "운동",
        "2026-12-01",
        Repeat {
            count: Some(10),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    block_on(storage.delete_event(daily.id.clone(), Some("2026-12-03".into()), Scope::One))
        .unwrap();
    block_on(storage.update_event(
        daily.id.clone(),
        Some("2026-12-05".into()),
        Scope::One,
        event("저녁 운동", "2026-12-05"),
    ))
    .unwrap();

    let ends_after = |count: u32| {
        block_on(storage.update_event(
            daily.id.clone(),
            Some("2026-12-01".into()),
            Scope::All,
            repeating(
                "운동",
                "2026-12-01",
                Repeat {
                    count: Some(count),
                    ..repeat(Freq::Daily)
                },
            ),
        ))
        .unwrap();
    };
    ends_after(6);
    assert_eq!(
        titled(&december(&storage)),
        [
            ("2026-12-01", "운동"),
            ("2026-12-02", "운동"),
            ("2026-12-04", "운동"),
            ("2026-12-05", "저녁 운동"),
            ("2026-12-06", "운동"),
        ]
    );

    // 끝을 앞당기면 새 끝보다 뒤의 예외는 지운다. 다시 늘려도 지운 예외는 돌아오지 않는다.
    ends_after(4);
    ends_after(6);
    assert_eq!(
        titled(&december(&storage)),
        [
            ("2026-12-01", "운동"),
            ("2026-12-02", "운동"),
            ("2026-12-04", "운동"),
            ("2026-12-05", "운동"),
            ("2026-12-06", "운동"),
        ]
    );
    storage.shutdown();
}

#[test]
fn 앞쪽을_모두_지운_반복_일정을_나누면_보이지_않는_일정을_남기지_않는다() {
    let (_dir, _path, storage) = open();
    let daily = block_on(storage.create_event(repeating(
        "운동",
        "2026-12-01",
        Repeat {
            count: Some(5),
            ..repeat(Freq::Daily)
        },
    )))
    .unwrap();
    for date in ["2026-12-01", "2026-12-02"] {
        block_on(storage.delete_event(daily.id.clone(), Some(date.into()), Scope::One)).unwrap();
    }

    block_on(storage.delete_event(
        daily.id.clone(),
        Some("2026-12-03".into()),
        Scope::Following,
    ))
    .unwrap();
    assert!(matches!(
        storage.get_event(&daily.id, None),
        Err(StorageError::NotFound)
    ));
    assert!(december(&storage).is_empty());
    storage.shutdown();
}

/// 반복 일정을 만들고 한 날의 날짜를 옮겨 모든 일정에 적용한 뒤, 기간 안의 날짜를 돌려준다.
fn moved_all(
    start: &str,
    before: Repeat,
    (occurrence, date): (&str, &str),
    after: Repeat,
    (from, to): (&str, &str),
) -> Vec<String> {
    let (_dir, _path, storage) = open();
    let made = block_on(storage.create_event(repeating("일정", start, before))).unwrap();
    block_on(storage.update_event(
        made.id.clone(),
        Some(occurrence.into()),
        Scope::All,
        repeating("일정", date, after),
    ))
    .unwrap();
    let found: Vec<String> = storage
        .list_calendar(from, to)
        .unwrap()
        .into_iter()
        .map(|item| item.date)
        .collect();
    // 화면에서 고른 날에는 반드시 일정이 있다.
    assert!(
        storage.get_event(&made.id, Some(date)).is_ok(),
        "{occurrence} -> {date}: {found:?}"
    );
    storage.shutdown();
    found
}

#[test]
fn 격주_반복의_요일을_빼거나_날짜를_옮겨도_고른_주에_반복한다() {
    let biweekly = |weekdays: u8| Repeat {
        interval: 2,
        weekdays,
        ..repeat(Freq::Weekly)
    };
    // 2026-12-18(금)에 시작하는 2주 간격 월·금 반복이다. 다음 일정은 12-28(월)이다.
    let update = |moved, after| {
        moved_all(
            "2026-12-18",
            biweekly(0b1_0001),
            moved,
            after,
            ("2026-12-14", "2027-01-17"),
        )
    };
    // 12-28을 열어 금요일을 뺀다.
    assert_eq!(
        update(("2026-12-28", "2026-12-28"), biweekly(0)),
        ["2026-12-28", "2027-01-11"]
    );
    // 사흘 옮기면 화면은 요일도 사흘씩 돌려 월·목을 보낸다.
    assert_eq!(
        update(("2026-12-28", "2026-12-31"), biweekly(0b1001)),
        ["2026-12-28", "2026-12-31", "2027-01-11", "2027-01-14"]
    );
    // 주가 바뀌지 않으면 첫 일정도 같은 만큼 옮겨진다.
    assert_eq!(
        update(("2026-12-28", "2026-12-29"), biweekly(0b10_0010)),
        [
            "2026-12-19",
            "2026-12-29",
            "2027-01-02",
            "2027-01-12",
            "2027-01-16"
        ]
    );
    assert_eq!(
        update(("2026-12-28", "2026-12-28"), biweekly(0b1_0001)),
        [
            "2026-12-18",
            "2026-12-28",
            "2027-01-01",
            "2027-01-11",
            "2027-01-15"
        ]
    );
    // 간격 1은 주를 건너뛰지 않으므로 옮긴 첫 날짜부터 그대로 이어진다.
    assert_eq!(
        moved_all(
            "2026-12-18",
            Repeat {
                weekdays: 0b1_0001,
                ..repeat(Freq::Weekly)
            },
            ("2026-12-28", "2026-12-31"),
            Repeat {
                weekdays: 0b1001,
                ..repeat(Freq::Weekly)
            },
            ("2026-12-14", "2027-01-03"),
        ),
        ["2026-12-21", "2026-12-24", "2026-12-28", "2026-12-31"]
    );
    // 매주를 격주로 바꿔도 연 날이 쉬는 주가 되지 않는다.
    assert_eq!(
        moved_all(
            "2026-12-04",
            repeat(Freq::Weekly),
            ("2026-12-11", "2026-12-11"),
            biweekly(0),
            ("2026-12-01", "2026-12-31"),
        ),
        ["2026-12-11", "2026-12-25"]
    );
    // 매일 반복의 간격을 바꿔도 같다.
    let every_third = Repeat {
        interval: 3,
        ..repeat(Freq::Daily)
    };
    assert_eq!(
        moved_all(
            "2026-12-01",
            repeat(Freq::Daily),
            ("2026-12-05", "2026-12-06"),
            every_third,
            ("2026-12-01", "2026-12-10"),
        ),
        ["2026-12-03", "2026-12-06", "2026-12-09"]
    );
}

#[test]
fn 매월과_매년_반복의_날짜를_옮기면_고른_날에_반복한다() {
    let monthly = |start: &str, moved: (&str, &str), range: (&str, &str)| {
        moved_all(
            start,
            repeat(Freq::Monthly),
            moved,
            repeat(Freq::Monthly),
            range,
        )
    };
    // 다음 달로 옮긴다.
    assert_eq!(
        monthly(
            "2027-01-25",
            ("2027-02-25", "2027-03-02"),
            ("2027-01-01", "2027-04-30")
        ),
        ["2027-02-02", "2027-03-02", "2027-04-02"]
    );
    // 앞 달로 옮긴다.
    assert_eq!(
        monthly(
            "2026-11-05",
            ("2026-12-05", "2026-11-25"),
            ("2026-10-01", "2026-12-31")
        ),
        ["2026-10-25", "2026-11-25", "2026-12-25"]
    );
    // 짧은 달로 줄어든 날을 옮긴다.
    assert_eq!(
        monthly(
            "2027-01-31",
            ("2027-04-30", "2027-04-25"),
            ("2027-01-01", "2027-04-30")
        ),
        ["2027-01-25", "2027-02-25", "2027-03-25", "2027-04-25"]
    );
    // 같은 달 안에서 옮긴 결과는 옮긴 날 수와 같다.
    assert_eq!(
        monthly(
            "2026-10-05",
            ("2026-12-05", "2026-12-20"),
            ("2026-10-01", "2026-12-31")
        ),
        ["2026-10-20", "2026-11-20", "2026-12-20"]
    );
    // 첫 달에 없는 날로 옮기면 그 달은 마지막 날이고 다음 달부터 고른 날이다.
    assert_eq!(
        monthly(
            "2027-02-10",
            ("2027-03-10", "2027-03-31"),
            ("2027-02-01", "2027-05-31")
        ),
        ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]
    );
    // 날짜를 그대로 두고 간격만 바꿔도 줄어든 날이 아니라 원래의 날을 따른다.
    assert_eq!(
        moved_all(
            "2027-01-31",
            repeat(Freq::Monthly),
            ("2027-02-28", "2027-02-28"),
            Repeat {
                interval: 2,
                ..repeat(Freq::Monthly)
            },
            ("2027-01-01", "2027-06-30"),
        ),
        ["2027-02-28", "2027-04-30", "2027-06-30"]
    );
    // 매년 반복을 윤일로 옮기면 평년에는 2월 28일이다.
    for (year, expected) in [
        (2026, "2026-02-28"),
        (2027, "2027-02-28"),
        (2028, "2028-02-29"),
    ] {
        assert_eq!(
            moved_all(
                "2026-03-01",
                repeat(Freq::Yearly),
                ("2028-03-01", "2028-02-29"),
                repeat(Freq::Yearly),
                (&format!("{year}-01-01"), &format!("{year}-12-31")),
            ),
            [expected]
        );
    }
    // 매주를 매월로 바꾸면 연 날의 일에 반복한다.
    assert_eq!(
        moved_all(
            "2026-12-04",
            repeat(Freq::Weekly),
            ("2027-01-01", "2027-01-01"),
            repeat(Freq::Monthly),
            ("2026-12-01", "2027-02-28"),
        ),
        ["2027-01-01", "2027-02-01"]
    );
}

#[test]
fn 기준_일만_바뀌어도_다른_날의_예외를_남기지_않는다() {
    let (_dir, _path, storage) = open();
    let first =
        block_on(storage.create_event(repeating("정산", "2027-01-31", repeat(Freq::Monthly))))
            .unwrap();
    // 2월 28일부터 나누어 기준 일이 31일인 반복을 만든다.
    block_on(storage.update_event(
        first.id,
        Some("2027-02-28".into()),
        Scope::Following,
        repeating("정산", "2027-02-28", repeat(Freq::Monthly)),
    ))
    .unwrap();
    let id = storage.list_calendar("2027-02-01", "2027-02-28").unwrap()[0]
        .event_id
        .clone()
        .unwrap();
    block_on(storage.delete_event(id.clone(), Some("2027-04-30".into()), Scope::One)).unwrap();

    // 3월 31일을 28일로 옮기면 첫 일정은 그대로 2월 28일이지만 기준 일이 사라진다.
    block_on(storage.update_event(
        id,
        Some("2027-03-31".into()),
        Scope::All,
        repeating("정산", "2027-03-28", repeat(Freq::Monthly)),
    ))
    .unwrap();
    assert_eq!(
        dates(&storage.list_calendar("2027-02-01", "2027-05-31").unwrap()),
        ["2027-02-28", "2027-03-28", "2027-04-28", "2027-05-28"]
    );
    storage.shutdown();
}

#[test]
fn 첫_일정부터_이후를_고치면_하나만_고친_값이_남지_않는다() {
    let (_dir, _path, storage) = open();
    let at = |time: &str, date: &str| EventInput {
        start_time: Some(time.into()),
        end_time: None,
        ..repeating("회의", date, repeat(Freq::Weekly))
    };
    let id = block_on(storage.create_event(at("10:00", "2026-12-04")))
        .unwrap()
        .id;
    // 첫 일정은 시각과 날짜를 따로 고치고, 뒤의 하루는 지워 둔다.
    let update = |occurrence: &str, scope, input| {
        block_on(storage.update_event(id.clone(), Some(occurrence.into()), scope, input)).unwrap();
    };
    update("2026-12-04", Scope::One, at("15:00", "2026-12-05"));
    block_on(storage.delete_event(id.clone(), Some("2026-12-18".into()), Scope::One)).unwrap();

    update("2026-12-04", Scope::Following, at("16:00", "2026-12-05"));
    let shown = |storage: &Storage| -> Vec<(String, Option<String>)> {
        december(storage)
            .iter()
            .map(|item| (item.date.clone(), item.start_time.clone()))
            .collect()
    };
    let at16 = |date: &str| (date.to_owned(), Some("16:00".to_owned()));
    assert_eq!(
        shown(&storage),
        [
            at16("2026-12-05"),
            at16("2026-12-11"),
            at16("2026-12-18"),
            at16("2026-12-25")
        ]
    );

    // 하루 더 옮기면 첫 일정은 화면에서 고른 날에 보인다.
    update("2026-12-04", Scope::Following, at("16:00", "2026-12-06"));
    assert_eq!(shown(&storage)[0], at16("2026-12-06"));
    storage.shutdown();
}

/// 매주 금요일의 회의를 만들고 12월 18일만 제목, 설명, 시각, 날짜(토요일)를 고쳐 둔다.
fn meeting_with_special_day(storage: &Storage) -> String {
    let made = block_on(storage.create_event(EventInput {
        description: "공통 안건".into(),
        start_time: Some("10:00".into()),
        ..repeating("회의", "2026-12-04", repeat(Freq::Weekly))
    }))
    .unwrap();
    block_on(storage.update_event(
        made.id.clone(),
        Some("2026-12-18".into()),
        Scope::One,
        special_day("2026-12-19"),
    ))
    .unwrap();
    made.id
}

/// 12월 18일의 일정을 열었을 때 화면이 보내는 값이다.
fn special_day(date: &str) -> EventInput {
    EventInput {
        description: "송년 안건".into(),
        start_time: Some("15:00".into()),
        end_time: Some("16:00".into()),
        ..repeating("송년회", date, repeat(Freq::Weekly))
    }
}

#[test]
fn 하나만_고친_날에서_모든_일정을_고치면_바꾼_값만_적용한다() {
    let (_dir, _path, storage) = open();
    let id = meeting_with_special_day(&storage);
    let save = |input: EventInput| {
        block_on(storage.update_event(id.clone(), Some("2026-12-18".into()), Scope::All, input))
            .unwrap();
    };
    let get = |occurrence: &str| storage.get_event(&id, Some(occurrence)).unwrap();

    // 색만 바꾼다. 그 날만의 값은 전체로 퍼지지 않고 그 날에 남는다.
    save(EventInput {
        color: "sky".into(),
        ..special_day("2026-12-19")
    });
    let other = get("2026-12-11");
    assert_eq!(other.title, "회의");
    assert_eq!(other.description, "공통 안건");
    assert_eq!(other.start_time.as_deref(), Some("10:00"));
    assert_eq!(other.end_time, None);
    assert_eq!(other.color, "sky");
    let opened = get("2026-12-18");
    assert_eq!(opened.date, "2026-12-19");
    assert_eq!(opened.title, "송년회");
    assert_eq!(opened.description, "송년 안건");
    assert_eq!(opened.start_time.as_deref(), Some("15:00"));
    assert_eq!(opened.color, "sky");

    // 제목과 끝 시각을 바꾼다. 연 날에도 새 값이 보이고, 시작과 끝 시각은 함께 적용된다.
    save(EventInput {
        title: "팀 회의".into(),
        end_time: Some("17:00".into()),
        color: "sky".into(),
        ..special_day("2026-12-19")
    });
    for occurrence in ["2026-12-11", "2026-12-18"] {
        let event = get(occurrence);
        assert_eq!(event.title, "팀 회의");
        assert_eq!(event.start_time.as_deref(), Some("15:00"));
        assert_eq!(event.end_time.as_deref(), Some("17:00"));
    }
    assert_eq!(get("2026-12-11").description, "공통 안건");
    assert_eq!(get("2026-12-18").description, "송년 안건");
    storage.shutdown();
}

#[test]
fn 종일로_바꾼_날에서_시각을_정하면_모든_일정에_적용한다() {
    let (_dir, _path, storage) = open();
    let timed = |time: Option<&str>| EventInput {
        start_time: time.map(Into::into),
        ..repeating("회의", "2026-12-11", repeat(Freq::Weekly))
    };
    let made = block_on(storage.create_event(EventInput {
        date: "2026-12-04".into(),
        ..timed(Some("10:00"))
    }))
    .unwrap();
    let save = |scope: Scope, input: EventInput| {
        block_on(storage.update_event(made.id.clone(), Some("2026-12-11".into()), scope, input))
            .unwrap();
    };
    let times = || -> Vec<Option<String>> {
        ["2026-12-04", "2026-12-11"]
            .map(|day| storage.get_event(&made.id, Some(day)).unwrap().start_time)
            .into()
    };
    save(Scope::One, timed(None));
    // 종일인 채로 다른 값을 고치면 다른 날의 시각은 그대로다.
    save(
        Scope::All,
        EventInput {
            title: "팀 회의".into(),
            ..timed(None)
        },
    );
    assert_eq!(times(), [Some("10:00".into()), None]);
    save(
        Scope::All,
        EventInput {
            title: "팀 회의".into(),
            ..timed(Some("09:00"))
        },
    );
    assert_eq!(times(), [Some("09:00".into()), Some("09:00".into())]);
    storage.shutdown();
}

#[test]
fn 하나만_고친_날의_날짜나_반복을_바꿔도_그_날의_값은_남는다() {
    // 하루 더 옮긴다. 그 날은 반복의 새 날짜에 놓이고 그 날만의 제목과 설명은 남는다.
    let (_dir, _path, storage) = open();
    let id = meeting_with_special_day(&storage);
    block_on(storage.update_event(
        id.clone(),
        Some("2026-12-18".into()),
        Scope::All,
        special_day("2026-12-20"),
    ))
    .unwrap();
    assert_eq!(
        titled(&december(&storage)),
        [
            ("2026-12-05", "회의"),
            ("2026-12-12", "회의"),
            ("2026-12-19", "송년회"),
            ("2026-12-26", "회의"),
        ]
    );
    let opened = storage.get_event(&id, Some("2026-12-19")).unwrap();
    assert_eq!(opened.description, "송년 안건");
    assert_eq!(
        storage.get_event(&id, None).unwrap().description,
        "공통 안건"
    );
    storage.shutdown();

    // 반복의 간격만 바꾼다. 옮겨 둔 날짜는 바꾸지 않은 값이므로 그대로다.
    let (_dir, _path, storage) = open();
    let id = meeting_with_special_day(&storage);
    block_on(storage.update_event(
        id.clone(),
        Some("2026-12-18".into()),
        Scope::All,
        EventInput {
            repeat: Some(Repeat {
                interval: 2,
                ..repeat(Freq::Weekly)
            }),
            ..special_day("2026-12-19")
        },
    ))
    .unwrap();
    assert_eq!(
        titled(&december(&storage)),
        [("2026-12-04", "회의"), ("2026-12-19", "송년회")]
    );

    // 반복을 없애면 화면에 보인 값의 일정 하나가 남는다.
    block_on(storage.update_event(
        id.clone(),
        Some("2026-12-18".into()),
        Scope::All,
        EventInput {
            repeat: None,
            ..special_day("2026-12-19")
        },
    ))
    .unwrap();
    assert_eq!(titled(&december(&storage)), [("2026-12-19", "송년회")]);
    assert_eq!(
        storage.get_event(&id, None).unwrap().description,
        "송년 안건"
    );
    storage.shutdown();
}
