//! 실제 SQLite 파일을 사용하는 세네카 계산기 저장소 통합 테스트다.

use std::path::PathBuf;

use pangnote_lib::storage::{
    CALENDAR_WIDGET, CustomPaperInput, HistoryInput, KEEP_HISTORY, KEEP_RECENTS, PaperRef,
    PrinterPresetInput, SENECA_WIDGET, Storage, StorageError, WindowGeometry,
};
use tauri::async_runtime::block_on;
use tempfile::TempDir;

fn open() -> (TempDir, PathBuf, Storage) {
    let dir = tempfile::tempdir().expect("임시 디렉터리 생성 실패");
    let path = dir.path().join("pangnote.db");
    let storage = Storage::open(&path).unwrap();
    (dir, path, storage)
}

fn paper(name: &str, gsm: f64, thickness_um: f64) -> CustomPaperInput {
    CustomPaperInput {
        name: name.into(),
        maker: String::new(),
        gsm,
        thickness_um,
    }
}

fn preset(name: &str, allowance_mm: f64, bleed_mm: f64) -> PrinterPresetInput {
    PrinterPresetInput {
        name: name.into(),
        allowance_mm,
        bleed_mm,
    }
}

fn target(paper: &str, gsm: f64) -> PaperRef {
    PaperRef {
        paper: paper.into(),
        gsm,
    }
}

