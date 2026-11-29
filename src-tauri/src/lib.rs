mod autostart;
#[cfg(feature = "bench")]
mod bench;
mod commands;
pub mod storage;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};

use autostart::AUTOSTART_ARG;
use commands::{MAIN_WINDOW, NOTE_WINDOW_PREFIX};
use storage::Storage;

const DB_FILE_NAME: &str = "pangnote.db";
/// 독립 메모 창이 닫혔음을 메모 관리 창에 알리는 이벤트다. 페이로드는 메모 ID다.
const NOTE_WINDOW_CLOSED: &str = "note-window-closed";

/// 앱의 명령 목록이다. 측정용 빌드는 측정 명령을 덧붙인다.
macro_rules! app_commands {
    ($($extra:path),* $(,)?) => {
        tauri::generate_handler![
            commands::create_note,
            commands::get_note,
            commands::list_notes,
            commands::count_notes,
            commands::save_note,
            commands::set_note_favorite,
            commands::set_note_color,
            commands::trash_note,
            commands::restore_note,
            commands::purge_note,
            commands::open_note_window,
            commands::list_note_windows,
            commands::note_window_state,
            commands::set_note_window_pinned,
            commands::save_note_window_geometry,
            commands::mark_note_window_closed,
            commands::open_main_window,
            commands::get_setting,
            commands::set_setting,
            $($extra),*
        ]
    };
}

pub fn run() {
    // PC를 켤 때 Windows가 실행한 경우다. 바탕화면에 띄워 둔 메모 창만 다시 연다.
    let autostarted = std::env::args().any(|arg| arg == AUTOSTART_ARG);

    let builder = tauri::Builder::default()
        // 앱은 하나만 실행한다. 두 프로세스가 같은 DB에 쓰지 않게 하기 위함이다.
        // 다른 초기화보다 먼저 등록해야 두 번째 실행이 DB를 열기 전에 끝난다.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // 이미 실행 중일 때 사용자가 앱을 다시 실행하면 메모 관리 창을 보여 준다.
            if !args.iter().any(|arg| arg == AUTOSTART_ARG) {
                let _ = commands::show_main_window(app);
            }
        }))
        .setup(move |app| {
            // DB를 열지 못하면 앱을 시작하지 않는다. 기존 파일은 건드리지 않는다.
            let data_dir = data_dir(app)?;
            let storage = Storage::open(&data_dir.join(DB_FILE_NAME))?;
            // 지난 실행에서 닫지 않은 독립 메모 창을 다시 연다. 실패한 창은 건너뛴다.
            let open_windows = storage.list_open_note_windows().unwrap_or_default();
            app.manage(storage);
            let storage = app.state::<Storage>();
            let restored = open_windows
                .iter()
                .filter(|state| {
                    let color = storage
                        .get_note(&state.note_id)
                        .map(|note| note.color)
                        .unwrap_or_default();
                    commands::open_note_window_for(
                        app.handle(),
                        &state.note_id,
                        &color,
                        Some(state),
                    )
                    .is_ok()
                })
                .count();

            if !autostarted {
                commands::show_main_window(app.handle())?;
            } else if restored == 0 {
                // 띄워 둔 메모가 없으면 보여 줄 창이 없으므로 종료한다.
                app.handle().exit(0);
            }

            register_autostart();
            #[cfg(feature = "bench")]
            bench::setup(app)?;
            Ok(())
        });

    #[cfg(not(feature = "bench"))]
    let builder = builder.invoke_handler(app_commands![]);
    #[cfg(feature = "bench")]
    let builder = builder.invoke_handler(app_commands![bench::bench_config, bench::bench_report]);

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

/// Windows 시작 프로그램에 앱을 등록한다. PC를 켜면 띄워 둔 메모 창이 다시 열린다.
///
/// 개발 중의 실행 파일이 시작 프로그램에 남지 않도록 배포용 빌드에서만 등록한다.
/// 측정용 빌드는 항목 이름을 따로 써서 실제 앱의 항목을 건드리지 않는다.
/// 등록에 실패해도 앱의 실행과 메모의 저장에는 영향을 주지 않는다.
fn register_autostart() {
    #[cfg(feature = "bench")]
    let (enabled, name) = (
        std::env::var_os(bench::AUTOSTART_ENV).is_some(),
        "pangnote-bench",
    );
    #[cfg(not(feature = "bench"))]
    let (enabled, name) = (!cfg!(debug_assertions), "pangnote");

    if enabled {
        let _ = autostart::register(name);
    }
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
