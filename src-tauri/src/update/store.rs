//! 스토어판의 업데이트다. 새 버전의 확인, 다운로드, 설치를 모두 Windows의 스토어에 맡긴다.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{OnceLock, mpsc};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use windows::Services::Store::{StoreContext, StorePackageUpdateState, StorePackageUpdateStatus};
use windows::Win32::System::Recovery::{
    RESTART_NO_CRASH, RESTART_NO_HANG, RESTART_NO_REBOOT, RegisterApplicationRestart,
    UnregisterApplicationRestart,
};
use windows::Win32::UI::Shell::IInitializeWithWindow;
use windows::core::{AgileReference, HSTRING, Interface, Ref, Result};
use windows_future::AsyncOperationProgressHandler;

use super::{INSTALLING, UPDATE_SAVE_NOW, reopen_arg, set_progress};
use crate::tray::Quitting;

/// Windows는 이 시간보다 오래 실행한 앱만 업데이트 뒤에 다시 연다.
const RESTARTABLE_AFTER: Duration = Duration::from_secs(62);
/// 업데이트 확인을 시작한 시각이다. 앱을 시작한 시각과 거의 같다.
static STARTED: OnceLock<Instant> = OnceLock::new();

pub fn mark_started() {
    let _ = STARTED.set(Instant::now());
}

const FAILED: &str =
    "Microsoft Store에서 업데이트하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";

/// 스토어에 이 앱의 새 버전이 있는지 묻는다. 스토어에서 설치하지 않은 패키지는 오류를 돌려준다.
pub fn has_update(app: &AppHandle) -> Result<bool> {
    let updates = context(app, None)?
        .GetAppAndOptionalStorePackageUpdatesAsync()?
        .join()?;
    Ok(updates.Size()? > 0)
}

/// 스토어의 확인 창을 띄우고 새 버전을 받아 설치한다. 설치할 때 Windows가 앱을 끝내고 새 버전을 다시 연다.
pub fn install(app: &AppHandle, label: &str) -> std::result::Result<(), String> {
    if let Some(started) = STARTED.get() {
        std::thread::sleep(RESTARTABLE_AFTER.saturating_sub(started.elapsed()));
    }
    // 업데이트 뒤에 Windows가 이 인자로 다시 연다.
    let flags = RESTART_NO_CRASH | RESTART_NO_HANG | RESTART_NO_REBOOT;
    // SAFETY: 문자열은 부르는 동안 살아 있고 Windows가 복사해 둔다.
    let _ = unsafe { RegisterApplicationRestart(&HSTRING::from(reopen_arg(app)), flags) };
    let state = request(app, label);
    // 돌아왔으면 앱을 계속 쓰는 것이므로 되돌린다.
    app.state::<Quitting>().set(false);
    // SAFETY: 이 프로세스의 등록만 지운다.
    let _ = unsafe { UnregisterApplicationRestart() };
    match state {
        Ok(StorePackageUpdateState::Completed | StorePackageUpdateState::Canceled) => Ok(()),
        _ => Err(FAILED.into()),
    }
}

fn request(app: &AppHandle, label: &str) -> Result<StorePackageUpdateState> {
    let context = context(app, Some(label))?;
    let updates = context
        .GetAppAndOptionalStorePackageUpdatesAsync()?
        .join()?;
    if updates.Size()? == 0 {
        return Ok(StorePackageUpdateState::Completed);
    }
    // 스토어의 창을 띄우는 요청은 화면을 그리는 스레드에서 해야 한다.
    let updates = AgileReference::new(&updates)?;
    let (sender, receiver) = mpsc::channel();
    let _ = app.run_on_main_thread(move || {
        let _ = sender.send(updates.resolve().and_then(|updates| {
            context.RequestDownloadAndInstallStorePackageUpdatesAsync(&updates)
        }));
    });
    let operation = receiver
        .recv()
        .map_err(|_| windows::core::Error::from(windows::Win32::Foundation::E_FAIL))??;

    let handle = app.clone();
    let deploying = AtomicBool::new(false);
    operation.SetProgress(&AsyncOperationProgressHandler::new(
        move |_, status: Ref<StorePackageUpdateStatus>| {
            let status = status.ok()?;
            if status.PackageUpdateState != StorePackageUpdateState::Deploying {
                let percent = (status.TotalDownloadProgress.clamp(0.0, 1.0) * 100.0) as u8;
                set_progress(&handle, Some(percent.min(99)));
            } else if !deploying.swap(true, Ordering::SeqCst) {
                // 곧 Windows가 앱을 끝낸다. 그때 닫히는 창은 사용자가 닫은 것이 아니므로 다음에 다시 연다.
                handle.state::<Quitting>().set(true);
                let _ = handle.emit(UPDATE_SAVE_NOW, ());
                set_progress(&handle, Some(INSTALLING));
            }
            Ok(())
        },
    ))?;
    operation.join()?.OverallState()
}

/// 데스크톱 앱은 주인이 되는 창을 알려야 한다. 누른 창이 없으면 아무 창이나 쓴다.
fn context(app: &AppHandle, label: Option<&str>) -> Result<StoreContext> {
    let context = StoreContext::GetDefault()?;
    let owner = label
        .and_then(|label| app.get_webview_window(label))
        .or_else(|| app.webview_windows().into_values().next())
        .and_then(|window| window.hwnd().ok());
    if let Some(hwnd) = owner {
        // SAFETY: 창이 그사이 닫혀도 스토어는 닫힌 창의 핸들을 오류로 돌려줄 뿐이다.
        unsafe { context.cast::<IInitializeWithWindow>()?.Initialize(hwnd)? };
    }
    Ok(context)
}
