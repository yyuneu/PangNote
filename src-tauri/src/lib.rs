#[cfg(feature = "bench")]
mod bench;
mod commands;
pub mod storage;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};

use commands::NOTE_WINDOW_PREFIX;
use storage::Storage;

const DB_FILE_NAME: &str = "pangnote.db";
const MAIN_WINDOW: &str = "main";
/// 독립 메모 창이 닫혔음을 메모 관리 창에 알리는 이벤트다. 페이로드는 메모 ID다.
const NOTE_WINDOW_CLOSED: &str = "note-window-closed";

pub fn run() {
    let builder = tauri::Builder::default().setup(|app| {
        // DB를 열지 못하면 앱을 시작하지 않는다. 기존 파일은 건드리지 않는다.
        let data_dir = data_dir(app)?;
        let storage = Storage::open(&data_dir.join(DB_FILE_NAME))?;
        app.manage(storage);
        #[cfg(feature = "bench")]
        bench::setup(app)?;
        Ok(())
    });

    #[cfg(not(feature = "bench"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        commands::create_note,
        commands::get_note,
        commands::list_notes,
        commands::save_note,
        commands::open_note_window,
        commands::list_note_windows,
        commands::get_setting,
        commands::set_setting,
    ]);
    #[cfg(feature = "bench")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        commands::create_note,
        commands::get_note,
        commands::list_notes,
        commands::save_note,
        commands::open_note_window,
        commands::list_note_windows,
        commands::get_setting,
        commands::set_setting,
        bench::bench_config,
        bench::bench_report,
    ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("Tauri 애플리케이션 초기화 실패");

    app.run(|app_handle, event| match event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Destroyed,
            ..
        } => {
            if let Some(note_id) = label.strip_prefix(NOTE_WINDOW_PREFIX) {
                // 메모 관리 창이 이미 닫힌 경우의 전송 실패는 무시한다.
                let _ = app_handle.emit_to(MAIN_WINDOW, NOTE_WINDOW_CLOSED, note_id);
            }
        }
        RunEvent::Exit => {
            // 대기 중인 저장을 모두 처리한 뒤 종료한다.
            if let Some(storage) = app_handle.try_state::<Storage>() {
                storage.shutdown();
            }
        }
        _ => {}
    });
}

#[cfg(not(feature = "bench"))]
fn data_dir(app: &tauri::App) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    Ok(app.path().app_local_data_dir()?)
}

/// 측정용 빌드는 사용자의 데이터와 분리된 디렉터리를 사용한다.
#[cfg(feature = "bench")]
fn data_dir(app: &tauri::App) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    match std::env::var_os(bench::DATA_DIR_ENV) {
        Some(dir) => Ok(dir.into()),
        // 측정이 요청되었는데 경로가 없으면 사용자의 DB에 측정용 메모가 생기므로 시작하지 않는다.
        None if bench::is_requested() => {
            Err(format!("측정을 실행하려면 {}을 지정해야 한다", bench::DATA_DIR_ENV).into())
        }
        None => Ok(app.path().app_local_data_dir()?),
    }
}
