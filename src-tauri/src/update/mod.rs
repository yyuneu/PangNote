//! 새 버전이 나왔는지 확인하고 한 창에만 알린다.
//!
//! 설치 파일판은 GitHub 릴리스의 최신 버전을 읽고, 스토어판은 Windows의 스토어에 묻는다. 스토어는 심사가 끝난 뒤에
//! 새 버전을 내보내므로 GitHub의 버전을 쓰면 아직 받을 수 없는 버전을 알리게 된다. 요청에는 메모나 사용자를 알아볼 수 있는
//! 값을 넣지 않는다. 확인하지 못하면 알리지 않고 몇 시간 뒤 다시 확인한다.
//!
//! 업데이트는 앱 안에서 끝낸다(`install`). 설치 파일판은 설치 파일을 받아 실행하고(`installer`), 스토어판은 Windows의
//! 스토어에 맡긴다(`store`). 앱 안에서 설치할 수 없으면 받는 곳을 연다(`open`).
//!
//! 알림은 사용자가 지금 쓰는 창 하나에만 보인다. 창마다 알릴 차례를 요청하고(`claim`) 처음 요청한 창이 받는다. 그래서
//! 메모 관리 창을 열지 않고 메모 창이나 위젯만 쓰는 때에도 보이고, 여러 창을 띄워도 한 번만 보인다.

#[cfg(windows)]
mod http;
mod installer;
#[cfg(windows)]
mod store;

use std::collections::HashSet;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::{IMAGE_WINDOW, MAIN_WINDOW};
use crate::storage::Storage;
use crate::{links, package, tray};
use installer::Installer;
pub use installer::Pending;

/// 새 버전을 알릴지 여부를 담는 설정 키다. 값이 없으면 알린다.
const SETTING_KEY: &str = "update.notify";
/// 앱을 시작한 뒤 처음 확인하기까지 기다리는 시간이다. 시작을 느리게 하지 않기 위함이다.
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
/// 인터넷에 연결되지 않아 확인하지 못했을 때 다시 확인하기까지의 시간이다.
const RETRY_INTERVAL: Duration = Duration::from_secs(3 * 60 * 60);
/// 확인할 때가 되었는지 보는 간격이다. PC가 절전 상태인 동안에는 기다리는 시간이 흐르지 않으므로 시각을 자주 본다.
const WAKE_INTERVAL: Duration = Duration::from_secs(15 * 60);
/// 새 버전이 있음을 모든 창에 알리는 이벤트다.
const UPDATE_AVAILABLE: &str = "update-available";
/// 업데이트가 얼마나 진행되었는지 모든 창에 알리는 이벤트다. 페이로드는 0에서 100이고, 멈췄으면 `null`이다.
const UPDATE_PROGRESS: &str = "update-progress";
/// 곧 앱이 끝나니 미뤄 둔 저장을 바로 하고 결과를 답하라고(`settled`) 모든 창에 알리는 이벤트다.
const UPDATE_SAVE_NOW: &str = "update-save-now";
/// 업데이트를 시작하라고 한 창에 알리는 이벤트다. 페이로드는 그 창의 라벨이다.
const UPDATE_START: &str = "update-start";
/// 모든 창의 대답을 기다리는 최대 시간이다. 저장소가 잠겨 저장이 실패하기까지 걸리는 시간보다 길다.
const SETTLE_TIMEOUT: Duration = Duration::from_secs(10);
const NOT_SAVED: &str =
    "저장하지 못한 내용이 있어 업데이트를 멈췄어요. 메모가 저장된 뒤에 다시 해 주세요.";
const DRAFT_OPEN: &str =
    "작성하던 내용이 열려 있어 업데이트를 멈췄어요. 저장하거나 닫고 다시 해 주세요.";
/// 다 받아 설치하는 중을 뜻하는 진행률이다.
const INSTALLING: u8 = 100;
/// 업데이트를 마치고 다시 열 때 붙이는 인자다. 메모 관리 창을 열고 업데이트했음을 알린다.
const UPDATED_ARG: &str = "--updated";
/// 메모 관리 창을 열어 두지 않았을 때 붙이는 인자다. 띄워 둔 메모와 위젯만 다시 연다.
const UPDATED_WINDOWS_ARG: &str = "--updated=windows";

