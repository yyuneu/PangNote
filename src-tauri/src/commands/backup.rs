//! 메모 버전과 백업의 조회, 생성, 되돌리기 명령이다.

use tauri::{AppHandle, Emitter, Manager, State};

use crate::storage::{
    BackupInfo, CALENDAR_WIDGET, NoteVersion, NoteVersionDetail, SENECA_WIDGET, SaveResult,
    Storage, StorageError,
};

use super::note_windows::note_window_label;
use super::{
    CALENDAR_WINDOW, DATA_RESTORED, MAIN_WINDOW, NOTE_WINDOW_PREFIX, SENECA_WINDOW, notify_calendar,
};

#[tauri::command]
pub async fn list_note_versions(
    storage: State<'_, Storage>,
    note_id: String,
) -> Result<Vec<NoteVersion>, StorageError> {
    storage.list_note_versions(&note_id)
}

#[tauri::command]
pub async fn get_note_version(
    storage: State<'_, Storage>,
    version_id: i64,
) -> Result<NoteVersionDetail, StorageError> {
    storage.get_note_version(version_id)
}

/// 메모를 버전의 내용으로 되돌린다. 메모 창에서 편집 중인 메모는 되돌리지 않는다.
#[tauri::command]
pub async fn restore_note_version(
    app: AppHandle,
    storage: State<'_, Storage>,
    note_id: String,
    version_id: i64,
) -> Result<SaveResult, StorageError> {
    if app
        .get_webview_window(&note_window_label(&note_id))
        .is_some()
    {
        return Err(StorageError::Other(
            "메모 창에서 열려 있는 메모는 되돌릴 수 없어요. 그 창을 닫은 뒤에 되돌려 주세요."
                .into(),
        ));
    }
    let result = storage.restore_note_version(note_id, version_id).await?;
    if result.calendar_changed {
        notify_calendar(&app);
    }
    Ok(result)
}

#[tauri::command]
pub async fn create_backup(storage: State<'_, Storage>) -> Result<BackupInfo, StorageError> {
    storage.create_backup().await
}

#[tauri::command]
pub async fn list_backups(storage: State<'_, Storage>) -> Result<Vec<BackupInfo>, StorageError> {
    storage.list_backups()
}

/// 백업으로 되돌린다. 메모 창이 열려 있으면 되돌리지 않는다. 저장하지 않은 입력이 있을 수 있기 때문이다.
#[tauri::command]
pub async fn restore_backup(
    app: AppHandle,
    storage: State<'_, Storage>,
    file_name: String,
) -> Result<(), StorageError> {
    let has_note_windows = app
        .webview_windows()
        .keys()
        .any(|label| label.starts_with(NOTE_WINDOW_PREFIX));
    if has_note_windows {
        return Err(StorageError::Other(
            "바탕화면의 메모 창을 모두 닫은 뒤에 되돌릴 수 있어요.".into(),
        ));
    }
    if let Err(failure) = storage.restore_backup(file_name).await {
        // 덮어쓴 뒤에 실패했으면 창이 덮어쓰기 전의 내용을 보이지 않게 다시 불러오게 한다.
        // 덮어쓰기 전의 실패에는 알리지 않는다. 화면을 다시 불러오면 실패한 이유가 함께 사라진다.
        if failure.overwritten {
            notify_restored(&app);
        }
        return Err(failure.error);
    }
    // 되돌린 DB에는 백업할 때의 위젯 상태가 들어 있다. 지금 열려 있는 위젯은 다음 실행에도 열리게 다시 기록한다.
    // 항상 위 여부는 되돌린 값을 창에 다시 적용한다. 위젯은 화면을 다시 불러오며 그 값을 읽는다.
    for (label, kind) in [
        (CALENDAR_WINDOW, CALENDAR_WIDGET),
        (SENECA_WINDOW, SENECA_WIDGET),
    ] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = storage.set_widget_window_open(kind, true).await;
            if let Ok(state) = storage.get_widget_window(kind) {
                let _ = window.set_always_on_top(state.pinned);
            }
        }
    }
    notify_restored(&app);
    Ok(())
}

/// 저장된 내용이 통째로 바뀌었음을 메모 관리 창과 위젯에 알린다.
fn notify_restored(app: &AppHandle) {
    super::settings::reload_language(app);
    let _ = app.emit_to(MAIN_WINDOW, DATA_RESTORED, ());
    let _ = app.emit_to(CALENDAR_WINDOW, DATA_RESTORED, ());
    let _ = app.emit_to(SENECA_WINDOW, DATA_RESTORED, ());
    notify_calendar(app);
}
