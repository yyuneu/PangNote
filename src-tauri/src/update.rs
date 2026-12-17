//! 새 버전이 나왔는지 확인하고 한 창에만 알린다.
//!
//! 설치 파일판은 GitHub 릴리스의 최신 버전을 읽고, 스토어판은 Windows의 스토어에 묻는다. 스토어는 심사가 끝난 뒤에
//! 새 버전을 내보내므로 GitHub의 버전을 쓰면 아직 받을 수 없는 버전을 알리게 된다. 요청에는 메모나 사용자를 알아볼 수 있는
//! 값을 넣지 않는다. 확인하지 못하면 알리지 않고 몇 시간 뒤 다시 확인한다.
//!
//! 알림은 사용자가 지금 쓰는 창 하나에만 보인다. 창마다 알릴 차례를 요청하고(`claim`) 처음 요청한 창이 받는다. 그래서
//! 메모 관리 창을 열지 않고 메모 창이나 위젯만 쓰는 때에도 보이고, 여러 창을 띄워도 한 번만 보인다.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::storage::{Storage, StorageError};
use crate::{links, package, tray};

/// 새 버전을 알릴지 여부를 담는 설정 키다. 값이 없으면 알린다.
const SETTING_KEY: &str = "update.notify";
/// 사용자가 미룬 버전과 다시 알릴 시각(`버전|밀리초`)을 담는 설정 키다.
const SNOOZE_KEY: &str = "update.snooze";
/// 알림을 닫은 뒤 같은 버전을 다시 알리기까지의 시간이다.
const SNOOZE: Duration = Duration::from_secs(3 * 24 * 60 * 60);
/// 앱을 시작한 뒤 처음 확인하기까지 기다리는 시간이다. 시작을 느리게 하지 않기 위함이다.
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
/// 인터넷에 연결되지 않아 확인하지 못했을 때 다시 확인하기까지의 시간이다.
const RETRY_INTERVAL: Duration = Duration::from_secs(3 * 60 * 60);
/// 확인할 때가 되었는지 보는 간격이다. PC가 절전 상태인 동안에는 기다리는 시간이 흐르지 않으므로 시각을 자주 본다.
const WAKE_INTERVAL: Duration = Duration::from_secs(15 * 60);
/// 새 버전이 있음을 모든 창에 알리는 이벤트다.
const UPDATE_AVAILABLE: &str = "update-available";

const API_HOST: &str = "api.github.com";
const API_PATH: &str = "/repos/yyuneu/PangNote/releases/latest";
const RELEASE_PAGE: &str = "https://github.com/yyuneu/PangNote/releases/tag/v";
const STORE_PAGE: &str = "ms-windows-store://downloadsandupdates";

/// 받을 수 있는 새 버전이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Update {
    /// 스토어는 새 버전의 번호를 알려 주지 않으므로 스토어판에서는 없다.
    pub version: Option<String>,
}

impl Update {
    fn key(&self) -> &str {
        self.version.as_deref().unwrap_or("store")
    }
}

#[derive(Default)]
struct State {
    available: Option<Update>,
    /// 어느 창이 이번 알림을 보였는지 여부다. 다음 확인 때 지운다.
    shown: bool,
    /// 지금 알림을 보이고 있는 창의 라벨이다. 사용자가 다 보기 전에 창이 닫히거나 가려지면 차례를 돌려놓는다.
    holder: Option<String>,
}

#[derive(Default)]
pub struct Updates(Mutex<State>);

impl Updates {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn available(&self) -> Option<Update> {
        self.lock().available.clone()
    }

    /// 창이 알림을 끝냈다. 다 보이지 못했으면(`seen`이 거짓) 다른 창이 다시 보일 수 있게 차례를 돌려놓는다.
    pub fn finish(&self, label: &str, seen: bool) {
        let mut state = self.lock();
        if state.holder.as_deref() == Some(label) {
            state.holder = None;
            state.shown = seen;
        }
    }
}

