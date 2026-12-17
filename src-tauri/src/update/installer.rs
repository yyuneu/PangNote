//! 설치 파일판의 업데이트다. 릴리스의 설치 파일을 받아 확인하고, 앱이 끝날 때 실행한다.
//!
//! 설치 프로그램은 실행 중인 앱을 강제로 끝내므로 앱이 켜진 채로 실행하지 않는다. 먼저 모든 창에 닫기를 요청해 저장을
//! 마치게 하고, 저장하지 못한 창이 있으면 설치하지 않는다. 설치 파일은 GitHub가 릴리스에 적어 둔 SHA-256과 같을 때만 쓴다.

use std::path::PathBuf;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use super::{INSTALLING, Updates, reopen_arg, set_progress, settle};
use crate::tray;

#[cfg(windows)]
const DOWNLOAD_HOST: &str = "github.com";
const DOWNLOAD_PATH: &str = "/yyuneu/PangNote/releases/download";
/// 받는 설치 파일의 최대 크기다. 지금은 8MB쯤이다.
const MAX_INSTALLER: u64 = 200 * 1024 * 1024;
/// 창이 모두 닫히고 앱이 끝나기를 기다리는 시간이다. 저장을 이미 마쳤으므로 보통 1초 안에 끝난다.
const CLOSE_GRACE: Duration = Duration::from_secs(15);
/// 다 받은 뒤 창을 닫기까지의 시간이다. 다 찼음을 보이고 닫는다.
const FULL_PAUSE: Duration = Duration::from_millis(1100);

const DOWNLOAD_FAILED: &str = "새 버전을 받지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";
const DAMAGED: &str = "받은 파일이 올바르지 않아 설치하지 않았어요. 다시 해 주세요.";
const NOT_WRITTEN: &str = "받은 파일을 저장하지 못했어요. 저장 공간을 확인하고 다시 해 주세요.";
const NOT_CLOSED: &str = "닫히지 않은 창이 있어 업데이트를 멈췄어요. 저장하지 못한 메모가 있는지 확인하고 다시 해 주세요.";

/// 릴리스에 있는 설치 파일이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Installer {
    /// 주소에서 설치 파일을 가리키는 부분이다. 응답의 주소를 쓰지 않고 숫자로 읽은 버전으로 만든다.
    path: String,
    name: String,
    size: u64,
    sha256: [u8; 32],
}

impl Installer {
    /// 릴리스 정보에서 이 버전의 설치 파일을 찾는다. 확인할 해시가 없으면 쓰지 않는다.
    pub fn find(release: &serde_json::Value, version: &str) -> Option<Self> {
        let name = format!("pangnote_{version}_x64-setup.exe");
        let asset = release
            .get("assets")?
            .as_array()?
            .iter()
            .find(|asset| asset.get("name").and_then(|value| value.as_str()) == Some(&name))?;
        let size = asset.get("size")?.as_u64()?;
        let sha256 = parse_sha256(asset.get("digest")?.as_str()?)?;
        (1..=MAX_INSTALLER).contains(&size).then(|| Self {
            path: format!("{DOWNLOAD_PATH}/v{version}/{name}"),
            name,
            size,
            sha256,
        })
    }

    fn matches(&self, body: &[u8]) -> bool {
        body.len() as u64 == self.size && sha256(body) == Some(self.sha256)
    }
}

fn parse_sha256(digest: &str) -> Option<[u8; 32]> {
    let hex = digest.strip_prefix("sha256:")?;
    if hex.len() != 64 || !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    let mut hash = [0; 32];
    for (index, byte) in hash.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[index * 2..index * 2 + 2], 16).ok()?;
    }
    Some(hash)
}

#[cfg(windows)]
fn sha256(body: &[u8]) -> Option<[u8; 32]> {
    use windows::Win32::Security::Cryptography::{BCRYPT_SHA256_ALG_HANDLE, BCryptHash};

    let mut hash = [0; 32];
    // SAFETY: 두 버퍼는 부르는 동안 살아 있고 길이를 함께 넘긴다. 알고리즘 핸들은 Windows가 정한 값이라 닫지 않는다.
    unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, None, body, &mut hash) }
        .is_ok()
        .then_some(hash)
}

#[cfg(not(windows))]
fn sha256(_body: &[u8]) -> Option<[u8; 32]> {
    None
}

/// 앱이 끝나면 실행할 설치 파일이다.
pub struct Pending {
    path: PathBuf,
    reopen: &'static str,
}

impl Pending {
    /// 설치 프로그램을 실행하고 기다리지 않는다. 진행 막대만 보이고, 이전 버전을 제거하지 않고 덮어써 바로가기와 고정한
    /// 단추를 그대로 두며, 끝나면 앱을 다시 연다.
    pub fn launch(self) -> std::io::Result<()> {
        // 측정용 빌드는 사용자의 앱을 바꾸지 않도록 받은 파일을 실행하지 않고 지정한 프로그램을 실행한다.
        #[cfg(feature = "bench")]
        let program = crate::bench::installer().ok_or(std::io::ErrorKind::NotFound)?;
        #[cfg(not(feature = "bench"))]
        let program = &self.path;
        let mut command = std::process::Command::new(program);
        if let Some(dir) = self.path.parent() {
            command.current_dir(dir);
        }
        command
            .args(["/P", "/UPDATE", "/R", "/ARGS", self.reopen])
            .spawn()
            .map(|_| ())
    }
}

