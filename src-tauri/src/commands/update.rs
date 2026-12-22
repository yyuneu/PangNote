//! 새 버전 확인과 알림 명령이다.

use tauri::ipc::Response;
use tauri::{AppHandle, State, WebviewWindow};

use crate::storage::StorageError;
use crate::update::{self, Notice, ReleaseNotes, Settled, Update, Updates};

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
pub async fn claim_update_notice(app: AppHandle, window: WebviewWindow) -> Option<Notice> {
    update::claim(&app, window.label())
}

/// 방금 업데이트했고 이 창이 아직 알리지 않았으면 지금 버전이다.
#[tauri::command]
pub async fn claim_updated_notice(app: AppHandle, window: WebviewWindow) -> Option<String> {
    update::claim_updated(&app, window.label())
}

/// 버전의 패치노트를 GitHub에서 읽는다. `version`이 없으면 지금 버전이다.
#[tauri::command]
pub async fn release_notes(
    app: AppHandle,
    version: Option<String>,
) -> Result<ReleaseNotes, StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::release_notes(&app, version))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 패치노트에 넣은 이미지의 내용이다. 정해 둔 GitHub 주소에서만 받는다.
#[tauri::command]
pub async fn release_image(url: String) -> Result<Response, StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::release_image(&url))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map(Response::new)
        .map_err(StorageError::Other)
}

/// 버전의 릴리스 페이지를 브라우저로 연다.
#[tauri::command]
pub async fn open_release_page(
    app: AppHandle,
    version: Option<String>,
) -> Result<(), StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::open_release(&app, version))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 이 창의 알림이 끝났다. 다 보이기 전에 가려졌으면 `seen`이 거짓이다.
#[tauri::command]
pub fn finish_update_notice(window: WebviewWindow, updates: State<'_, Updates>, seen: bool) {
    updates.finish(window.label(), seen);
}

/// 사용자가 알림을 닫았다. 앱을 다시 실행할 때까지 같은 버전을 알리지 않는다.
#[tauri::command]
pub fn dismiss_update(updates: State<'_, Updates>) {
    updates.dismiss();
}

/// 받거나 설치하는 중이면 진행률이다.
#[tauri::command]
pub fn update_progress(updates: State<'_, Updates>) -> Option<u8> {
    updates.progress()
}

/// 앱을 닫아도 되는지 이 창이 답한다.
#[tauri::command]
pub fn update_settled(window: WebviewWindow, updates: State<'_, Updates>, reply: Settled) {
    updates.settled(window.label(), reply);
}

/// 새 버전을 받아 설치하고 앱을 다시 연다. 설치를 시작하면 앱이 끝나므로 돌아오지 않는다.
#[tauri::command]
pub async fn install_update(app: AppHandle, window: WebviewWindow) -> Result<(), StorageError> {
    let label = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || update::install(&app, &label))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 새 버전을 받는 곳을 연다.
#[tauri::command]
pub async fn open_update(app: AppHandle) -> Result<(), StorageError> {
    tauri::async_runtime::spawn_blocking(move || update::open(&app))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}
