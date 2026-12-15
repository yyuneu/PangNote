//! 프론트엔드에서 호출하는 Tauri Command다. 입력을 저장소 모듈과 창 관리 함수에 전달한다.

use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

use crate::autostart;
use crate::shortcut;
use crate::storage::{
    BackupInfo, CALENDAR_WIDGET, CalendarItem, CustomPaper, CustomPaperInput, DeletedNotes, Event,
    EventInput, Folder, HistoryEntry, HistoryInput, KEEP_DELETED_DAYS, ListFilter, Note,
    NoteCounts, NoteSummary, NoteVersion, NoteVersionDetail, NoteWindowState, PaperRef,
    PrinterPreset, PrinterPresetInput, SENECA_WIDGET, SaveNote, SaveResult, Scope, SenecaData,
    Storage, StorageError, TaskChange, TaskPatch, WidgetWindowState, WindowGeometry,
};
use crate::taskbar::{self, TaskbarPolicy};

/// 한 번에 조회할 수 있는 메모 요약의 최대 개수다.
const MAX_LIST_LIMIT: u32 = 200;

pub const MAIN_WINDOW: &str = "main";
/// 독립 메모 창의 라벨 접두어다. 라벨은 `note-{메모 ID}` 형식이다.
pub const NOTE_WINDOW_PREFIX: &str = "note-";
/// 독립 캘린더 위젯 창의 라벨이다. 창은 하나만 연다.
pub const CALENDAR_WINDOW: &str = "calendar";
/// 캘린더 위젯을 창마다 따로 묶을 때 앱 사용자 모델 ID의 끝에 붙는 이름이다.
const CALENDAR_WINDOW_ID: &str = "widget";
/// 세네카 계산기 창의 라벨이다. 창은 하나만 연다.
pub const SENECA_WINDOW: &str = "seneca";
/// 세네카 계산기를 창마다 따로 묶을 때 앱 사용자 모델 ID의 끝에 붙는 이름이다.
const SENECA_WINDOW_ID: &str = "widget";

/// 다른 창에서 메모가 만들어지거나 저장되었음을 메모 관리 창에 알리는 이벤트다.
const NOTES_CHANGED: &str = "notes-changed";
/// 메모의 색상이 바뀌었음을 모든 창에 알리는 이벤트다.
const NOTE_COLOR_CHANGED: &str = "note-color-changed";
/// 메모의 글꼴이 바뀌었음을 모든 창에 알리는 이벤트다. 같은 메모를 보여 주는 창이 본문의 글꼴을 맞춘다.
const NOTE_FONT_CHANGED: &str = "note-font-changed";
/// 작업 표시줄 설정이 바뀌었음을 모든 창에 알리는 이벤트다. 페이로드는 바뀐 설정이다.
const TASKBAR_POLICY_CHANGED: &str = "taskbar-policy-changed";
/// 백업으로 되돌렸음을 메모 관리 창과 캘린더 위젯에 알리는 이벤트다. 받은 창은 화면을 다시 불러온다.
const DATA_RESTORED: &str = "data-restored";
/// 캘린더에 보이는 할 일이나 일정이 바뀌었음을 모든 창에 알리는 이벤트다. 캘린더를 보여 주는 창이 다시 읽는다.
const CALENDAR_CHANGED: &str = "calendar-changed";
/// 캘린더에서 메모의 문단을 바꿨음을 모든 창에 알리는 이벤트다. 페이로드는 적용한 변경이다.
/// 그 메모를 편집 중인 창이 같은 변경을 자기 문서에 적용한다.
const NOTE_TASK_PATCHED: &str = "note-task-patched";
/// 메모 창이 새로 열렸음을 모든 창에 알리는 이벤트다. 페이로드는 메모 ID다.
/// 메모 관리 창은 이 메모를 편집하지 않도록 바로 막고, 메모 창은 새 메모 바로가기의 아이콘을 맡을 창을 다시 정한다.
const NOTE_WINDOW_OPENED: &str = "note-window-opened";

/// WebView의 브라우저 단축키(F5·Ctrl+R 새로 고침, Ctrl+P 인쇄, Ctrl+F 찾기, F12 개발자 도구 등)를 켤지다.
/// 배포판에서는 끈다. 창을 새로 고치면 아직 저장하지 못한 입력과 조합 중인 한글이 사라진다.
/// 복사, 붙여넣기, 실행 취소 같은 편집 키는 이 설정과 상관없이 동작한다.
const BROWSER_KEYS: bool = cfg!(debug_assertions);
/// 모든 창의 WebView에 넘기는 브라우저 인자다. 처음 두 기능 끄기는 Tauri(wry)의 기본값이고 그대로 둔다.
///
/// `--process-per-site`는 같은 앱 주소의 창들이 화면 프로세스(renderer) 하나를 함께 쓰게 한다. 창마다 프로세스를
/// 따로 띄우면 창 하나에 약 30 MB가 더 든다. 2026-12-06 측정에서 메모 관리 창과 메모 창 다섯 개가 543 MB에서
/// 399 MB로 줄었다. 대신 한 창의 무거운 작업이 다른 창의 그리기를 잠깐 늦출 수 있고, 화면 프로세스가 죽으면
/// 모든 창의 화면이 함께 멈춘다. 저장은 Rust 쪽에서 하므로 이미 보낸 저장은 잃지 않는다.
///
/// WebView2는 같은 데이터 폴더의 창이 모두 같은 인자를 써야 만들어진다. 창을 더하면 이 값을 그대로 쓴다.
///
/// GPU 쪽 인자는 쓰지 않는다. 2026-12-15 측정에서 `--disable-gpu-rasterization`은 커밋 크기를 약 45 MB 줄였으나
/// 작업 관리자에 보이는 메모리(전용 작업 집합)는 그대로였다. `--enable-low-end-device-mode`,
/// `--force-gpu-mem-available-mb`, `--num-raster-threads`도 전용 작업 집합을 줄이지 못했다.
const BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --process-per-site";

