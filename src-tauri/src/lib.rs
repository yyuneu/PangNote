use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: &'static str,
    tauri_version: &'static str,
}

/// 앱과 Tauri의 버전을 반환한다. 프론트엔드와 코어의 IPC 연결 확인에 사용한다.
#[tauri::command]
fn app_info() -> AppInfo {
    #[cfg(debug_assertions)]
    eprintln!("[pangnote] app_info 호출됨");

    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        tauri_version: tauri::VERSION,
    }
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("Tauri 애플리케이션 실행 실패");
}
