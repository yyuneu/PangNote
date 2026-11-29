mod commands;
pub mod storage;

use tauri::{Manager, RunEvent};

use storage::Storage;

const DB_FILE_NAME: &str = "pangnote.db";

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // DB를 열지 못하면 앱을 시작하지 않는다. 기존 파일은 건드리지 않는다.
            let data_dir = app.path().app_local_data_dir()?;
            let storage = Storage::open(&data_dir.join(DB_FILE_NAME))?;
            app.manage(storage);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::create_note,
            commands::get_note,
            commands::list_notes,
            commands::save_note,
        ])
        .build(tauri::generate_context!())
        .expect("Tauri 애플리케이션 초기화 실패");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            // 대기 중인 저장을 모두 처리한 뒤 종료한다.
            if let Some(storage) = app_handle.try_state::<Storage>() {
                storage.shutdown();
            }
        }
    });
}
