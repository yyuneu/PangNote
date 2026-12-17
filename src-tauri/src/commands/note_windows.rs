//! 독립 메모 창을 만들고 그 상태를 다루는 명령이다.

use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::storage::{NoteWindowState, Storage, StorageError};
use crate::taskbar::{self, TaskbarPolicy};

use super::note_roll::{RolledNotes, geometry_to_save};
use super::windows::{place, reveal_later};
use super::{
    BROWSER_KEYS, NOTE_WINDOW_OPENED, NOTE_WINDOW_PREFIX, NOTE_WINDOW_RAISED, browser_args,
    notify_main_window, window_error,
};

const NOTE_WINDOW_SIZE: (f64, f64) = (420.0, 520.0);
pub(super) const NOTE_WINDOW_MIN_SIZE: (f64, f64) = (260.0, 200.0);

/// 메모 창의 바탕색이다. 화면의 기본 메모 색(`--note-body`)과 같다. 창이 보이는 순간 흰 화면이 비치지 않게 한다.
/// 사용자가 바꾼 색과 내 색 칸의 값은 화면만 알고 있으므로 기본값을 쓴다. 창은 내용을 그린 뒤에 보이므로 차이가 드러나지 않는다.
fn note_background(color: &str) -> Color {
    match color {
        "rose" => Color(0xf5, 0xd5, 0xce, 0xff),
        "butter" => Color(0xf4, 0xd7, 0xb0, 0xff),
        "sage" => Color(0xc1, 0xc9, 0xa1, 0xff),
        "sky" => Color(0xbf, 0xd4, 0xe3, 0xff),
        "white" => Color(0xe6, 0xdb, 0xd1, 0xff),
        "whiteblue" => Color(0xf0, 0xf0, 0xf0, 0xff),
        _ => Color(0xd9, 0xc3, 0xd6, 0xff),
    }
}

/// 메모를 독립 창으로 연다. 이미 열려 있으면 그 창을 앞으로 가져온다.
#[tauri::command]
pub async fn open_note_window(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    show_note_window(&app, &storage, &id).await
}

/// 저장된 메모를 독립 창으로 열고, 앱을 다시 실행했을 때 다시 열도록 기록한다.
pub(super) async fn show_note_window(
    app: &AppHandle,
    storage: &Storage,
    id: &str,
) -> Result<(), StorageError> {
    // 저장된 메모의 식별자만 창 라벨과 주소에 사용한다. 지운 메모는 열지 않는다.
    let note = storage.get_note(id)?;
    if note.deleted_at.is_some() {
        return Err(StorageError::NotFound);
    }
    let state = storage.get_note_window(&note.id)?;
    open_note_window_for(app, &note.id, &note.color, state.as_ref()).map_err(window_error)?;
    storage.set_note_window_open(note.id, true).await
}

/// 새 메모를 만들어 바탕화면 메모 창으로 띄운다. 메모 창의 + 버튼과 같다.
pub async fn open_new_note_window(app: &AppHandle) -> Result<(), StorageError> {
    let storage = app.state::<Storage>();
    let note = storage.create_note(None).await?;
    let opened = match open_note_window_for(app, &note.id, &note.color, None) {
        Ok(()) => storage.set_note_window_open(note.id, true).await,
        Err(error) => Err(window_error(error)),
    };
    // 창을 열지 못해도 메모는 만들어졌으므로 목록을 새로 고친다.
    notify_main_window(app);
    opened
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

/// 호출한 독립 메모 창의 현재 위치와 크기를 저장한다. 접혀 있으면 펼친 크기를 저장한다.
#[tauri::command]
pub async fn save_note_window_geometry(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    rolled: State<'_, RolledNotes>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    match geometry_to_save(&window, &rolled)? {
        Some(geometry) => storage.set_note_window_geometry(note_id, geometry).await,
        None => Ok(()),
    }
}

/// 사용자가 독립 메모 창을 닫았음을 기록한다. 다음 실행 때 이 창을 다시 열지 않는다.
#[tauri::command]
pub async fn mark_note_window_closed(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    quitting: State<'_, crate::tray::Quitting>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    // 알림 영역의 "종료"로 닫히는 창은 다음 실행에 다시 열도록 그대로 둔다.
    if quitting.is_set() {
        return Ok(());
    }
    storage.set_note_window_open(note_id, false).await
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
        let _ = window.emit_to(window.label(), NOTE_WINDOW_RAISED, ());
        return window.set_focus();
    }
    let policy = TaskbarPolicy::load(&app.state::<Storage>());
    let url = WebviewUrl::App(format!("index.html?note={note_id}").into());
    let window = super::build_webview_window(app, &label, || {
        WebviewWindowBuilder::new(app, &label, url.clone())
            .title("pangnote")
            .inner_size(NOTE_WINDOW_SIZE.0, NOTE_WINDOW_SIZE.1)
            .min_inner_size(NOTE_WINDOW_MIN_SIZE.0, NOTE_WINDOW_MIN_SIZE.1)
            .decorations(false)
            // 메모 창을 작업 표시줄에 표시할지는 설정이 정한다. 기본은 메모 관리 창과 구분해 표시하는 것이다.
            .skip_taskbar(!policy.note)
            .always_on_top(state.is_some_and(|state| state.pinned))
            .visible(false)
            .background_color(note_background(color))
            .browser_accelerator_keys(BROWSER_KEYS)
            .additional_browser_args(&browser_args())
            .build()
    })?;
    // 창이 보이기 전에 작업 표시줄에서 묶이는 방식을 정한다.
    taskbar::assign(&window, policy, taskbar::NOTE_KIND, note_id);
    let _ = app.emit(NOTE_WINDOW_OPENED, note_id);

    place(&window, state.and_then(|state| state.geometry))?;
    reveal_later(window);
    Ok(())
}

pub(super) fn note_window_label(note_id: &str) -> String {
    format!("{NOTE_WINDOW_PREFIX}{note_id}")
}

/// 창의 라벨에서 메모 식별자를 얻는다. 독립 메모 창이 아니면 거부한다.
pub(super) fn note_id_of(window: &WebviewWindow) -> Result<&str, StorageError> {
    window
        .label()
        .strip_prefix(NOTE_WINDOW_PREFIX)
        .ok_or_else(|| StorageError::Other("독립 메모 창에서만 쓸 수 있어요.".into()))
}
