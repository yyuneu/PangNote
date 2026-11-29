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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 경로를_따옴표로_감싸고_자동_시작_인자를_붙인다() {
        let command = command_line(Path::new(r"C:\Program Files\pangnote\pangnote.exe"));
        assert_eq!(
            command,
            r#""C:\Program Files\pangnote\pangnote.exe" --autostart"#
        );
    }
}