/// 창을 만들 때 넘기는 브라우저 인자다. 측정용 빌드에서는 환경 변수로 받은 인자를 덧붙여 인자별 영향을 비교한다.
fn browser_args() -> String {
    #[cfg(feature = "bench")]
    if let Ok(extra) = std::env::var(crate::bench::BROWSER_ARGS_ENV) {
        return format!("{BROWSER_ARGS} {extra}");
    }
    BROWSER_ARGS.to_string()
}
const NOTE_WINDOW_SIZE: (f64, f64) = (420.0, 520.0);
const NOTE_WINDOW_MIN_SIZE: (f64, f64) = (260.0, 200.0);
const CALENDAR_WINDOW_SIZE: (f64, f64) = (540.0, 300.0);
/// 좁은 기본형과 미니형에서도 달력의 여섯째 주가 잘리지 않는 크기다.
const CALENDAR_WINDOW_MIN_SIZE: (f64, f64) = (230.0, 290.0);
const SENECA_WINDOW_SIZE: (f64, f64) = (440.0, 760.0);
const SENECA_WINDOW_MIN_SIZE: (f64, f64) = (360.0, 420.0);
/// 위젯 창의 크기를 화면에서 정할 때 받아들이는 가장 큰 값이다.
const WIDGET_WINDOW_MAX_SIZE: (f64, f64) = (1600.0, 1200.0);
/// 위젯 창이 일정 창을 띄우는 동안 차지하는 크기다. 일정 창과 그 안의 날짜 선택 창이 들어간다.
const WIDGET_DIALOG_ROOM: (f64, f64) = (420.0, 660.0);

/// 일정 창을 띄우느라 키운 위젯 창의 원래 위치와 크기다. 키우지 않았으면 비어 있다.
#[derive(Default)]
pub struct WidgetRoom(Mutex<Option<WindowGeometry>>);

impl WidgetRoom {
    fn get(&self) -> Option<WindowGeometry> {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn take(&self) -> Option<WindowGeometry> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }

    fn set(&self, geometry: WindowGeometry) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(geometry);
    }
}
/// 저장된 위치가 화면 안에 있는지 확인할 때 창의 왼쪽 위에서 안쪽으로 들어간 지점을 본다.
const VISIBLE_INSET: (i32, i32) = (60, 20);
/// 창은 숨긴 채 만들고 화면이 내용을 그린 뒤 스스로 보이게 한다. 화면이 실패해도 이 시간이 지나면 보이게 한다.
const REVEAL_FALLBACK: Duration = Duration::from_millis(2500);
/// 지우려는 메모의 창이 닫히기를 기다리는 시간이다. 창은 닫히기 전에 변경을 저장한다.
const CLOSE_WAIT: Duration = Duration::from_millis(3000);
/// 창이 닫혔는지 확인하는 간격이다.
const CLOSE_POLL: Duration = Duration::from_millis(25);

/// 메모 창의 바탕색이다. 화면의 기본 메모 색(`--note-body`)과 같다. 창이 보이는 순간 흰 화면이 비치지 않게 한다.
/// 사용자가 바꾼 색과 내 색 칸의 값은 화면만 알고 있으므로 기본값을 쓴다. 창은 내용을 그린 뒤에 보이므로 차이가 드러나지 않는다.
fn note_background(color: &str) -> Color {
    match color {
        "rose" => Color(0xf5, 0xd5, 0xce, 0xff),
        "butter" => Color(0xf4, 0xd7, 0xb0, 0xff),
        "sage" => Color(0xc1, 0xc9, 0xa1, 0xff),
        "sky" => Color(0xbf, 0xd4, 0xe3, 0xff),
        "white" => Color(0xe6, 0xdb, 0xd1, 0xff),
        "whiteblue" => Color(0xf0, 0xf0, 0xf0, 0xff),
        _ => Color(0xd9, 0xc3, 0xd6, 0xff),
    }
}

/// 화면이 보이게 하지 못한 경우를 대비해 일정 시간 뒤에 창을 보이게 한다.
/// 메모가 담긴 창이 보이지 않는 채로 남지 않게 하기 위함이다.
fn reveal_later(window: WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_FALLBACK);
        if window.is_visible().is_ok_and(|visible| !visible) {
            let _ = window.show();
        }
    });
}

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
    if let Err(error) = storage.restore_backup(file_name).await {
        // 덮어쓴 뒤의 단계에서 실패했을 수 있다. 창이 덮어쓰기 전의 내용을 보이지 않게 다시 불러오게 한다.
        notify_restored(&app);
        return Err(error);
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
    let _ = app.emit_to(MAIN_WINDOW, DATA_RESTORED, ());
    let _ = app.emit_to(CALENDAR_WINDOW, DATA_RESTORED, ());
    let _ = app.emit_to(SENECA_WINDOW, DATA_RESTORED, ());
    notify_calendar(app);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    backup_dir: String,
    /// 이 실행에서 시작 프로그램 등록을 다루는지 여부다. 개발 중에는 다루지 않는다.
    autostart_managed: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle, storage: State<'_, Storage>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        backup_dir: storage.backup_dir().display().to_string(),
        autostart_managed: autostart::target().1,
    }
}

