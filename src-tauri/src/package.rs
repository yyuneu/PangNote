//! 이 실행이 Microsoft Store판(MSIX 패키지)인지와, 스토어판에서 달라지는 값을 알아낸다.
//!
//! 같은 실행 파일을 설치 파일판과 스토어판에 함께 쓴다. 스토어판은 `AppData`와 레지스트리에 쓴 내용이 앱 전용 공간으로
//! 돌려지고 앱을 지우면 함께 사라진다. 그래서 데이터 폴더와 자동 시작 등록이 다르다. 패키지의 내용은 `scripts/msix.mjs`가
//! 정하며, 항목의 이름(`main`, 창의 종류)과 자동 시작 이름, 실행 별칭은 그 파일과 같아야 한다.

use std::path::PathBuf;

/// 메인 앱 항목의 이름이다. 위젯과 새 메모 항목은 창의 종류 이름을 그대로 쓴다.
const MAIN_APP: &str = "main";
/// 자동 시작 항목의 이름이다.
#[cfg(windows)]
const STARTUP_TASK: &str = "pangnote";
/// 어느 폴더에서나 앱을 실행할 수 있는 별칭이다. 설치 폴더의 실행 파일 경로는 업데이트할 때마다 바뀐다.
#[cfg(not(feature = "bench"))]
const ALIAS: &str = "pangnote.exe";
#[cfg(feature = "bench")]
const ALIAS: &str = "pangnote-bench.exe";

/// 패키지 패밀리 이름이다. 패키지로 설치된 앱이 아니면 `None`이다.
#[cfg(windows)]
pub fn family_name() -> Option<&'static str> {
    use std::sync::OnceLock;

    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::Storage::Packaging::Appx::{
        GetCurrentPackageFamilyName, PACKAGE_FAMILY_NAME_MAX_LENGTH,
    };
    use windows::core::PWSTR;

    static NAME: OnceLock<Option<String>> = OnceLock::new();
    NAME.get_or_init(|| {
        let mut buffer = [0u16; PACKAGE_FAMILY_NAME_MAX_LENGTH as usize + 1];
        let mut length = buffer.len() as u32;
        // SAFETY: 버퍼의 길이를 함께 넘긴다. 패키지가 아니면 오류 코드를 돌려주고 버퍼를 쓰지 않는다.
        let result =
            unsafe { GetCurrentPackageFamilyName(&mut length, Some(PWSTR(buffer.as_mut_ptr()))) };
        (result == ERROR_SUCCESS)
            .then(|| String::from_utf16_lossy(&buffer[..(length as usize).saturating_sub(1)]))
    })
    .as_deref()
}

#[cfg(not(windows))]
pub fn family_name() -> Option<&'static str> {
    None
}

/// 패키지로 설치된 앱으로 실행 중인지다.
pub fn is_packaged() -> bool {
    family_name().is_some()
}

/// 메인 앱의 앱 사용자 모델 ID다. 설치 파일판은 앱 식별자이고, 스토어판은 Windows가 패키지 항목에 정한 값이다.
pub fn main_app_id(identifier: &str) -> String {
    match family_name() {
        Some(family) => format!("{family}!{MAIN_APP}"),
        None => identifier.to_owned(),
    }
}

/// 창 종류의 앱 사용자 모델 ID다. 시작 메뉴의 위젯과 새 메모 항목과 같다.
pub fn kind_app_id(identifier: &str, kind: &str) -> String {
    match family_name() {
        Some(family) => format!("{family}!{kind}"),
        None => format!("{identifier}.{kind}"),
    }
}

/// 바로가기와 고정한 단추가 이 앱을 실행할 때 쓰는 경로다.
pub fn launch_exe() -> std::io::Result<PathBuf> {
    if is_packaged()
        && let Some(local) = std::env::var_os("LOCALAPPDATA")
    {
        return Ok(PathBuf::from(local)
            .join(r"Microsoft\WindowsApps")
            .join(ALIAS));
    }
    std::env::current_exe()
}

