//! 위젯 창(독립 메모 창, 캘린더 위젯, 세네카 계산기)이 작업 표시줄에 나오는지와 어떻게 묶이는지를 정한다.
//!
//! Windows는 앱 사용자 모델 ID(AppUserModelID)가 같은 창을 작업 표시줄에서 한 단추로 묶는다.
//! 창에 이 값을 따로 주지 않으면 프로세스의 값을 쓰므로 메모 관리 창과 같은 묶음에 든다.
//! 창마다 값을 다르게 주어 "하나로", "종류별로", "창마다"를 나눈다.
//!
//! 작업 표시줄 단추의 아이콘은 창의 큰 아이콘(`ICON_BIG`)이다. Tauri의 창 아이콘 설정은 작은 아이콘만 바꾸므로
//! 큰 아이콘은 이 모듈이 직접 만들어 창에 지정하고, 창이 닫히면 해제한다.
//!
//! 캘린더 위젯, 세네카 계산기, 메모 창은 작업 표시줄에 고정할 수 있다. 창에 고정 실행 정보(Relaunch 속성)를 붙여,
//! 고정한 단추가 `pangnote.exe --widget=종류`로 그 위젯을 열고, 메모는 `--note=식별자`로 그 메모를,
//! `--new-note`로 새 메모를 연다. 이 정보는 창에 앱 사용자 모델 ID가 따로 있을 때만 쓰인다.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::storage::Storage;

/// 설정 표에서 작업 표시줄 설정을 저장하는 키다. 값은 JSON이다.
pub const SETTING_KEY: &str = "taskbar";
/// 독립 메모 창의 종류 이름이다. 앱 사용자 모델 ID의 일부가 된다.
pub const NOTE_KIND: &str = "note";
/// 캘린더 위젯의 종류 이름이다.
pub const CALENDAR_KIND: &str = "calendar";
/// 세네카 계산기의 종류 이름이다.
pub const SENECA_KIND: &str = "seneca";
/// 작업 표시줄에 고정한 위젯이 앱을 실행할 때 붙이는 인자의 앞부분이다. 뒤에 위젯 종류가 온다.
pub const WIDGET_ARG_PREFIX: &str = "--widget=";
/// 시작 메뉴의 새 메모 바로가기와 고정한 메모 묶음 단추가 앱을 실행할 때 붙이는 인자다.
pub const NEW_NOTE_ARG: &str = "--new-note";
/// 작업 표시줄에 고정한 메모 단추가 앱을 실행할 때 붙이는 인자의 앞부분이다. 뒤에 메모 식별자가 온다.
pub const NOTE_ARG_PREFIX: &str = "--note=";
/// 실행 인자로 받는 메모 식별자의 최대 길이다. 메모 식별자는 36자의 UUID다.
const MAX_NOTE_ID_CHARS: usize = 64;
/// 앱 사용자 모델 ID의 최대 길이다. Windows의 제한이다.
const MAX_APP_ID_CHARS: usize = 128;
/// 큰 아이콘 한 변의 최대 크기다. 이보다 큰 그림은 받지 않는다.
const MAX_ICON_SIZE: u32 = 256;

/// 작업 표시줄에서 창을 묶는 방식이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Grouping {
    /// 모든 창을 앱 하나로 묶는다. 창에 값을 따로 주지 않는다.
    App,
    /// 창의 종류마다 묶는다. 메모 관리 창, 메모 창, 캘린더 위젯이 따로 나온다.
    #[default]
    Kind,
    /// 창마다 따로 표시한다.
    Window,
}

/// 작업 표시줄 설정이다. 저장된 값에 없는 항목은 기본값을 쓴다.
///
/// 기본은 메모 창과 캘린더 위젯을 메모 관리 창과 구분해 표시하고, 아이콘을 테마와 메모 색에 맞추는 것이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TaskbarPolicy {
    /// 독립 메모 창을 작업 표시줄에 표시하는지 여부다.
    pub note: bool,
    /// 캘린더 위젯을 작업 표시줄에 표시하는지 여부다.
    pub calendar: bool,
    /// 세네카 계산기를 작업 표시줄에 표시하는지 여부다.
    pub seneca: bool,
    pub grouping: Grouping,
    /// 앱 아이콘을 앱 테마의 색으로 그리는지 여부다. 아이콘은 화면이 그리며 이 값은 보관만 한다.
    pub theme_icon: bool,
    /// 메모 창 아이콘을 메모의 색으로 그리는지 여부다.
    pub note_icon: bool,
}

impl Default for TaskbarPolicy {
    fn default() -> Self {
        Self {
            note: true,
            calendar: true,
            seneca: true,
            grouping: Grouping::Kind,
            theme_icon: true,
            note_icon: true,
        }
    }
}

impl TaskbarPolicy {
    /// 저장된 값을 읽는다. 값이 없거나 읽을 수 없으면 기본값이다.
    pub fn parse(value: Option<&str>) -> Self {
        value
            .and_then(|value| serde_json::from_str(value).ok())
            .unwrap_or_default()
    }

    pub fn load(storage: &Storage) -> Self {
        Self::parse(storage.get_setting(SETTING_KEY).ok().flatten().as_deref())
    }

    /// 이 종류의 위젯 창을 작업 표시줄에 표시하는지 여부다.
    pub fn shows(&self, kind: &str) -> bool {
        match kind {
            CALENDAR_KIND => self.calendar,
            SENECA_KIND => self.seneca,
            _ => self.note,
        }
    }
}

