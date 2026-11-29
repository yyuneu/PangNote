//! 프론트엔드에서 호출하는 Tauri Command다. 입력을 저장소 모듈과 창 관리 함수에 전달한다.

use std::time::Duration;

use serde::Serialize;
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::storage::{
    Note, NoteCounts, NoteSummary, NoteView, NoteWindowState, SaveNote, SaveResult, Storage,
    StorageError, WindowGeometry,
};

/// 한 번에 조회할 수 있는 메모 요약의 최대 개수다.
const MAX_LIST_LIMIT: u32 = 200;

pub const MAIN_WINDOW: &str = "main";
/// 독립 메모 창의 라벨 접두어다. 라벨은 `note-{메모 ID}` 형식이다.
pub const NOTE_WINDOW_PREFIX: &str = "note-";

/// 다른 창에서 메모가 만들어지거나 저장되었음을 메모 관리 창에 알리는 이벤트다.
const NOTES_CHANGED: &str = "notes-changed";
/// 메모의 색상이 바뀌었음을 모든 창에 알리는 이벤트다.
const NOTE_COLOR_CHANGED: &str = "note-color-changed";
/// 메모 창이 새로 열렸음을 메모 관리 창에 알리는 이벤트다. 페이로드는 메모 ID다.
/// 메모 관리 창은 이 메모를 편집하지 않도록 바로 막는다.
const NOTE_WINDOW_OPENED: &str = "note-window-opened";

const NOTE_WINDOW_SIZE: (f64, f64) = (420.0, 520.0);
const NOTE_WINDOW_MIN_SIZE: (f64, f64) = (260.0, 200.0);
/// 저장된 위치가 화면 안에 있는지 확인할 때 창의 왼쪽 위에서 안쪽으로 들어간 지점을 본다.
const VISIBLE_INSET: (i32, i32) = (60, 20);
/// 창은 숨긴 채 만들고 화면이 내용을 그린 뒤 스스로 보이게 한다. 화면이 실패해도 이 시간이 지나면 보이게 한다.
const REVEAL_FALLBACK: Duration = Duration::from_millis(2500);

/// 메모 창의 바탕색이다. 화면의 `--note-body`와 같다. 창이 보이는 순간 흰 화면이 비치지 않게 한다.
fn note_background(color: &str) -> Color {
    match color {
        "rose" => Color(0xfd, 0xeb, 0xef, 0xff),
        "butter" => Color(0xfd, 0xf6, 0xdc, 0xff),
        "sage" => Color(0xed, 0xf7, 0xe9, 0xff),
        "sky" => Color(0xe9, 0xf2, 0xfd, 0xff),
        "white" => Color(0xff, 0xff, 0xff, 0xff),
        _ => Color(0xf7, 0xf2, 0xfe, 0xff),
    }
}

/// 화면이 보이게 하지 못한 경우를 대비해 일정 시간 뒤에 창을 보이게 한다.
/// 메모가 담긴 창이 보이지 않는 채로 남지 않게 하기 위함이다.
fn reveal_later(window: WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_FALLBACK);
        if window.is_visible().is_ok_and(|visible| !visible) {
            let _ = window.show();
        }
    });
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NoteColorChanged<'a> {
    id: &'a str,
    color: &'a str,
}

