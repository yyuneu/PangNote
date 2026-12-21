//! 메모의 파일·폴더·네트워크 경로 링크와 웹 링크를 연다.
//!
//! 원본을 복사하지 않고 경로만 참조한다. 경로는 셸 명령 문자열에 넣지 않고 Windows 셸 API
//! (`ShellExecuteW`, `SHOpenFolderAndSelectItems`)에 하나의 인자로 넘긴다. 실행 파일은 열지 않고
//! 파일 탐색기에서 위치만 보여 준다. 실행 파일인지는 짧은 이름(8.3)과 심볼릭 링크를 푼 실제 경로로도 확인하고,
//! 목록에 없는 형식은 Windows가 위험하다고 보는지(`AssocIsDangerous`)로 다시 확인한다.
//! 네트워크가 느려도 앱이 멈추지 않게 모든 파일 시스템 접근은 별도 스레드에서 하고, 존재 확인은 정해진
//! 시간까지만 기다린다. 경로를 주기적으로 확인하지 않는다.
//!
//! 웹 링크는 경로와 따로 검사한다(`validate_web`). 경로 검사는 주소를 일부러 거절하므로 함께 쓰지 않는다.

use std::time::{Duration, Instant};

use serde::Serialize;

use crate::i18n;

/// 경로의 최대 글자 수다. 긴 경로와 네트워크 경로를 담을 만큼 넉넉하다.
const MAX_PATH_CHARS: usize = 2048;
/// 웹 주소의 최대 글자 수다.
const MAX_URL_CHARS: usize = 8192;
/// 연결되지 않은 NAS처럼 응답이 없는 경로를 기다리는 최대 시간이다.
const CHECK_TIMEOUT: Duration = Duration::from_secs(5);

/// 끌어온 경로 전체의 종류를 확인하는 최대 시간이다. 놓은 뒤 링크가 늦게 나타나지 않게 짧게 둔다.
const DROP_CHECK_TIMEOUT: Duration = Duration::from_secs(2);

/// 열면 실행되는 형식이다. 이런 파일은 실행하지 않고 파일 탐색기에서 위치만 보여 준다.
const EXECUTABLE_EXTENSIONS: &[&str] = &[
    "exe",
    "com",
    "bat",
    "cmd",
    "ps1",
    "psm1",
    "vbs",
    "vbe",
    "js",
    "jse",
    "wsf",
    "wsh",
    "ws",
    "msi",
    "msp",
    "mst",
    "scr",
    "hta",
    "cpl",
    "pif",
    "lnk",
    "url",
    "reg",
    "jar",
    "appref-ms",
    "application",
    "gadget",
    "inf",
    "msc",
    "scf",
    "settingcontent-ms",
    "library-ms",
    "appx",
    "msix",
    "appinstaller",
    "chm",
    "hlp",
    "sct",
    "wsc",
    "shb",
    "shs",
    "vb",
    "xll",
    "xbap",
    "diagcab",
    "ps1xml",
    "ps2",
    "ps2xml",
    "psc1",
    "psc2",
    "psd1",
    "msh",
    "msh1",
    "msh2",
    "mshxml",
    "msh1xml",
    "msh2xml",
    "iso",
    "img",
    "vhd",
    "vhdx",
    "rdp",
    "theme",
    "themepack",
    "search-ms",
    "searchconnector-ms",
    "website",
    // 해석기나 설치 관리자가 바로 실행하는 형식이다. Windows는 위험하다고 보지 않는다.
    "py",
    "pyw",
    "pyz",
    "pyzw",
    "pyc",
    "sh",
    "bash",
    "ahk",
    "au3",
    "rb",
    "rbw",
    "php",
    "lua",
    "tcl",
    "jnlp",
    "appxbundle",
    "msixbundle",
    "wsb",
];

/// 경로 검사에서 거절한 이유다.
#[derive(Debug, PartialEq, Eq)]
pub enum PathError {
    Empty,
    TooLong,
    InvalidChar,
    NotAbsolute,
    /// `https:`, `shell:`처럼 다른 프로그램이 처리하는 주소다.
    Url,
    /// `.`, `..`처럼 점과 공백만으로 된 이름이 들어 있다.
    DotName,
}