/// 같은 앱이 이미 실행 중인지다. 하나만 실행되게 하는 플러그인(tauri-plugin-single-instance)이 만드는 뮤텍스를 본다.
/// 관리자 권한으로 실행한 앱의 뮤텍스는 열지 못하고 거절되므로 그것도 실행 중으로 본다.
#[cfg(windows)]
pub fn is_running(identifier: &str) -> bool {
    use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED};
    use windows::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    use windows::core::HSTRING;

    let name = HSTRING::from(format!("{identifier}-sim"));
    // SAFETY: 이름은 부르는 동안 살아 있고, 연 핸들은 바로 닫는다.
    unsafe {
        match OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, &name) {
            Ok(mutex) => {
                let _ = CloseHandle(mutex);
                true
            }
            Err(error) => error.code() == ERROR_ACCESS_DENIED.to_hresult(),
        }
    }
}

#[cfg(not(windows))]
pub fn is_running(_identifier: &str) -> bool {
    false
}

/// Windows의 자동 시작으로 실행되었으면 자동 시작 인자를 붙여 다시 실행한다. 다시 실행했으면 참이고, 부른 쪽은 끝낸다.
///
/// 스토어판의 자동 시작은 인자를 넘기지 않는다. 이미 실행 중인 앱은 두 번째 실행의 인자만 받으므로, 인자가 없으면
/// PC를 켤 때 메모 관리 창이 열린다.
#[cfg(windows)]
pub fn relaunch_for_startup() -> bool {
    use windows::ApplicationModel::Activation::ActivationKind;
    use windows::ApplicationModel::AppInstance;

    if !is_packaged() || std::env::args().len() > 1 {
        return false;
    }
    let by_startup = AppInstance::GetActivatedEventArgs()
        .and_then(|args| args.Kind())
        .is_ok_and(|kind| kind == ActivationKind::StartupTask);
    by_startup
        && std::env::current_exe().is_ok_and(|exe| {
            std::process::Command::new(exe)
                .arg(crate::autostart::AUTOSTART_ARG)
                .spawn()
                .is_ok()
        })
}

#[cfg(not(windows))]
pub fn relaunch_for_startup() -> bool {
    false
}

/// 스토어판의 자동 시작이 Windows에서 켜져 있는지다. 알 수 없으면 꺼진 것으로 본다.
#[cfg(windows)]
pub fn startup_enabled() -> bool {
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    use windows::core::HSTRING;

    // `set_startup`과 같은 까닭으로 따로 실행한다.
    let work = std::thread::spawn(|| -> windows::core::Result<bool> {
        let state = StartupTask::GetAsync(&HSTRING::from(STARTUP_TASK))?
            .join()?
            .State()?;
        Ok(matches!(
            state,
            StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
        ))
    });
    matches!(work.join(), Ok(Ok(true)))
}

#[cfg(not(windows))]
pub fn startup_enabled() -> bool {
    false
}

/// 스토어판의 자동 시작을 켜거나 끈다. 사용자가 작업 관리자나 Windows의 설정에서 꺼 두었으면 Windows가 켜지 않으므로
/// 켜는 곳을 알리는 오류를 돌려준다.
#[cfg(windows)]
pub fn set_startup(enabled: bool) -> Result<(), String> {
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    use windows::core::HSTRING;

    // 창의 스레드(STA)에서는 결과를 기다릴 수 없으므로 따로 실행한다. 부른 스레드는 끝날 때까지 기다린다.
    let work = std::thread::spawn(move || -> windows::core::Result<bool> {
        let task = StartupTask::GetAsync(&HSTRING::from(STARTUP_TASK))?.join()?;
        if enabled {
            let state = task.RequestEnableAsync()?.join()?;
            return Ok(matches!(
                state,
                StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
            ));
        }
        task.Disable()?;
        Ok(true)
    });
    match work.join() {
        Ok(Ok(true)) => Ok(()),
        Ok(Ok(false)) => Err("Windows에서 자동 시작이 꺼져 있어요. Windows 설정의 앱 > 시작프로그램에서 pangnote를 켜 주세요.".into()),
        Ok(Err(error)) => Err(error.to_string()),
        Err(_) => Err("자동 시작을 바꾸지 못했어요.".into()),
    }
}

#[cfg(not(windows))]
pub fn set_startup(_enabled: bool) -> Result<(), String> {
    Ok(())
}