/// 위젯 창에 줄 앱 사용자 모델 ID를 만든다. `None`이면 창에 값을 주지 않아 앱과 한 묶음이 된다.
///
/// 앱 식별자를 앞에 붙이므로 측정용 빌드와 배포용 빌드의 창이 서로 묶이지 않는다.
/// 길이 제한을 넘으면 종류까지만 쓴다.
///
/// 위젯은 종류마다 창이 하나라서 창마다 묶어도 종류까지만 쓴다. 설치 파일이 만드는 시작 메뉴의 위젯 바로가기가
/// `식별자.종류`를 쓰므로 같아야 고정한 단추와 실행 중인 창이 한 단추가 된다.
pub fn app_user_model_id(
    identifier: &str,
    grouping: Grouping,
    kind: &str,
    id: &str,
) -> Option<String> {
    let by_kind = format!("{identifier}.{kind}");
    match grouping {
        Grouping::App => None,
        Grouping::Kind => Some(by_kind),
        Grouping::Window if matches!(kind, CALENDAR_KIND | SENECA_KIND) => Some(by_kind),
        Grouping::Window => {
            let by_window = format!("{by_kind}.{id}");
            let fits = by_window.chars().count() <= MAX_APP_ID_CHARS
                && !by_window.chars().any(char::is_whitespace);
            Some(if fits { by_window } else { by_kind })
        }
    }
}

/// 시작 메뉴 바로가기나 작업 표시줄에 고정한 단추로 실행했을 때 열 창이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Launch {
    /// 그 위젯을 연다.
    Widget(&'static str),
    /// 새 메모를 만들어 바탕화면 메모 창으로 연다.
    NewNote,
    /// 그 메모를 바탕화면 메모 창으로 연다.
    Note(String),
}

/// 실행 인자에서 열 창을 찾는다. 모르는 위젯 종류와 메모 식별자 형식이 아닌 값은 무시한다.
pub fn launch_from_args<I, S>(args: I) -> Option<Launch>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().find_map(|arg| {
        let arg = arg.as_ref();
        if arg == NEW_NOTE_ARG {
            return Some(Launch::NewNote);
        }
        if let Some(id) = arg.strip_prefix(NOTE_ARG_PREFIX) {
            return is_note_id(id).then(|| Launch::Note(id.to_owned()));
        }
        match arg.strip_prefix(WIDGET_ARG_PREFIX)? {
            CALENDAR_KIND => Some(Launch::Widget(CALENDAR_KIND)),
            SENECA_KIND => Some(Launch::Widget(SENECA_KIND)),
            _ => None,
        }
    })
}

/// 메모 식별자의 형식(16진수와 `-`)인지 확인한다. 명령줄에 넣는 값이므로 공백과 따옴표를 받지 않는다.
fn is_note_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_NOTE_ID_CHARS
        && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// 작업 표시줄에 고정한 단추가 실행할 명령, 단추의 이름, 아이콘이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Relaunch {
    pub command: String,
    pub name: &'static str,
    /// `파일 경로,0` 형식이다. 없으면 Windows가 실행 파일의 아이콘을 쓴다.
    pub icon: Option<String>,
}

/// 창 종류의 고정 실행 정보를 만든다. 모르는 종류는 `None`이다.
///
/// 메모 창은 `note`가 있으면(창마다 따로 묶을 때) 고정한 단추가 그 메모를 다시 열고, 없으면(종류별로 묶을 때)
/// 새 메모를 연다. 종류별로 묶은 메모 단추는 시작 메뉴의 새 메모 바로가기와 같은 단추다.
/// 아이콘은 설치 폴더의 `icons/widget-종류.ico`이며 파일이 없으면 넣지 않는다.
pub fn relaunch(
    kind: &str,
    note: Option<&str>,
    exe: &Path,
    icon_dir: Option<&Path>,
) -> Option<Relaunch> {
    let (argument, name) = match (kind, note) {
        (CALENDAR_KIND, _) => (format!("{WIDGET_ARG_PREFIX}{kind}"), "pangnote 캘린더"),
        (SENECA_KIND, _) => (
            format!("{WIDGET_ARG_PREFIX}{kind}"),
            "pangnote 세네카 계산기",
        ),
        (NOTE_KIND, Some(id)) if is_note_id(id) => {
            (format!("{NOTE_ARG_PREFIX}{id}"), "pangnote 메모")
        }
        (NOTE_KIND, _) => (NEW_NOTE_ARG.to_owned(), "pangnote 새 메모"),
        _ => return None,
    };
    let icon = icon_dir
        .map(|dir| dir.join(format!("widget-{kind}.ico")))
        .filter(|path| path.is_file())
        .map(|path| format!("{},0", path.display()));
    Some(Relaunch {
        command: format!("\"{}\" {argument}", exe.display()),
        name,
        icon,
    })
}

/// 이 창에 맞는 고정 실행 정보다. 실행 파일 경로를 알 수 없으면 `None`이다.
fn relaunch_for(window: &WebviewWindow, kind: &str, note: Option<&str>) -> Option<Relaunch> {
    let exe = std::env::current_exe().ok()?;
    let icon_dir = window
        .path()
        .resource_dir()
        .ok()
        .map(|dir| plain_path(&dir).join("icons"));
    relaunch(kind, note, &exe, icon_dir.as_deref())
}

