//! 프론트엔드에서 호출하는 Tauri Command다. 입력을 저장소 모듈에 전달하는 역할만 한다.

use serde::Serialize;
use tauri::State;

use crate::storage::{Note, NoteSummary, SaveNote, SaveResult, Storage, StorageError};

/// 한 번에 조회할 수 있는 메모 요약의 최대 개수다.
const MAX_LIST_LIMIT: u32 = 200;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: &'static str,
    tauri_version: &'static str,
}

/// 앱과 Tauri의 버전을 반환한다.
#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        tauri_version: tauri::VERSION,
    }
}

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