impl PathError {
    pub fn message(&self) -> &'static str {
        match self {
            PathError::Empty => "경로를 입력해 주세요.",
            PathError::TooLong => "경로가 너무 길어요.",
            PathError::InvalidChar => "경로에 쓸 수 없는 문자가 있어요.",
            PathError::Url => {
                "인터넷 주소나 다른 프로그램의 주소는 연결할 수 없어요. 파일, 폴더, 네트워크 경로를 적어 주세요."
            }
            PathError::NotAbsolute => {
                "D:\\폴더\\파일.pdf나 \\\\NAS\\공유 폴더처럼 드라이브나 네트워크 위치부터 적어 주세요."
            }
            PathError::DotName => "점(.)으로만 된 이름은 경로에 쓸 수 없어요.",
        }
    }
}

/// 링크로 쓸 수 있는 경로인지 검사하고 정리한 경로를 돌려준다.
///
/// 드라이브로 시작하는 절대 경로(`D:\…`, `Z:\…`)와 네트워크 경로(`\\서버\공유…`)만 받는다.
/// 상대 경로, URL(`http:`, `shell:` 등), 장치 경로(`\\?\`, `\\.\`), 제어 문자와 Windows 경로에 쓸 수 없는
/// 문자가 든 값은 거절한다. 그래서 다른 프로그램이나 명령을 실행하는 주소로 이어지지 않는다.
pub fn validate(raw: &str) -> Result<String, PathError> {
    let path = raw.trim().replace('/', "\\");
    if path.is_empty() {
        return Err(PathError::Empty);
    }
    // 두 글자 이상의 이름 뒤에 콜론이 오면 URL이다. 드라이브 문자는 한 글자다.
    if let Some((scheme, _)) = path.split_once(':')
        && scheme.len() > 1
        && scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
    {
        return Err(PathError::Url);
    }
    if path.chars().count() > MAX_PATH_CHARS {
        return Err(PathError::TooLong);
    }
    if path
        .chars()
        .any(|c| c.is_control() || matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return Err(PathError::InvalidChar);
    }
    let bytes = path.as_bytes();
    let drive_letter = bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    // 콜론은 드라이브 문자 바로 뒤에만 올 수 있다. URL과 대체 데이터 스트림을 막는다.
    if !path
        .match_indices(':')
        .all(|(at, _)| drive_letter && at == 1)
    {
        return Err(PathError::InvalidChar);
    }
    let absolute = if drive_letter {
        // D:파일처럼 드라이브의 현재 폴더를 기준으로 하는 경로는 받지 않는다.
        bytes.get(2) == Some(&b'\\')
    } else if let Some(rest) = path.strip_prefix("\\\\") {
        let mut parts = rest.split('\\');
        let server = parts.next().unwrap_or("");
        let share = parts.next().unwrap_or("");
        !server.is_empty() && !share.is_empty() && server != "."
    } else {
        false
    };
    if !absolute {
        return Err(PathError::NotAbsolute);
    }
    // Windows는 이름 끝의 점과 공백을 지우고, `.`과 `..`은 지금 폴더와 위 폴더로 바꾼다. `a.exe\.`처럼
    // 실행 파일 검사를 피해 다른 파일을 열 수 있으므로 점과 공백만으로 된 이름은 받지 않는다.
    if path
        .split('\\')
        .any(|name| !name.is_empty() && name.trim_end_matches([' ', '.']).is_empty())
    {
        return Err(PathError::DotName);
    }
    Ok(path)
}

/// 열면 실행되는 형식의 파일인지 확인한다.
pub fn is_executable(path: &str) -> bool {
    extension(path).is_some_and(|ext| EXECUTABLE_EXTENSIONS.contains(&ext.as_str()))
}

/// 경로의 마지막 이름의 확장자다. 소문자로 돌려준다.
fn extension(path: &str) -> Option<String> {
    // Windows는 이름 끝의 점과 공백을 지우고 연다. "a.exe. "도 a.exe로 실행되므로 먼저 지운 뒤 확장자를 본다.
    let name = path
        .rsplit('\\')
        .next()
        .unwrap_or(path)
        .trim_end_matches([' ', '.']);
    name.rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
}