/// Windows를 켤 때 앱을 자동으로 실행할지 여부다.
#[tauri::command]
pub async fn get_autostart(storage: State<'_, Storage>) -> Result<bool, StorageError> {
    Ok(autostart_enabled(&storage))
}

#[tauri::command]
pub async fn set_autostart(storage: State<'_, Storage>, enabled: bool) -> Result<(), StorageError> {
    storage
        .set_setting(
            autostart::SETTING_KEY.into(),
            if enabled { "1" } else { "0" }.into(),
        )
        .await?;
    autostart::apply(enabled).map_err(StorageError::Other)
}

/// 설정에 저장된 자동 시작 여부다. 값이 없으면 켜진 것으로 본다.
pub fn autostart_enabled(storage: &Storage) -> bool {
    !matches!(
        storage
            .get_setting(autostart::SETTING_KEY)
            .ok()
            .flatten()
            .as_deref(),
        Some("0")
    )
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

/// 작업 표시줄 설정을 반환한다.
#[tauri::command]
pub fn get_taskbar_policy(storage: State<'_, Storage>) -> TaskbarPolicy {
    TaskbarPolicy::load(&storage)
}

/// 작업 표시줄 설정을 저장하고 열려 있는 위젯 창에 바로 적용한다. 창마다 아이콘을 다시 그리도록 알린다.
#[tauri::command]
pub async fn set_taskbar_policy(
    app: AppHandle,
    storage: State<'_, Storage>,
    policy: TaskbarPolicy,
) -> Result<(), StorageError> {
    let value =
        serde_json::to_string(&policy).map_err(|error| StorageError::Other(error.to_string()))?;
    let before = TaskbarPolicy::load(&storage);
    storage
        .set_setting(taskbar::SETTING_KEY.to_owned(), value)
        .await?;
    for (label, window) in app.webview_windows() {
        if let Some(note_id) = label.strip_prefix(NOTE_WINDOW_PREFIX) {
            taskbar::reapply(&window, before, policy, taskbar::NOTE_KIND, note_id);
        } else if label == CALENDAR_WINDOW {
            taskbar::reapply(
                &window,
                before,
                policy,
                taskbar::CALENDAR_KIND,
                CALENDAR_WINDOW_ID,
            );
        } else if label == SENECA_WINDOW {
            taskbar::reapply(
                &window,
                before,
                policy,
                taskbar::SENECA_KIND,
                SENECA_WINDOW_ID,
            );
        }
    }
    let _ = app.emit(TASKBAR_POLICY_CHANGED, policy);
    Ok(())
}

/// 호출한 창의 큰 아이콘(작업 표시줄, 창 전환 화면)을 바꾼다. 그림은 화면이 테마 색으로 그려 넘긴다.
#[tauri::command]
pub fn set_taskbar_icon(
    app: AppHandle,
    window: tauri::Window,
    webview: tauri::Webview,
    icon: tauri::image::JsImage,
) -> Result<(), StorageError> {
    let resources = webview.resources_table();
    let image = icon.into_img(&resources).map_err(window_error)?;
    taskbar::set_icon(&app, &window, image.rgba(), image.width(), image.height())
        .map_err(StorageError::Other)
}

/// 아이콘을 바꿀 바로가기의 종류다.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShortcutKind {
    Main,
    Calendar,
    Seneca,
    /// 새 메모 바로가기다.
    Note,
}

/// 바로가기 한 종류에 쓸 크기별 아이콘이다. `images`가 없으면 기본 아이콘으로 되돌린다.
#[derive(serde::Deserialize)]
pub struct ShortcutIcon {
    kind: ShortcutKind,
    images: Option<Vec<tauri::image::JsImage>>,
}

/// 받은 그림을 정사각형 아이콘 그림으로 바꾼다.
fn shortcut_images(
    resources: &tauri::ResourceTable,
    icons: Option<Vec<tauri::image::JsImage>>,
) -> Result<Option<Vec<shortcut::IconImage>>, StorageError> {
    let Some(icons) = icons else {
        return Ok(None);
    };
    let mut images = Vec::with_capacity(icons.len());
    for icon in icons {
        let image = icon.into_img(resources).map_err(window_error)?;
        if image.width() != image.height() {
            return Err(StorageError::Other("아이콘은 정사각형이어야 해요.".into()));
        }
        images.push(shortcut::IconImage {
            size: image.width(),
            rgba: image.rgba().to_vec(),
        });
    }
    Ok(Some(images))
}