/// 하루에 한 번 확인한다. 개발 중에는 확인하지 않는다.
pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("pangnote-update".into())
        .spawn(move || {
            std::thread::sleep(first_check());
            let mut next = 0;
            loop {
                // 시계가 과거로 바뀌어 다음 확인이 너무 멀어졌으면 바로 확인한다.
                let now = now_ms();
                let due = now >= next || next - now > CHECK_INTERVAL.as_millis() as u64;
                if due && enabled(&app.state::<Storage>()) {
                    let wait = match check(&app) {
                        Ok(_) => CHECK_INTERVAL,
                        Err(_) => RETRY_INTERVAL,
                    };
                    next = now + wait.as_millis() as u64;
                }
                std::thread::sleep(WAKE_INTERVAL);
            }
        });
}

fn enabled(storage: &Storage) -> bool {
    !matches!(storage.get_setting(SETTING_KEY), Ok(Some(value)) if value == "0")
}

/// 지금 확인하고, 새 버전이 있으면 창들에 알린다. 네트워크의 응답을 기다리므로 별도 스레드에서 부른다.
pub fn check(app: &AppHandle) -> Result<Option<Update>, String> {
    let found = find(app)?;
    {
        let updates = app.state::<Updates>();
        let mut state = updates.lock();
        state.available = found.clone();
        state.shown = false;
        state.holder = None;
    }
    let _ = tray::set_update(app, found.is_some());
    if found.is_some() {
        let _ = app.emit(UPDATE_AVAILABLE, ());
    }
    Ok(found)
}

/// 알릴 것이 있고 아직 어느 창도 보이지 않았으면 이 창이 보일 차례를 얻는다.
pub fn claim(app: &AppHandle, label: &str) -> Option<Update> {
    let storage = app.state::<Storage>();
    if !enabled(&storage) {
        return None;
    }
    let snooze = storage.get_setting(SNOOZE_KEY).ok().flatten();
    let updates = app.state::<Updates>();
    let mut state = updates.lock();
    let update = state.available.clone().filter(|_| !state.shown)?;
    if is_snoozed(snooze.as_deref(), update.key(), now_ms()) {
        return None;
    }
    state.shown = true;
    state.holder = Some(label.to_owned());
    Some(update)
}

/// 알림을 닫았다. 같은 버전은 며칠 뒤에 다시 알린다. 더 새로운 버전은 바로 알린다.
pub async fn snooze(app: &AppHandle) -> Result<(), StorageError> {
    let Some(update) = app.state::<Updates>().available() else {
        return Ok(());
    };
    let until = now_ms() + SNOOZE.as_millis() as u64;
    app.state::<Storage>()
        .set_setting(SNOOZE_KEY.into(), format!("{}|{until}", update.key()))
        .await
}

/// 새 버전을 받는 곳을 연다. 설치 파일판은 릴리스 페이지, 스토어판은 스토어의 업데이트 화면이다.
/// 열었으면 설치할 동안 같은 버전을 다시 알리지 않는다. 저장을 기다리므로 별도 스레드에서 부른다.
pub fn open(app: &AppHandle) -> Result<(), String> {
    match app.state::<Updates>().available() {
        Some(Update {
            version: Some(version),
        }) => links::open_web(&format!("{RELEASE_PAGE}{version}"))?,
        Some(Update { version: None }) => links::open_store(STORE_PAGE)?,
        None => return Ok(()),
    }
    let _ = tauri::async_runtime::block_on(snooze(app));
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// 시계가 미래로 잘못 맞춰졌던 때에 미룬 값은 무시한다. 그 시각까지 알림이 멈추지 않게 한다.
fn is_snoozed(value: Option<&str>, key: &str, now: u64) -> bool {
    value
        .and_then(|value| value.rsplit_once('|'))
        .and_then(|(version, until)| Some((version, until.parse::<u64>().ok()?)))
        .is_some_and(|(version, until)| {
            version == key && now < until && until - now <= SNOOZE.as_millis() as u64
        })
}

/// `v1.2.3`이나 `1.2.3`을 숫자로 읽는다. 시험판처럼 다른 형식은 받지 않는다.
fn parse_version(text: &str) -> Option<[u32; 3]> {
    let mut parts = text.strip_prefix('v').unwrap_or(text).split('.');
    let mut next = || -> Option<u32> {
        let part = parts.next()?;
        part.bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| part.parse().ok())?
    };
    let version = [next()?, next()?, next()?];
    parts.next().is_none().then_some(version)
}

