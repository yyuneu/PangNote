//! 메모의 생성, 조회, 저장, 속성 변경, 삭제와 되돌리기 명령이다.

use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::storage::{
    DeletedNotes, KEEP_DELETED_DAYS, ListFilter, Note, NoteCounts, NoteSummary, SaveNote,
    SaveResult, Storage, StorageError,
};

use super::note_windows::{note_window_label, open_note_window_for};
use super::{
    NOTE_COLOR_CHANGED, NOTE_FONT_CHANGED, notify_calendar, notify_main, notify_main_window,
};

/// 한 번에 조회할 수 있는 메모 요약의 최대 개수다.
const MAX_LIST_LIMIT: u32 = 200;
/// 지우려는 메모의 창이 닫히기를 기다리는 시간이다. 창은 닫히기 전에 변경을 저장한다.
const CLOSE_WAIT: Duration = Duration::from_millis(3000);
/// 창이 닫혔는지 확인하는 간격이다.
const CLOSE_POLL: Duration = Duration::from_millis(25);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NoteColorChanged<'a> {
    id: &'a str,
    color: &'a str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NoteFontChanged<'a> {
    id: &'a str,
    /// 기본 글꼴이면 `None`이다.
    font: Option<&'a str>,
}

/// 새 메모를 만든다. 폴더를 주면 그 폴더에 만든다.
#[tauri::command]
pub async fn create_note(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    folder_id: Option<String>,
) -> Result<Note, StorageError> {
    let note = storage.create_note(folder_id).await?;
    notify_main(&window);
    Ok(note)
}

/// 메모를 조회한다. 지운 메모도 조회한다.
#[tauri::command]
pub async fn get_note(storage: State<'_, Storage>, id: String) -> Result<Note, StorageError> {
    storage.get_note(&id)
}

/// 메모 한 건의 요약을 조회한다. 목록이 읽지 않은 오래된 메모를 열 때 쓴다.
#[tauri::command]
pub async fn get_note_summary(
    storage: State<'_, Storage>,
    id: String,
) -> Result<NoteSummary, StorageError> {
    storage.get_note_summary(&id)
}

/// 메모 요약을 조회한다. 보기, 폴더, 검색어로 거른다.
#[tauri::command]
pub async fn list_notes(
    storage: State<'_, Storage>,
    filter: ListFilter,
    limit: u32,
    offset: u32,
) -> Result<Vec<NoteSummary>, StorageError> {
    storage.list_notes(&filter, limit.min(MAX_LIST_LIMIT), offset)
}

/// 목록에 보이는 메모들을 끌어서 정한 순서대로 놓는다. `from_updated`는 최근 수정순으로 보던 목록에서 끌었을 때다.
#[tauri::command]
pub async fn reorder_notes(
    storage: State<'_, Storage>,
    ids: Vec<String>,
    from_updated: bool,
) -> Result<(), StorageError> {
    storage.reorder_notes(ids, from_updated).await
}

#[tauri::command]
pub async fn set_note_folder(
    storage: State<'_, Storage>,
    id: String,
    folder_id: Option<String>,
) -> Result<(), StorageError> {
    storage.set_note_folder(id, folder_id).await
}

#[tauri::command]
pub async fn count_notes(storage: State<'_, Storage>) -> Result<NoteCounts, StorageError> {
    storage.count_notes()
}

/// 메모를 저장한다. COMMIT이 완료된 뒤에 새 리비전을 반환한다.
#[tauri::command]
pub async fn save_note(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    id: String,
    base_revision: i64,
    title: String,
    doc: String,
) -> Result<SaveResult, StorageError> {
    let result = storage
        .save_note(SaveNote {
            id,
            base_revision,
            title,
            doc,
        })
        .await?;
    notify_main(&window);
    // 마감일이 있는 문단이 바뀌었을 때만 캘린더를 다시 읽게 한다. 입력할 때마다 알리지 않는다.
    if result.calendar_changed {
        notify_calendar(window.app_handle());
    }
    Ok(result)
}