/// 긴 경로 접두어(`\\?\`)를 뗀다. Tauri가 알려 주는 설치 폴더에는 붙어 있지만, 셸에 넘기는 아이콘 경로와 설치 파일이
/// 만든 바로가기에는 붙지 않는다. 네트워크 경로(`\\?\UNC\`)는 그대로 둔다.
pub fn plain_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with(r"UNC\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// 창에 묶는 값과 고정 실행 정보를 지정한다. 묶는 값이 없으면 고정 실행 정보도 지운다. Windows가 쓰지 않기 때문이다.
fn set_identity(window: &WebviewWindow, app_id: Option<&str>, kind: &str, id: &str) {
    let relaunch = app_id.and_then(|app_id| {
        let note = owns_button(&window.config().identifier, app_id, kind).then_some(id);
        relaunch_for(window, kind, note)
    });
    set_app_id(window, app_id, relaunch.as_ref());
}

/// 창이 자기만의 단추를 갖는지(묶는 값이 `식별자.종류`보다 긴지) 여부다. 창마다 따로 묶은 메모 창이 그렇다.
fn owns_button(identifier: &str, app_id: &str, kind: &str) -> bool {
    app_id != format!("{identifier}.{kind}")
}

/// 프로세스의 앱 사용자 모델 ID를 앱 식별자로 정한다. 창을 만들기 전에 부른다.
///
/// 바로가기로 실행하면 셸이 실행 정보에 그 바로가기를 넘기고(`STARTF_TITLEISLINKNAME`), Windows는 따로 ID가 없는 창을
/// 그 바로가기의 ID로 묶는다. 시작 메뉴의 위젯 바로가기나 고정한 위젯 단추로 실행하면 메인 창까지 위젯 묶음에 들어갔다.
/// 프로세스에 ID를 직접 정하면 어떤 바로가기로 실행해도 메인 창과 함께 묶는 창은 메인 앱의 묶음에 들어간다.
/// 값은 설치 파일이 메인 앱 바로가기에 적는 ID(앱 식별자)와 같다.
pub fn set_process_app_id(identifier: &str) {
    #[cfg(windows)]
    {
        // 정하지 못해도 앱은 그대로 쓴다. 실행한 바로가기에 따라 묶일 뿐이다.
        let _ = platform::set_process_app_id(identifier);
    }
    #[cfg(not(windows))]
    let _ = identifier;
}

/// 새로 만든 위젯 창에 묶는 방식을 지정한다. 창이 보이기 전에 불러야 작업 표시줄 단추가 처음부터 맞게 생긴다.
pub fn assign(window: &WebviewWindow, policy: TaskbarPolicy, kind: &str, id: &str) {
    let app_id = app_user_model_id(&window.config().identifier, policy.grouping, kind, id);
    set_identity(window, app_id.as_deref(), kind, id);
}

/// 설정이 바뀔 때 열려 있는 위젯 창의 작업 표시줄 단추에 할 일이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rebuild {
    /// 이 창에 해당하는 것이 바뀌지 않았다. 단추를 건드리지 않는다.
    Keep,
    /// 단추를 뺀다.
    Remove,
    /// 단추를 빼고, 묶는 값을 지정한 뒤 다시 넣는다.
    Recreate(Option<String>),
}

/// 바뀌기 전과 후의 설정을 비교해 창의 단추에 할 일을 정한다.
///
/// 아이콘 연동처럼 단추와 관계없는 항목만 바뀌면 단추를 그대로 둔다. 단추를 다시 만들면 작업 표시줄에서 자리가 바뀐다.
/// 표시하지 않는 창은 단추만 빼고 묶는 값을 건드리지 않는다. 값은 다시 표시할 때 지정한다.
pub fn rebuild(
    identifier: &str,
    before: TaskbarPolicy,
    after: TaskbarPolicy,
    kind: &str,
    id: &str,
) -> Rebuild {
    if !after.shows(kind) {
        return if before.shows(kind) {
            Rebuild::Remove
        } else {
            Rebuild::Keep
        };
    }
    let app_id = app_user_model_id(identifier, after.grouping, kind, id);
    if before.shows(kind) && app_id == app_user_model_id(identifier, before.grouping, kind, id) {
        return Rebuild::Keep;
    }
    Rebuild::Recreate(app_id)
}

/// 이미 열려 있는 위젯 창에 바뀐 설정을 적용한다.
///
/// 단추가 있는 창의 묶는 값을 바꾸면 작업 표시줄이 단추를 스스로 다시 만들고, 그 시점은 알 수 없다.
/// 단추를 빼는 일과 겹치면 단추가 남으므로 단추를 먼저 빼고, 값을 지정한 뒤 다시 넣는다.
/// 세 단계가 차례로 실행되도록 창의 스레드에서 한다.
pub fn reapply(
    window: &WebviewWindow,
    before: TaskbarPolicy,
    after: TaskbarPolicy,
    kind: &str,
    id: &str,
) {
    let step = rebuild(&window.config().identifier, before, after, kind, id);
    if step == Rebuild::Keep {
        return;
    }
    let target = window.clone();
    let kind = kind.to_owned();
    let id = id.to_owned();
    // 창이 닫히는 중이면 실행되지 않는다. 닫힌 창에는 적용할 것이 없다.
    let _ = window.run_on_main_thread(move || {
        let _ = target.set_skip_taskbar(true);
        if let Rebuild::Recreate(app_id) = step {
            set_identity(&target, app_id.as_deref(), &kind, &id);
            let _ = target.set_skip_taskbar(false);
        }
    });
}