/// GitHub의 응답에서 지금보다 새로운 버전을 찾는다. 주소에 쓰는 값이므로 숫자로 읽은 버전만 돌려준다.
fn newer_release(body: &str, current: &str) -> Option<Update> {
    let release: serde_json::Value = serde_json::from_str(body).ok()?;
    let latest = parse_version(release.get("tag_name")?.as_str()?)?;
    (latest > parse_version(current)?).then(|| {
        let [major, minor, patch] = latest;
        Update {
            version: Some(format!("{major}.{minor}.{patch}")),
        }
    })
}

/// 측정용 빌드는 인터넷에 묻지 않고 환경 변수로 받은 버전을 새 버전으로 본다.
fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    #[cfg(feature = "bench")]
    if !crate::bench::real_update_check() {
        return Ok(std::env::var(crate::bench::UPDATE_ENV)
            .ok()
            .map(|version| Update {
                version: (version != "store").then_some(version),
            }));
    }
    #[cfg(windows)]
    if package::is_packaged() {
        return store::has_update(app)
            .map(|found| found.then_some(Update { version: None }))
            .map_err(|error| error.to_string());
    }
    #[cfg(windows)]
    let body = http::get(API_HOST, API_PATH).map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    let body = String::new();
    Ok(newer_release(
        &body,
        &app.package_info().version.to_string(),
    ))
}

fn first_check() -> Duration {
    if cfg!(feature = "bench") {
        FIRST_CHECK / 10
    } else {
        FIRST_CHECK
    }
}

#[cfg(windows)]
mod store {
    use tauri::{AppHandle, Manager};
    use windows::Services::Store::StoreContext;
    use windows::Win32::UI::Shell::IInitializeWithWindow;
    use windows::core::Interface;

    /// 스토어에 이 앱의 새 버전이 있는지 묻는다. 스토어에서 설치하지 않은 패키지는 오류를 돌려준다.
    pub fn has_update(app: &AppHandle) -> windows::core::Result<bool> {
        let context = StoreContext::GetDefault()?;
        // 데스크톱 앱은 주인이 되는 창을 알려야 한다.
        if let Some(hwnd) = app
            .webview_windows()
            .values()
            .find_map(|window| window.hwnd().ok())
        {
            // SAFETY: 창이 그사이 닫혀도 스토어가 대화 상자를 띄우지 않으므로 핸들을 쓰지 않는다.
            unsafe { context.cast::<IInitializeWithWindow>()?.Initialize(hwnd)? };
        }
        let updates = context
            .GetAppAndOptionalStorePackageUpdatesAsync()?
            .join()?;
        Ok(updates.Size()? > 0)
    }
}

#[cfg(windows)]
mod http {
    use std::ffi::c_void;

    use windows::Win32::Networking::WinHttp::{
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE, WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_QUERY_STATUS_CODE, WinHttpCloseHandle, WinHttpConnect, WinHttpOpen,
        WinHttpOpenRequest, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest, WinHttpSetTimeouts,
    };
    use windows::core::{Error, HSTRING, PCWSTR, Result, w};

    const TIMEOUT_MS: i32 = 10_000;
    const HTTPS_PORT: u16 = 443;
    /// 읽는 응답의 최대 크기다. 릴리스 정보는 수십 KB다.
    const MAX_BODY: usize = 1024 * 1024;

    struct Handle(*mut c_void);

