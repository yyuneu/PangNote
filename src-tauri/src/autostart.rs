//! Windows 시작 프로그램 등록이다.
//!
//! 현재 사용자의 실행 항목에 값을 하나 쓴다. 작업 관리자의 시작 앱에서 사용자가 꺼 둔 설정은
//! 다른 위치에 저장되므로 건드리지 않는다.

use std::path::Path;

/// 시작 프로그램에 등록할 때 붙이는 인자다. 이 인자로 시작하면 메모 관리 창을 열지 않는다.
pub const AUTOSTART_ARG: &str = "--autostart";

#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

/// 시작 프로그램에 등록할 명령이다. 경로에 공백이 있어도 실행되도록 따옴표로 감싼다.
pub fn command_line(exe: &Path) -> String {
    format!("\"{}\" {AUTOSTART_ARG}", exe.display())
}

/// 지금 실행 중인 실행 파일을 시작 프로그램에 등록한다. 이미 같은 값이면 다시 쓰지 않는다.
#[cfg(windows)]
pub fn register(name: &str) -> Result<(), Box<dyn std::error::Error>> {
    let command = command_line(&std::env::current_exe()?);
    let key = windows_registry::CURRENT_USER.create(RUN_KEY)?;
    if key.get_string(name).ok().as_deref() != Some(command.as_str()) {
        key.set_string(name, &command)?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn register(_name: &str) -> Result<(), Box<dyn std::error::Error>> {
    Ok(())
}

/// 시작 프로그램에서 뺀다. 등록되어 있지 않으면 아무것도 하지 않는다.
#[cfg(windows)]
pub fn unregister(name: &str) -> Result<(), Box<dyn std::error::Error>> {
    let key = windows_registry::CURRENT_USER.create(RUN_KEY)?;
    if key.get_string(name).is_ok() {
        key.remove_value(name)?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn unregister(_name: &str) -> Result<(), Box<dyn std::error::Error>> {
    Ok(())
}

/// 설치 파일판이 이 PC의 시작 프로그램에 등록되어 있는지다. 스토어판에서도 읽을 수 있다.
#[cfg(windows)]
pub fn is_registered() -> bool {
    windows_registry::CURRENT_USER
        .open(RUN_KEY)
        .is_ok_and(|key| key.get_string(target().0).is_ok())
}

#[cfg(not(windows))]
pub fn is_registered() -> bool {
    false
}

/// 자동 시작 여부를 담는 설정 키다. 값이 없을 때의 동작은 `planned`가 정한다.
pub const SETTING_KEY: &str = "autostart.enabled";

/// 시작 프로그램 항목의 이름과 이 실행에서 등록을 다룰지 여부다.
///
/// 개발 중의 실행 파일이 시작 프로그램에 남지 않도록 배포용 빌드에서만 다룬다.
/// 측정용 빌드는 항목 이름을 따로 써서 실제 앱의 항목을 건드리지 않는다.
pub fn target() -> (&'static str, bool) {
    #[cfg(feature = "bench")]
    return (
        "pangnote-bench",
        std::env::var_os(crate::bench::AUTOSTART_ENV).is_some(),
    );
    #[cfg(not(feature = "bench"))]
    return ("pangnote", !cfg!(debug_assertions));
}

/// 앱을 시작할 때 적용할 값이다. `None`이면 Windows의 등록 상태를 건드리지 않는다.
///
/// 설치 파일판은 저장된 값을 따르고, 값이 없으면 등록한다. 스토어판은 저장된 값과 관계없이 Windows의 상태를 그대로 둔다.
/// 스토어는 동의 없이 Windows의 설정을 바꾸는 앱을 받지 않고(정책 10.2.8), 사용자가 Windows의 설정이나 작업 관리자에서
/// 켜거나 끈 것을 앱이 되돌리면 안 된다. 스토어판의 자동 시작은 사용자가 앱의 설정에서 고를 때만 바꾼다.
pub fn planned(saved: Option<bool>, packaged: bool) -> Option<bool> {
    (!packaged).then(|| saved.unwrap_or(true))
}

/// 설정에 맞게 시작 프로그램에 등록하거나 뺀다. 실패해도 앱의 실행과 메모의 저장에는 영향이 없다.
pub fn apply(enabled: bool) -> Result<(), String> {
    let (name, managed) = target();
    if !managed {
        return Ok(());
    }
    // 스토어판이 레지스트리에 쓴 값은 Windows가 읽지 못한다. 패키지의 자동 시작 항목을 쓴다.
    if crate::package::is_packaged() {
        return crate::package::set_startup(enabled);
    }
    let result = if enabled {
        register(name)
    } else {
        unregister(name)
    };
    result.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 스토어판은_시작할_때_자동_시작을_건드리지_않는다() {
        for saved in [None, Some(true), Some(false)] {
            assert_eq!(planned(saved, true), None);
        }
        assert_eq!(planned(None, false), Some(true));
        assert_eq!(planned(Some(true), false), Some(true));
        assert_eq!(planned(Some(false), false), Some(false));
    }

    #[test]
    fn 경로를_따옴표로_감싸고_자동_시작_인자를_붙인다() {
        let command = command_line(Path::new(r"C:\Program Files\pangnote\pangnote.exe"));
        assert_eq!(
            command,
            r#""C:\Program Files\pangnote\pangnote.exe" --autostart"#
        );
    }
}