/// 열지 않고 위치만 보여 줄 파일인지 확인한다. 적은 경로와 실제 경로를 모두 본다.
fn should_reveal(path: &str, real: Option<&str>) -> bool {
    [Some(path), real].into_iter().flatten().any(|candidate| {
        is_executable(candidate)
            || extension(candidate).is_some_and(|ext| shell::is_dangerous(&ext))
    })
}

/// 있는 경로의 정보다.
struct Target {
    is_dir: bool,
    /// 짧은 이름과 심볼릭 링크를 푼 실제 경로다. 구하지 못하면 `None`이다.
    real: Option<String>,
}

/// 링크의 종류다. 화면의 `LinkKind`와 같다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LinkKind {
    File,
    Folder,
    Network,
}

/// 탐색기에서 끌어온 경로다. 종류를 제때 확인하지 못하면 `kind`가 없다.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct DroppedPath {
    path: String,
    kind: Option<LinkKind>,
}

/// 링크를 연 결과다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OpenOutcome {
    /// 기본 연결 프로그램이나 파일 탐색기로 열었다.
    Opened,
    /// 실행 파일이라 열지 않고 파일 탐색기에서 위치만 보여 주었다.
    Revealed,
}

const NOT_FOUND: &str = "파일이나 폴더를 찾을 수 없어요. 옮겨졌거나 이름이 바뀌지 않았는지, 저장장치나 NAS가 연결되어 있는지 확인해 주세요.";
const NO_ACCESS: &str = "이 경로에 접근할 권한이 없어요.";
const NETWORK: &str =
    "네트워크 위치에 연결할 수 없어요. NAS나 공유 폴더가 켜져 있고 연결되어 있는지 확인해 주세요.";
const NOT_READY: &str = "저장장치가 연결되어 있지 않아요. 연결한 뒤 다시 눌러 주세요.";
const TIMEOUT: &str = "응답이 없어요. 네트워크 연결을 확인한 뒤 다시 눌러 주세요.";
const NO_APP: &str = "이 파일을 열 프로그램이 없어요.";

/// Windows 오류 코드를 사용자에게 보여 줄 문구로 바꾼다.
fn os_error_message(code: i32) -> String {
    match code {
        2 | 3 => NOT_FOUND.into(),
        5 => NO_ACCESS.into(),
        // 장치 준비 안 됨, 이동식 저장장치 분리
        21 | 1167 => NOT_READY.into(),
        // 네트워크 경로·이름을 찾을 수 없음, 네트워크에 연결할 수 없음 등
        51 | 53 | 54 | 59 | 64 | 67 | 1222 | 1231 | 1311 => NETWORK.into(),
        _ => i18n::fill("열지 못했어요. (오류 {0})", &[&code.to_string()]),
    }
}

/// 경로가 있는지 확인하고 실제 경로를 구한다. 응답이 없는 네트워크 경로를 오래 기다리지 않도록 별도
/// 스레드에서 확인하고 정해진 시간이 지나면 기다리지 않는다. 확인하던 스레드는 응답이 오면 스스로 끝난다.
fn inspect(path: &str) -> Result<Target, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let target = path.to_owned();
    std::thread::Builder::new()
        .name("pangnote-link-check".into())
        .spawn(move || {
            let result = std::fs::metadata(&target).map(|meta| Target {
                is_dir: meta.is_dir(),
                real: std::fs::canonicalize(&target)
                    .ok()
                    .map(|real| real.to_string_lossy().into_owned()),
            });
            let _ = sender.send(result);
        })
        .map_err(|error| error.to_string())?;
    match receiver.recv_timeout(CHECK_TIMEOUT) {
        Ok(Ok(target)) => Ok(target),
        Ok(Err(error)) => Err(match error.kind() {
            std::io::ErrorKind::NotFound => NOT_FOUND.into(),
            std::io::ErrorKind::PermissionDenied => NO_ACCESS.into(),
            _ => error
                .raw_os_error()
                .map(os_error_message)
                .unwrap_or_else(|| NETWORK.into()),
        }),
        Err(_) => Err(TIMEOUT.into()),
    }
}

