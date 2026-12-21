//! 메모 관리 창을 여는 명령과 모든 창이 함께 쓰는 표시, 배치 함수다.

use std::time::Duration;

use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder,
};

use crate::i18n;
use crate::storage::{Storage, StorageError, WindowGeometry};
use crate::taskbar;

use super::note_windows::{open_new_note_window, show_note_window};
use super::widgets::{show_calendar_widget, show_seneca_widget};
use super::{BROWSER_KEYS, MAIN_WINDOW, browser_args, window_error};

/// 저장된 위치가 화면 안에 있는지 확인할 때 창의 왼쪽 위에서 안쪽으로 들어간 지점을 본다.
const VISIBLE_INSET: (i32, i32) = (60, 20);
/// 창은 숨긴 채 만들고 화면이 내용을 그린 뒤 스스로 보이게 한다. 화면이 실패해도 이 시간이 지나면 보이게 한다.
const REVEAL_FALLBACK: Duration = Duration::from_millis(2500);

/// 화면이 보이게 하지 못한 경우를 대비해 일정 시간 뒤에 창을 보이게 한다.
/// 메모가 담긴 창이 보이지 않는 채로 남지 않게 하기 위함이다.
pub(super) fn reveal_later(window: WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_FALLBACK);
        if window.is_visible().is_ok_and(|visible| !visible) {
            let _ = window.show();
        }
    });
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
    config.url = i18n::page("");
    config.browser_accelerator_keys = BROWSER_KEYS;
    config.additional_browser_args = Some(browser_args());
    let window = super::build_webview_window(app, MAIN_WINDOW, || {
        WebviewWindowBuilder::from_config(app, &config)?.build()
    })?;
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

/// 저장된 위치로만 창을 옮긴다. 크기는 창을 만들 때의 기본 크기를 그대로 둔다.
/// 저장된 크기보다 커진 창이 화면을 넘어가면 넘어간 만큼 안으로 옮긴다.
pub(super) fn place_position(
    window: &WebviewWindow,
    geometry: Option<WindowGeometry>,
) -> tauri::Result<()> {
    if let Some(geometry) = geometry
        && is_on_screen(window, geometry)
    {
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
        resize_on_monitor(window, window.inner_size()?)?;
    }
    Ok(())
}

/// 저장된 위치와 크기로 창을 옮긴다. 모니터 구성이 바뀌어 저장된 위치가 화면 밖이면 기본 위치에 둔다.
/// 배율이 다른 모니터로 옮기면 Windows가 크기를 새 배율로 바꾸므로 옮긴 뒤에 크기를 정한다.
/// 크기를 정하면서 밀린 위치는 한 번 더 맞춘다.
pub(super) fn place(window: &WebviewWindow, geometry: Option<WindowGeometry>) -> tauri::Result<()> {
    if let Some(geometry) = geometry
        && is_on_screen(window, geometry)
    {
        let position = PhysicalPosition::new(geometry.x, geometry.y);
        window.set_position(position)?;
        window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
        window.set_position(position)?;
    }
    Ok(())
}

/// 창의 크기를 바꾸고, 모니터의 작업 영역 밖으로 넘어가면 넘어간 만큼 안으로 옮긴다.
/// 모니터를 알 수 없으면 크기만 바꾼다.
pub(super) fn resize_on_monitor(
    window: &WebviewWindow,
    size: PhysicalSize<u32>,
) -> tauri::Result<()> {
    window.set_size(size)?;
    let position = position_on_monitor(window, size)?;
    if position != window.outer_position()? {
        window.set_position(position)?;
    }
    Ok(())
}

/// 창의 안쪽 크기가 `size`일 때 모니터의 작업 영역 밖으로 넘어가지 않는 위치다. 넘어가지 않으면 지금 위치다.
pub(super) fn position_on_monitor(
    window: &WebviewWindow,
    size: PhysicalSize<u32>,
) -> tauri::Result<PhysicalPosition<i32>> {
    let position = window.outer_position()?;
    let Some(monitor) = window.current_monitor()? else {
        return Ok(position);
    };
    let area = monitor.work_area();
    // 바깥 위치는 보이지 않는 크기 조절 테두리까지 포함한다. 같은 기준인 바깥 크기로 계산한다.
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let width = size.width + outer.width.saturating_sub(inner.width);
    let height = size.height + outer.height.saturating_sub(inner.height);
    let x = slide_into(position.x, width, area.position.x, area.size.width);
    let y = slide_into(position.y, height, area.position.y, area.size.height);
    Ok(PhysicalPosition::new(x, y))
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
pub(super) fn current_geometry(
    window: &WebviewWindow,
) -> Result<Option<WindowGeometry>, StorageError> {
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
