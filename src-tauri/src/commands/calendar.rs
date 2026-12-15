//! 캘린더의 일정과 할 일 명령이다.

use tauri::{AppHandle, Emitter, State};

use crate::storage::{
    CalendarItem, Event, EventInput, Scope, Storage, StorageError, TaskChange, TaskPatch,
};

use super::{NOTE_TASK_PATCHED, notify_calendar, notify_main_window};

/// 기간 안의 할 일과 일정을 조회한다. 날짜는 `YYYY-MM-DD` 형식이며 두 끝 날짜를 포함한다.
#[tauri::command]
pub async fn list_calendar(
    storage: State<'_, Storage>,
    from: String,
    to: String,
) -> Result<Vec<CalendarItem>, StorageError> {
    storage.list_calendar(&from, &to)
}

/// 일정을 조회한다. 반복 일정에 날짜를 주면 그 날짜의 일정을 돌려준다.
#[tauri::command]
pub async fn get_event(
    storage: State<'_, Storage>,
    id: String,
    occurrence: Option<String>,
) -> Result<Event, StorageError> {
    storage.get_event(&id, occurrence.as_deref())
}

#[tauri::command]
pub async fn create_event(
    app: AppHandle,
    storage: State<'_, Storage>,
    input: EventInput,
) -> Result<Event, StorageError> {
    let event = storage.create_event(input).await?;
    notify_calendar(&app);
    Ok(event)
}

/// 일정을 고친다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 고친다.
#[tauri::command]
pub async fn update_event(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    occurrence: Option<String>,
    scope: Scope,
    input: EventInput,
) -> Result<(), StorageError> {
    storage.update_event(id, occurrence, scope, input).await?;
    notify_calendar(&app);
    Ok(())
}

/// 일정을 지운다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 지운다.
#[tauri::command]
pub async fn delete_event(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    occurrence: Option<String>,
    scope: Scope,
) -> Result<(), StorageError> {
    storage.delete_event(id, occurrence, scope).await?;
    notify_calendar(&app);
    Ok(())
}

/// 캘린더에서 메모의 할 일을 바꾼다. 완료 여부나 마감일을 바꾸거나, 메모의 끝에 할 일을 더한다.
/// `note_id`가 없으면 새 메모를 만들어 거기에 더한다.
///
/// 원본인 메모의 문단을 고치므로 캘린더와 메모가 따로 저장되지 않는다. 그 메모를 편집 중인 창은
/// 알림을 받아 같은 변경을 자기 문서에 적용한다.
#[tauri::command]
pub async fn change_task(
    app: AppHandle,
    storage: State<'_, Storage>,
    note_id: Option<String>,
    block_id: Option<String>,
    change: TaskChange,
) -> Result<TaskPatch, StorageError> {
    let patch = storage.change_task(note_id, block_id, change).await?;
    let _ = app.emit(NOTE_TASK_PATCHED, &patch);
    notify_calendar(&app);
    // 메모 목록의 미리보기, 남은 할 일의 수, 마감일이 바뀐다.
    notify_main_window(&app);
    Ok(patch)
}