#[cfg(windows)]
fn set_app_id(window: &WebviewWindow, app_id: Option<&str>, relaunch: Option<&Relaunch>) {
    // 지정하지 못해도 창은 그대로 쓴다. 앱과 한 묶음으로 보이거나 고정한 단추가 앱을 열 뿐이다.
    if let Ok(hwnd) = window.hwnd() {
        let _ = platform::set_app_id(hwnd, app_id, relaunch);
    }
}

#[cfg(not(windows))]
fn set_app_id(_window: &WebviewWindow, _app_id: Option<&str>, _relaunch: Option<&Relaunch>) {}

/// 창마다 지정한 큰 아이콘의 핸들이다. 바꾸거나 창이 닫힐 때 해제한다.
#[derive(Default)]
pub struct TaskbarIcons(Mutex<HashMap<String, isize>>);

/// 창의 큰 아이콘(작업 표시줄, 창 전환 화면)을 RGBA 픽셀로 바꾼다.
pub fn set_icon(
    app: &AppHandle,
    window: &tauri::Window,
    rgba: &[u8],
    width: u32,
    height: u32,
) -> Result<(), String> {
    let pixels = u64::from(width) * u64::from(height) * 4;
    if width == 0
        || height == 0
        || width > MAX_ICON_SIZE
        || height > MAX_ICON_SIZE
        || rgba.len() as u64 != pixels
    {
        return Err("아이콘의 크기가 올바르지 않아요.".into());
    }
    replace_icon(app, window, rgba, width, height)
}