#[tauri::command]
pub async fn set_note_favorite(
    storage: State<'_, Storage>,
    id: String,
    favorite: bool,
) -> Result<(), StorageError> {
    storage.set_note_favorite(id, favorite).await
}

#[tauri::command]
pub async fn set_note_color(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    color: String,
) -> Result<(), StorageError> {
    storage.set_note_color(id.clone(), color.clone()).await?;
    // 같은 메모를 보여 주는 다른 창이 색상을 맞추도록 알린다. 전송 실패는 무시한다.
    let _ = app.emit(
        NOTE_COLOR_CHANGED,
        NoteColorChanged {
            id: &id,
            color: &color,
        },
    );
    // 캘린더의 할 일은 메모의 색으로 보인다.
    notify_calendar(&app);
    Ok(())
}

/// 메모 본문의 글꼴을 바꾼다. `font`가 없으면 기본 글꼴로 되돌린다. 문서 내용은 건드리지 않는다.
#[tauri::command]
pub async fn set_note_font(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
    font: Option<String>,
) -> Result<(), StorageError> {
    let font = storage.set_note_font(id.clone(), font).await?;
    // 같은 메모를 보여 주는 다른 창이 글꼴을 맞추도록 알린다. 전송 실패는 무시한다.
    let _ = app.emit(
        NOTE_FONT_CHANGED,
        NoteFontChanged {
            id: &id,
            font: font.as_deref(),
        },
    );
    Ok(())
}

/// Windows에 설치된 글꼴의 목록이다. 글꼴이 많으면 시간이 걸리므로 화면과 저장을 막지 않는 별도 스레드에서 읽는다.
#[tauri::command]
pub async fn list_fonts() -> Result<Vec<crate::fonts::FontFamily>, StorageError> {
    tauri::async_runtime::spawn_blocking(crate::fonts::list)
        .await
        .map_err(|error| StorageError::Other(error.to_string()))?
        .map_err(StorageError::Other)
}

/// 메모를 지운다. 여러 메모를 한 번에 지우며, 하나라도 지울 수 없으면 아무것도 지우지 않는다.
/// 내용은 보관 기간 동안 남아 있어 되돌릴 수 있다.
///
/// 독립 창에서 열려 있는 메모는 그 창을 먼저 닫는다. 창은 닫히기 전에 변경을 저장하고, 저장하지 못하면
/// 닫히지 않는다. 닫히지 않은 창이 있으면 아무것도 지우지 않고 그 메모의 식별자를 돌려준다.
/// 모두 지웠으면 빈 목록을 돌려준다.
#[tauri::command]
pub async fn delete_notes(
    app: AppHandle,
    storage: State<'_, Storage>,
    ids: Vec<String>,
) -> Result<Vec<String>, StorageError> {
    let has_window = |id: &String| app.get_webview_window(&note_window_label(id)).is_some();
    let open: Vec<String> = ids.iter().filter(|id| has_window(id)).cloned().collect();
    close_note_windows(&app, &open).await;
    let blocked: Vec<String> = open.iter().filter(|id| has_window(id)).cloned().collect();
    if !blocked.is_empty() {
        reopen_note_windows(&app, &storage, &open).await;
        return Ok(blocked);
    }
    if let Err(error) = storage.delete_notes(ids, open.clone()).await {
        // 지우지 못했으면 닫은 창을 다시 연다.
        reopen_note_windows(&app, &storage, &open).await;
        return Err(error);
    }
    // 지운 메모의 할 일은 캘린더에 보이지 않는다.
    notify_calendar(&app);
    Ok(Vec::new())
}

/// 지운 메모를 되돌린다. 실제로 되돌린 메모의 식별자를 돌려준다.
/// 지울 때 닫았던 메모 창은 같은 자리에 다시 연다.
#[tauri::command]
pub async fn restore_notes(
    app: AppHandle,
    storage: State<'_, Storage>,
    ids: Vec<String>,
) -> Result<Vec<String>, StorageError> {
    let restored = storage.restore_notes(ids).await?;
    after_restore(&app, &storage, &restored);
    Ok(restored)
}