/// 읽는 릴리스 정보의 최대 크기다. 보통 수십 KB다.
#[cfg(windows)]
const MAX_RELEASE_INFO: usize = 1024 * 1024;
const API_HOST: &str = "api.github.com";
const API_PATH: &str = "/repos/yyuneu/PangNote/releases/latest";
/// 버전 하나의 릴리스 정보다. 뒤에 버전을 붙인다.
#[cfg(windows)]
const TAG_PATH: &str = "/repos/yyuneu/PangNote/releases/tags/v";
const RELEASE_PAGE: &str = "https://github.com/yyuneu/PangNote/releases/tag/v";
/// 패치노트에 넣은 이미지 하나의 최대 크기다.
#[cfg(windows)]
const MAX_NOTE_IMAGE: usize = 4 * 1024 * 1024;
/// 패치노트의 이미지를 받아 오는 곳이다. 이 저장소의 릴리스에 붙인 파일, GitHub의 글에 끌어다 올린 파일,
/// 이 저장소에 올린 파일이다. 그 밖의 주소는 받지 않는다.
const IMAGE_SOURCES: [(&str, &str); 3] = [
    ("github.com", "/yyuneu/PangNote/releases/download/"),
    ("github.com", "/user-attachments/assets/"),
    ("raw.githubusercontent.com", "/yyuneu/PangNote/"),
];
/// 업데이트하고 다시 연 뒤 이 시간 안에 뜬 창에만 업데이트했음을 알린다. 한참 뒤에 연 창에는 알리지 않는다.
const UPDATED_NOTICE: Duration = Duration::from_secs(90);
const STORE_PAGE: &str = "ms-windows-store://downloadsandupdates";

/// 받을 수 있는 새 버전이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Update {
    /// 스토어는 새 버전의 번호를 알려 주지 않으므로 스토어판에서는 없다.
    pub version: Option<String>,
    /// 앱 안에서 받아 설치할 수 있는지다. 아니면 받는 곳을 연다.
    pub installable: bool,
    #[serde(skip)]
    installer: Option<Installer>,
}

/// 창에 보일 알림이다.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Notice {
    /// 새 버전이 있다.
    Available(Update),
}

/// 버전 하나의 패치노트다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReleaseNotes {
    pub version: String,
    /// 릴리스에 적은 글이다. 마크다운이다.
    pub text: String,
}

impl Update {
    fn key(&self) -> &str {
        self.version.as_deref().unwrap_or("store")
    }
}

/// 앱을 닫아도 되는지 창이 답한 값이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Settled {
    Ready,
    /// 저장하지 못한 내용이 있다.
    Unsaved,
    /// 아직 저장하지 않은 일정을 쓰고 있다.
    Draft,
}

#[derive(Default)]
struct State {
    available: Option<Update>,
    /// 어느 창이 이번 알림을 보였는지 여부다. 다음 확인 때 지운다.
    shown: bool,
    /// 사용자가 알림을 닫은 버전이다. 저장하지 않으므로 앱을 다시 실행하면 다시 알린다.
    dismissed: Option<String>,
    /// 지금 알림을 보이고 있는 창의 라벨이다. 사용자가 다 보기 전에 창이 닫히거나 가려지면 차례를 돌려놓는다.
    holder: Option<String>,
    /// 받거나 설치하는 중이면 진행률이다. 한 번에 하나만 진행한다.
    progress: Option<u8>,
    /// 앱이 끝날 때 실행할 설치 파일이다. 모든 창이 저장을 마치고 닫힌 뒤에만 실행한다.
    pending: Option<Pending>,
    /// 앱을 닫아도 되는지 묻는 동안 창의 대답을 받는 곳이다.
    replies: Option<Sender<(String, Settled)>>,
    /// 업데이트를 마치고 다시 연 실행이면 지금 버전과 다시 연 시각이다.
    updated: Option<(String, Instant)>,
    /// 업데이트했음을 이미 알린 창의 라벨이다. 열려 있는 창마다 한 번씩 알린다.
    updated_shown: HashSet<String>,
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

    pub fn progress(&self) -> Option<u8> {
        self.lock().progress
    }

