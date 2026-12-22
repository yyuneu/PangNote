//! 프론트엔드에서 호출하는 Tauri Command다. 입력을 저장소 모듈과 창 관리 함수에 전달한다.
//!
//! 명령은 도메인별 하위 모듈에 둔다. 여러 모듈이 함께 쓰는 창 라벨, 이벤트 이름, 브라우저 인자, 알림 함수는 이 파일에 둔다.

pub mod backup;
pub mod calendar;
pub mod folders;
pub mod images;
pub mod links;
pub mod note_roll;
pub mod note_windows;
pub mod notes;
pub mod seneca;
pub mod settings;
pub mod update;
pub mod widgets;
pub mod windows;

use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::storage::StorageError;

pub use note_roll::RolledNotes;
pub use note_windows::{open_new_note_window, open_note_window_for};
pub use settings::planned_autostart;
pub use widgets::{
    WidgetRoom, WidgetStart, open_calendar_widget_for, open_seneca_widget_for,
    show_calendar_widget, show_seneca_widget,
};
pub use windows::{show_launch_later, show_main_window};

pub const MAIN_WINDOW: &str = "main";
/// 독립 메모 창의 라벨 접두어다. 라벨은 `note-{메모 ID}` 형식이다.
pub const NOTE_WINDOW_PREFIX: &str = "note-";
/// 독립 캘린더 위젯 창의 라벨이다. 창은 하나만 연다.
pub const CALENDAR_WINDOW: &str = "calendar";
/// 캘린더 위젯을 창마다 따로 묶을 때 앱 사용자 모델 ID의 끝에 붙는 이름이다.
const CALENDAR_WINDOW_ID: &str = "widget";
/// 세네카 계산기 창의 라벨이다. 창은 하나만 연다.
pub const SENECA_WINDOW: &str = "seneca";
/// 세네카 계산기를 창마다 따로 묶을 때 앱 사용자 모델 ID의 끝에 붙는 이름이다.
const SENECA_WINDOW_ID: &str = "widget";

/// 이미지를 크게 보는 창의 라벨이다. 창은 하나만 열고, 다른 이미지를 열면 그 창의 그림을 바꾼다.
/// 이 창은 메모를 고치지 않으므로 저장을 기다리거나 업데이트를 시작할 창으로 세지 않는다.
pub const IMAGE_WINDOW: &str = "image";

/// 다른 창에서 메모가 만들어지거나 저장되었음을 메모 관리 창에 알리는 이벤트다.
const NOTES_CHANGED: &str = "notes-changed";
/// 메모의 색상이 바뀌었음을 모든 창에 알리는 이벤트다.
const NOTE_COLOR_CHANGED: &str = "note-color-changed";
/// 메모의 글꼴이 바뀌었음을 모든 창에 알리는 이벤트다. 같은 메모를 보여 주는 창이 본문의 글꼴을 맞춘다.
const NOTE_FONT_CHANGED: &str = "note-font-changed";
/// 작업 표시줄 설정이 바뀌었음을 모든 창에 알리는 이벤트다. 페이로드는 바뀐 설정이다.
const TASKBAR_POLICY_CHANGED: &str = "taskbar-policy-changed";
/// 화면의 언어가 바뀌었음을 모든 창에 알리는 이벤트다. 페이로드는 새 언어다.
const LANGUAGE_CHANGED: &str = "language-changed";
/// 백업으로 되돌렸음을 메모 관리 창과 캘린더 위젯에 알리는 이벤트다. 받은 창은 화면을 다시 불러온다.
const DATA_RESTORED: &str = "data-restored";
/// 캘린더에 보이는 할 일이나 일정이 바뀌었음을 모든 창에 알리는 이벤트다. 캘린더를 보여 주는 창이 다시 읽는다.
const CALENDAR_CHANGED: &str = "calendar-changed";
/// 캘린더에서 메모의 문단을 바꿨음을 모든 창에 알리는 이벤트다. 페이로드는 적용한 변경이다.
/// 그 메모를 편집 중인 창이 같은 변경을 자기 문서에 적용한다.
const NOTE_TASK_PATCHED: &str = "note-task-patched";
/// 메모 창이 새로 열렸음을 모든 창에 알리는 이벤트다. 페이로드는 메모 ID다.
/// 메모 관리 창은 이 메모를 편집하지 않도록 바로 막고, 메모 창은 새 메모 바로가기의 아이콘을 맡을 창을 다시 정한다.
const NOTE_WINDOW_OPENED: &str = "note-window-opened";
/// 이미 열려 있는 메모 창을 다시 열려고 했음을 그 창에 알리는 이벤트다. 접혀 있으면 펴서 내용을 보여 준다.
const NOTE_WINDOW_RAISED: &str = "note-window-raised";

