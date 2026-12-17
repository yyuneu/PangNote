//! 세네카 계산기가 보관하는 자료의 명령이다.

use tauri::State;

use crate::storage::{
    CustomPaper, CustomPaperInput, HistoryEntry, HistoryInput, PaperRef, PrinterPreset,
    PrinterPresetInput, SenecaData, Storage, StorageError,
};

/// 세네카 계산기가 보관하는 사용자의 자료를 모두 반환한다. 계산기를 열 때 한 번 부른다.
#[tauri::command]
pub async fn seneca_load(storage: State<'_, Storage>) -> Result<SenecaData, StorageError> {
    storage.load_seneca()
}

/// 사용자 용지를 만들거나 고친다. `id`가 없으면 새로 만든다.
#[tauri::command]
pub async fn seneca_save_paper(
    storage: State<'_, Storage>,
    id: Option<String>,
    input: CustomPaperInput,
) -> Result<CustomPaper, StorageError> {
    storage.save_seneca_paper(id, input).await
}

#[tauri::command]
pub async fn seneca_delete_paper(
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    storage.delete_seneca_paper(id).await
}

/// 인쇄소별 프리셋을 만들거나 고친다. `id`가 없으면 새로 만든다.
#[tauri::command]
pub async fn seneca_save_preset(
    storage: State<'_, Storage>,
    id: Option<String>,
    input: PrinterPresetInput,
) -> Result<PrinterPreset, StorageError> {
    storage.save_seneca_preset(id, input).await
}

#[tauri::command]
pub async fn seneca_delete_preset(
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    storage.delete_seneca_preset(id).await
}

/// 용지와 평량의 쌍을 즐겨찾기에 넣거나 뺀다.
#[tauri::command]
pub async fn seneca_set_favorite(
    storage: State<'_, Storage>,
    target: PaperRef,
    favorite: bool,
) -> Result<(), StorageError> {
    storage.set_seneca_favorite(target, favorite).await
}

/// 용지와 평량의 쌍을 최근에 쓴 것으로 기록한다.
#[tauri::command]
pub async fn seneca_touch_recent(
    storage: State<'_, Storage>,
    target: PaperRef,
) -> Result<(), StorageError> {
    storage.touch_seneca_recent(target).await
}

/// 계산 기록을 저장한다.
#[tauri::command]
pub async fn seneca_add_history(
    storage: State<'_, Storage>,
    input: HistoryInput,
) -> Result<HistoryEntry, StorageError> {
    storage.add_seneca_history(input).await
}

#[tauri::command]
pub async fn seneca_rename_history(
    storage: State<'_, Storage>,
    id: String,
    title: String,
) -> Result<(), StorageError> {
    storage.rename_seneca_history(id, title).await
}

#[tauri::command]
pub async fn seneca_set_history_favorite(
    storage: State<'_, Storage>,
    id: String,
    favorite: bool,
) -> Result<(), StorageError> {
    storage.set_seneca_history_favorite(id, favorite).await
}

#[tauri::command]
pub async fn seneca_delete_history(
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    storage.delete_seneca_history(id).await
}