    /// 앱을 닫아도 되는지 창이 답했다.
    pub fn settled(&self, label: &str, reply: Settled) {
        if let Some(replies) = &self.lock().replies {
            let _ = replies.send((label.to_owned(), reply));
        }
    }

    /// 업데이트를 시작할 차례를 얻는다. 이미 진행 중이면 거짓이다.
    fn begin(&self) -> bool {
        let mut state = self.lock();
        if state.progress.is_some() {
            return false;
        }
        state.progress = Some(0);
        true
    }

    /// 창이 알림을 끝냈다. 다 보이지 못했으면(`seen`이 거짓) 다른 창이 다시 보일 수 있게 차례를 돌려놓는다.
    pub fn finish(&self, label: &str, seen: bool) {
        let mut state = self.lock();
        if state.holder.as_deref() == Some(label) {
            state.holder = None;
            state.shown = seen;
        }
    }

    /// 새로 확인한 결과를 담는다. 업데이트하는 중이거나 알림이 떠 있으면 다른 창이 또 알리지 않게 둔다.
    fn found(&self, update: Option<Update>) {
        let mut state = self.lock();
        state.available = update;
        if state.progress.is_none() && state.holder.is_none() {
            state.shown = false;
        }
    }

    /// 이 창이 알릴 차례를 얻는다. 알림을 띄운 창이 다시 불러와졌으면 그 창이 이어서 알린다.
    fn take(&self, label: &str) -> Option<Update> {
        let mut state = self.lock();
        let update = state.available.clone()?;
        let mine = state.holder.as_deref() == Some(label);
        if state.progress.is_some()
            || (state.shown && !mine)
            || state.dismissed.as_deref() == Some(update.key())
        {
            return None;
        }
        state.shown = true;
        state.holder = Some(label.to_owned());
        Some(update)
    }

    /// 사용자가 알림을 닫았다. 앱을 다시 실행하거나 더 새로운 버전이 나올 때까지 알리지 않는다.
    pub fn dismiss(&self) {
        let mut state = self.lock();
        state.dismissed = state
            .available
            .as_ref()
            .map(|update| update.key().to_owned());
    }
}

/// 이 실행이 업데이트를 마치고 다시 연 것인지다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reopened {
    No,
    /// 메모 관리 창도 다시 연다.
    Main,
    /// 띄워 둔 메모와 위젯만 다시 연다.
    Windows,
}

pub fn reopened_from_args(mut args: impl Iterator<Item = String>) -> Reopened {
    args.find_map(|arg| match arg.as_str() {
        UPDATED_ARG => Some(Reopened::Main),
        UPDATED_WINDOWS_ARG => Some(Reopened::Windows),
        _ => None,
    })
    .unwrap_or(Reopened::No)
}

/// 업데이트한 뒤 다시 열 때 붙일 인자다. 지금 열려 있는 창에 맞춘다.
fn reopen_arg(app: &AppHandle) -> &'static str {
    if app.get_webview_window(MAIN_WINDOW).is_some() {
        UPDATED_ARG
    } else {
        UPDATED_WINDOWS_ARG
    }
}

/// 업데이트했음을 다시 연 창마다 한 번씩 알린다.
pub fn mark_updated(app: &AppHandle) {
    app.state::<Updates>().lock().updated =
        Some((app.package_info().version.to_string(), Instant::now()));
}

/// 방금 업데이트했고 이 창이 아직 알리지 않았으면 지금 버전이다. 쓰고 있는 창 하나에만 알리면 다른 창을 보던
/// 사용자가 놓치므로 창마다 알린다.
pub fn claim_updated(app: &AppHandle, label: &str) -> Option<String> {
    let updates = app.state::<Updates>();
    let mut state = updates.lock();
    let (version, at) = state.updated.clone()?;
    if at.elapsed() > UPDATED_NOTICE {
        state.updated = None;
        state.updated_shown.clear();
        return None;
    }
    state
        .updated_shown
        .insert(label.to_owned())
        .then_some(version)
}