    impl Handle {
        fn new(raw: *mut c_void) -> Result<Self> {
            if raw.is_null() {
                Err(Error::from_thread())
            } else {
                Ok(Self(raw))
            }
        }
    }

    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: 이 값이 연 핸들이며 한 번만 닫는다.
            let _ = unsafe { WinHttpCloseHandle(self.0) };
        }
    }

    /// HTTPS로 글을 받는다. Windows의 프록시 설정과 인증서 확인을 그대로 쓴다.
    pub fn get(host: &str, path: &str) -> Result<String> {
        let fail = || Error::new(windows::Win32::Foundation::E_FAIL, "응답을 읽지 못했다");
        // SAFETY: 핸들은 만든 순서의 반대로 닫힌다. 버퍼는 부르는 동안 살아 있고 길이를 함께 넘긴다.
        unsafe {
            let session = Handle::new(WinHttpOpen(
                w!("pangnote"),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                PCWSTR::null(),
                PCWSTR::null(),
                0,
            ))?;
            WinHttpSetTimeouts(session.0, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS)?;
            let connection = Handle::new(WinHttpConnect(
                session.0,
                &HSTRING::from(host),
                HTTPS_PORT,
                0,
            ))?;
            let request = Handle::new(WinHttpOpenRequest(
                connection.0,
                w!("GET"),
                &HSTRING::from(path),
                PCWSTR::null(),
                PCWSTR::null(),
                std::ptr::null(),
                WINHTTP_FLAG_SECURE,
            ))?;
            WinHttpSendRequest(request.0, None, None, 0, 0, 0)?;
            WinHttpReceiveResponse(request.0, std::ptr::null_mut())?;

            let mut status = 0u32;
            let mut size = size_of::<u32>() as u32;
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                PCWSTR::null(),
                Some((&raw mut status).cast()),
                &mut size,
                std::ptr::null_mut(),
            )?;
            if status != 200 {
                return Err(fail());
            }
            let mut body = Vec::new();
            let mut buffer = [0u8; 16 * 1024];
            loop {
                let mut read = 0;
                WinHttpReadData(
                    request.0,
                    buffer.as_mut_ptr().cast(),
                    buffer.len() as u32,
                    &mut read,
                )?;
                if read == 0 {
                    break;
                }
                body.extend_from_slice(&buffer[..read as usize]);
                if body.len() > MAX_BODY {
                    return Err(fail());
                }
            }
            String::from_utf8(body).map_err(|_| fail())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 더_새로운_버전만_알린다() {
        let body = |tag: &str| format!(r#"{{"tag_name":"{tag}","html_url":"https://x"}}"#);
        let found = |tag: &str| newer_release(&body(tag), "0.3.0").and_then(|u| u.version);
        assert_eq!(found("v0.3.1").as_deref(), Some("0.3.1"));
        assert_eq!(found("v0.10.0").as_deref(), Some("0.10.0"));
        assert_eq!(found("v0.3.0"), None);
        assert_eq!(found("v0.2.9"), None);
        assert_eq!(found("v0.4.0-beta"), None);
        assert_eq!(found("v0.4"), None);
        assert_eq!(found("v0.4.0/../../evil"), None);
        assert_eq!(newer_release("Not Found", "0.3.0"), None);
    }

    #[test]
    fn 미룬_버전은_기한까지_알리지_않는다() {
        let day = 24 * 60 * 60 * 1000;
        let value = format!("0.4.0|{}", 10 * day);
        assert!(is_snoozed(Some(&value), "0.4.0", 9 * day));
        assert!(!is_snoozed(Some(&value), "0.4.0", 10 * day));
        assert!(!is_snoozed(Some(&value), "0.5.0", 9 * day));
        // 너무 먼 미래의 기한은 시계가 잘못되었던 것이다
        assert!(!is_snoozed(Some(&value), "0.4.0", day));
        assert!(!is_snoozed(Some("깨진 값"), "0.4.0", day));
        assert!(!is_snoozed(None, "0.4.0", day));
    }

    #[test]
    fn 다_보이지_못한_창은_차례를_돌려놓는다() {
        let updates = Updates::default();
        let claim = |label: &str| {
            let mut state = updates.lock();
            state.shown = true;
            state.holder = Some(label.into());
        };
        claim("main");
        updates.finish("note-1", false);
        assert!(updates.lock().shown, "다른 창이 닫혀도 그대로다");
        updates.finish("main", false);
        assert!(!updates.lock().shown);
        claim("main");
        updates.finish("main", true);
        // 이미 다 보인 뒤에 창이 닫혀도 다시 알리지 않는다.
        updates.finish("main", false);
        assert!(updates.lock().shown);
    }

    /// 인터넷이 필요하므로 직접 실행할 때만 확인한다.
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn 릴리스_정보를_받아_읽는다() {
        let body = http::get(API_HOST, API_PATH).unwrap();
        assert!(newer_release(&body, "0.0.1").is_some());
        assert_eq!(newer_release(&body, "999.0.0"), None);
    }
}
