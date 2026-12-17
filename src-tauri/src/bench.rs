//! 측정용 빌드에서만 포함되는 코드다. `bench` 기능을 켠 경우에만 컴파일된다.
//!
//! 다음 환경 변수로 동작을 지정한다.
//!
//! - `PANGNOTE_BENCH_DATA_DIR`: 사용자의 데이터와 분리된 DB 위치
//! - `PANGNOTE_BENCH_OUT`: 측정 진행 상황과 결과를 기록할 파일
//! - `PANGNOTE_BENCH_SAVE`: 값이 있으면 프론트엔드가 문서 길이별 저장 비용을 측정한다
//! - `PANGNOTE_BENCH_PICKER`: 값이 있으면 메모 창이 날짜 선택기를 열고 날짜를 누르는 동안의 프레임 간격을 측정한다.
//!   값은 창이 뜬 뒤 측정을 시작하기까지 기다리는 밀리초다. 작게 주면 창이 막 떴을 때의 상태를 잰다
//! - `PANGNOTE_BENCH_WINDOWS`: 열어 둘 독립 메모 창의 개수
//! - `PANGNOTE_BENCH_CYCLES`: 값이 있으면 창을 열고 닫는 과정을 그 횟수만큼 반복한다
//! - `PANGNOTE_BENCH_UPDATE`: 새 버전으로 알릴 버전. `store`이면 스토어판처럼 버전 없이 알린다.
//!   `real`이면 배포용 빌드처럼 실제로 확인한다. `real:0.0.1`이면 지금 버전을 그 버전으로 보고 확인한다
//! - `PANGNOTE_BENCH_INSTALLER`: 앱 안에서 업데이트할 때 받은 설치 파일 대신 실행할 프로그램. 없으면 설치하지 않는다
//! - `PANGNOTE_BENCH_BROWSER_ARGS`: WebView에 덧붙일 브라우저 인자. 인자별 메모리 사용량을 비교할 때 쓴다

use std::io::Write;
use std::time::Duration;

use serde::Serialize;
use tauri::{App, AppHandle, Manager};

use crate::commands::{NOTE_WINDOW_PREFIX, open_note_window_for};
use crate::storage::Storage;

pub const DATA_DIR_ENV: &str = "PANGNOTE_BENCH_DATA_DIR";
const OUT_ENV: &str = "PANGNOTE_BENCH_OUT";
/// 시작 프로그램 등록을 확인할 때만 지정한다. 지정하지 않으면 측정용 빌드는 등록하지 않는다.
pub const AUTOSTART_ENV: &str = "PANGNOTE_BENCH_AUTOSTART";
const SAVE_ENV: &str = "PANGNOTE_BENCH_SAVE";
const PICKER_ENV: &str = "PANGNOTE_BENCH_PICKER";
const WINDOWS_ENV: &str = "PANGNOTE_BENCH_WINDOWS";
const CYCLES_ENV: &str = "PANGNOTE_BENCH_CYCLES";
pub const UPDATE_ENV: &str = "PANGNOTE_BENCH_UPDATE";
const INSTALLER_ENV: &str = "PANGNOTE_BENCH_INSTALLER";
pub const BROWSER_ARGS_ENV: &str = "PANGNOTE_BENCH_BROWSER_ARGS";

/// 날짜 선택기를 측정하기 전에 기다리는 기본 시간이다. 단위는 밀리초다. 편집기와 다른 창이 자리 잡은 뒤다.
const DEFAULT_PICKER_DELAY: u64 = 3000;
/// 창이 편집기를 불러올 때까지 기다리는 시간이다.
const WINDOW_SETTLE: Duration = Duration::from_secs(4);
/// 창을 닫은 뒤 자원이 반환될 때까지 기다리는 시간이다.
const CLOSE_SETTLE: Duration = Duration::from_secs(2);
/// 회차 기록을 남긴 뒤 외부에서 메모리를 측정할 수 있도록 창을 닫은 상태로 머무는 시간이다.
const MEASURE_PAUSE: Duration = Duration::from_secs(6);