/// 릴리스에 적은 글에서 사람이 읽는 패치노트만 남긴다. 접어 둔 PR 목록부터는 뺀다.
fn notes_text(release: &str) -> Option<String> {
    let release: serde_json::Value = serde_json::from_str(release).ok()?;
    let body = release.get("body")?.as_str()?;
    let text = body.split("<details").next().unwrap_or(body).trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// 버전의 패치노트를 GitHub에서 읽는다. `version`이 없으면 지금 버전이다. 네트워크의 응답을 기다리므로 별도
/// 스레드에서 부른다.
pub fn release_notes(app: &AppHandle, version: Option<String>) -> Result<ReleaseNotes, String> {
    const FAILED: &str = "패치노트를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";
    let version = version.unwrap_or_else(|| app.package_info().version.to_string());
    let [major, minor, patch] = parse_version(&version).ok_or(FAILED)?;
    let version = format!("{major}.{minor}.{patch}");
    // 확인용 빌드는 릴리스를 고치지 않고도 화면을 볼 수 있게 파일의 글을 패치노트로 쓴다.
    #[cfg(feature = "bench")]
    if let Some(text) =
        std::env::var_os("PANGNOTE_BENCH_NOTES").and_then(|path| std::fs::read_to_string(path).ok())
    {
        return Ok(ReleaseNotes { version, text });
    }
    #[cfg(windows)]
    let body = http::get(
        API_HOST,
        &format!("{TAG_PATH}{version}"),
        MAX_RELEASE_INFO,
        |_| {},
    )
    .ok()
    .and_then(|body| String::from_utf8(body).ok())
    .ok_or(FAILED)?;
    #[cfg(not(windows))]
    let body = String::new();
    let text = notes_text(&body).ok_or(FAILED)?;
    Ok(ReleaseNotes { version, text })
}

/// 패치노트의 이미지 주소를 받아 올 호스트와 경로로 나눈다. 정해 둔 곳의 주소가 아니면 `None`이다.
fn image_source(url: &str) -> Option<(&'static str, &str)> {
    let rest = url.strip_prefix("https://")?;
    let (host, path) = rest.split_at(rest.find('/')?);
    let plain = path.len() <= 300
        && !path.contains("..")
        && path
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"/-_.".contains(&byte));
    IMAGE_SOURCES
        .iter()
        .find(|(from, prefix)| {
            *from == host && path.len() > prefix.len() && path.starts_with(prefix)
        })
        .filter(|_| plain)
        .map(|(from, _)| (*from, path))
}

