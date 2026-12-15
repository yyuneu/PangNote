//! 폴더 명령이다.

use tauri::State;

use crate::storage::{Folder, Storage, StorageError};

#[tauri::command]
pub async fn list_folders(storage: State<'_, Storage>) -> Result<Vec<Folder>, StorageError> {
    storage.list_folders()
}

#[tauri::command]
pub async fn create_folder(
    storage: State<'_, Storage>,
    name: String,
    color: String,
) -> Result<Folder, StorageError> {
    storage.create_folder(name, color).await
}

#[tauri::command]
pub async fn rename_folder(
    storage: State<'_, Storage>,
    id: String,
    name: String,
) -> Result<(), StorageError> {
    storage.rename_folder(id, name).await
}

#[tauri::command]
pub async fn set_folder_color(
    storage: State<'_, Storage>,
    id: String,
    color: String,
) -> Result<(), StorageError> {
    storage.set_folder_color(id, color).await
}

/// 폴더들을 끌어서 정한 순서대로 놓는다.
#[tauri::command]
pub async fn reorder_folders(
    storage: State<'_, Storage>,
    ids: Vec<String>,
) -> Result<(), StorageError> {
    storage.reorder_folders(ids).await
}

/// 폴더를 지운다. 폴더에 있던 메모는 지우지 않는다.
#[tauri::command]
pub async fn delete_folder(storage: State<'_, Storage>, id: String) -> Result<(), StorageError> {
    storage.delete_folder(id).await
}
