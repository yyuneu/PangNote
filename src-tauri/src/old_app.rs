//! 스토어판으로 옮긴 뒤 남아 있는 설치 파일판을 찾고 제거한다.
//!
//! 제거는 설치 파일판이 함께 설치한 제거 프로그램에 맡긴다. 조용히 제거하면(`/S`) 앱의 데이터를 지우지 않으며,
//! 옮긴 데이터는 제거 프로그램이 다루지 않는 폴더에 있다.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// 설치 파일판이 앱 목록에 등록한 자리다. 끝의 이름은 `tauri.conf.json`의 제품 이름이다.
/// 측정용 빌드는 사용자가 설치한 앱을 찾지 못하게 다른 이름을 본다.
#[cfg(all(windows, feature = "bench"))]
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\pangnote-bench";
#[cfg(all(windows, not(feature = "bench")))]
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\pangnote";
const UNINSTALLER: &str = "uninstall.exe";
/// 제거 프로그램은 자신을 임시 폴더로 옮겨 다시 실행하고 바로 끝난다. 그래서 파일이 사라지는 것으로 끝을 안다.
const WAIT: Duration = Duration::from_secs(30);

/// 설치 파일판의 제거 프로그램이다. 설치되어 있지 않으면 `None`이다.
#[cfg(windows)]
pub fn uninstaller() -> Option<PathBuf> {
    let location = windows_registry::CURRENT_USER
        .open(UNINSTALL_KEY)
        .and_then(|key| key.get_string("InstallLocation"))
        .ok()?;
    uninstaller_in(&location)
}

#[cfg(not(windows))]
pub fn uninstaller() -> Option<PathBuf> {
    None
}

/// 등록된 설치 위치에서 제거 프로그램을 찾는다. 설치 파일은 위치를 따옴표로 감싸 적는다.
fn uninstaller_in(location: &str) -> Option<PathBuf> {
    let dir = Path::new(location.trim().trim_matches('"'));
    let path = dir.join(UNINSTALLER);
    (dir.is_absolute() && path.is_file()).then_some(path)
}

/// 설치 파일판을 제거하고 끝나기를 기다린다. 제거했으면 참이다.
pub fn remove(uninstaller: &Path) -> bool {
    if std::process::Command::new(uninstaller)
        .arg("/S")
        .spawn()
        .is_err()
    {
        return false;
    }
    let started = Instant::now();
    while uninstaller.exists() {
        if started.elapsed() > WAIT {
            return false;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 따옴표로_감싼_설치_위치에서_제거_프로그램을_찾는다() {
        let dir = tempfile::tempdir().unwrap();
        let quoted = format!("\"{}\"", dir.path().display());
        assert_eq!(uninstaller_in(&quoted), None);

        let path = dir.path().join(UNINSTALLER);
        std::fs::write(&path, "").unwrap();
        assert_eq!(uninstaller_in(&quoted), Some(path));
    }

    #[test]
    fn 설치_위치가_절대_경로가_아니면_찾지_않는다() {
        assert_eq!(uninstaller_in(""), None);
        assert_eq!(uninstaller_in("\"\""), None);
        assert_eq!(uninstaller_in("pangnote"), None);
    }
}
