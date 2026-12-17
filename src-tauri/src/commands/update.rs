//! 새 버전 확인과 알림 명령이다.

use tauri::{AppHandle, State, WebviewWindow};

use crate::storage::StorageError;
use crate::update::{self, Update, Updates};

/// 이미 찾은 새 버전이다. 인터넷에 묻지 않는다.
#[tauri::command]
pub fn available_update(updates: State<'_, Updates>) -> Option<Update> {
    updates.available()
}

/// 지금 확인한다. 설정의 "업데이트 확인"이 부른다.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Update>, StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::check(&app))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(|_| {
            StorageError::Other(
                "새 버전을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.".into(),
            )
        })
}

/// 이 창이 새 버전을 알릴 차례인지 묻는다. 차례가 아니면 `null`이다.
#[tauri::command]
pub async fn claim_update_notice(app: AppHandle, window: WebviewWindow) -> Option<Update> {
    update::claim(&app, window.label())
}

/// 이 창의 알림이 끝났다. 다 보이기 전에 가려졌으면 `seen`이 거짓이다.
#[tauri::command]
pub fn finish_update_notice(window: WebviewWindow, updates: State<'_, Updates>, seen: bool) {
    updates.finish(window.label(), seen);
}

#[tauri::command]
pub async fn snooze_update(app: AppHandle) -> Result<(), StorageError> {
    update::snooze(&app).await
}

/// 새 버전을 받는 곳을 연다.
#[tauri::command]
pub async fn open_update(app: AppHandle) -> Result<(), StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::open(&app))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}