/// 시작 메뉴와 바탕화면의 앱·위젯·새 메모 바로가기 아이콘을 바꾼다. `icons`에 있는 종류만 다루고, 그림이 없는
/// 종류는 기본 아이콘으로 되돌린다. 기본 아이콘은 메인 앱이 실행 파일의 아이콘, 위젯과 새 메모가 설치 폴더의
/// `icons/widget-종류.ico`다. 설치한 앱의 창 단추와 작업 표시줄에 고정한 단추는 이 바로가기의 아이콘을 쓴다.
/// 창마다 자기 종류만 넘긴다. 위젯은 위젯에 정한 색으로, 메모 창은 메모의 색으로 그린다.
#[tauri::command]
pub async fn set_app_shortcut_icon(
    app: AppHandle,
    webview: tauri::Webview,
    storage: State<'_, Storage>,
    icons: Vec<ShortcutIcon>,
) -> Result<(), StorageError> {
    // 설치 파일이 바로가기에 적는 경로와 같게 긴 경로 접두어를 뗀다
    let resource_icons = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| taskbar::plain_path(&dir).join("icons"));
    let widget = |kind: &str, arguments: String, images| shortcut::Target {
        arguments,
        default_icon: resource_icons
            .as_ref()
            .map(|dir| dir.join(format!("widget-{kind}.ico")))
            .filter(|path| path.is_file())
            .map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_default(),
        images,
    };
    let targets = {
        let resources = webview.resources_table();
        let mut targets = Vec::with_capacity(icons.len());
        for icon in icons {
            let images = shortcut_images(&resources, icon.images)?;
            targets.push(match icon.kind {
                ShortcutKind::Main => shortcut::Target {
                    arguments: String::new(),
                    default_icon: String::new(),
                    images,
                },
                ShortcutKind::Calendar => widget(
                    taskbar::CALENDAR_KIND,
                    format!("{}{}", taskbar::WIDGET_ARG_PREFIX, taskbar::CALENDAR_KIND),
                    images,
                ),
                ShortcutKind::Seneca => widget(
                    taskbar::SENECA_KIND,
                    format!("{}{}", taskbar::WIDGET_ARG_PREFIX, taskbar::SENECA_KIND),
                    images,
                ),
                ShortcutKind::Note => {
                    widget(taskbar::NOTE_KIND, taskbar::NEW_NOTE_ARG.to_owned(), images)
                }
            });
        }
        targets
    };
    if targets.is_empty() {
        return Ok(());
    }
    let data_dir = storage
        .backup_dir()
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| StorageError::Other("데이터 폴더를 찾지 못했어요.".into()))?;
    let exe = std::env::current_exe().map_err(|error| StorageError::Other(error.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || {
        shortcut::apply(&data_dir, &exe, &targets, &shortcut::link_dirs())
    })
    .await
    .map_err(|error| StorageError::Other(error.to_string()))?
    .map(|_| ())
    .map_err(StorageError::Other)
}

/// 메모를 독립 창으로 연다. 이미 열려 있으면 그 창을 앞으로 가져온다.
#[tauri::command]
pub async fn open_note_window(
    app: AppHandle,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), StorageError> {
    show_note_window(&app, &storage, &id).await
}

/// 저장된 메모를 독립 창으로 열고, 앱을 다시 실행했을 때 다시 열도록 기록한다.
async fn show_note_window(
    app: &AppHandle,
    storage: &Storage,
    id: &str,
) -> Result<(), StorageError> {
    // 저장된 메모의 식별자만 창 라벨과 주소에 사용한다. 지운 메모는 열지 않는다.
    let note = storage.get_note(id)?;
    if note.deleted_at.is_some() {
        return Err(StorageError::NotFound);
    }
    let state = storage.get_note_window(&note.id)?;
    open_note_window_for(app, &note.id, &note.color, state.as_ref()).map_err(window_error)?;
    storage.set_note_window_open(note.id, true).await
}

