//! 설정, 자동 시작, 앱 정보, 작업 표시줄과 바로가기 아이콘 명령이다.

use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::autostart;
use crate::i18n;
use crate::package;
use crate::shortcut;
use crate::storage::{Storage, StorageError};
use crate::taskbar::{self, TaskbarPolicy};

use super::{
    CALENDAR_WINDOW, CALENDAR_WINDOW_ID, IMAGE_WINDOW, LANGUAGE_CHANGED, NOTE_WINDOW_PREFIX,
    SENECA_WINDOW, SENECA_WINDOW_ID, TASKBAR_POLICY_CHANGED, window_error,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    backup_dir: String,
    /// 이 실행에서 시작 프로그램 등록을 다루는지 여부다. 개발 중에는 다루지 않는다.
    autostart_managed: bool,
    /// Microsoft Store에서 받은 앱인지다. 설치 파일에만 맞는 안내를 보이지 않는다.
    store: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle, storage: State<'_, Storage>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        backup_dir: storage.backup_dir().display().to_string(),
        autostart_managed: autostart::target().1,
        store: crate::update::from_store(),
    }
}

/// Windows를 켤 때 앱을 자동으로 실행할지 여부다. 스토어판은 저장된 값이 아니라 Windows의 실제 상태다.
#[tauri::command]
pub async fn get_autostart(storage: State<'_, Storage>) -> Result<bool, StorageError> {
    Ok(planned_autostart(&storage).unwrap_or_else(package::startup_enabled))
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

/// 앱을 시작할 때 적용할 자동 시작 여부다. `None`이면 Windows의 상태를 그대로 두는 스토어판이다.
pub fn planned_autostart(storage: &Storage) -> Option<bool> {
    let saved = storage
        .get_setting(autostart::SETTING_KEY)
        .ok()
        .flatten()
        .map(|value| value != "0");
    autostart::planned(saved, package::is_packaged())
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

/// 화면의 언어다. `ko`나 `en`이다.
#[tauri::command]
pub fn language() -> &'static str {
    i18n::code()
}

/// 언어를 저장하고 앱 전체에 적용한다. `choice`는 `ko`나 `en`이고, 비어 있으면 Windows의 언어를 따른다.
/// 창은 알림을 받으면 저장을 마친 뒤 새 언어로 다시 불러온다.
#[tauri::command]
pub async fn set_language(
    app: AppHandle,
    storage: State<'_, Storage>,
    choice: String,
) -> Result<(), StorageError> {
    storage
        .set_setting(i18n::SETTING_KEY.to_owned(), choice.clone())
        .await?;
    let before = i18n::code();
    i18n::apply(Some(&choice));
    if i18n::code() == before {
        return Ok(());
    }
    refresh_language(&app);
    let _ = app.emit(LANGUAGE_CHANGED, i18n::code());
    Ok(())
}

/// 알림 영역의 메뉴와 창의 제목을 지금 언어로 바꾼다.
fn refresh_language(app: &AppHandle) {
    let update = app.state::<crate::update::Updates>().available().is_some();
    let _ = crate::tray::set_update(app, update);
    for (label, title) in [
        (CALENDAR_WINDOW, "pangnote 캘린더"),
        (SENECA_WINDOW, "pangnote 세네카 계산기"),
        (IMAGE_WINDOW, "pangnote 이미지"),
    ] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_title(i18n::t(title));
        }
    }
}

/// 되돌린 백업에 저장된 언어를 적용한다. 백업을 만든 뒤에 언어를 바꾸었으면 달라진다.
/// 창은 백업을 되돌렸다는 알림을 받고 새 언어로 다시 불러온다.
pub(super) fn reload_language(app: &AppHandle) {
    let before = i18n::code();
    i18n::apply(
        app.state::<Storage>()
            .get_setting(i18n::SETTING_KEY)
            .ok()
            .flatten()
            .as_deref(),
    );
    if i18n::code() != before {
        refresh_language(app);
    }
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
    /// 작업 표시줄에 고정한 메모의 식별자다. `kind`가 `note`일 때만 쓰고, 없으면 새 메모 바로가기다.
    note: Option<String>,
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
                    let arguments = match icon.note {
                        Some(id) if !taskbar::is_note_id(&id) => {
                            return Err(StorageError::Other(
                                "메모 식별자가 올바르지 않아요.".into(),
                            ));
                        }
                        Some(id) => format!("{}{id}", taskbar::NOTE_ARG_PREFIX),
                        None => taskbar::NEW_NOTE_ARG.to_owned(),
                    };
                    widget(taskbar::NOTE_KIND, arguments, images)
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
    // 두 판의 아이콘 폴더를 나눈다. 한 판이 다른 판의 바로가기가 쓰는 파일을 지우지 않게 한다.
    let data_dir = if package::is_packaged() {
        data_dir.join("store")
    } else {
        data_dir
    };
    let exe = package::launch_exe().map_err(|error| StorageError::Other(error.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || {
        shortcut::apply(&data_dir, &exe, &targets, &shortcut::link_dirs())
    })
    .await
    .map_err(|error| StorageError::Other(error.to_string()))?
    .map(|_| ())
    .map_err(StorageError::Other)
}

/// 이 메모를 여는 단추가 작업 표시줄에 고정되어 있는지다. 고정했을 때만 그 바로가기의 아이콘을 그린다.
#[tauri::command]
pub async fn note_pinned(id: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let (Some(dir), Ok(exe)) = (shortcut::pinned_dir(), package::launch_exe()) else {
            return false;
        };
        shortcut::has_link(&dir, &exe, &format!("{}{id}", taskbar::NOTE_ARG_PREFIX))
    })
    .await
    .unwrap_or(false)
}
