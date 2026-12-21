//! 작업 표시줄 알림 영역(숨겨진 아이콘)의 아이콘과 메뉴다.
//!
//! 메모 창을 작업 표시줄에서 숨길 수 있으므로, 메모 창만 띄워 둔 동안에도 알림 영역에서 메모 관리 창을 열고,
//! 새 메모와 캘린더 위젯과 세네카 계산기를 띄우고, 앱을 끝낼 수 있게 한다. 창을 모두 닫으면 앱은 지금처럼 끝나며 아이콘도 사라진다.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::commands;
use crate::i18n;

const MENU_OPEN: &str = "open";
const MENU_NEW_NOTE: &str = "new-note";
const MENU_CALENDAR: &str = "calendar";
const MENU_SENECA: &str = "seneca";
const MENU_UPDATE: &str = "update";
const MENU_QUIT: &str = "quit";
const TRAY_ID: &str = "main";
/// "종료"를 누른 뒤 창들이 저장하고 닫히기를 기다리는 시간이다. 이 시간이 지나도 앱이 남아 있으면 끝내지 못한 것이다.
const QUIT_GRACE: Duration = Duration::from_secs(5);

/// 알림 영역의 "종료"로 앱을 끝내는 중인지 여부다.
///
/// 끝내는 동안 닫히는 메모 창은 사용자가 닫은 것이 아니므로 "닫음"으로 기록하지 않는다.
/// 다음에 앱을 실행하면 띄워 두었던 메모 창이 그대로 다시 열린다.
#[derive(Default)]
pub struct Quitting(AtomicBool);

impl Quitting {
    pub fn is_set(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }

    pub fn set(&self, quitting: bool) {
        self.0.store(quitting, Ordering::SeqCst);
    }
}

/// 알림 영역의 메뉴를 만든다. 새 버전이 있으면 맨 위에 업데이트 항목을 둔다.
fn menu<M: Manager<tauri::Wry>>(app: &M, update: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, MENU_OPEN, i18n::t("pangnote 열기"), true, None::<&str>)?,
            &MenuItem::with_id(app, MENU_NEW_NOTE, i18n::t("새 메모"), true, None::<&str>)?,
            &MenuItem::with_id(
                app,
                MENU_CALENDAR,
                i18n::t("캘린더 위젯"),
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(
                app,
                MENU_SENECA,
                i18n::t("세네카 계산기"),
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, MENU_QUIT, i18n::t("종료"), true, None::<&str>)?,
        ],
    )?;
    if update {
        menu.prepend_items(&[
            &MenuItem::with_id(
                app,
                MENU_UPDATE,
                i18n::t("새 버전으로 업데이트"),
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
        ])?;
    }
    Ok(menu)
}

/// 새 버전이 있는지와 지금 언어에 맞게 메뉴를 바꾼다.
pub fn set_update(app: &AppHandle, update: bool) -> tauri::Result<()> {
    match app.tray_by_id(TRAY_ID) {
        Some(tray) => tray.set_menu(Some(menu(app, update)?)),
        None => Ok(()),
    }
}

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    app.manage(Quitting::default());

    let menu = menu(app, false)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("pangnote")
        .menu(&menu)
        // 왼쪽 클릭은 메모 관리 창을 열고, 오른쪽 클릭은 메뉴를 연다.
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(on_tray_icon_event);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

fn on_tray_icon_event(tray: &TrayIcon, event: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = event
    {
        let _ = commands::show_main_window(tray.app_handle());
    }
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        MENU_OPEN => {
            let _ = commands::show_main_window(app);
        }
        MENU_NEW_NOTE => open_new_note(app),
        MENU_CALENDAR => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = commands::show_calendar_widget(&app).await;
            });
        }
        MENU_SENECA => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = commands::show_seneca_widget(&app).await;
            });
        }
        MENU_UPDATE => {
            let app = app.clone();
            std::thread::spawn(move || crate::update::request(&app));
        }
        MENU_QUIT => quit(app, QUIT_GRACE),
        _ => {}
    }
}

/// 새 메모를 만들어 바탕화면 메모 창으로 띄운다. 메모 창의 + 버튼과 같다.
fn open_new_note(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = commands::open_new_note_window(&app).await;
    });
}

/// 모든 창에 닫기를 요청한다. 각 창은 닫기 전에 남은 변경을 저장하고, 저장하지 못하면 닫지 않고 알린다.
/// 마지막 창이 닫히면 앱이 끝나며 저장소가 대기 중인 저장을 마친다.
/// `grace`는 창이 닫히기를 기다리는 시간이다. 그동안 닫히는 창은 다음 실행에 다시 연다.
pub fn quit(app: &AppHandle, grace: Duration) {
    app.state::<Quitting>().set(true);
    let windows: Vec<_> = app.webview_windows().into_values().collect();
    if windows.is_empty() {
        app.exit(0);
        return;
    }
    for window in windows {
        let _ = window.close();
    }
    // 저장하지 못해 닫히지 않은 창이 있으면 앱이 끝나지 않는다. 그 뒤에 사용자가 닫는 창은 "닫음"으로
    // 기록해야 하므로 잠시 뒤 끝내는 중 표시를 지운다. 앱이 끝나면 이 스레드도 함께 끝난다.
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("pangnote-quit".into())
        .spawn(move || {
            std::thread::sleep(grace);
            app.state::<Quitting>().set(false);
        });
}