/// 끌어온 경로의 종류를 확인한다. 링크로 쓸 수 없는 경로는 뺀다. 순서는 그대로다.
///
/// 이름만으로는 점이 든 폴더와 확장자 없는 파일을 구별할 수 없어 파일 시스템에 한 번 묻는다. 응답이 없는 네트워크
/// 경로가 있어도 정해진 시간까지만 기다린다. 확인하던 스레드는 응답이 오면 스스로 끝난다.
pub fn inspect_dropped(paths: &[String]) -> Vec<DroppedPath> {
    let mut dropped: Vec<DroppedPath> = paths
        .iter()
        .filter_map(|path| validate(path).ok())
        .map(|path| DroppedPath {
            kind: is_share(&path).then_some(LinkKind::Network),
            path,
        })
        .collect();
    let unknown: Vec<(usize, String)> = dropped
        .iter()
        .enumerate()
        .filter(|(_, item)| item.kind.is_none())
        .map(|(index, item)| (index, item.path.clone()))
        .collect();
    if unknown.is_empty() {
        return dropped;
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    let spawned = std::thread::Builder::new()
        .name("pangnote-drop-check".into())
        .spawn(move || {
            for (index, path) in unknown {
                let kind = std::fs::metadata(path).ok().map(|meta| {
                    if meta.is_dir() {
                        LinkKind::Folder
                    } else {
                        LinkKind::File
                    }
                });
                // 받는 쪽이 기다리기를 그만두었으면 남은 경로를 확인하지 않는다.
                if sender.send((index, kind)).is_err() {
                    return;
                }
            }
        });
    if spawned.is_ok() {
        let deadline = Instant::now() + DROP_CHECK_TIMEOUT;
        while let Ok((index, kind)) =
            receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
        {
            dropped[index].kind = kind;
        }
    }
    dropped
}

/// `\\서버\공유`처럼 공유 폴더 자체를 가리키는 경로인지 확인한다.
fn is_share(path: &str) -> bool {
    path.strip_prefix(r"\\")
        .is_some_and(|rest| rest.split('\\').filter(|part| !part.is_empty()).count() <= 2)
}

/// 링크를 연다. 파일은 기본 연결 프로그램으로, 폴더와 네트워크 위치는 파일 탐색기로 연다.
/// 실행 파일은 실행하지 않고 파일 탐색기에서 위치만 보여 준다. 시간이 걸릴 수 있으므로 화면 스레드에서 부르지 않는다.
pub fn open(raw: &str) -> Result<OpenOutcome, String> {
    let path = validate(raw).map_err(|error| error.message().to_owned())?;
    let target = inspect(&path)?;
    if !target.is_dir && should_reveal(&path, target.real.as_deref()) {
        shell::reveal(&path)?;
        return Ok(OpenOutcome::Revealed);
    }
    shell::open(&path)?;
    Ok(OpenOutcome::Opened)
}

const NOT_WEB: &str = "http나 https로 시작하는 주소만 열 수 있어요.";
const BAD_URL: &str = "주소가 올바르지 않아 열지 못했어요.";
const NO_BROWSER: &str =
    "기본 브라우저를 열지 못했어요. Windows 설정에서 기본 브라우저를 확인해 주세요.";

/// 기본 브라우저로 열 수 있는 웹 주소인지 검사한다.
///
/// `http`와 `https`만 받는다. 다른 이름의 주소는 Windows가 그 주소를 맡은 프로그램을 실행하기 때문이다.
/// 주소는 브라우저의 실행 인자로 넘어간다. 인자를 나누거나 끝낼 수 있는 공백, 따옴표, 제어 문자는 받지 않는다.
/// 화면이 주소를 표준 형식으로 바꿔 보내므로 올바른 주소에는 이런 문자가 없다.
fn validate_web(url: &str) -> Result<&str, &'static str> {
    let Some((scheme, rest)) = url.split_once("://") else {
        return Err(NOT_WEB);
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return Err(NOT_WEB);
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.rsplit('@').next().unwrap_or("");
    let invalid =
        |c: char| c.is_control() || c.is_whitespace() || matches!(c, '"' | '<' | '>' | '\\' | '`');
    if host.is_empty()
        || host.starts_with(':')
        || url.chars().count() > MAX_URL_CHARS
        || url.chars().any(invalid)
    {
        return Err(BAD_URL);
    }
    Ok(url)
}

/// 웹 주소를 기본 브라우저로 연다. 시간이 걸릴 수 있으므로 화면 스레드에서 부르지 않는다.
pub fn open_web(url: &str) -> Result<(), String> {
    let url = validate_web(url)?;
    shell::open(url).map_err(|_| NO_BROWSER.into())
}

/// Microsoft Store 앱의 화면을 연다. 메모의 링크가 아니라 앱이 정한 주소에만 쓴다.
pub fn open_store(url: &str) -> Result<(), String> {
    shell::open(url).map_err(|_| "Microsoft Store를 열지 못했어요.".into())
}

/// 파일이나 폴더를 고르는 Windows 기본 선택 창을 띄운다. 고르지 않고 닫으면 `None`이다.
/// `owner`는 선택 창이 앞에 놓일 창의 핸들이다. 선택 창을 닫을 때까지 돌아오지 않는다.
pub fn pick(folder: bool, owner: Option<isize>) -> Result<Option<String>, String> {
    shell::pick(folder, owner)
}

/// 메모에 넣을 이미지 파일을 고르는 선택 창을 띄운다. 고르지 않고 닫으면 `None`이다.
pub fn pick_image(owner: Option<isize>) -> Result<Option<String>, String> {
    shell::pick_image(owner)
}

/// 저장할 자리를 고르는 창을 띄운다. `name`은 처음에 적혀 있는 파일 이름이고 `extension`은 점 없는 확장자다.
/// 고르지 않고 닫으면 `None`이다. 파일은 만들지 않는다.
pub fn save_as(
    name: &str,
    extension: &str,
    owner: Option<isize>,
) -> Result<Option<String>, String> {
    shell::save_as(name, extension, owner)
}

#[cfg(windows)]
mod shell {
    use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
        CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{
        AssocIsDangerous, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR,
        FOS_OVERWRITEPROMPT, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, FileSaveDialog,
        IFileDialog, IFileOpenDialog, IFileSaveDialog, ILCreateFromPathW, ILFree,
        SHOpenFolderAndSelectItems, SIGDN_FILESYSPATH, ShellExecuteW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{HRESULT, HSTRING, PCWSTR, w};

    use super::{NO_APP, os_error_message};
    use crate::i18n::t;

    /// 이 스레드에서 COM을 쓰는 동안 초기화해 두고 끝나면 해제한다. 셸 API는 단일 스레드 아파트를 요구한다.
    struct Com {
        initialized: bool,
    }

    impl Com {
        fn new() -> Self {
            let result =
                unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
            Com {
                initialized: result.is_ok(),
            }
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.initialized {
                unsafe { CoUninitialize() };
            }
        }
    }

    /// 화면 스레드와 섞이지 않게 새 스레드에서 실행하고 결과를 기다린다.
    fn on_own_thread<T: Send + 'static>(
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        std::thread::Builder::new()
            .name("pangnote-shell".into())
            .spawn(move || {
                let _com = Com::new();
                work()
            })
            .map_err(|error| error.to_string())?
            .join()
            .map_err(|_| "열지 못했어요.".to_owned())?
    }

    pub fn open(path: &str) -> Result<(), String> {
        let target = HSTRING::from(path);
        on_own_thread(move || {
            let result = unsafe {
                ShellExecuteW(
                    None,
                    w!("open"),
                    &target,
                    PCWSTR::null(),
                    PCWSTR::null(),
                    SW_SHOWNORMAL,
                )
            };
            // 32 이하는 오류 코드다
            let code = result.0 as isize;
            if code > 32 {
                Ok(())
            } else if code == 31 {
                Err(NO_APP.into())
            } else {
                Err(os_error_message(code as i32))
            }
        })
    }

    /// Windows가 이 확장자를 열면 위험한 형식으로 보는지 확인한다. `ext`는 점 없는 확장자다.
    pub fn is_dangerous(ext: &str) -> bool {
        crate::com::keep_mta();
        let assoc = HSTRING::from(format!(".{ext}"));
        unsafe { AssocIsDangerous(&assoc) }.as_bool()
    }

    /// 파일 탐색기에서 그 파일이 든 폴더를 열고 파일을 선택해 둔다.
    pub fn reveal(path: &str) -> Result<(), String> {
        let target = HSTRING::from(path);
        on_own_thread(move || unsafe {
            let item = ILCreateFromPathW(&target);
            if item.is_null() {
                return Err(super::NOT_FOUND.into());
            }
            let result = SHOpenFolderAndSelectItems(item, None, 0);
            ILFree(Some(item));
            result.map_err(|error| os_error_message(error.code().0 & 0xFFFF))
        })
    }

    /// 선택 창을 띄우고 고른 경로를 준다. 고르지 않고 닫으면 `None`이다.
    unsafe fn chosen(dialog: &IFileDialog, owner: Option<isize>) -> Result<Option<String>, String> {
        let owner = owner.map(|handle| HWND(handle as *mut core::ffi::c_void));
        if let Err(error) = unsafe { dialog.Show(owner) } {
            if error.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(error.message());
        }
        let item = unsafe { dialog.GetResult() }.map_err(|e| e.message())?;
        let name = unsafe { item.GetDisplayName(SIGDN_FILESYSPATH) }.map_err(|e| e.message())?;
        let path = unsafe { name.to_string() }.map_err(|e| e.to_string());
        unsafe { CoTaskMemFree(Some(name.0 as *const core::ffi::c_void)) };
        path.map(Some)
    }

    pub fn pick(folder: bool, owner: Option<isize>) -> Result<Option<String>, String> {
        on_own_thread(move || unsafe {
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| e.message())?;
            let mut options = dialog.GetOptions().map_err(|e| e.message())?;
            // 파일 시스템 경로가 있는 항목만 고르게 한다. 네트워크 위치는 \\서버\공유 경로로 돌려준다.
            options |= FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR | FOS_PATHMUSTEXIST;
            options |= if folder {
                FOS_PICKFOLDERS
            } else {
                FOS_FILEMUSTEXIST
            };
            dialog.SetOptions(options).map_err(|e| e.message())?;
            let title = if folder {
                "링크할 폴더 선택"
            } else {
                "링크할 파일 선택"
            };
            dialog
                .SetTitle(&HSTRING::from(t(title)))
                .map_err(|e| e.message())?;
            chosen(&dialog, owner)
        })
    }

    pub fn pick_image(owner: Option<isize>) -> Result<Option<String>, String> {
        on_own_thread(move || unsafe {
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| e.message())?;
            let options = dialog.GetOptions().map_err(|e| e.message())?
                | FOS_FORCEFILESYSTEM
                | FOS_NOCHANGEDIR
                | FOS_PATHMUSTEXIST
                | FOS_FILEMUSTEXIST;
            dialog.SetOptions(options).map_err(|e| e.message())?;
            let kind = HSTRING::from(t("이미지"));
            dialog
                .SetFileTypes(&[COMDLG_FILTERSPEC {
                    pszName: PCWSTR(kind.as_ptr()),
                    pszSpec: w!("*.png;*.jpg;*.jpeg;*.jfif;*.gif;*.webp;*.bmp"),
                }])
                .map_err(|e| e.message())?;
            dialog
                .SetTitle(&HSTRING::from(t("넣을 이미지 선택")))
                .map_err(|e| e.message())?;
            chosen(&dialog, owner)
        })
    }

    pub fn save_as(
        name: &str,
        extension: &str,
        owner: Option<isize>,
    ) -> Result<Option<String>, String> {
        let name = HSTRING::from(name);
        let spec = HSTRING::from(format!("*.{extension}"));
        let extension = HSTRING::from(extension);
        on_own_thread(move || unsafe {
            let dialog: IFileSaveDialog =
                CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| e.message())?;
            // 같은 이름의 파일이 있으면 덮어쓸지 창이 묻는다.
            let options = dialog.GetOptions().map_err(|e| e.message())?
                | FOS_FORCEFILESYSTEM
                | FOS_NOCHANGEDIR
                | FOS_PATHMUSTEXIST
                | FOS_OVERWRITEPROMPT;
            dialog.SetOptions(options).map_err(|e| e.message())?;
            dialog
                .SetFileTypes(&[COMDLG_FILTERSPEC {
                    pszName: PCWSTR(extension.as_ptr()),
                    pszSpec: PCWSTR(spec.as_ptr()),
                }])
                .map_err(|e| e.message())?;
            dialog
                .SetDefaultExtension(&extension)
                .map_err(|e| e.message())?;
            dialog.SetFileName(&name).map_err(|e| e.message())?;
            dialog
                .SetTitle(&HSTRING::from(t("이미지를 다른 이름으로 저장")))
                .map_err(|e| e.message())?;
            chosen(&dialog, owner)
        })
    }
}