fn history(title: &str, spine_mm: f64) -> HistoryInput {
    HistoryInput {
        title: title.into(),
        spine_mm,
        snapshot: format!(r#"{{"version":1,"spineMm":{spine_mm}}}"#),
    }
}

fn is_other(result: Result<impl std::fmt::Debug, StorageError>) -> bool {
    matches!(result, Err(StorageError::Other(_)))
}

#[test]
fn 처음에는_자료가_비어_있다() {
    let (_dir, _path, storage) = open();
    let data = storage.load_seneca().unwrap();
    assert!(data.papers.is_empty());
    assert!(data.presets.is_empty());
    assert!(data.favorites.is_empty());
    assert!(data.recents.is_empty());
    assert!(data.history.is_empty());
    storage.shutdown();
}

#[test]
fn 세네카_계산기_창의_상태는_캘린더_위젯과_따로_저장된다() {
    let (_dir, path, storage) = open();
    let state = storage.get_widget_window(SENECA_WIDGET).unwrap();
    assert_eq!(state.kind, "seneca");
    assert_eq!(state.geometry, None);
    assert!(!state.pinned);
    assert!(!state.is_open);

    let seneca = WindowGeometry {
        x: 300,
        y: 80,
        width: 440,
        height: 760,
    };
    let calendar = WindowGeometry {
        x: -900,
        y: 20,
        width: 540,
        height: 300,
    };
    block_on(storage.set_widget_window_open(SENECA_WIDGET, true)).unwrap();
    block_on(storage.set_widget_window_pinned(SENECA_WIDGET, true)).unwrap();
    block_on(storage.set_widget_window_geometry(SENECA_WIDGET, seneca)).unwrap();
    block_on(storage.set_widget_window_geometry(CALENDAR_WIDGET, calendar)).unwrap();
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    let state = storage.get_widget_window(SENECA_WIDGET).unwrap();
    assert_eq!(state.geometry, Some(seneca));
    assert!(state.pinned);
    assert!(state.is_open);
    let other = storage.get_widget_window(CALENDAR_WIDGET).unwrap();
    assert_eq!(other.geometry, Some(calendar));
    assert!(!other.pinned);
    assert!(!other.is_open);
    storage.shutdown();
}

#[test]
fn 사용자_용지를_만들고_고치고_지우며_다시_열어도_남는다() {
    let (_dir, path, storage) = open();
    let first =
        block_on(storage.save_seneca_paper(None, paper("  내 모조지  ", 80.0, 96.5))).unwrap();
    assert_eq!(first.name, "내 모조지");
    assert_eq!(first.maker, "");
    assert_eq!((first.gsm, first.thickness_um), (80.0, 96.5));
    let second = block_on(storage.save_seneca_paper(
        None,
        CustomPaperInput {
            maker: " 어느 제지 ".into(),
            ..paper("가 용지", 120.0, 150.0)
        },
    ))
    .unwrap();
    assert_eq!(second.maker, "어느 제지");
    assert_ne!(first.id, second.id);

    let edited =
        block_on(storage.save_seneca_paper(Some(first.id.clone()), paper("내 모조지", 80.0, 98.0)))
            .unwrap();
    assert_eq!(edited.id, first.id);
    assert_eq!(edited.thickness_um, 98.0);
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    // 이름순으로 나온다.
    let names: Vec<_> = storage
        .load_seneca()
        .unwrap()
        .papers
        .into_iter()
        .map(|p| (p.name, p.thickness_um))
        .collect();
    assert_eq!(
        names,
        vec![
            ("가 용지".to_string(), 150.0),
            ("내 모조지".to_string(), 98.0)
        ]
    );

    block_on(storage.delete_seneca_paper(second.id.clone())).unwrap();
    assert_eq!(storage.load_seneca().unwrap().papers.len(), 1);
    assert!(matches!(
        block_on(storage.delete_seneca_paper(second.id)),
        Err(StorageError::NotFound)
    ));
    assert!(matches!(
        block_on(storage.save_seneca_paper(Some("없는-용지".into()), paper("x", 80.0, 90.0))),
        Err(StorageError::NotFound)
    ));
    storage.shutdown();
}

#[test]
fn 올바르지_않은_사용자_용지는_저장하지_않는다() {
    let (_dir, _path, storage) = open();
    let save = |input: CustomPaperInput| block_on(storage.save_seneca_paper(None, input));
    assert!(is_other(save(paper("   ", 80.0, 90.0))));
    assert!(is_other(save(paper(&"가".repeat(61), 80.0, 90.0))));
    assert!(is_other(save(paper("줄\n바꿈", 80.0, 90.0))));
    for bad in [0.0, -80.0, f64::NAN, f64::INFINITY, 2001.0] {
        assert!(is_other(save(paper("용지", bad, 90.0))), "평량 {bad}");
    }
    for bad in [0.0, -1.0, f64::NAN, f64::INFINITY, 5001.0] {
        assert!(is_other(save(paper("용지", 80.0, bad))), "두께 {bad}");
    }
    assert!(storage.load_seneca().unwrap().papers.is_empty());
    storage.shutdown();
}

#[test]
fn 사용자_용지의_평량을_고치면_즐겨찾기와_최근_기록이_새_평량을_가리킨다() {
    let (_dir, _path, storage) = open();
    let mine = block_on(storage.save_seneca_paper(None, paper("내 용지", 100.0, 120.0))).unwrap();
    let key = format!("custom:{}", mine.id);
    let catalog = target("newplus-white", 100.0);
    block_on(storage.set_seneca_favorite(target(&key, 100.0), true)).unwrap();
    block_on(storage.set_seneca_favorite(catalog.clone(), true)).unwrap();
    block_on(storage.touch_seneca_recent(catalog.clone())).unwrap();
    block_on(storage.touch_seneca_recent(target(&key, 100.0))).unwrap();

    block_on(storage.save_seneca_paper(Some(mine.id.clone()), paper("내 용지", 120.0, 140.0)))
        .unwrap();
    let data = storage.load_seneca().unwrap();
    // 같은 용지의 기록이 새 평량으로 하나만 남고, 다른 용지의 기록은 그대로다.
    assert_eq!(data.favorites.len(), 2);
    assert!(data.favorites.contains(&target(&key, 120.0)));
    assert!(data.favorites.contains(&catalog));
    assert_eq!(data.recents, vec![target(&key, 120.0), catalog]);

    // 새 평량으로 즐겨찾기를 풀 수 있다.
    block_on(storage.set_seneca_favorite(target(&key, 120.0), false)).unwrap();
    let favorites = storage.load_seneca().unwrap().favorites;
    assert_eq!(favorites.len(), 1);
    storage.shutdown();
}

#[test]
fn 사용자_용지를_지우면_그_용지의_즐겨찾기와_최근_기록도_지워진다() {
    let (_dir, _path, storage) = open();
    let mine = block_on(storage.save_seneca_paper(None, paper("내 용지", 100.0, 120.0))).unwrap();
    let custom = target(&format!("custom:{}", mine.id), 100.0);
    let catalog = target("newplus-white", 100.0);
    block_on(storage.set_seneca_favorite(custom.clone(), true)).unwrap();
    block_on(storage.set_seneca_favorite(catalog.clone(), true)).unwrap();
    block_on(storage.touch_seneca_recent(custom.clone())).unwrap();
    block_on(storage.touch_seneca_recent(catalog.clone())).unwrap();

    block_on(storage.delete_seneca_paper(mine.id)).unwrap();
    let data = storage.load_seneca().unwrap();
    assert_eq!(data.favorites, vec![catalog.clone()]);
    assert_eq!(data.recents, vec![catalog]);
    storage.shutdown();
}

#[test]
fn 인쇄소별_프리셋을_만들고_고치고_지운다() {
    let (_dir, path, storage) = open();
    let first =
        block_on(storage.save_seneca_preset(None, preset(" 가 인쇄소 ", 0.5, 3.0))).unwrap();
    assert_eq!(first.name, "가 인쇄소");
    assert_eq!((first.allowance_mm, first.bleed_mm), (0.5, 3.0));
    let second = block_on(storage.save_seneca_preset(None, preset("나 인쇄소", 0.0, 0.0))).unwrap();
    let edited =
        block_on(storage.save_seneca_preset(Some(first.id.clone()), preset("가 인쇄소", 1.0, 5.0)))
            .unwrap();
    assert_eq!((edited.allowance_mm, edited.bleed_mm), (1.0, 5.0));
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    // 만든 순서로 나온다.
    let presets = storage.load_seneca().unwrap().presets;
    assert_eq!(presets, vec![edited, second.clone()]);
    block_on(storage.delete_seneca_preset(second.id.clone())).unwrap();
    assert_eq!(storage.load_seneca().unwrap().presets.len(), 1);
    assert!(matches!(
        block_on(storage.delete_seneca_preset(second.id)),
        Err(StorageError::NotFound)
    ));

    let save = |input: PrinterPresetInput| block_on(storage.save_seneca_preset(None, input));
    assert!(is_other(save(preset("", 0.5, 3.0))));
    assert!(is_other(save(preset("x", -0.5, 3.0))));
    assert!(is_other(save(preset("x", f64::NAN, 3.0))));
    assert!(is_other(save(preset("x", 0.5, -1.0))));
    assert!(is_other(save(preset("x", 100.5, 3.0))));
    assert_eq!(storage.load_seneca().unwrap().presets.len(), 1);
    storage.shutdown();
}

#[test]
fn 즐겨찾기는_용지와_평량의_쌍마다_넣고_뺀다() {
    let (_dir, path, storage) = open();
    let a = target("newplus-white", 100.0);
    let b = target("newplus-white", 80.0);
    let c = target("kraft", 0.0);
    block_on(storage.set_seneca_favorite(a.clone(), true)).unwrap();
    block_on(storage.set_seneca_favorite(b.clone(), true)).unwrap();
    block_on(storage.set_seneca_favorite(c.clone(), true)).unwrap();
    // 이미 넣은 것을 다시 넣어도 하나다.
    block_on(storage.set_seneca_favorite(a.clone(), true)).unwrap();
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    assert_eq!(storage.load_seneca().unwrap().favorites.len(), 3);
    block_on(storage.set_seneca_favorite(b.clone(), false)).unwrap();
    // 없는 것을 빼도 오류가 아니다.
    block_on(storage.set_seneca_favorite(b, false)).unwrap();
    let favorites = storage.load_seneca().unwrap().favorites;
    assert_eq!(favorites.len(), 2);
    assert!(favorites.contains(&a) && favorites.contains(&c));

    assert!(is_other(block_on(
        storage.set_seneca_favorite(target("", 100.0), true)
    )));
    assert!(is_other(block_on(
        storage.set_seneca_favorite(target("용지", 100.0), true)
    )));
    assert!(is_other(block_on(
        storage.set_seneca_favorite(target("a", -1.0), true)
    )));
    assert!(is_other(block_on(
        storage.set_seneca_favorite(target("a", f64::NAN), true)
    )));
    storage.shutdown();
}

#[test]
fn 최근에_쓴_용지는_최근_것부터_나오고_정해진_수만_남는다() {
    let (_dir, _path, storage) = open();
    for index in 0..(KEEP_RECENTS + 3) {
        block_on(storage.touch_seneca_recent(target(&format!("paper-{index:02}"), 100.0))).unwrap();
        // 시각이 밀리초 단위이므로 순서가 갈리도록 잠깐 기다린다.
        std::thread::sleep(std::time::Duration::from_millis(3));
    }
    let recents = storage.load_seneca().unwrap().recents;
    assert_eq!(recents.len(), KEEP_RECENTS);
    assert_eq!(recents[0].paper, format!("paper-{:02}", KEEP_RECENTS + 2));
    assert_eq!(recents[KEEP_RECENTS - 1].paper, "paper-03");

    // 다시 쓰면 맨 앞으로 오고 수는 그대로다.
    block_on(storage.touch_seneca_recent(target("paper-05", 100.0))).unwrap();
    let recents = storage.load_seneca().unwrap().recents;
    assert_eq!(recents.len(), KEEP_RECENTS);
    assert_eq!(recents[0].paper, "paper-05");
    storage.shutdown();
}

#[test]
fn 계산_기록을_저장하고_이름을_바꾸고_즐겨찾고_지운다() {
    let (_dir, path, storage) = open();
    let first = block_on(storage.add_seneca_history(history("  첫 계산  ", 12.5))).unwrap();
    assert_eq!(first.title, "첫 계산");
    assert_eq!(first.spine_mm, 12.5);
    assert_eq!(first.snapshot, r#"{"version":1,"spineMm":12.5}"#);
    assert!(!first.favorite);
    std::thread::sleep(std::time::Duration::from_millis(3));
    let second = block_on(storage.add_seneca_history(history("둘째 계산", 9.0))).unwrap();

    block_on(storage.rename_seneca_history(first.id.clone(), " 표지 확정 ".into())).unwrap();
    block_on(storage.set_seneca_history_favorite(first.id.clone(), true)).unwrap();
    storage.shutdown();

    let storage = Storage::open(&path).unwrap();
    let entries = storage.load_seneca().unwrap().history;
    // 최근 것부터 나온다.
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].id, second.id);
    assert_eq!(entries[1].title, "표지 확정");
    assert!(entries[1].favorite);
    // 저장한 내용은 바뀌지 않는다.
    assert_eq!(entries[1].snapshot, first.snapshot);
    assert_eq!(entries[1].created_at, first.created_at);

    block_on(storage.delete_seneca_history(second.id.clone())).unwrap();
    assert_eq!(storage.load_seneca().unwrap().history.len(), 1);
    assert!(matches!(
        block_on(storage.delete_seneca_history(second.id.clone())),
        Err(StorageError::NotFound)
    ));
    assert!(matches!(
        block_on(storage.rename_seneca_history(second.id.clone(), "x".into())),
        Err(StorageError::NotFound)
    ));
    assert!(matches!(
        block_on(storage.set_seneca_history_favorite(second.id, true)),
        Err(StorageError::NotFound)
    ));
    assert!(is_other(block_on(
        storage.rename_seneca_history(first.id, "  ".into())
    )));
    storage.shutdown();
}