/// 새 메모를 만들어 바탕화면 메모 창으로 띄운다. 메모 창의 + 버튼과 같다.
pub async fn open_new_note_window(app: &AppHandle) -> Result<(), StorageError> {
    let storage = app.state::<Storage>();
    let note = storage.create_note(None).await?;
    let opened = match open_note_window_for(app, &note.id, &note.color, None) {
        Ok(()) => storage.set_note_window_open(note.id, true).await,
        Err(error) => Err(window_error(error)),
    };
    // 창을 열지 못해도 메모는 만들어졌으므로 목록을 새로 고친다.
    notify_main_window(app);
    opened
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

/// 호출한 독립 메모 창의 저장된 상태를 반환한다.
#[tauri::command]
pub async fn note_window_state(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<Option<NoteWindowState>, StorageError> {
    storage.get_note_window(note_id_of(&window)?)
}

/// 호출한 독립 메모 창을 다른 창 위에 항상 표시할지 정한다.
#[tauri::command]
pub async fn set_note_window_pinned(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    pinned: bool,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    window.set_always_on_top(pinned).map_err(window_error)?;
    storage.set_note_window_pinned(note_id, pinned).await
}

/// 호출한 독립 메모 창의 현재 위치와 크기를 저장한다.
#[tauri::command]
pub async fn save_note_window_geometry(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    match current_geometry(&window)? {
        Some(geometry) => storage.set_note_window_geometry(note_id, geometry).await,
        None => Ok(()),
    }
}

/// 사용자가 독립 메모 창을 닫았음을 기록한다. 다음 실행 때 이 창을 다시 열지 않는다.
#[tauri::command]
pub async fn mark_note_window_closed(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    quitting: State<'_, crate::tray::Quitting>,
) -> Result<(), StorageError> {
    let note_id = note_id_of(&window)?.to_owned();
    // 알림 영역의 "종료"로 닫히는 창은 다음 실행에 다시 열도록 그대로 둔다.
    if quitting.is_set() {
        return Ok(());
    }
    storage.set_note_window_open(note_id, false).await
}

/// 독립 캘린더 위젯을 연다. 이미 열려 있으면 그 창을 앞으로 가져온다.
#[tauri::command]
pub async fn open_calendar_widget(app: AppHandle) -> Result<(), StorageError> {
    show_calendar_widget(&app).await
}

/// 호출한 위젯 창의 저장된 상태를 반환한다.
#[tauri::command]
pub async fn widget_window_state(
    window: WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<WidgetWindowState, StorageError> {
    storage.get_widget_window(widget_kind_of(&window)?)
}

/// 호출한 위젯 창을 다른 창 위에 항상 표시할지 정한다.
#[tauri::command]
pub async fn set_widget_window_pinned(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    pinned: bool,
) -> Result<(), StorageError> {
    let kind = widget_kind_of(&window)?;
    window.set_always_on_top(pinned).map_err(window_error)?;
    storage.set_widget_window_pinned(kind, pinned).await
}

/// 호출한 위젯 창의 현재 위치와 크기를 저장한다.
///
/// 일정 창을 띄우느라 키워 둔 동안에는 키우기 전의 위치와 크기를 저장한다. 그대로 앱을 끝내도
/// 다음 실행 때 위젯이 원래 크기로 열린다.
#[tauri::command]
pub async fn save_widget_window_geometry(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    room: State<'_, WidgetRoom>,
) -> Result<(), StorageError> {
    let kind = widget_kind_of(&window)?;
    // 키워 둔 크기를 기억하는 것은 캘린더 위젯뿐이다. 다른 위젯의 크기로 저장하지 않는다.
    let kept = (kind == CALENDAR_WIDGET).then(|| room.get()).flatten();
    let geometry = match kept {
        Some(before) => Some(before),
        None => current_geometry(&window)?,
    };
    match geometry {
        Some(geometry) => storage.set_widget_window_geometry(kind, geometry).await,
        None => Ok(()),
    }
}

/// 위젯 창의 안쪽 크기를 바꾼다. 위젯의 종류를 바꿨을 때 그 종류의 크기로 맞추는 데 쓴다.
/// 커진 창이 화면의 오른쪽이나 아래로 넘어가면 넘어간 만큼 안으로 옮긴다.
#[tauri::command]
pub fn resize_widget_window(
    window: WebviewWindow,
    room: State<'_, WidgetRoom>,
    width: f64,
    height: f64,
) -> Result<(), StorageError> {
    require_calendar_window(&window)?;
    if !width.is_finite() || !height.is_finite() {
        return Err(StorageError::Other("창의 크기가 올바르지 않아요.".into()));
    }
    // 일정 창을 띄우느라 키워 둔 상태였다면 되돌릴 값을 버린다. 새 크기가 원래 크기가 된다.
    room.take();
    let size = LogicalSize::new(
        width.clamp(CALENDAR_WINDOW_MIN_SIZE.0, WIDGET_WINDOW_MAX_SIZE.0),
        height.clamp(CALENDAR_WINDOW_MIN_SIZE.1, WIDGET_WINDOW_MAX_SIZE.1),
    );
    let scale = window.scale_factor().map_err(window_error)?;
    resize_on_monitor(&window, size.to_physical(scale)).map_err(window_error)
}

/// 일정 창이 들어가도록 위젯 창을 키운다. 이미 충분히 크거나 벌써 키워 두었으면 아무것도 하지 않는다.
/// 키우기 전의 위치와 크기는 기억해 두었다가 `restore_widget_window`에서 되돌린다.
#[tauri::command]
pub fn expand_widget_window(
    window: WebviewWindow,
    room: State<'_, WidgetRoom>,
) -> Result<(), StorageError> {
    require_calendar_window(&window)?;
    if room.get().is_some() {
        return Ok(());
    }
    let Some(before) = current_geometry(&window)? else {
        return Ok(());
    };
    let scale = window.scale_factor().map_err(window_error)?;
    let needed: PhysicalSize<u32> =
        LogicalSize::new(WIDGET_DIALOG_ROOM.0, WIDGET_DIALOG_ROOM.1).to_physical(scale);
    if before.width >= needed.width && before.height >= needed.height {
        return Ok(());
    }
    let size = PhysicalSize::new(
        before.width.max(needed.width),
        before.height.max(needed.height),
    );
    room.set(before);
    if let Err(error) = resize_on_monitor(&window, size) {
        room.take();
        return Err(window_error(error));
    }
    Ok(())
}

/// 일정 창을 닫은 뒤 위젯 창을 키우기 전의 위치와 크기로 되돌린다. 키운 적이 없으면 아무것도 하지 않는다.
#[tauri::command]
pub fn restore_widget_window(
    window: WebviewWindow,
    room: State<'_, WidgetRoom>,
) -> Result<(), StorageError> {
    require_calendar_window(&window)?;
    let Some(before) = room.take() else {
        return Ok(());
    };
    window
        .set_size(PhysicalSize::new(before.width, before.height))
        .map_err(window_error)?;
    window
        .set_position(PhysicalPosition::new(before.x, before.y))
        .map_err(window_error)
}

/// 사용자가 위젯 창을 닫았음을 기록한다. 다음 실행 때 이 창을 다시 열지 않는다.
#[tauri::command]
pub async fn mark_widget_window_closed(
    window: WebviewWindow,
    storage: State<'_, Storage>,
    quitting: State<'_, crate::tray::Quitting>,
) -> Result<(), StorageError> {
    let kind = widget_kind_of(&window)?;
    // 알림 영역의 "종료"로 닫히는 창은 다음 실행에 다시 열도록 그대로 둔다.
    if quitting.is_set() {
        return Ok(());
    }
    storage.set_widget_window_open(kind, false).await
}

/// 세네카 계산기를 연다. 이미 열려 있으면 그 창을 앞으로 가져온다.
#[tauri::command]
pub async fn open_seneca_widget(app: AppHandle) -> Result<(), StorageError> {
    show_seneca_widget(&app).await
}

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

/// 메모 관리 창을 앞으로 가져온다. 닫혀 있으면 다시 만든다.
#[tauri::command]
pub async fn open_main_window(app: AppHandle) -> Result<(), StorageError> {
    show_main_window(&app).map_err(window_error)
}

/// 메모 관리 창을 앞으로 가져온다. 없으면 설정에 정의된 모양으로 만든다.
///
/// 메모 관리 창은 앱이 시작할 때 자동으로 만들어지지 않는다. PC를 켤 때 실행된 경우에는
/// 메모 창만 열어야 하기 때문이다.
pub fn show_main_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
    else {
        return Err(tauri::Error::WindowNotFound);
    };
    // 설정에서 숨긴 채 만든다. 화면이 첫 내용을 그린 뒤 보이게 한다.
    let mut config = config.clone();
    config.browser_accelerator_keys = BROWSER_KEYS;
    config.additional_browser_args = Some(browser_args());
    let window = WebviewWindowBuilder::from_config(app, &config)?.build()?;
    reveal_later(window);
    Ok(())
}

/// 독립 메모 창을 만든다. 저장된 상태가 있으면 위치, 크기, 항상 위 고정 여부를 되돌린다.
///
/// 창은 숨긴 채 만들고 위치와 크기를 맞춘 뒤, 화면이 내용을 그리면 보이게 한다.
/// 기본 위치에 빈 창이 먼저 보였다가 옮겨지는 현상을 막는다.
pub fn open_note_window_for(
    app: &AppHandle,
    note_id: &str,
    color: &str,
    state: Option<&NoteWindowState>,
) -> tauri::Result<()> {
    let label = note_window_label(note_id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let policy = TaskbarPolicy::load(&app.state::<Storage>());
    let url = WebviewUrl::App(format!("index.html?note={note_id}").into());
    let window = WebviewWindowBuilder::new(app, label, url)
        .title("pangnote")
        .inner_size(NOTE_WINDOW_SIZE.0, NOTE_WINDOW_SIZE.1)
        .min_inner_size(NOTE_WINDOW_MIN_SIZE.0, NOTE_WINDOW_MIN_SIZE.1)
        .decorations(false)
        // 메모 창을 작업 표시줄에 표시할지는 설정이 정한다. 기본은 메모 관리 창과 구분해 표시하는 것이다.
        .skip_taskbar(!policy.note)
        .always_on_top(state.is_some_and(|state| state.pinned))
        .visible(false)
        .background_color(note_background(color))
        .browser_accelerator_keys(BROWSER_KEYS)
        .additional_browser_args(&browser_args())
        .build()?;
    // 창이 보이기 전에 작업 표시줄에서 묶이는 방식을 정한다.
    taskbar::assign(&window, policy, taskbar::NOTE_KIND, note_id);
    let _ = app.emit(NOTE_WINDOW_OPENED, note_id);

    place(&window, state.and_then(|state| state.geometry))?;
    reveal_later(window);
    Ok(())
}

/// 시작 메뉴 바로가기나 작업 표시줄에 고정한 단추로 앱을 실행했을 때 그 창을 연다. 앱 시작과 두 번째 실행이 함께 쓴다.
/// 여는 일은 저장을 기다리므로 따로 실행한다. 열지 못해도 앱은 계속 실행한다.
///
/// 고정한 메모가 지워졌거나 없으면 메모 관리 창을 연다. 아무 창도 열리지 않아 앱만 떠 있지 않게 하기 위함이다.
pub fn show_launch_later(app: &AppHandle, launch: taskbar::Launch) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let opened = match launch {
            taskbar::Launch::Widget(taskbar::CALENDAR_KIND) => show_calendar_widget(&app).await,
            taskbar::Launch::Widget(_) => show_seneca_widget(&app).await,
            taskbar::Launch::NewNote => open_new_note_window(&app).await,
            taskbar::Launch::Note(id) => show_note_window(&app, &app.state::<Storage>(), &id).await,
        };
        if opened.is_err() {
            let _ = show_main_window(&app);
        }
    });
}