/// 내용이 화면에 그릴 수 있는 이미지(PNG, JPEG, GIF, WebP)인지 본다. 앞의 몇 바이트로 가린다.
fn is_picture(bytes: &[u8]) -> bool {
    bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(&[0xFF, 0xD8, 0xFF])
        || bytes.starts_with(b"GIF87a")
        || bytes.starts_with(b"GIF89a")
        || (bytes.len() > 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP")
}

/// 패치노트에 넣은 이미지를 GitHub에서 받는다. 받은 내용은 저장하지 않는다. 네트워크의 응답을 기다리므로
/// 별도 스레드에서 부른다.
pub fn release_image(url: &str) -> Result<Vec<u8>, String> {
    const FAILED: &str = "이미지를 불러오지 못했어요.";
    let (host, path) = image_source(url).ok_or(FAILED)?;
    #[cfg(windows)]
    let body = http::get(host, path, MAX_NOTE_IMAGE, |_| {}).map_err(|_| FAILED)?;
    #[cfg(not(windows))]
    let body = {
        let _ = (host, path);
        Vec::new()
    };
    if is_picture(&body) {
        Ok(body)
    } else {
        Err(FAILED.into())
    }
}

/// 버전의 릴리스 페이지를 브라우저로 연다.
pub fn open_release(app: &AppHandle, version: Option<String>) -> Result<(), String> {
    let version = version.unwrap_or_else(|| app.package_info().version.to_string());
    let [major, minor, patch] = parse_version(&version).ok_or("버전을 알 수 없어요.")?;
    links::open_web(&format!("{RELEASE_PAGE}{major}.{minor}.{patch}"))
}

/// 하루에 한 번 확인한다. 개발 중에는 확인하지 않는다.
pub fn start(app: AppHandle) {
    #[cfg(windows)]
    store::mark_started();
    if cfg!(debug_assertions) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("pangnote-update".into())
        .spawn(move || {
            std::thread::sleep(first_check());
            // 지난 업데이트에서 받은 설치 파일을 지운다. 이 앱을 다시 연 설치 프로그램은 그사이 끝난다.
            installer::clean(&app);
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
    app.state::<Updates>().found(found.clone());
    let _ = tray::set_update(app, found.is_some());
    if found.is_some() {
        let _ = app.emit(UPDATE_AVAILABLE, ());
    }
    Ok(found)
}

/// 알릴 것이 있고 아직 어느 창도 보이지 않았으면 이 창이 보일 차례를 얻는다.
pub fn claim(app: &AppHandle, label: &str) -> Option<Notice> {
    if !enabled(&app.state::<Storage>()) {
        return None;
    }
    app.state::<Updates>().take(label).map(Notice::Available)
}

/// 새 버전을 받아 설치하고 앱을 다시 연다. 끝날 때까지 돌아오지 않으므로 별도 스레드에서 부른다.
///
/// 설치를 시작하면 앱이 끝나므로 돌아오지 않는다. 이미 진행 중이거나 사용자가 스토어의 확인 창에서 취소했으면 `Ok`다.
/// 실패해도 지금 버전을 그대로 쓸 수 있다. `label`은 업데이트를 누른 창이다.
pub fn install(app: &AppHandle, label: &str) -> Result<(), String> {
    let updates = app.state::<Updates>();
    let Some(update) = updates.available() else {
        return Ok(());
    };
    if !update.installable {
        return open(app);
    }
    if !updates.begin() {
        return Ok(());
    }
    let _ = app.emit(UPDATE_PROGRESS, Some(0u8));
    // 저장하지 못한 내용이 있으면 받기 전에 알린다. 스토어판은 받은 뒤 바로 앱이 끝나므로 여기서 반드시 확인한다.
    let result = settle(app).and_then(|()| match &update.installer {
        Some(installer) => installer::run(app, installer),
        #[cfg(windows)]
        None => store::install(app, label),
        #[cfg(not(windows))]
        None => Err(label.to_owned()),
    });
    set_progress(app, None);
    result
}

/// 알림 영역의 메뉴에서 업데이트를 골랐다. 진행과 실패를 볼 수 있게 열린 창 하나가 업데이트를 시작한다.
pub fn request(app: &AppHandle) {
    let mut windows: Vec<_> = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| label != IMAGE_WINDOW)
        .map(|(_, window)| window)
        .collect();
    // 보이는 창을 먼저 고르고, 그중에서는 메모 관리 창을 먼저 고른다.
    windows.sort_by_key(|window| {
        let shown = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(true);
        (!shown, window.label() != MAIN_WINDOW)
    });
    if let Some(window) = windows.first() {
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = app.emit(UPDATE_START, window.label());
    }
}

/// 모든 창이 저장을 마쳤는지 묻는다. 저장하지 못했거나 쓰던 일정이 있거나 대답이 없으면 실패한다.
fn settle(app: &AppHandle) -> Result<(), String> {
    let (sender, receiver) = mpsc::channel();
    let updates = app.state::<Updates>();
    updates.lock().replies = Some(sender);
    // 이미지 창은 저장할 것이 없어 대답하지 않는다.
    let mut waiting: HashSet<String> = app
        .webview_windows()
        .into_keys()
        .filter(|label| label != IMAGE_WINDOW)
        .collect();
    let _ = app.emit(UPDATE_SAVE_NOW, ());
    let deadline = Instant::now() + SETTLE_TIMEOUT;
    let result = loop {
        // 그사이 닫힌 창은 닫히기 전에 저장을 마쳤다.
        waiting.retain(|label| app.get_webview_window(label).is_some());
        if waiting.is_empty() {
            break Ok(());
        }
        if Instant::now() >= deadline {
            break Err(NOT_SAVED.into());
        }
        match receiver.recv_timeout(Duration::from_millis(200)) {
            Ok((label, Settled::Ready)) => {
                waiting.remove(&label);
            }
            Ok((_, Settled::Unsaved)) => break Err(NOT_SAVED.into()),
            Ok((_, Settled::Draft)) => break Err(DRAFT_OPEN.into()),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break Err(NOT_SAVED.into()),
        }
    };
    updates.lock().replies = None;
    result
}

/// 진행률이 바뀌었을 때만 창들에 알린다.
fn set_progress(app: &AppHandle, progress: Option<u8>) {
    let before = std::mem::replace(&mut app.state::<Updates>().lock().progress, progress);
    if before != progress {
        let _ = app.emit(UPDATE_PROGRESS, progress);
    }
}

/// 앱이 끝날 때 실행할 설치 파일을 꺼낸다. 끝나기 시작하자마자 꺼내야 남은 저장이 오래 걸려도 취소되지 않는다.
/// 실행(`Pending::launch`)은 저장을 모두 마친 뒤에 한다.
pub fn take_pending(app: &AppHandle) -> Option<Pending> {
    app.try_state::<Updates>()
        .and_then(|updates| updates.lock().pending.take())
}

/// Microsoft Store에서 받은 앱인지다. 측정용 빌드는 `PANGNOTE_BENCH_UPDATE=store`로 흉내 낸다.
pub fn from_store() -> bool {
    #[cfg(feature = "bench")]
    if std::env::var(crate::bench::UPDATE_ENV).is_ok_and(|value| value == "store") {
        return true;
    }
    crate::package::is_packaged()
}

/// 새 버전을 받는 곳을 연다. 설치 파일판은 릴리스 페이지, 스토어판은 스토어의 업데이트 화면이다.
/// 열었으면 앱을 다시 실행할 때까지 같은 버전을 알리지 않는다.
pub fn open(app: &AppHandle) -> Result<(), String> {
    match app.state::<Updates>().available() {
        Some(Update {
            version: Some(version),
            ..
        }) => links::open_web(&format!("{RELEASE_PAGE}{version}"))?,
        Some(Update { version: None, .. }) => links::open_store(STORE_PAGE)?,
        None => return Ok(()),
    }
    app.state::<Updates>().dismiss();
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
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
        let version = format!("{major}.{minor}.{patch}");
        let installer = Installer::find(&release, &version);
        Update {
            version: Some(version),
            installable: installer.is_some(),
            installer,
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
                installable: false,
                installer: None,
            }));
    }
    #[cfg(windows)]
    if package::is_packaged() {
        return store::has_update(app)
            .map(|found| {
                found.then_some(Update {
                    version: None,
                    installable: true,
                    installer: None,
                })
            })
            .map_err(|error| error.to_string());
    }
    #[cfg(windows)]
    let body = http::get(API_HOST, API_PATH, MAX_RELEASE_INFO, |_| {})
        .ok()
        .and_then(|body| String::from_utf8(body).ok())
        .ok_or("릴리스 정보를 읽지 못했다")?;
    #[cfg(not(windows))]
    let body = String::new();
    let current = app.package_info().version.to_string();
    #[cfg(feature = "bench")]
    let current = crate::bench::pretend_version().unwrap_or(current);
    Ok(newer_release(&body, &current).map(|update| Update {
        installable: update.installable && installer::is_installed(),
        ..update
    }))
}