#[test]
fn 올바르지_않은_계산_기록은_저장하지_않는다() {
    let (_dir, _path, storage) = open();
    let add = |input: HistoryInput| block_on(storage.add_seneca_history(input));
    assert!(is_other(add(history("", 1.0))));
    assert!(is_other(add(history("x", -1.0))));
    assert!(is_other(add(history("x", f64::NAN))));
    assert!(is_other(add(history("x", f64::INFINITY))));
    let with = |snapshot: String| HistoryInput {
        snapshot,
        ..history("x", 1.0)
    };
    assert!(is_other(add(with("{깨진 값".into()))));
    assert!(is_other(add(with("[1,2,3]".into()))));
    assert!(is_other(add(with("null".into()))));
    assert!(is_other(add(with(format!(
        r#"{{"a":"{}"}}"#,
        "가".repeat(6000)
    )))));
    assert!(storage.load_seneca().unwrap().history.is_empty());
    storage.shutdown();
}

#[test]
fn 계산_기록이_한도를_넘으면_즐겨찾지_않은_오래된_기록부터_지운다() {
    let (_dir, _path, storage) = open();
    let oldest = block_on(storage.add_seneca_history(history("가장 오래된 기록", 1.0))).unwrap();
    block_on(storage.set_seneca_history_favorite(oldest.id.clone(), true)).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    let next = block_on(storage.add_seneca_history(history("그다음 기록", 2.0))).unwrap();
    for index in 0..KEEP_HISTORY {
        block_on(storage.add_seneca_history(history(&format!("기록 {index}"), 3.0))).unwrap();
    }
    let entries = storage.load_seneca().unwrap().history;
    assert_eq!(entries.len(), KEEP_HISTORY);
    // 즐겨찾은 기록은 가장 오래되었어도 남고, 즐겨찾지 않은 가장 오래된 기록이 지워진다.
    assert!(entries.iter().any(|entry| entry.id == oldest.id));
    assert!(!entries.iter().any(|entry| entry.id == next.id));
    assert_eq!(entries[0].title, format!("기록 {}", KEEP_HISTORY - 1));
    storage.shutdown();
}

#[test]
fn 세네카_자료를_바꿔도_메모는_바뀌지_않는다() {
    let (_dir, _path, storage) = open();
    let note = block_on(storage.create_note(None)).unwrap();
    let before = storage.get_note(&note.id).unwrap();

    let mine = block_on(storage.save_seneca_paper(None, paper("내 용지", 100.0, 120.0))).unwrap();
    block_on(storage.save_seneca_preset(None, preset("인쇄소", 0.5, 3.0))).unwrap();
    block_on(storage.set_seneca_favorite(target("art", 100.0), true)).unwrap();
    block_on(storage.touch_seneca_recent(target("art", 100.0))).unwrap();
    block_on(storage.add_seneca_history(history("기록", 5.0))).unwrap();
    block_on(storage.delete_seneca_paper(mine.id)).unwrap();

    let after = storage.get_note(&note.id).unwrap();
    assert_eq!(after.revision, before.revision);
    assert_eq!(after.doc, before.doc);
    assert_eq!(after.updated_at, before.updated_at);
    assert_eq!(storage.count_notes().unwrap().all, 1);
    storage.shutdown();
}