#[cfg(windows)]
fn replace_icon(
    app: &AppHandle,
    window: &tauri::Window,
    rgba: &[u8],
    width: u32,
    height: u32,
) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    let icon = platform::create_icon(rgba, width, height).map_err(|error| error.to_string())?;
    platform::set_big_icon(hwnd, icon);
    let previous = app
        .state::<TaskbarIcons>()
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(window.label().to_owned(), icon);
    // 창이 새 아이콘을 쓰기 시작한 뒤에 이전 아이콘을 해제한다.
    if let Some(previous) = previous {
        platform::destroy_icon(previous);
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace_icon(
    _app: &AppHandle,
    _window: &tauri::Window,
    _rgba: &[u8],
    _width: u32,
    _height: u32,
) -> Result<(), String> {
    Ok(())
}

/// 닫힌 창의 큰 아이콘을 해제한다.
pub fn forget_icon(app: &AppHandle, label: &str) {
    let Some(icons) = app.try_state::<TaskbarIcons>() else {
        return;
    };
    let removed = icons
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(label);
    #[cfg(windows)]
    if let Some(icon) = removed {
        platform::destroy_icon(icon);
    }
    #[cfg(not(windows))]
    let _ = removed;
}

#[cfg(windows)]
mod platform {
    use windows::Win32::Foundation::{HWND, LPARAM, PROPERTYKEY, WPARAM};
    use windows::Win32::Storage::EnhancedStorage::{
        PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand,
        PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource,
    };
    use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PropVariantClear};
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreForWindow,
    };
    use windows::Win32::UI::Shell::{SHStrDupW, SetCurrentProcessExplicitAppUserModelID};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIcon, DestroyIcon, HICON, ICON_BIG, SendMessageW, WM_SETICON,
    };
    use windows::core::HSTRING;

    use super::Relaunch;

    /// 이 프로세스의 앱 사용자 모델 ID를 정한다.
    pub fn set_process_app_id(app_id: &str) -> windows::core::Result<()> {
        // SAFETY: 문자열은 호출이 끝날 때까지 유효하고 Windows가 복사해 간다.
        unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(app_id)) }
    }

    /// 이 프로세스에 정한 앱 사용자 모델 ID를 읽는다.
    #[cfg(test)]
    pub fn process_app_id() -> windows::core::Result<String> {
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::GetCurrentProcessExplicitAppUserModelID;
        // SAFETY: 받은 문자열은 읽은 뒤 CoTaskMemFree로 해제한다.
        unsafe {
            let text = GetCurrentProcessExplicitAppUserModelID()?;
            let value = text.to_string();
            CoTaskMemFree(Some(text.0 as *const _));
            value.map_err(|_| windows::core::Error::from_hresult(windows::core::HRESULT(-1)))
        }
    }

    /// 창의 앱 사용자 모델 ID와 고정 실행 정보를 지정한다. `None`이면 지운다.
    ///
    /// 고정 실행 명령과 이름은 둘 다 있어야 쓰인다. 아이콘은 없어도 된다. 모두 앱 사용자 모델 ID가 있는 창에서만 쓰인다.
    pub fn set_app_id(
        hwnd: HWND,
        app_id: Option<&str>,
        relaunch: Option<&Relaunch>,
    ) -> windows::core::Result<()> {
        // SAFETY: hwnd는 살아 있는 창의 핸들이다.
        let store: IPropertyStore = unsafe { SHGetPropertyStoreForWindow(hwnd)? };
        set_text(
            &store,
            &PKEY_AppUserModel_RelaunchCommand,
            relaunch.map(|r| r.command.as_str()),
        )?;
        set_text(
            &store,
            &PKEY_AppUserModel_RelaunchDisplayNameResource,
            relaunch.map(|r| r.name),
        )?;
        set_text(
            &store,
            &PKEY_AppUserModel_RelaunchIconResource,
            relaunch.and_then(|r| r.icon.as_deref()),
        )?;
        set_text(&store, &PKEY_AppUserModel_ID, app_id)?;
        // SAFETY: 위에서 얻은 저장소다.
        unsafe { store.Commit() }
    }

    /// 문자열 속성을 지정한다. `None`이면 지운다.
    fn set_text(
        store: &IPropertyStore,
        key: &PROPERTYKEY,
        text: Option<&str>,
    ) -> windows::core::Result<()> {
        // SAFETY: 값은 이 함수가 끝날 때까지 유효하고 저장소가 복사해 간다.
        unsafe {
            // 기본값은 빈 값(VT_EMPTY)이다. 빈 값을 지정하면 속성이 지워진다.
            let mut value = PROPVARIANT::default();
            if let Some(text) = text {
                // 이 속성들은 문자열 포인터(VT_LPWSTR)로 지정한다. 문자열은 아래의 PropVariantClear가 해제한다.
                let text = SHStrDupW(&HSTRING::from(text))?;
                let inner = &mut *value.Anonymous.Anonymous;
                inner.vt = VT_LPWSTR;
                inner.Anonymous.pwszVal = text;
            }
            let result = store.SetValue(key, &value);
            // 저장소가 값을 복사해 갔다. PROPVARIANT는 스스로 해제하지 않으므로 만든 문자열을 직접 해제한다.
            let _ = PropVariantClear(&mut value);
            result
        }
    }

    /// 창에 지정된 앱 사용자 모델 ID를 읽는다.
    #[cfg(test)]
    pub fn app_id(hwnd: HWND) -> windows::core::Result<Option<String>> {
        text(hwnd, &PKEY_AppUserModel_ID)
    }

    /// 창에 지정된 고정 실행 명령, 이름, 아이콘을 읽는다.
    #[cfg(test)]
    pub fn relaunch(
        hwnd: HWND,
    ) -> windows::core::Result<(Option<String>, Option<String>, Option<String>)> {
        Ok((
            text(hwnd, &PKEY_AppUserModel_RelaunchCommand)?,
            text(hwnd, &PKEY_AppUserModel_RelaunchDisplayNameResource)?,
            text(hwnd, &PKEY_AppUserModel_RelaunchIconResource)?,
        ))
    }

    #[cfg(test)]
    fn text(hwnd: HWND, key: &PROPERTYKEY) -> windows::core::Result<Option<String>> {
        // SAFETY: hwnd는 살아 있는 창의 핸들이다. 문자열 값일 때만 포인터를 읽는다.
        unsafe {
            let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd)?;
            let value = store.GetValue(key)?;
            let inner = &*value.Anonymous.Anonymous;
            if inner.vt != VT_LPWSTR || inner.Anonymous.pwszVal.is_null() {
                return Ok(None);
            }
            Ok(Some(inner.Anonymous.pwszVal.to_string()?))
        }
    }

    /// RGBA 픽셀로 아이콘을 만든다. 핸들은 `destroy_icon`으로 해제해야 한다.
    pub fn create_icon(rgba: &[u8], width: u32, height: u32) -> windows::core::Result<isize> {
        // Windows의 아이콘 픽셀은 BGRA 순서다.
        let mut bgra = rgba.to_vec();
        for pixel in bgra.as_chunks_mut::<4>().0 {
            pixel.swap(0, 2);
        }
        // 투명도는 픽셀의 알파가 정한다. 1비트 마스크는 모두 0으로 두며 한 줄이 16비트 단위다.
        let mask = vec![0u8; (width.div_ceil(16) * 2 * height) as usize];
        // SAFETY: 두 버퍼는 지정한 크기의 픽셀을 모두 담고 있고 호출이 끝날 때까지 유효하다.
        let icon = unsafe {
            CreateIcon(
                None,
                width as i32,
                height as i32,
                1,
                32,
                mask.as_ptr(),
                bgra.as_ptr(),
            )?
        };
        Ok(icon.0 as isize)
    }

    pub fn set_big_icon(hwnd: HWND, icon: isize) {
        // SAFETY: hwnd는 살아 있는 창의 핸들이고 icon은 `create_icon`이 만든 핸들이다.
        unsafe {
            SendMessageW(
                hwnd,
                WM_SETICON,
                Some(WPARAM(ICON_BIG as usize)),
                Some(LPARAM(icon)),
            );
        }
    }

    pub fn destroy_icon(icon: isize) {
        // SAFETY: icon은 `create_icon`이 만든 핸들이고 한 번만 해제한다.
        unsafe {
            let _ = DestroyIcon(HICON(icon as *mut core::ffi::c_void));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = "com.pangnote.desktop";
    const NOTE: &str = "0197a1b2-c3d4-7e5f-8a6b-9c0d1e2f3a4b";

    #[test]
    fn 저장된_값이_없거나_깨져_있으면_기본_설정이다() {
        // 기본은 메모 창과 캘린더 위젯을 종류별로 따로 표시하고 아이콘을 색에 맞추는 것이다.
        let default = TaskbarPolicy {
            note: true,
            calendar: true,
            seneca: true,
            grouping: Grouping::Kind,
            theme_icon: true,
            note_icon: true,
        };
        assert_eq!(TaskbarPolicy::default(), default);
        assert_eq!(TaskbarPolicy::parse(None), default);
        assert_eq!(TaskbarPolicy::parse(Some("")), default);
        assert_eq!(
            TaskbarPolicy::parse(Some("{\"grouping\":\"모름\"}")),
            default
        );
    }

    #[test]
    fn 저장한_설정을_다시_읽고_없는_항목은_기본값을_쓴다() {
        let policy = TaskbarPolicy {
            note: false,
            calendar: false,
            seneca: false,
            grouping: Grouping::Window,
            theme_icon: false,
            note_icon: true,
        };
        let stored = serde_json::to_string(&policy).unwrap();
        assert_eq!(
            stored,
            "{\"note\":false,\"calendar\":false,\"seneca\":false,\"grouping\":\"window\",\"themeIcon\":false,\"noteIcon\":true}"
        );
        assert_eq!(TaskbarPolicy::parse(Some(&stored)), policy);
        assert_eq!(
            TaskbarPolicy::parse(Some("{\"note\":false}")),
            TaskbarPolicy {
                note: false,
                ..TaskbarPolicy::default()
            }
        );
    }

    #[test]
    fn 이전에_저장한_설정은_고른_값을_그대로_둔다() {
        // 아이콘 연동과 세네카 계산기 항목이 생기기 전에 저장한 값이다. 고른 표시 방식은 그대로이고 없는 항목만 기본값이다.
        let old = TaskbarPolicy::parse(Some(
            "{\"note\":false,\"calendar\":false,\"grouping\":\"app\"}",
        ));
        assert_eq!(
            old,
            TaskbarPolicy {
                note: false,
                calendar: false,
                seneca: true,
                grouping: Grouping::App,
                theme_icon: true,
                note_icon: true,
            }
        );
    }

    #[test]
    fn 종류마다_작업_표시줄에_표시할지를_따로_정한다() {
        let policy = TaskbarPolicy::parse(Some("{\"note\":false}"));
        assert!(policy.shows(CALENDAR_KIND));
        assert!(!policy.shows(NOTE_KIND));
        let other = TaskbarPolicy::parse(Some("{\"calendar\":false}"));
        assert!(other.shows(NOTE_KIND));
        assert!(!other.shows(CALENDAR_KIND));
        assert!(other.shows(SENECA_KIND));
        let third = TaskbarPolicy::parse(Some("{\"seneca\":false}"));
        assert!(third.shows(CALENDAR_KIND));
        assert!(!third.shows(SENECA_KIND));
    }

    #[test]
    fn 묶는_방식마다_창에_주는_값이_다르다() {
        assert_eq!(app_user_model_id(APP, Grouping::App, NOTE_KIND, NOTE), None);
        assert_eq!(
            app_user_model_id(APP, Grouping::Kind, NOTE_KIND, NOTE).as_deref(),
            Some("com.pangnote.desktop.note")
        );
        assert_eq!(
            app_user_model_id(APP, Grouping::Window, NOTE_KIND, NOTE).as_deref(),
            Some("com.pangnote.desktop.note.0197a1b2-c3d4-7e5f-8a6b-9c0d1e2f3a4b")
        );
        // 위젯은 시작 메뉴 바로가기와 같은 값을 쓴다.
        for kind in [CALENDAR_KIND, SENECA_KIND] {
            assert_eq!(
                app_user_model_id(APP, Grouping::Window, kind, "widget"),
                Some(format!("{APP}.{kind}"))
            );
        }
        // 측정용 빌드는 식별자가 달라 배포용 빌드의 창과 묶이지 않는다.
        assert_ne!(
            app_user_model_id(
                "com.pangnote.desktop.bench",
                Grouping::Kind,
                NOTE_KIND,
                NOTE
            ),
            app_user_model_id(APP, Grouping::Kind, NOTE_KIND, NOTE)
        );
    }

    #[test]
    fn 창에_해당하는_것이_바뀔_때만_단추를_다시_만든다() {
        let base = TaskbarPolicy::default();
        let step = |before, after, kind| rebuild("앱", before, after, kind, "1");

        // 아이콘 연동만 바뀌면 단추를 그대로 둔다.
        let icons = TaskbarPolicy {
            theme_icon: false,
            note_icon: false,
            ..base
        };
        assert_eq!(step(base, icons, NOTE_KIND), Rebuild::Keep);
        assert_eq!(step(base, icons, CALENDAR_KIND), Rebuild::Keep);

        // 메모 창을 숨기면 메모 창의 단추만 빼고 캘린더 위젯은 그대로 둔다.
        let hidden = TaskbarPolicy {
            note: false,
            ..base
        };
        assert_eq!(step(base, hidden, NOTE_KIND), Rebuild::Remove);
        assert_eq!(step(base, hidden, CALENDAR_KIND), Rebuild::Keep);

        // 숨겨 둔 창은 묶는 방식이 바뀌어도 건드리지 않고, 다시 표시할 때 그때의 값으로 만든다.
        let hidden_window = TaskbarPolicy {
            grouping: Grouping::Window,
            ..hidden
        };
        assert_eq!(step(hidden, hidden_window, NOTE_KIND), Rebuild::Keep);
        let shown_window = TaskbarPolicy {
            note: true,
            ..hidden_window
        };
        assert_eq!(
            step(hidden_window, shown_window, NOTE_KIND),
            Rebuild::Recreate(Some("앱.note.1".into()))
        );

        // 묶는 방식이 바뀌면 표시하는 창의 단추를 새 값으로 다시 만든다.
        let together = TaskbarPolicy {
            grouping: Grouping::App,
            ..base
        };
        assert_eq!(step(base, together, NOTE_KIND), Rebuild::Recreate(None));
        assert_eq!(
            step(together, base, CALENDAR_KIND),
            Rebuild::Recreate(Some("앱.calendar".into()))
        );
    }

    #[test]
    fn 길이_제한을_넘거나_공백이_있으면_종류까지만_쓴다() {
        let long = "가".repeat(200);
        assert_eq!(
            app_user_model_id(APP, Grouping::Window, NOTE_KIND, &long).as_deref(),
            Some("com.pangnote.desktop.note")
        );
        assert_eq!(
            app_user_model_id(APP, Grouping::Window, NOTE_KIND, "a b").as_deref(),
            Some("com.pangnote.desktop.note")
        );
    }

    #[test]
    fn 실행_인자에서_열_창을_찾는다() {
        assert_eq!(
            launch_from_args(["pangnote.exe", "--widget=seneca"]),
            Some(Launch::Widget(SENECA_KIND))
        );
        assert_eq!(
            launch_from_args(["pangnote.exe", "--widget=calendar"]),
            Some(Launch::Widget(CALENDAR_KIND))
        );
        assert_eq!(
            launch_from_args(["pangnote.exe", "--new-note"]),
            Some(Launch::NewNote)
        );
        assert_eq!(
            launch_from_args(["pangnote.exe", &format!("--note={NOTE}")]),
            Some(Launch::Note(NOTE.into()))
        );
        assert_eq!(launch_from_args(["pangnote.exe", "--widget=note"]), None);
        assert_eq!(launch_from_args(["pangnote.exe", "--autostart"]), None);
        assert_eq!(launch_from_args(Vec::<String>::new()), None);
    }

    #[test]
    fn 메모_식별자_형식이_아닌_값은_받지_않는다() {
        for id in ["", "a b", "\"x\"", "../db", "가나다", &"a".repeat(65)] {
            assert_eq!(launch_from_args([format!("--note={id}")]), None, "{id}");
        }
        assert_eq!(
            launch_from_args([format!("--note={}", "a".repeat(64))]),
            Some(Launch::Note("a".repeat(64)))
        );
    }

    #[test]
    fn 메모_창은_묶는_방식에_따라_그_메모나_새_메모를_다시_연다() {
        let exe = Path::new(r"C:\앱\pangnote.exe");
        let own = relaunch(NOTE_KIND, Some(NOTE), exe, None).unwrap();
        assert_eq!(
            own.command,
            format!(r#""C:\앱\pangnote.exe" --note={NOTE}"#)
        );
        assert_eq!(own.name, "pangnote 메모");
        assert_eq!(
            launch_from_args(own.command.split(' ')),
            Some(Launch::Note(NOTE.into()))
        );

        let shared = relaunch(NOTE_KIND, None, exe, None).unwrap();
        assert_eq!(shared.command, r#""C:\앱\pangnote.exe" --new-note"#);
        assert_eq!(shared.name, "pangnote 새 메모");
        assert_eq!(
            launch_from_args(shared.command.split(' ')),
            Some(Launch::NewNote)
        );
        // 식별자 형식이 아니면 새 메모를 연다.
        assert_eq!(relaunch(NOTE_KIND, Some("a b"), exe, None), Some(shared));
        assert_eq!(relaunch("모름", None, exe, None), None);

        // 창마다 따로 묶은 메모 창만 자기 단추를 갖는다.
        let by_window = app_user_model_id(APP, Grouping::Window, NOTE_KIND, NOTE).unwrap();
        let by_kind = app_user_model_id(APP, Grouping::Kind, NOTE_KIND, NOTE).unwrap();
        assert!(owns_button(APP, &by_window, NOTE_KIND));
        assert!(!owns_button(APP, &by_kind, NOTE_KIND));
        let widget = app_user_model_id(APP, Grouping::Window, SENECA_KIND, "w").unwrap();
        assert!(!owns_button(APP, &widget, SENECA_KIND));
    }

    #[test]
    fn 위젯_고정_실행_정보를_만들고_아이콘_파일이_있을_때만_넣는다() {
        let exe = Path::new(r"C:\Users\사용자\AppData\Local\pangnote\pangnote.exe");
        let without_icon = relaunch(SENECA_KIND, None, exe, None).unwrap();
        assert_eq!(
            without_icon.command,
            r#""C:\Users\사용자\AppData\Local\pangnote\pangnote.exe" --widget=seneca"#
        );
        assert_eq!(without_icon.name, "pangnote 세네카 계산기");
        assert_eq!(without_icon.icon, None);
        // 명령이 여는 위젯과 인자를 읽어 찾는 위젯이 같다.
        assert_eq!(
            launch_from_args(without_icon.command.split(' ')),
            Some(Launch::Widget(SENECA_KIND))
        );

        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("widget-calendar.ico"), b"").unwrap();
        let calendar = relaunch(CALENDAR_KIND, None, exe, Some(dir.path())).unwrap();
        assert_eq!(calendar.name, "pangnote 캘린더");
        assert_eq!(
            calendar.icon,
            Some(format!(
                "{},0",
                dir.path().join("widget-calendar.ico").display()
            ))
        );
        // 세네카 아이콘 파일은 없으므로 넣지 않는다.
        assert_eq!(
            relaunch(SENECA_KIND, None, exe, Some(dir.path()))
                .unwrap()
                .icon,
            None
        );
    }

    #[test]
    fn 긴_경로_접두어를_뗀다() {
        assert_eq!(
            plain_path(Path::new(r"\\?\C:\앱\pangnote")),
            PathBuf::from(r"C:\앱\pangnote")
        );
        assert_eq!(
            plain_path(Path::new(r"C:\앱\pangnote")),
            PathBuf::from(r"C:\앱\pangnote")
        );
        assert_eq!(
            plain_path(Path::new(r"\\?\UNC\서버\공유")),
            PathBuf::from(r"\\?\UNC\서버\공유")
        );
    }

    #[test]
    fn 설치_파일에_넣는_위젯_아이콘이_있다() {
        let icons = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons");
        let config =
            std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json"))
                .unwrap();
        for kind in [CALENDAR_KIND, SENECA_KIND, NOTE_KIND] {
            assert!(icons.join(format!("widget-{kind}.ico")).is_file());
            assert!(config.contains(&format!(
                r#""icons/widget-{kind}.ico": "icons/widget-{kind}.ico""#
            )));
        }
    }

    #[cfg(windows)]
    mod windows_api {
        use windows::Win32::Foundation::{HWND, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, ICON_BIG, SendMessageW, WINDOW_EX_STYLE, WINDOW_STYLE,
            WM_GETICON,
        };
        use windows::core::w;

        use super::super::platform;

        /// 화면에 보이지 않는 최상위 창이다. 창의 속성과 아이콘을 실제 Windows API로 확인하는 데 쓴다.
        struct HiddenWindow(HWND);

        impl HiddenWindow {
            fn new() -> Self {
                // SAFETY: 시스템이 제공하는 창 클래스로 보이지 않는 창을 만든다.
                let hwnd = unsafe {
                    CreateWindowExW(
                        WINDOW_EX_STYLE(0),
                        w!("STATIC"),
                        w!("pangnote-test"),
                        WINDOW_STYLE(0),
                        0,
                        0,
                        10,
                        10,
                        None,
                        None,
                        None,
                        None,
                    )
                }
                .expect("창을 만들지 못했다");
                Self(hwnd)
            }
        }

        impl Drop for HiddenWindow {
            fn drop(&mut self) {
                // SAFETY: 이 테스트가 만든 창이다.
                unsafe {
                    let _ = DestroyWindow(self.0);
                }
            }
        }

        #[test]
        fn 창에_지정한_값을_다시_읽을_수_있고_지울_수_있다() {
            let window = HiddenWindow::new();
            assert_eq!(platform::app_id(window.0).unwrap(), None);

            platform::set_app_id(window.0, Some("com.pangnote.desktop.note"), None).unwrap();
            assert_eq!(
                platform::app_id(window.0).unwrap().as_deref(),
                Some("com.pangnote.desktop.note")
            );

            platform::set_app_id(window.0, None, None).unwrap();
            assert_eq!(platform::app_id(window.0).unwrap(), None);
        }

        #[test]
        fn 프로세스의_앱_사용자_모델_id를_정한다() {
            super::super::set_process_app_id("com.pangnote.desktop.test");
            assert_eq!(
                platform::process_app_id().unwrap(),
                "com.pangnote.desktop.test"
            );
        }

        #[test]
        fn 위젯_창에_고정_실행_정보를_붙이고_지운다() {
            let window = HiddenWindow::new();
            let relaunch = super::super::Relaunch {
                command: r#""C:\앱\pangnote.exe" --widget=seneca"#.into(),
                name: "pangnote 세네카 계산기",
                icon: Some(r"C:\앱\icons\widget-seneca.ico,0".into()),
            };
            platform::set_app_id(
                window.0,
                Some("com.pangnote.desktop.seneca"),
                Some(&relaunch),
            )
            .unwrap();
            assert_eq!(
                platform::relaunch(window.0).unwrap(),
                (
                    Some(relaunch.command.clone()),
                    Some(relaunch.name.to_owned()),
                    relaunch.icon.clone()
                )
            );

            platform::set_app_id(window.0, None, None).unwrap();
            assert_eq!(platform::relaunch(window.0).unwrap(), (None, None, None));
            assert_eq!(platform::app_id(window.0).unwrap(), None);
        }

        #[test]
        fn 픽셀로_만든_아이콘을_창의_큰_아이콘으로_지정한다() {
            let window = HiddenWindow::new();
            let rgba = [0x9b, 0x7e, 0xdb, 0xff].repeat(48 * 48);
            let icon = platform::create_icon(&rgba, 48, 48).unwrap();
            platform::set_big_icon(window.0, icon);
            // SAFETY: 이 테스트가 만든 창에 메시지를 보낸다.
            let current = unsafe {
                SendMessageW(window.0, WM_GETICON, Some(WPARAM(ICON_BIG as usize)), None)
            };
            assert_eq!(current.0, icon);
            drop(window);
            platform::destroy_icon(icon);
        }
    }
}