/// 캘린더 위젯을 열고, 앱을 다시 실행했을 때 다시 열도록 기록한다. 명령과 알림 영역의 메뉴가 함께 쓴다.
/// 사용자가 새로 띄우는 것이므로 기본형으로 시작한다.
pub async fn show_calendar_widget(app: &AppHandle) -> Result<(), StorageError> {
    let storage = app.state::<Storage>();
    let state = storage.get_widget_window(CALENDAR_WIDGET)?;
    open_calendar_widget_for(app, &state, WidgetStart::Fresh).map_err(window_error)?;
    storage.set_widget_window_open(CALENDAR_WIDGET, true).await
}

/// 캘린더 위젯 창을 여는 경우다.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum WidgetStart {
    /// 지난 실행에서 열려 있던 위젯을 되살린다. 종류, 위치, 크기를 그대로 되돌린다.
    Restore,
    /// 사용자가 새로 띄운다. 기본형과 그 크기로 시작하고 위치만 되돌린다.
    Fresh,
}

/// 캘린더 위젯 창을 만든다. 저장된 위치, 크기, 항상 위 고정 여부를 되돌린다.
/// 이미 열려 있으면 그 창을 그대로 앞으로 가져온다.
///
/// 메모 창과 같은 방식으로 숨긴 채 만들고 화면이 내용을 그리면 보이게 한다.
/// 바탕을 비치게 할 수 있도록 투명한 창으로 만든다. 바탕색과 투명도는 화면이 칠한다.
pub fn open_calendar_widget_for(
    app: &AppHandle,
    state: &WidgetWindowState,
    start: WidgetStart,
) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(CALENDAR_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let policy = TaskbarPolicy::load(&app.state::<Storage>());
    // 새로 띄울 때는 화면이 저장된 종류 대신 기본형으로 시작하도록 주소로 알린다.
    let url = WebviewUrl::App(
        match start {
            WidgetStart::Restore => "index.html?widget=calendar",
            WidgetStart::Fresh => "index.html?widget=calendar&start=basic",
        }
        .into(),
    );
    let window = WebviewWindowBuilder::new(app, CALENDAR_WINDOW, url)
        .title("pangnote 캘린더")
        .inner_size(CALENDAR_WINDOW_SIZE.0, CALENDAR_WINDOW_SIZE.1)
        .min_inner_size(CALENDAR_WINDOW_MIN_SIZE.0, CALENDAR_WINDOW_MIN_SIZE.1)
        .decorations(false)
        .transparent(true)
        // 창의 그림자를 켜 두면 Windows가 네모난 테두리와 그림자를 그려 둥근 모서리 밖으로 드러난다.
        .shadow(false)
        .skip_taskbar(!policy.calendar)
        .always_on_top(state.pinned)
        .visible(false)
        .browser_accelerator_keys(BROWSER_KEYS)
        .additional_browser_args(&browser_args())
        .build()?;
    taskbar::assign(&window, policy, taskbar::CALENDAR_KIND, CALENDAR_WINDOW_ID);
    match start {
        WidgetStart::Restore => place(&window, state.geometry)?,
        WidgetStart::Fresh => place_position(&window, state.geometry)?,
    }
    reveal_later(window);
    Ok(())
}

