//! 메모의 링크를 열고 링크할 경로를 고르는 명령이다.

use tauri::WebviewWindow;

use crate::storage::StorageError;

/// 메모의 파일·폴더·네트워크 링크를 연다. 실행 파일은 실행하지 않고 위치만 보여 준다.
///
/// 연결되지 않은 NAS처럼 오래 걸릴 수 있으므로 화면과 저장을 막지 않는 별도 스레드에서 처리한다.
#[tauri::command]
pub async fn open_link(path: String) -> Result<crate::links::OpenOutcome, StorageError> {
    tauri::async_runtime::spawn_blocking(move || crate::links::open(&path))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 메모의 웹 링크를 기본 브라우저로 연다. `http`와 `https` 주소만 연다.
#[tauri::command]
pub async fn open_web_link(url: String) -> Result<(), StorageError> {
    tauri::async_runtime::spawn_blocking(move || crate::links::open_web(&url))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 끌어온 경로가 파일인지 폴더인지 확인한다. 파일을 열거나 읽지 않는다. 링크로 쓸 수 없는 경로는 뺀다.
#[tauri::command]
pub async fn inspect_dropped_paths(
    paths: Vec<String>,
) -> Result<Vec<crate::links::DroppedPath>, StorageError> {
    tauri::async_runtime::spawn_blocking(move || crate::links::inspect_dropped(&paths))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))
}

/// 링크할 파일이나 폴더를 Windows 기본 선택 창으로 고른다. 고르지 않으면 `None`이다.
#[tauri::command]
pub async fn pick_link_path(
    window: WebviewWindow,
    folder: bool,
) -> Result<Option<String>, StorageError> {
    // 선택 창이 이 창 앞에 놓이고 닫힐 때까지 이 창을 막도록 창 핸들을 넘긴다.
    #[cfg(windows)]
    let owner = window.hwnd().ok().map(|handle| handle.0 as isize);
    #[cfg(not(windows))]
    let owner = {
        let _ = window;
        None
    };
    tauri::async_runtime::spawn_blocking(move || crate::links::pick(folder, owner))
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}
