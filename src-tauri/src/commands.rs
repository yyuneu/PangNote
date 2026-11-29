//! 프론트엔드에서 호출하는 Tauri Command다. 입력을 저장소 모듈에 전달하는 역할만 한다.

use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::storage::{Note, NoteSummary, SaveNote, SaveResult, Storage, StorageError};

/// 한 번에 조회할 수 있는 메모 요약의 최대 개수다.
const MAX_LIST_LIMIT: u32 = 200;

/// 독립 메모 창의 라벨 접두어다. 라벨은 `note-{메모 ID}` 형식이다.
pub const NOTE_WINDOW_PREFIX: &str = "note-";

const NOTE_WINDOW_SIZE: (f64, f64) = (420.0, 520.0);
const NOTE_WINDOW_MIN_SIZE: (f64, f64) = (280.0, 200.0);

#[tauri::command]
pub async fn create_note(storage: State<'_, Storage>) -> Result<Note, StorageError> {
    storage.create_note().await
}

#[tauri::command]
pub async fn get_note(storage: State<'_, Storage>, id: String) -> Result<Note, StorageError> {
    storage.get_note(&id)
}

#[tauri::command]
pub async fn list_notes(
    storage: State<'_, Storage>,
    limit: u32,
    offset: u32,
) -> Result<Vec<NoteSummary>, StorageError> {
    storage.list_notes(limit.min(MAX_LIST_LIMIT), offset)
}

/// 메모를 저장한다. COMMIT이 완료된 뒤에 새 리비전을 반환한다.
#[tauri::command]
pub async fn save_note(
    storage: State<'_, Storage>,
    id: String,
    base_revision: i64,
    title: String,
    doc: String,
) -> Result<SaveResult, StorageError> {
    storage
        .save_note(SaveNote {
            id,
            base_revision,
            title,
            doc,
        })
        .await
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
    // 저장된 메모의 식별자만 창 라벨과 주소에 사용한다.
    let note = storage.get_note(&id)?;
    open_note_window_for(&app, &note.id).map_err(|error| StorageError::Other(error.to_string()))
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

pub fn open_note_window_for(app: &AppHandle, note_id: &str) -> tauri::Result<()> {
    let label = format!("{NOTE_WINDOW_PREFIX}{note_id}");
    if let Some(window) = app.get_webview_window(&label) {
        return window.set_focus();
    }
    let url = WebviewUrl::App(format!("index.html?note={note_id}").into());
    WebviewWindowBuilder::new(app, label, url)
        .title("pangnote")
        .inner_size(NOTE_WINDOW_SIZE.0, NOTE_WINDOW_SIZE.1)
        .min_inner_size(NOTE_WINDOW_MIN_SIZE.0, NOTE_WINDOW_MIN_SIZE.1)
        .build()?;
    Ok(())
}