/// 세네카 계산기를 열고, 앱을 다시 실행했을 때 다시 열도록 기록한다. 명령과 알림 영역의 메뉴가 함께 쓴다.
pub async fn show_seneca_widget(app: &AppHandle) -> Result<(), StorageError> {
    let storage = app.state::<Storage>();
    let state = storage.get_widget_window(SENECA_WIDGET)?;
    open_seneca_widget_for(app, &state).map_err(window_error)?;
    storage.set_widget_window_open(SENECA_WIDGET, true).await
}

/// 세네카 계산기 창을 만든다. 저장된 위치, 크기, 항상 위 고정 여부를 되돌린다.
/// 이미 열려 있으면 그 창을 그대로 앞으로 가져온다. 창은 하나만 만든다.
///
/// 캘린더 위젯과 같은 방식으로 숨긴 채 투명한 창으로 만들고, 화면이 내용을 그리면 보이게 한다.
pub fn open_seneca_widget_for(app: &AppHandle, state: &WidgetWindowState) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(SENECA_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let policy = TaskbarPolicy::load(&app.state::<Storage>());
    let url = WebviewUrl::App("index.html?widget=seneca".into());
    let window = WebviewWindowBuilder::new(app, SENECA_WINDOW, url)
        .title("pangnote 세네카 계산기")
        .inner_size(SENECA_WINDOW_SIZE.0, SENECA_WINDOW_SIZE.1)
        .min_inner_size(SENECA_WINDOW_MIN_SIZE.0, SENECA_WINDOW_MIN_SIZE.1)
        .decorations(false)
        .transparent(true)
        // 창의 그림자를 켜 두면 Windows가 네모난 테두리와 그림자를 그려 둥근 모서리 밖으로 드러난다.
        .shadow(false)
        .skip_taskbar(!policy.seneca)
        .always_on_top(state.pinned)
        .visible(false)
        .browser_accelerator_keys(BROWSER_KEYS)
        .additional_browser_args(&browser_args())
        .build()?;
    taskbar::assign(&window, policy, taskbar::SENECA_KIND, SENECA_WINDOW_ID);
    place(&window, state.geometry)?;
    reveal_later(window);
    Ok(())
}

/// 저장된 위치로만 창을 옮긴다. 크기는 창을 만들 때의 기본 크기를 그대로 둔다.
/// 저장된 크기보다 커진 창이 화면을 넘어가면 넘어간 만큼 안으로 옮긴다.
fn place_position(window: &WebviewWindow, geometry: Option<WindowGeometry>) -> tauri::Result<()> {
    if let Some(geometry) = geometry
        && is_on_screen(window, geometry)
    {
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
        resize_on_monitor(window, window.inner_size()?)?;
    }
    Ok(())
}

/// 저장된 위치와 크기로 창을 옮긴다. 모니터 구성이 바뀌어 저장된 위치가 화면 밖이면 기본 위치에 둔다.
fn place(window: &WebviewWindow, geometry: Option<WindowGeometry>) -> tauri::Result<()> {
    if let Some(geometry) = geometry
        && is_on_screen(window, geometry)
    {
        window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
    }
    Ok(())
}