#[cfg(not(windows))]
mod shell {
    pub fn is_dangerous(_ext: &str) -> bool {
        false
    }

    pub fn open(_path: &str) -> Result<(), String> {
        Err("Windows에서만 열 수 있어요.".into())
    }

    pub fn reveal(_path: &str) -> Result<(), String> {
        Err("Windows에서만 열 수 있어요.".into())
    }

    pub fn pick(_folder: bool, _owner: Option<isize>) -> Result<Option<String>, String> {
        Err("Windows에서만 고를 수 있어요.".into())
    }

    pub fn pick_image(_owner: Option<isize>) -> Result<Option<String>, String> {
        Err("Windows에서만 고를 수 있어요.".into())
    }

    pub fn save_as(
        _name: &str,
        _extension: &str,
        _owner: Option<isize>,
    ) -> Result<Option<String>, String> {
        Err("Windows에서만 저장할 수 있어요.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 드라이브와_네트워크_경로를_받는다() {
        for path in [
            r"D:\Documents\report.pdf",
            r"D:\Projects\Pangnote",
            r"\\NAS\Shared\Documents",
            r"Z:\Projects",
            r"\\192.168.0.10\Shared",
            r"D:\자료\인쇄 가이드\표지 최종.pdf",
            r"C:\",
        ] {
            assert_eq!(validate(path).as_deref(), Ok(path), "{path}");
        }
        // 앞뒤 공백을 지우고 슬래시를 역슬래시로 바꾼다
        assert_eq!(
            validate("  D:/자료/a.txt ").as_deref(),
            Ok(r"D:\자료\a.txt")
        );
    }

    #[test]
    fn 실행으로_이어질_수_있는_값은_거절한다() {
        for (path, error) in [
            ("", PathError::Empty),
            ("   ", PathError::Empty),
            ("report.pdf", PathError::NotAbsolute),
            (r"Documents\report.pdf", PathError::NotAbsolute),
            ("D:report.pdf", PathError::NotAbsolute),
            (r"\\NAS", PathError::NotAbsolute),
            (r"\\.\PhysicalDrive0", PathError::NotAbsolute),
            (r"\\?\C:\Windows", PathError::InvalidChar),
            ("https://example.com/a.pdf", PathError::Url),
            ("shell:startup", PathError::Url),
            ("ms-settings:privacy", PathError::Url),
            ("file:C:/Windows", PathError::Url),
            (r"C:\a.txt:stream", PathError::InvalidChar),
            ("C:\\a\"b", PathError::InvalidChar),
            ("C:\\a|calc", PathError::InvalidChar),
            ("C:\\a\nb", PathError::InvalidChar),
            ("C:\\a*", PathError::InvalidChar),
            (r"D:\설치\setup.exe\.", PathError::DotName),
            (r"D:\설치\setup.exe\. ", PathError::DotName),
            (r"D:\문서\..\setup.exe", PathError::DotName),
            (r"\\NAS\공유\...\a.pdf", PathError::DotName),
        ] {
            assert_eq!(validate(path), Err(error), "{path:?}");
        }
        assert_eq!(
            validate(&format!("C:\\{}", "a".repeat(3000))),
            Err(PathError::TooLong)
        );
    }

    #[test]
    fn 웹_주소는_http와_https만_받는다() {
        for url in [
            "https://example.com/docs",
            "http://example.com",
            "HTTPS://EXAMPLE.COM/",
            "http://localhost:8080/a?b=c&d=%20#e",
            "https://xn--3e0b707e.kr/%ED%95%9C%EA%B8%80",
            "http://[::1]:3000/",
        ] {
            assert_eq!(validate_web(url), Ok(url), "{url}");
        }
        for url in [
            "",
            "example.com",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "mailto:a@example.com",
            "ms-settings:privacy",
            "ftp://example.com/a",
            "shell://startup",
            " https://example.com",
            r"C:\Windows\System32\calc.exe",
        ] {
            assert_eq!(validate_web(url), Err(NOT_WEB), "{url:?}");
        }
        for url in [
            "https://",
            "https:///path",
            "https://user@",
            "https://:80/",
            "https://example.com/a b",
            "https://example.com/\" --flag",
            "https://example.com\\@evil.test",
            "https://example.com/\n",
        ] {
            assert_eq!(validate_web(url), Err(BAD_URL), "{url:?}");
        }
        let long = format!("https://example.com/{}", "a".repeat(MAX_URL_CHARS));
        assert_eq!(validate_web(&long), Err(BAD_URL));
    }

    #[test]
    fn 실행_파일을_알아본다() {
        assert!(is_executable(r"D:\설치\setup.EXE"));
        assert!(is_executable(r"\\NAS\공유\run.bat"));
        assert!(is_executable(r"C:\바로 가기.lnk"));
        assert!(is_executable(r"C:\a.exe. "));
        assert!(!is_executable(r"D:\문서\보고서.pdf"));
        assert!(!is_executable(r"D:\폴더.exe\보고서.pdf"));
        assert!(!is_executable(r"D:\Projects"));
        assert!(is_executable(r"D:\도움말\설명.chm"));
        assert!(is_executable(r"D:\이미지\설치.iso"));
        for extension in [
            "py",
            "pyw",
            "pyz",
            "pyzw",
            "pyc",
            "sh",
            "bash",
            "ahk",
            "au3",
            "rb",
            "rbw",
            "php",
            "lua",
            "tcl",
            "jnlp",
            "appxbundle",
            "msixbundle",
            "wsb",
        ] {
            assert!(
                is_executable(&format!(r"\\NAS\공유\정리.{extension}")),
                "{extension}은 위치만 보여 준다"
            );
        }
    }

    #[test]
    fn 실제_경로나_윈도가_위험하다고_보는_형식은_위치만_보여_준다() {
        assert!(should_reveal(
            r"D:\설치\SETUP~1.APP",
            Some(r"\\?\D:\설치\setup.appref-ms")
        ));
        assert!(should_reveal(
            r"D:\문서\보고서.pdf",
            Some(r"\\?\D:\설치\run.exe")
        ));
        assert!(!should_reveal(
            r"D:\문서\보고서.pdf",
            Some(r"\\?\D:\문서\보고서.pdf")
        ));
        assert!(!should_reveal(r"D:\문서\보고서.pdf", None));
    }

    #[test]
    fn 끌어온_경로의_종류를_확인하고_쓸_수_없는_경로는_뺀다() {
        let dir = std::env::temp_dir().join(format!("pangnote-drop-{}", std::process::id()));
        let folder = dir.join("자료.v2");
        std::fs::create_dir_all(&folder).unwrap();
        let file = dir.join("확장자 없는 파일");
        std::fs::write(&file, "").unwrap();
        let text = |path: &std::path::Path| path.to_str().unwrap().to_owned();
        let missing = text(&dir.join("없는 파일.pdf"));

        let dropped = inspect_dropped(&[
            text(&folder),
            "shell:startup".into(),
            text(&file),
            missing.clone(),
            r"\\NAS\공유".into(),
        ]);
        std::fs::remove_dir_all(&dir).unwrap();

        let expected = [
            (text(&folder), Some(LinkKind::Folder)),
            (text(&file), Some(LinkKind::File)),
            (missing, None),
            (r"\\NAS\공유".to_owned(), Some(LinkKind::Network)),
        ]
        .map(|(path, kind)| DroppedPath { path, kind });
        assert_eq!(dropped, expected);
        assert_eq!(inspect_dropped(&[]), []);
    }

    #[test]
    fn 없는_경로는_멈추지_않고_알린다() {
        let dir = std::env::temp_dir().join(format!("pangnote-link-{}", std::process::id()));
        let missing = dir.join("없는 파일.pdf");
        let error = open(missing.to_str().unwrap()).unwrap_err();
        assert_eq!(error, NOT_FOUND);
    }
}