/// 설치 파일로 설치한 앱인지다. 직접 빌드한 실행 파일은 설치 프로그램이 다른 폴더에 설치하므로 제외한다.
pub fn is_installed() -> bool {
    #[cfg(feature = "bench")]
    return crate::bench::installer().is_some();
    #[cfg(not(feature = "bench"))]
    std::env::current_exe().is_ok_and(|exe| exe.with_file_name("uninstall.exe").is_file())
}

/// 받은 설치 파일을 두는 폴더다.
fn dir(app: &AppHandle) -> PathBuf {
    std::env::temp_dir().join(format!("{}.update", app.config().identifier))
}

/// 받아 둔 설치 파일을 지운다. 업데이트하는 중이면 지우지 않는다.
pub fn clean(app: &AppHandle) {
    if app.state::<Updates>().progress().is_none() {
        let _ = std::fs::remove_dir_all(dir(app));
    }
}

/// 설치 파일을 받아 확인하고 앱을 닫는다. 앱이 끝나면 설치가 시작되므로, 돌아왔으면 설치하지 못한 것이다.
pub fn run(app: &AppHandle, installer: &Installer) -> Result<(), String> {
    let path = download(app, installer)?;
    set_progress(app, Some(INSTALLING));
    std::thread::sleep(FULL_PAUSE);
    // 받는 동안 쓴 내용까지 저장했는지 다시 확인한다.
    settle(app)?;

    let updates = app.state::<Updates>();
    updates.lock().pending = Some(Pending {
        path,
        reopen: reopen_arg(app),
    });
    tray::quit(app, CLOSE_GRACE);
    std::thread::sleep(CLOSE_GRACE);
    // 저장하지 못한 창이 남아 있다. 나중에 앱을 끝낼 때 갑자기 설치하지 않도록 취소한다.
    updates.lock().pending = None;
    Err(NOT_CLOSED.into())
}

#[cfg(windows)]
fn download(app: &AppHandle, installer: &Installer) -> Result<PathBuf, String> {
    let body = super::http::get(
        DOWNLOAD_HOST,
        &installer.path,
        installer.size as usize,
        |received| {
            // 다 받아도 확인이 끝나기 전에는 100으로 보이지 않는다.
            let percent = received as u64 * 100 / installer.size;
            set_progress(app, Some(percent.min(99) as u8));
        },
    )
    .map_err(|_| DOWNLOAD_FAILED)?;
    if !installer.matches(&body) {
        return Err(DAMAGED.into());
    }
    let dir = dir(app);
    let path = dir.join(&installer.name);
    std::fs::create_dir_all(&dir)
        .and_then(|()| std::fs::write(&path, &body))
        .map_err(|_| NOT_WRITTEN)?;
    Ok(path)
}

#[cfg(not(windows))]
fn download(_app: &AppHandle, _installer: &Installer) -> Result<PathBuf, String> {
    Err(DOWNLOAD_FAILED.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    fn release(name: &str, digest: &str, size: u64) -> serde_json::Value {
        serde_json::json!({ "assets": [
            { "name": "다른 파일.zip", "size": 1, "digest": format!("sha256:{HASH}") },
            { "name": name, "size": size, "digest": digest,
              "browser_download_url": "https://example.com/evil.exe" },
        ] })
    }

    #[test]
    fn 이름과_해시가_맞는_설치_파일만_쓴다() {
        let name = "pangnote_0.5.0_x64-setup.exe";
        let digest = format!("sha256:{HASH}");
        let find =
            |digest: &str, size, version| Installer::find(&release(name, digest, size), version);
        // 응답에 적힌 주소는 쓰지 않는다.
        assert_eq!(
            find(&digest, 3, "0.5.0").unwrap().path,
            "/yyuneu/PangNote/releases/download/v0.5.0/pangnote_0.5.0_x64-setup.exe"
        );
        assert_eq!(find(&digest, 3, "0.5.1"), None);
        assert_eq!(find(HASH, 3, "0.5.0"), None);
        assert_eq!(find("sha256:12", 3, "0.5.0"), None);
        assert_eq!(find(&digest, 0, "0.5.0"), None);
        assert_eq!(find(&digest, MAX_INSTALLER + 1, "0.5.0"), None);
        assert_eq!(Installer::find(&serde_json::json!({}), "0.5.0"), None);
    }

    #[test]
    #[cfg(windows)]
    fn 내용이_바뀌면_설치하지_않는다() {
        let found = Installer::find(
            &release("pangnote_0.5.0_x64-setup.exe", &format!("sha256:{HASH}"), 3),
            "0.5.0",
        )
        .unwrap();
        assert!(found.matches(b"abc"));
        assert!(!found.matches(b"abd"));
        assert!(!found.matches(b"ab"));
    }
}