#[tauri::command]
pub async fn create_note(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<Note, StorageError> {
    let note = storage.create_note().await?;
    notify_main(&window);
    Ok(note)
}

/// 메모를 조회한다. 휴지통에 있는 메모도 조회한다.
#[tauri::command]
pub async fn get_note(storage: State<'_, Storage>, id: String) -> Result<Note, StorageError> {
    storage.get_note(&id)
}

#[tauri::command]
pub async fn list_notes(
    storage: State<'_, Storage>,
    view: NoteView,
    limit: u32,
    offset: u32,
) -> Result<Vec<NoteSummary>, StorageError> {
    storage.list_notes(view, limit.min(MAX_LIST_LIMIT), offset)
}

#[tauri::command]
pub async fn count_notes(storage: State<'_, Storage>) -> Result<NoteCounts, StorageError> {
    storage.count_notes()
}

/// 메모를 저장한다. COMMIT이 완료된 뒤에 새 리비전을 반환한다.
#[tauri::command]
pub async fn save_note(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    id: String,
    base_revision: i64,
    title: String,
    doc: String,
) -> Result<SaveResult, StorageError> {
    let result = storage
        .save_note(SaveNote {
            id,
            base_revision,
            title,
            doc,
        })
        .await?;
    notify_main(&window);
    Ok(result)
}

#[tauri::command]
pub async fn set_note_favorite(
    storage: State<'_, Storage>,
    id: String,
    favorite: bool,
) -> Result<(), StorageError> {
    storage.set_note_favorite(id, favorite).await
}

#[tauri::command]
pub async fn set_note_color(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    color: String,
) -> Result<(), StorageError> {
    storage.set_note_color(id.clone(), color.clone()).await?;
    // 같은 메모를 보여 주는 다른 창이 색상을 맞추도록 알린다. 전송 실패는 무시한다.
    let _ = app.emit(
        NOTE_COLOR_CHANGED,
        NoteColorChanged {
            id: &id,
            color: &color,
        },
    );
    Ok(())
}

/// 메모를 휴지통으로 옮긴다. 독립 창에서 편집 중인 메모는 옮기지 않는다.
#[tauri::command]
pub async fn trash_note(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    if app.get_webview_window(&note_window_label(&id)).is_some() {
        return Err(StorageError::Other(
            "독립 창에서 열려 있는 메모는 휴지통으로 옮길 수 없다".into(),
        ));
    }
    storage.trash_note(id).await
}

#[tauri::command]
pub async fn restore_note(storage: State<'_, Storage>, id: String) -> Result<(), StorageError> {
    storage.restore_note(id).await
}

/// 휴지통의 메모를 완전히 지운다. 되돌릴 수 없다.
#[tauri::command]
pub async fn purge_note(storage: State<'_, Storage>, id: String) -> Result<(), StorageError> {
    storage.purge_note(id).await
}

/// 설정 값을 조회한다. 저장된 값이 없으면 `null`을 반환한다.
#[tauri::command]
pub async fn get_setting(
    storage: State<'_, Storage>,
    key: String,
) -> Result<Option<String>, StorageError> {
    storage.get_setting(&key)
}

#[tauri::command]
pub async fn set_setting(
    storage: State<'_, Storage>,
    key: String,
    value: String,
) -> Result<(), StorageError> {
    storage.set_setting(key, value).await
}

/// 메모를 독립 창으로 연다. 이미 열려 있으면 그 창을 앞으로 가져온다.
#[tauri::command]
pub async fn open_note_window(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    // 저장된 메모의 식별자만 창 라벨과 주소에 사용한다. 휴지통의 메모는 열지 않는다.
    let note = storage.get_note(&id)?;
    if note.deleted_at.is_some() {
        return Err(StorageError::NotFound);
    }
    let state = storage.get_note_window(&note.id)?;
    open_note_window_for(&app, &note.id, &note.color, state.as_ref()).map_err(window_error)?;
    // 앱을 다시 실행했을 때 이 창을 다시 열도록 기록한다.
    storage.set_note_window_open(note.id, true).await
}

/// 독립 창으로 열려 있는 메모의 식별자를 반환한다.
///
/// 메모 관리 창은 다시 불러와질 때 이 목록으로 "독립 창에서 편집 중" 상태를 복원한다.
#[tauri::command]
pub fn list_note_windows(app: AppHandle) -> Vec<String> {
    app.webview_windows()
        .keys()
        .filter_map(|label| label.strip_prefix(NOTE_WINDOW_PREFIX))
        .map(str::to_owned)
        .collect()
}

/// 호출한 독립 메모 창의 저장된 상태를 반환한다.
#[tauri::command]
pub async fn note_window_state(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<Option<NoteWindowState>, StorageError> {
    storage.get_note_window(note_id_of(&window)?)
}

/// 호출한 독립 메모 창을 다른 창 위에 항상 표시할지 정한다.
#[tauri::command]
pub async fn set_note_window_pinned(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    pinned: bool,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    window.set_always_on_top(pinned).map_err(window_error)?;
    storage.set_note_window_pinned(note_id, pinned).await
}

/// 호출한 독립 메모 창의 현재 위치와 크기를 저장한다.
#[tauri::command]
pub async fn save_note_window_geometry(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    // 최소화된 창의 위치는 화면 밖의 값이므로 저장하지 않는다.
    if window.is_minimized().map_err(window_error)? {
        return Ok(());
    }
    let position = window.outer_position().map_err(window_error)?;
    let size = window.inner_size().map_err(window_error)?;
    if size.width == 0 || size.height == 0 {
        return Ok(());
    }
    let geometry = WindowGeometry {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    };
    storage.set_note_window_geometry(note_id, geometry).await
}

/// 사용자가 독립 메모 창을 닫았음을 기록한다. 다음 실행 때 이 창을 다시 열지 않는다.
#[tauri::command]
pub async fn mark_note_window_closed(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    storage.set_note_window_open(note_id, false).await
}

/// 메모 관리 창을 앞으로 가져온다. 닫혀 있으면 다시 만든다.
#[tauri::command]
pub async fn open_main_window(app: AppHandle) -> Result<(), StorageError> {
    show_main_window(&app).map_err(window_error)
}

/// 메모 관리 창을 앞으로 가져온다. 없으면 설정에 정의된 모양으로 만든다.
///
/// 메모 관리 창은 앱이 시작할 때 자동으로 만들어지지 않는다. PC를 켤 때 실행된 경우에는
/// 메모 창만 열어야 하기 때문이다.
pub fn show_main_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
    else {
        return Err(tauri::Error::WindowNotFound);
    };
    // 설정에서 숨긴 채 만든다. 화면이 첫 내용을 그린 뒤 보이게 한다.
    let window = WebviewWindowBuilder::from_config(app, config)?.build()?;
    reveal_later(window);
    Ok(())
}

/// 독립 메모 창을 만든다. 저장된 상태가 있으면 위치, 크기, 항상 위 고정 여부를 되돌린다.
///
/// 창은 숨긴 채 만들고 위치와 크기를 맞춘 뒤, 화면이 내용을 그리면 보이게 한다.
/// 기본 위치에 빈 창이 먼저 보였다가 옮겨지는 현상을 막는다.
pub fn open_note_window_for(
    app: &AppHandle,
    note_id: &str,
    color: &str,
    state: Option<&NoteWindowState>,
) -> tauri::Result<()> {
    let label = note_window_label(note_id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let url = WebviewUrl::App(format!("index.html?note={note_id}").into());
    let window = WebviewWindowBuilder::new(app, label, url)
        .title("pangnote")
        .inner_size(NOTE_WINDOW_SIZE.0, NOTE_WINDOW_SIZE.1)
        .min_inner_size(NOTE_WINDOW_MIN_SIZE.0, NOTE_WINDOW_MIN_SIZE.1)
        .decorations(false)
        // 메모 창은 스티키 노트처럼 작업 표시줄에 나오지 않는다. 메모 관리 창만 나온다.
        .skip_taskbar(true)
        .always_on_top(state.is_some_and(|state| state.pinned))
        .visible(false)
        .background_color(note_background(color))
        .build()?;
    // 메모 관리 창이 아직 없거나 닫힌 경우의 전송 실패는 무시한다.
    let _ = app.emit_to(MAIN_WINDOW, NOTE_WINDOW_OPENED, note_id);

    // 모니터 구성이 바뀌어 저장된 위치가 화면 밖이면 기본 위치에 둔다.
    if let Some(geometry) = state.and_then(|state| state.geometry)
        && is_on_screen(&window, geometry)
    {
        window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
    }
    reveal_later(window);
    Ok(())
}

fn note_window_label(note_id: &str) -> String {
    format!("{NOTE_WINDOW_PREFIX}{note_id}")
}

/// 창의 라벨에서 메모 식별자를 얻는다. 독립 메모 창이 아니면 거부한다.
fn note_id_of(window: &WebviewWindow) -> Result<&str, StorageError> {
    window
        .label()
        .strip_prefix(NOTE_WINDOW_PREFIX)
        .ok_or_else(|| StorageError::Other("독립 메모 창에서만 사용할 수 있다".into()))
}

fn is_on_screen(window: &WebviewWindow, geometry: WindowGeometry) -> bool {
    let point = (geometry.x + VISIBLE_INSET.0, geometry.y + VISIBLE_INSET.1);
    window.available_monitors().is_ok_and(|monitors| {
        monitors.iter().any(|monitor| {
            let origin = monitor.position();
            let size = monitor.size();
            point.0 >= origin.x
                && point.0 < origin.x + size.width as i32
                && point.1 >= origin.y
                && point.1 < origin.y + size.height as i32
        })
    })
}

/// 메모 관리 창이 아닌 창에서 메모가 바뀌면 메모 관리 창이 목록을 다시 읽도록 알린다.
fn notify_main(source: &WebviewWindow) {
    if source.label() != MAIN_WINDOW {
        // 메모 관리 창이 닫혀 있는 경우의 전송 실패는 무시한다.
        let _ = source.emit_to(MAIN_WINDOW, NOTES_CHANGED, ());
    }
}

fn window_error(error: tauri::Error) -> StorageError {
    StorageError::Other(error.to_string())
}