/// 창의 크기를 바꾸고, 모니터의 작업 영역 밖으로 넘어가면 넘어간 만큼 안으로 옮긴다.
/// 모니터를 알 수 없으면 크기만 바꾼다.
fn resize_on_monitor(window: &WebviewWindow, size: PhysicalSize<u32>) -> tauri::Result<()> {
    window.set_size(size)?;
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let area = monitor.work_area();
    let position = window.outer_position()?;
    // 바깥 위치는 보이지 않는 크기 조절 테두리까지 포함한다. 같은 기준인 바깥 크기로 계산한다.
    let outer = window.outer_size()?;
    let (width, height) = (outer.width.max(size.width), outer.height.max(size.height));
    let x = slide_into(position.x, width, area.position.x, area.size.width);
    let y = slide_into(position.y, height, area.position.y, area.size.height);
    if (x, y) != (position.x, position.y) {
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

/// 한 축에서 창이 화면의 끝을 넘지 않는 시작 위치다. 넘지 않으면 그대로 두고, 창이 화면보다
/// 길면 화면의 시작에 맞춘다. 화면의 시작보다 앞에 걸쳐 둔 창은 옮기지 않는다.
fn slide_into(start: i32, length: u32, screen_start: i32, screen_length: u32) -> i32 {
    let length = i64::from(length);
    let screen_start = i64::from(screen_start);
    let screen_end = screen_start + i64::from(screen_length);
    let start = i64::from(start);
    if start + length <= screen_end {
        return start as i32;
    }
    (screen_end - length).max(screen_start) as i32
}

/// 창의 현재 위치와 크기다. 최소화되었거나 크기가 없으면 저장할 값이 없으므로 `None`이다.
fn current_geometry(window: &WebviewWindow) -> Result<Option<WindowGeometry>, StorageError> {
    // 최소화된 창의 위치는 화면 밖의 값이므로 저장하지 않는다.
    if window.is_minimized().map_err(window_error)? {
        return Ok(None);
    }
    let position = window.outer_position().map_err(window_error)?;
    let size = window.inner_size().map_err(window_error)?;
    if size.width == 0 || size.height == 0 {
        return Ok(None);
    }
    Ok(Some(WindowGeometry {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }))
}

/// 창의 라벨에서 위젯의 종류를 얻는다. 위젯 창이 아니면 거부한다.
fn widget_kind_of(window: &WebviewWindow) -> Result<&'static str, StorageError> {
    match window.label() {
        CALENDAR_WINDOW => Ok(CALENDAR_WIDGET),
        SENECA_WINDOW => Ok(SENECA_WIDGET),
        _ => Err(StorageError::Other("위젯 창에서만 쓸 수 있어요.".into())),
    }
}

/// 캘린더 위젯 창인지 확인한다. 종류에 맞춘 크기 변경과 일정 창을 위한 키우기는 캘린더 위젯만 쓴다.
fn require_calendar_window(window: &WebviewWindow) -> Result<(), StorageError> {
    if window.label() == CALENDAR_WINDOW {
        Ok(())
    } else {
        Err(StorageError::Other(
            "캘린더 위젯 창에서만 쓸 수 있어요.".into(),
        ))
    }
}

fn note_window_label(note_id: &str) -> String {
    format!("{NOTE_WINDOW_PREFIX}{note_id}")
}

/// 창의 라벨에서 메모 식별자를 얻는다. 독립 메모 창이 아니면 거부한다.
fn note_id_of(window: &WebviewWindow) -> Result<&str, StorageError> {
    window
        .label()
        .strip_prefix(NOTE_WINDOW_PREFIX)
        .ok_or_else(|| StorageError::Other("독립 메모 창에서만 쓸 수 있어요.".into()))
}

fn is_on_screen(window: &WebviewWindow, geometry: WindowGeometry) -> bool {
    let point = (geometry.x + VISIBLE_INSET.0, geometry.y + VISIBLE_INSET.1);
    window.available_monitors().is_ok_and(|monitors| {
        monitors.iter().any(|monitor| {
            let origin = monitor.position();
            let size = monitor.size();
            point.0 >= origin.x
                && point.0 < origin.x + size.width as i32
                && point.1 >= origin.y
                && point.1 < origin.y + size.height as i32
        })
    })
}

/// 메모 관리 창이 아닌 창에서 메모가 바뀌면 메모 관리 창이 목록을 다시 읽도록 알린다.
/// 메모 목록이 바뀌었음을 메모 관리 창에 알린다. 창이 닫혀 있으면 아무것도 하지 않는다.
pub fn notify_main_window(app: &AppHandle) {
    let _ = app.emit_to(MAIN_WINDOW, NOTES_CHANGED, ());
}

/// 캘린더에 보이는 내용이 바뀌었음을 모든 창에 알린다. 전송 실패는 무시한다.
pub fn notify_calendar(app: &AppHandle) {
    let _ = app.emit(CALENDAR_CHANGED, ());
}

fn notify_main(source: &WebviewWindow) {
    if source.label() != MAIN_WINDOW {
        // 메모 관리 창이 닫혀 있는 경우의 전송 실패는 무시한다.
        let _ = source.emit_to(MAIN_WINDOW, NOTES_CHANGED, ());
    }
}

fn window_error(error: tauri::Error) -> StorageError {
    StorageError::Other(error.to_string())
}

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

#[cfg(test)]
mod tests {
    use super::slide_into;

    #[test]
    fn 화면_안에_있으면_옮기지_않는다() {
        assert_eq!(slide_into(100, 420, 0, 1920), 100);
        assert_eq!(slide_into(1500, 420, 0, 1920), 1500);
    }

    #[test]
    fn 끝을_넘으면_넘은_만큼_당긴다() {
        assert_eq!(slide_into(1700, 420, 0, 1920), 1500);
        // 왼쪽에 놓인 두 번째 모니터처럼 화면의 시작이 음수인 경우다.
        assert_eq!(slide_into(-300, 420, -1920, 1920), -420);
    }

    #[test]
    fn 화면보다_길면_화면의_시작에_맞춘다() {
        assert_eq!(slide_into(200, 900, 0, 768), 0);
    }

    #[test]
    fn 시작보다_앞에_걸친_창은_그대로_둔다() {
        assert_eq!(slide_into(-50, 300, 0, 1920), -50);
    }
}
