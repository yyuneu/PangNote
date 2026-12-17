//! 캘린더 위젯과 세네카 계산기 창을 만들고 그 상태를 다루는 명령이다.

use std::sync::{Mutex, PoisonError};

use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

use crate::storage::{
    CALENDAR_WIDGET, SENECA_WIDGET, Storage, StorageError, WidgetWindowState, WindowGeometry,
};
use crate::taskbar::{self, TaskbarPolicy};

use super::windows::{current_geometry, place, place_position, resize_on_monitor, reveal_later};
use super::{
    BROWSER_KEYS, CALENDAR_WINDOW, CALENDAR_WINDOW_ID, SENECA_WINDOW, SENECA_WINDOW_ID,
    browser_args, window_error,
};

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
    let window = super::build_webview_window(app, CALENDAR_WINDOW, || {
        WebviewWindowBuilder::new(app, CALENDAR_WINDOW, url.clone())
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
            .build()
    })?;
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
    let window = super::build_webview_window(app, SENECA_WINDOW, || {
        WebviewWindowBuilder::new(app, SENECA_WINDOW, url.clone())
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
            .build()
    })?;
    taskbar::assign(&window, policy, taskbar::SENECA_KIND, SENECA_WINDOW_ID);
    place(&window, state.geometry)?;
    reveal_later(window);
    Ok(())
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