/// 새 버전을 배포용 빌드처럼 실제로 확인하는지 여부다.
pub fn real_update_check() -> bool {
    std::env::var(UPDATE_ENV).is_ok_and(|value| value.split(':').next() == Some("real"))
}

/// 새 버전을 확인할 때 지금 버전으로 볼 버전이다.
pub fn pretend_version() -> Option<String> {
    Some(
        std::env::var(UPDATE_ENV)
            .ok()?
            .split_once(':')?
            .1
            .to_owned(),
    )
}

/// 받은 설치 파일 대신 실행할 프로그램이다.
pub fn installer() -> Option<std::ffi::OsString> {
    std::env::var_os(INSTALLER_ENV)
}

/// 측정 동작을 지정하는 환경 변수가 하나라도 설정되어 있는지 확인한다.
pub fn is_requested() -> bool {
    [SAVE_ENV, PICKER_ENV, WINDOWS_ENV, CYCLES_ENV]
        .iter()
        .any(|name| std::env::var_os(name).is_some())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchConfig {
    save: bool,
    /// 날짜 선택기를 측정하기 전에 기다리는 밀리초다. 측정하지 않으면 없다.
    picker_delay: Option<u64>,
}

#[tauri::command]
pub fn bench_config() -> BenchConfig {
    BenchConfig {
        save: std::env::var_os(SAVE_ENV).is_some(),
        picker_delay: std::env::var(PICKER_ENV)
            .ok()
            .map(|value| value.parse().unwrap_or(DEFAULT_PICKER_DELAY)),
    }
}

/// 프론트엔드의 측정 결과를 파일에 기록한다.
#[tauri::command]
pub fn bench_report(text: String) -> Result<(), String> {
    report(&text).map_err(|error| error.to_string())
}

fn report(text: &str) -> std::io::Result<()> {
    let Some(path) = std::env::var_os(OUT_ENV) else {
        return Ok(());
    };
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(file, "{text}")
}

pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let windows: usize = match std::env::var(WINDOWS_ENV) {
        Ok(value) => value.parse()?,
        Err(_) => return Ok(()),
    };
    let cycles: Option<usize> = match std::env::var(CYCLES_ENV) {
        Ok(value) => Some(value.parse()?),
        Err(_) => None,
    };

    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let result = match cycles {
            Some(cycles) => run_cycles(&handle, windows, cycles).await,
            None => open_windows(&handle, windows).await.map(|_| ()),
        };
        let line = match result {
            Ok(()) => "WINDOWS READY".to_string(),
            Err(error) => format!("WINDOWS ERROR {error}"),
        };
        let _ = report(&line);
    });
    Ok(())
}

/// 메모를 새로 만들어 독립 메모 창으로 열고 편집기가 준비될 때까지 기다린다.
async fn open_windows(handle: &AppHandle, count: usize) -> Result<Vec<String>, String> {
    let storage = handle.state::<Storage>();
    let mut labels = Vec::with_capacity(count);
    for _ in 0..count {
        let note = storage
            .create_note(None)
            .await
            .map_err(|error| error.to_string())?;
        open_note_window_for(handle, &note.id, &note.color, None)
            .map_err(|error| error.to_string())?;
        labels.push(format!("{NOTE_WINDOW_PREFIX}{}", note.id));
    }
    tokio::time::sleep(WINDOW_SETTLE).await;
    Ok(labels)
}

/// 창을 열고 닫는 과정을 반복한다. 회차가 끝날 때마다 모든 독립 창이 닫힌 상태에서 기록을 남긴다.
async fn run_cycles(handle: &AppHandle, windows: usize, cycles: usize) -> Result<(), String> {
    for cycle in 1..=cycles {
        let labels = open_windows(handle, windows).await?;
        for label in labels {
            if let Some(window) = handle.get_webview_window(&label) {
                window.destroy().map_err(|error| error.to_string())?;
            }
        }
        tokio::time::sleep(CLOSE_SETTLE).await;
        report(&format!("CYCLE {cycle}")).map_err(|error| error.to_string())?;
        tokio::time::sleep(MEASURE_PAUSE).await;
    }
    Ok(())
}