fn first_check() -> Duration {
    if cfg!(feature = "bench") {
        FIRST_CHECK / 10
    } else {
        FIRST_CHECK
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

    fn update(version: &str) -> Option<Update> {
        newer_release(&format!(r#"{{"tag_name":"v{version}"}}"#), "0.1.0")
    }

    #[test]
    fn 닫은_버전은_다시_알리지_않고_더_새로운_버전은_알린다() {
        let updates = Updates::default();
        updates.found(update("0.4.0"));
        assert!(updates.take("main").is_some());
        updates.finish("main", true);
        updates.dismiss();
        updates.found(update("0.4.0"));
        assert!(updates.take("main").is_none());
        updates.found(update("0.5.0"));
        assert!(updates.take("main").is_some());

        // 닫은 버전은 저장하지 않는다. 앱을 다시 실행한 것과 같다.
        let restarted = Updates::default();
        restarted.found(update("0.4.0"));
        assert!(restarted.take("main").is_some());
    }

    #[test]
    fn 알림이_떠_있는_동안_다시_확인해도_다른_창이_알리지_않는다() {
        let updates = Updates::default();
        updates.found(update("0.4.0"));
        assert!(updates.take("main").is_some());
        updates.found(update("0.4.0"));
        assert!(updates.take("note-1").is_none());
        // 언어를 바꿔 다시 불러온 창은 이어서 알린다.
        assert!(updates.take("main").is_some());
        // 알림을 띄운 창이 닫히면 다른 창이 알린다.
        updates.finish("main", false);
        assert!(updates.take("note-1").is_some());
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

    #[test]
    fn 업데이트는_한_번에_하나만_진행한다() {
        let updates = Updates::default();
        assert!(updates.begin());
        assert!(!updates.begin());
        updates.lock().progress = None;
        assert!(updates.begin());
    }

    #[test]
    fn 다시_연_실행을_인자로_알아본다() {
        let read =
            |arg: &str| reopened_from_args(["pangnote.exe", arg].map(String::from).into_iter());
        assert_eq!(read("--autostart"), Reopened::No);
        assert_eq!(read(UPDATED_ARG), Reopened::Main);
        assert_eq!(read(UPDATED_WINDOWS_ARG), Reopened::Windows);
    }

    /// 인터넷이 필요하므로 직접 실행할 때만 확인한다.
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn 릴리스_정보를_받아_읽는다() {
        let body = http::get(API_HOST, API_PATH, MAX_RELEASE_INFO, |_| {}).unwrap();
        let body = String::from_utf8(body).unwrap();
        assert!(newer_release(&body, "0.0.1").unwrap().installable);
        assert_eq!(newer_release(&body, "999.0.0"), None);
    }

    #[test]
    fn notes_text_keeps_the_written_part_only() {
        let release = serde_json::json!({
            "body": "# pangnote v1\n\n- 하나\n\n<details>\n<summary>PR</summary>\n- #1\n</details>\n"
        })
        .to_string();
        assert_eq!(
            notes_text(&release).as_deref(),
            Some("# pangnote v1\n\n- 하나")
        );
        assert_eq!(notes_text(r#"{"body":""}"#), None);
        assert_eq!(notes_text(r#"{"message":"Not Found"}"#), None);
        assert_eq!(notes_text("깨진 응답"), None);
    }

    #[test]
    fn note_images_come_only_from_known_places() {
        assert_eq!(
            image_source("https://github.com/yyuneu/PangNote/releases/download/v1.0.0/help.png"),
            Some((
                "github.com",
                "/yyuneu/PangNote/releases/download/v1.0.0/help.png"
            ))
        );
        assert_eq!(
            image_source(
                "https://github.com/user-attachments/assets/0a1b2c3d-0000-4000-8000-000000000000"
            ),
            Some((
                "github.com",
                "/user-attachments/assets/0a1b2c3d-0000-4000-8000-000000000000"
            ))
        );
        assert_eq!(
            image_source("https://raw.githubusercontent.com/yyuneu/PangNote/main/a.png"),
            Some(("raw.githubusercontent.com", "/yyuneu/PangNote/main/a.png"))
        );
        for url in [
            "http://github.com/yyuneu/PangNote/releases/download/v1/a.png",
            "https://example.com/yyuneu/PangNote/releases/download/v1/a.png",
            "https://github.com/other/repo/releases/download/v1/a.png",
            "https://github.com/yyuneu/PangNote/releases/download/",
            "https://github.com/yyuneu/PangNote/releases/download/../../../other/a.png",
            "https://github.com/user-attachments/assets/a.png?x=1",
            "https://github.com.evil.com/user-attachments/assets/a",
            "https://github.com",
        ] {
            assert_eq!(image_source(url), None, "{url}");
        }
    }

    #[test]
    fn pictures_are_told_by_their_first_bytes() {
        assert!(is_picture(b"\x89PNG\r\n\x1a\n...."));
        assert!(is_picture(&[0xFF, 0xD8, 0xFF, 0xE0]));
        assert!(is_picture(b"GIF89a.."));
        assert!(is_picture(b"RIFF\0\0\0\0WEBPVP8 "));
        assert!(!is_picture(b"<svg xmlns"));
        assert!(!is_picture(b"MZ\x90\0"));
        assert!(!is_picture(b""));
    }
}