/// WebView의 브라우저 단축키(F5·Ctrl+R 새로 고침, Ctrl+P 인쇄, Ctrl+F 찾기, F12 개발자 도구 등)를 켤지다.
/// 배포판에서는 끈다. 창을 새로 고치면 아직 저장하지 못한 입력과 조합 중인 한글이 사라진다.
/// 복사, 붙여넣기, 실행 취소 같은 편집 키는 이 설정과 상관없이 동작한다.
const BROWSER_KEYS: bool = cfg!(debug_assertions);
/// 모든 창의 WebView에 넘기는 브라우저 인자다. 처음 두 기능 끄기는 Tauri(wry)의 기본값이고 그대로 둔다.
///
/// `--process-per-site`는 같은 앱 주소의 창들이 화면 프로세스(renderer) 하나를 함께 쓰게 한다. 창마다 프로세스를
/// 따로 띄우면 창 하나에 약 30 MB가 더 든다. 2026-12-06 측정에서 메모 관리 창과 메모 창 다섯 개가 543 MB에서
/// 399 MB로 줄었다. 대신 한 창의 무거운 작업이 다른 창의 그리기를 잠깐 늦출 수 있고, 화면 프로세스가 죽으면
/// 모든 창의 화면이 함께 멈춘다. 저장은 Rust 쪽에서 하므로 이미 보낸 저장은 잃지 않는다.
///
/// WebView2는 같은 데이터 폴더의 창이 모두 같은 인자를 써야 만들어진다. 창을 더하면 이 값을 그대로 쓴다.
///
/// GPU 쪽 인자는 쓰지 않는다. 2026-12-15 측정에서 `--disable-gpu-rasterization`은 커밋 크기를 약 45 MB 줄였으나
/// 작업 관리자에 보이는 메모리(전용 작업 집합)는 그대로였다. `--enable-low-end-device-mode`,
/// `--force-gpu-mem-available-mb`, `--num-raster-threads`도 전용 작업 집합을 줄이지 못했다.
const BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --process-per-site";

/// 창을 만들 때 넘기는 브라우저 인자다. 측정용 빌드에서는 환경 변수로 받은 인자를 덧붙여 인자별 영향을 비교한다.
///
/// 시간 입력칸의 "오전/AM"은 WebView의 언어를 따른다. 앱의 언어가 Windows와 다르면 그 언어를 함께 넘긴다.
/// 모든 창의 인자가 같아야 하므로 첫 창을 만들 때 정하고, 실행 중에 언어를 바꾸면 다음 실행부터 반영한다.
fn browser_args() -> String {
    static LANGUAGE: std::sync::OnceLock<Option<&'static str>> = std::sync::OnceLock::new();
    let mut args = BROWSER_ARGS.to_string();
    if let Some(language) = LANGUAGE.get_or_init(crate::i18n::webview_language) {
        args.push_str(" --lang=");
        args.push_str(language);
    }
    #[cfg(feature = "bench")]
    if let Ok(extra) = std::env::var(crate::bench::BROWSER_ARGS_ENV) {
        args.push(' ');
        args.push_str(&extra);
    }
    args
}

/// 메모 관리 창이 아닌 창에서 메모가 바뀌면 메모 관리 창이 목록을 다시 읽도록 알린다.
/// 메모 목록이 바뀌었음을 메모 관리 창에 알린다. 창이 닫혀 있으면 아무것도 하지 않는다.
pub fn notify_main_window(app: &AppHandle) {
    let _ = app.emit_to(MAIN_WINDOW, NOTES_CHANGED, ());
}

/// 캘린더에 보이는 내용이 바뀌었음을 모든 창에 알린다. 전송 실패는 무시한다.
pub fn notify_calendar(app: &AppHandle) {
    let _ = app.emit(CALENDAR_CHANGED, ());
}

fn notify_main(source: &WebviewWindow) {
    if source.label() != MAIN_WINDOW {
        // 메모 관리 창이 닫혀 있는 경우의 전송 실패는 무시한다.
        let _ = source.emit_to(MAIN_WINDOW, NOTES_CHANGED, ());
    }
}

fn window_error(error: tauri::Error) -> StorageError {
    StorageError::Other(error.to_string())
}

/// 창을 만든다. 실패하면 잠깐 쉬고 두 번까지 다시 시도한다.
///
/// WebView2 런타임이 뒤에서 갱신되었거나 절전에서 돌아온 직후에는 첫 생성이
/// "호출된 개체가 해당 클라이언트로부터 연결이 끊겼습니다"(RPC_E_DISCONNECTED, 0x80010108)로
/// 실패할 수 있다. 새로 시도하면 새 브라우저 프로세스에 붙으므로 대부분 성공한다.
/// 쉬는 동안 다른 호출이 같은 창을 열었으면 그 창을 돌려준다.
fn build_webview_window(
    app: &AppHandle,
    label: &str,
    make: impl Fn() -> tauri::Result<WebviewWindow>,
) -> tauri::Result<WebviewWindow> {
    let mut error = None;
    for wait in [0u64, 300, 700] {
        if wait > 0 {
            std::thread::sleep(std::time::Duration::from_millis(wait));
        }
        if let Some(window) = app.get_webview_window(label) {
            return Ok(window);
        }
        match make() {
            Ok(window) => return Ok(window),
            Err(cause) => error = Some(cause),
        }
    }
    Err(error.expect("세 번 모두 실패했을 때만 온다"))
}