/// 보관 중인 지운 메모의 수와 보관하는 날 수다.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletedNotesInfo {
    #[serde(flatten)]
    counts: DeletedNotes,
    keep_days: u32,
}

#[tauri::command]
pub async fn deleted_notes(storage: State<'_, Storage>) -> Result<DeletedNotesInfo, StorageError> {
    Ok(DeletedNotesInfo {
        counts: storage.deleted_notes()?,
        keep_days: KEEP_DELETED_DAYS,
    })
}

/// 보관 중인 지운 메모를 모두 되돌린다. 되돌린 수를 돌려준다.
#[tauri::command]
pub async fn restore_deleted_notes(
    app: AppHandle,
    storage: State<'_, Storage>,
) -> Result<usize, StorageError> {
    let restored = storage.restore_deleted_notes().await?;
    after_restore(&app, &storage, &restored);
    notify_main_window(&app);
    Ok(restored.len())
}

/// 보관 중인 지운 메모를 모두 완전히 지운다. 지운 수를 돌려준다. 되돌릴 수 없다.
/// 화면이 사용자에게 확인을 받은 뒤에만 부른다.
#[tauri::command]
pub async fn purge_deleted_notes(
    app: AppHandle,
    storage: State<'_, Storage>,
) -> Result<usize, StorageError> {
    let purged = storage.purge_deleted_notes().await?;
    // 지운 메모에 연결되어 있던 일정은 연결만 끊긴다.
    notify_calendar(&app);
    Ok(purged)
}

/// 메모 창에 닫기를 요청하고 닫히기를 기다린다. 창은 사용자가 닫을 때와 같이 변경을 저장한 뒤에 닫힌다.
/// 저장하지 못한 창은 닫히지 않으므로 정해진 시간만 기다린다.
async fn close_note_windows(app: &AppHandle, ids: &[String]) {
    for id in ids {
        if let Some(window) = app.get_webview_window(&note_window_label(id)) {
            let _ = window.close();
        }
    }
    let deadline = Instant::now() + CLOSE_WAIT;
    while Instant::now() < deadline
        && ids
            .iter()
            .any(|id| app.get_webview_window(&note_window_label(id)).is_some())
    {
        tokio::time::sleep(CLOSE_POLL).await;
    }
}

/// 지우려고 닫았던 메모 창을 다시 연다. 아직 열려 있는 창은 그대로 둔다. 실패한 창은 건너뛴다.
async fn reopen_note_windows(app: &AppHandle, storage: &Storage, ids: &[String]) {
    for id in ids {
        if app.get_webview_window(&note_window_label(id)).is_some() {
            continue;
        }
        let Ok(note) = storage.get_note(id) else {
            continue;
        };
        let state = storage.get_note_window(id).ok().flatten();
        if open_note_window_for(app, id, &note.color, state.as_ref()).is_ok() {
            let _ = storage.set_note_window_open(id.clone(), true).await;
        }
    }
}

/// 되돌린 메모 가운데 지울 때 창이 열려 있던 메모의 창을 다시 열고, 캘린더를 다시 그리게 한다.
fn after_restore(app: &AppHandle, storage: &Storage, restored: &[String]) {
    if restored.is_empty() {
        return;
    }
    for state in storage
        .list_open_note_windows()
        .unwrap_or_default()
        .iter()
        .filter(|state| restored.contains(&state.note_id))
    {
        let color = storage
            .get_note(&state.note_id)
            .map(|note| note.color)
            .unwrap_or_default();
        let _ = open_note_window_for(app, &state.note_id, &color, Some(state));
    }
    // 되돌린 메모의 할 일이 캘린더에 다시 보인다.
    notify_calendar(app);
}
