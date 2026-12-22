mod autostart;
#[cfg(feature = "bench")]
mod bench;
#[cfg(windows)]
mod com;
mod commands;
mod fonts;
mod i18n;
pub mod image;
mod links;
mod old_app;
mod package;
mod shortcut;
pub mod storage;
mod taskbar;
mod tray;
mod update;

use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

use autostart::AUTOSTART_ARG;
use commands::NOTE_WINDOW_PREFIX;
use storage::{BACKUP_INTERVAL, Storage};
use update::Reopened;

const DB_FILE_NAME: &str = "pangnote.db";
/// 앱을 시작한 뒤 첫 자동 백업을 확인하기까지 기다리는 시간이다. 시작을 느리게 하지 않기 위함이다.
const BACKUP_FIRST_CHECK: Duration = Duration::from_secs(60);
/// 자동 백업이 필요한지 확인하는 간격이다. 하루에 한 번 백업한다.
const BACKUP_CHECK_INTERVAL: Duration = Duration::from_secs(60 * 60);
/// 독립 메모 창이 닫혔음을 모든 창에 알리는 이벤트다. 페이로드는 메모 ID다.
const NOTE_WINDOW_CLOSED: &str = "note-window-closed";

/// 앱의 명령 목록이다. 측정용 빌드는 측정 명령을 덧붙인다.
macro_rules! app_commands {
    ($($extra:path),* $(,)?) => {
        tauri::generate_handler![
            commands::notes::create_note,
            commands::notes::get_note,
            commands::notes::get_note_summary,
            commands::notes::list_notes,
            commands::notes::reorder_notes,
            commands::notes::set_note_folder,
            commands::images::store_image,
            commands::images::probe_image_file,
            commands::images::import_image_file,
            commands::images::image_meta,
            commands::images::read_image,
            commands::images::image_usage,
            commands::images::pick_image_file,
            commands::images::save_image_as,
            commands::images::open_image_window,
            commands::images::image_window_target,
            commands::folders::list_folders,
            commands::folders::create_folder,
            commands::folders::rename_folder,
            commands::folders::set_folder_color,
            commands::folders::reorder_folders,
            commands::folders::delete_folder,
            commands::backup::list_note_versions,
            commands::backup::get_note_version,
            commands::backup::restore_note_version,
            commands::backup::create_backup,
            commands::backup::list_backups,
            commands::backup::restore_backup,
            commands::settings::app_info,
            commands::settings::get_autostart,
            commands::settings::set_autostart,
            commands::notes::count_notes,
            commands::notes::save_note,
            commands::notes::set_note_favorite,
            commands::notes::set_note_color,
            commands::notes::set_note_font,
            commands::notes::list_fonts,
            commands::notes::delete_notes,
            commands::notes::restore_notes,
            commands::notes::deleted_notes,
            commands::notes::restore_deleted_notes,
            commands::notes::purge_deleted_notes,
            commands::note_windows::open_note_window,
            commands::note_windows::list_note_windows,
            commands::note_windows::note_window_state,
            commands::note_windows::set_note_window_pinned,
            commands::note_windows::save_note_window_geometry,
            commands::note_windows::mark_note_window_closed,
            commands::note_roll::roll_note_window,
            commands::note_roll::unroll_note_window,
            commands::windows::open_main_window,
            commands::widgets::open_calendar_widget,
            commands::widgets::widget_window_state,
            commands::widgets::set_widget_window_pinned,
            commands::widgets::save_widget_window_geometry,
            commands::widgets::resize_widget_window,
            commands::widgets::expand_widget_window,
            commands::widgets::restore_widget_window,
            commands::widgets::mark_widget_window_closed,
            commands::widgets::open_seneca_widget,
            commands::seneca::seneca_load,
            commands::seneca::seneca_save_paper,
            commands::seneca::seneca_delete_paper,
            commands::seneca::seneca_save_preset,
            commands::seneca::seneca_delete_preset,
            commands::seneca::seneca_set_favorite,
            commands::seneca::seneca_touch_recent,
            commands::seneca::seneca_add_history,
            commands::seneca::seneca_rename_history,
            commands::seneca::seneca_set_history_favorite,
            commands::seneca::seneca_delete_history,
            commands::links::open_link,
            commands::links::open_web_link,
            commands::links::pick_link_path,
            commands::links::inspect_dropped_paths,
            commands::settings::get_setting,
            commands::settings::set_setting,
            commands::settings::language,
            commands::settings::set_language,
            commands::settings::get_taskbar_policy,
            commands::settings::set_taskbar_policy,
            commands::settings::set_taskbar_icon,
            commands::settings::set_app_shortcut_icon,
            commands::settings::note_pinned,
            commands::update::available_update,
            commands::update::check_update,
            commands::update::update_notice,
            commands::update::claim_updated_notice,
            commands::update::release_notes,
            commands::update::release_image,
            commands::update::open_release_page,
            commands::update::dismiss_update,
            commands::update::update_progress,
            commands::update::update_settled,
            commands::update::install_update,
            commands::update::open_update,
            commands::calendar::list_calendar,
            commands::calendar::get_event,
            commands::calendar::create_event,
            commands::calendar::update_event,
            commands::calendar::delete_event,
            commands::calendar::change_task,
            $($extra),*
        ]
    };
}

pub fn run() {
    if package::relaunch_for_startup() {
        return;
    }
    // PC를 켤 때 Windows가 실행한 경우다. 바탕화면에 띄워 둔 메모 창만 다시 연다.
    let autostarted = std::env::args().any(|arg| arg == AUTOSTART_ARG);
    // 시작 메뉴의 위젯·새 메모 바로가기나 작업 표시줄에 고정한 단추로 실행한 경우다. 메모 관리 창 대신 그 창을 연다.
    let launch = taskbar::launch_from_args(std::env::args());
    // 업데이트를 마치고 다시 연 경우다. 업데이트하기 전에 열려 있던 창을 다시 연다.
    let reopened = update::reopened_from_args(std::env::args());
    let context = tauri::generate_context!();
    // 저장된 언어를 읽기 전의 안내는 Windows의 언어로 보인다.
    i18n::apply(None);
    // 화면을 그리는 구성 요소가 없으면 창을 하나도 만들지 못한다. 창마다 영어 오류가 뜨기 전에 한 번만 알린다.
    if tauri::webview_version().is_err() {
        show_message(i18n::t(WEBVIEW_MISSING), Tone::Error);
        return;
    }
    // 스토어판을 처음 실행해 설치 파일판의 메모를 옮길 차례인지다.
    let moving = first_store_run(&context.config().identifier);
    if moving && !autostarted && !wait_for_other_app(&context.config().identifier) {
        show_message(i18n::t(CLOSE_OTHER_APP), Tone::Info);
        return;
    }

    let builder = tauri::Builder::default()
        // 앱은 하나만 실행한다. 두 프로세스가 같은 DB에 쓰지 않게 하기 위함이다.
        // 다른 초기화보다 먼저 등록해야 두 번째 실행이 DB를 열기 전에 끝난다.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // 이미 실행 중일 때 사용자가 앱을 다시 실행하면 메모 관리 창을 보여 준다.
            // 바로가기나 고정한 단추로 실행했으면 그 창을 보여 준다.
            if let Some(launch) = taskbar::launch_from_args(&args) {
                commands::show_launch_later(app, launch);
            } else if !args.iter().any(|arg| arg == AUTOSTART_ARG) {
                let _ = commands::show_main_window(app);
            }
        }))
        .setup(move |app| {
            // 위젯 바로가기로 실행해도 메인 창이 위젯 묶음에 들어가지 않게 창을 만들기 전에 정한다.
            taskbar::set_process_app_id(&package::main_app_id(&app.config().identifier));
            // DB를 열지 못하면 앱을 시작하지 않는다. 기존 파일은 건드리지 않는다.
            let mut backup = None;
            let opened = data_dir(app).and_then(|dir| {
                let path = dir.join(DB_FILE_NAME);
                Storage::open(&path).map_err(|error| {
                    backup = storage::latest_backup(&path);
                    error.into()
                })
            });
            let storage = match opened {
                Ok(storage) => storage,
                Err(error) => {
                    show_message(&startup_error_text(&error.to_string(), backup), Tone::Error);
                    return Err(error);
                }
            };
            // 창의 제목과 주소에 언어가 들어가므로 창을 만들기 전에 정한다.
            i18n::apply(
                storage
                    .get_setting(i18n::SETTING_KEY)
                    .ok()
                    .flatten()
                    .as_deref(),
            );
            // 지난 실행에서 닫지 않은 독립 메모 창을 다시 연다. 실패한 창은 건너뛴다.
            let open_windows = storage.list_open_note_windows().unwrap_or_default();
            app.manage(storage);
            app.manage(taskbar::TaskbarIcons::default());
            app.manage(update::Updates::default());
            app.manage(commands::WidgetRoom::default());
            app.manage(commands::RolledNotes::default());
            app.manage(commands::images::ImageWindowTarget::default());
            let storage = app.state::<Storage>();
            // 스토어판에서 자동 시작을 껐으면 설치 파일판의 등록이 아직 남아 있다. 등록을 빼고 창을 열지 않는다.
            // 스토어판의 자동 시작은 저장한 값이 아니라 Windows의 상태를 따르므로 여기에 해당하지 않는다.
            if autostarted && commands::planned_autostart(&storage) == Some(false) {
                let _ = autostart::apply(false);
                app.handle().exit(0);
                return Ok(());
            }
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
            // 지난 실행에서 닫지 않은 캘린더 위젯을 다시 연다.
            let widget_restored = storage
                .get_widget_window(storage::CALENDAR_WIDGET)
                .is_ok_and(|state| {
                    state.is_open
                        && commands::open_calendar_widget_for(
                            app.handle(),
                            &state,
                            commands::WidgetStart::Restore,
                        )
                        .is_ok()
                });

            // 지난 실행에서 닫지 않은 세네카 계산기를 다시 연다.
            let seneca_restored =
                storage
                    .get_widget_window(storage::SENECA_WIDGET)
                    .is_ok_and(|state| {
                        state.is_open
                            && commands::open_seneca_widget_for(app.handle(), &state).is_ok()
                    });

            let any_restored = restored > 0 || widget_restored || seneca_restored;
            if let Some(launch) = launch {
                commands::show_launch_later(app.handle(), launch);
            } else if !autostarted && !(reopened == Reopened::Windows && any_restored) {
                commands::show_main_window(app.handle())?;
            } else if !any_restored {
                // 띄워 둔 메모와 위젯이 없으면 보여 줄 창이 없으므로 종료한다.
                app.handle().exit(0);
            }

            // 설정에 맞게 시작 프로그램에 등록하거나 뺀다. 실패해도 앱은 계속 실행한다.
            // 스토어판은 Windows의 대답을 기다리므로 창이 뜨는 것을 막지 않게 따로 한다.
            let planned = commands::planned_autostart(&app.state::<Storage>());
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if let Some(enabled) = planned {
                    let _ = autostart::apply(enabled);
                }
                offer_removal_once(&handle, moving);
            });
            // 알림 영역의 아이콘이다. 만들지 못해도 앱은 계속 실행한다.
            let _ = tray::setup(app);
            start_backup_schedule(app.handle().clone());
            if reopened != Reopened::No {
                update::mark_updated(app.handle());
            }
            update::start(app.handle().clone());
            #[cfg(feature = "bench")]
            bench::setup(app)?;
            Ok(())
        });

    // 메모의 이미지를 화면에 내준다. DB에서 읽는 동안 화면을 막지 않게 별도 스레드에서 답한다.
    let builder = builder.register_asynchronous_uri_scheme_protocol(
        commands::images::SCHEME,
        |context, request, responder| {
            let app = context.app_handle().clone();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(commands::images::serve(&app, &path));
            });
        },
    );

    #[cfg(not(feature = "bench"))]
    let builder = builder.invoke_handler(app_commands![]);
    #[cfg(feature = "bench")]
    let builder = builder.invoke_handler(app_commands![bench::bench_config, bench::bench_report]);

    let app = builder
        .build(context)
        .expect("Tauri 애플리케이션 초기화 실패");

    app.run(|app_handle, event| match event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Destroyed,
            ..
        } => {
            taskbar::forget_icon(app_handle, &label);
            app_handle.state::<commands::RolledNotes>().forget(&label);
            if let Some(note_id) = label.strip_prefix(NOTE_WINDOW_PREFIX) {
                let _ = app_handle.emit(NOTE_WINDOW_CLOSED, note_id);
            }
            // 이미지 창만 남으면 함께 닫는다. 메모가 든 창을 모두 닫았는데 앱이 끝나지 않는 일이 없게 한다.
            // 닫힌 창이 목록에 아직 남아 있을 수 있으므로 빼고 센다.
            let windows = app_handle.webview_windows();
            if label != commands::IMAGE_WINDOW
                && windows
                    .keys()
                    .all(|open| *open == label || open == commands::IMAGE_WINDOW)
                && let Some(image) = windows.get(commands::IMAGE_WINDOW)
            {
                let _ = image.close();
            }
        }
        RunEvent::Exit => {
            let pending = update::take_pending(app_handle);
            // 대기 중인 저장을 모두 처리한 뒤 종료한다.
            if let Some(storage) = app_handle.try_state::<Storage>() {
                storage.shutdown();
            }
            // 저장을 모두 마쳤으므로 받아 둔 새 버전을 설치해도 된다.
            if pending.is_some_and(|pending| pending.launch().is_err()) {
                show_message(i18n::t(INSTALL_FAILED), Tone::Error);
            }
        }
        _ => {}
    });
}

/// 시작하지 못했을 때의 안내다. 오류 문구(`detail`)에는 메모 내용이 들어가지 않는다.
///
/// 앱이 열리지 않으면 설정에서 백업을 볼 수 없다. 정기 백업이 있으면 최근 백업의 시각과 폴더를 알려
/// 메모를 모두 잃은 것으로 보고 앱이나 폴더를 지우지 않게 한다.
fn startup_error_text(detail: &str, backup: Option<(String, std::path::PathBuf)>) -> String {
    let backup = backup
        .map(|(created, dir)| {
            i18n::fill(
                "가장 최근 백업은 {0}에 만들었어요. 앱을 지우지 말고 이 백업 폴더를 그대로 보관해 주세요.\n{1}\n\n",
                &[&created, &dir.display().to_string()],
            )
        })
        .unwrap_or_default();
    i18n::fill(
        "메모 저장소를 열지 못해 pangnote를 시작하지 못했어요. 메모 파일은 그대로 있어요.\n\
         PC를 다시 시작한 뒤에도 같으면 저장 공간과 폴더 권한을 확인해 주세요.\n\n{0}{1}",
        &[&backup, detail],
    )
}

const WEBVIEW_MISSING: &str = "화면을 그리는 Microsoft Edge WebView2 Runtime이 없어 pangnote를 시작하지 못했어요. 메모 파일은 그대로 있어요.\n\n\
     아래 주소에서 WebView2 Runtime을 설치한 뒤 다시 실행해 주세요.\n\
     https://developer.microsoft.com/microsoft-edge/webview2";
const INSTALL_FAILED: &str = "새 버전의 설치를 시작하지 못했어요. 메모와 설정은 그대로 있어요.\n\n\
     pangnote를 다시 실행해 한 번 더 업데이트해 주세요.";
const CLOSE_OTHER_APP: &str = "설치 파일로 설치한 pangnote가 실행 중이라 메모를 아직 옮기지 못했어요.\n\n\
     알림 영역의 pangnote 아이콘을 오른쪽 클릭해 종료한 뒤 다시 실행해 주세요. 메모와 설정을 모두 옮겨 드려요.\n\n\
     이미 종료했다면 메모를 옮기는 중일 수 있어요. 잠시 기다린 뒤 다시 실행해 주세요.";
const REMOVE_OLD_APP: &str = "메모와 설정을 모두 옮겼어요.\n\n\
     설치 파일로 설치한 이전 pangnote를 지금 제거할까요? 제거해도 메모는 그대로 있어요.\n\n\
     작업 표시줄에 고정한 이전 아이콘은 사라지니 새로 고정해 주세요.";
const REMOVE_OLD_APP_FAILED: &str = "이전 pangnote를 제거하지 못했어요. 메모는 그대로 있어요.\n\n\
     Windows 설정의 앱 목록에서 제거해 주세요.";
const KEEP_AUTOSTART: &str = "PC를 켤 때 pangnote를 자동으로 실행할까요?\n\n\
     이전 pangnote에서 켜 두었던 설정이에요. 나중에 설정에서 바꿀 수 있어요.";

/// 스토어판을 처음 실행해 설치 파일판의 데이터를 옮겨야 하는지다.
fn first_store_run(identifier: &str) -> bool {
    package::is_packaged()
        && std::env::home_dir()
            .zip(std::env::var_os("LOCALAPPDATA"))
            .is_some_and(|(home, local)| {
                storage::needs_move(
                    &home.join(SHARED_DIR_NAME),
                    &std::path::Path::new(&local).join(identifier),
                    DB_FILE_NAME,
                )
            })
}

/// 실행 중인 다른 앱이 끝나거나 옮기기를 마치기를 잠시 기다린다. 이어서 시작해도 되면 참이다.
///
/// 설치 파일판이 켜져 있으면 이 실행은 그 앱에 넘겨지고 끝나므로 메모를 옮기지 못한다. 그대로 설치 파일판을 지우면
/// 데이터까지 지울 수 있어, 먼저 종료하라고 알린다. 스토어판을 잇달아 두 번 실행했으면 앞의 실행이 옮기는 중이다.
fn wait_for_other_app(identifier: &str) -> bool {
    for _ in 0..20 {
        if !package::is_running(identifier) || !first_store_run(identifier) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    false
}

#[derive(Clone, Copy)]
enum Tone {
    Info,
    Error,
}

/// 앱의 창을 쓸 수 없을 때 Windows의 알림 창으로 알린다. 배포판은 콘솔이 없어 알리지 않으면 말없이 끝난다.
#[cfg(windows)]
fn show_message(text: &str, tone: Tone) {
    use windows::Win32::UI::WindowsAndMessaging::{
        MB_ICONERROR, MB_ICONINFORMATION, MB_OK, MB_SETFOREGROUND, MessageBoxW,
    };
    use windows::core::HSTRING;

    let icon = match tone {
        Tone::Info => MB_ICONINFORMATION,
        Tone::Error => MB_ICONERROR,
    };
    let text = HSTRING::from(text);
    // SAFETY: 두 문자열은 대화 상자가 닫힐 때까지 살아 있다.
    unsafe {
        MessageBoxW(
            None,
            &text,
            &HSTRING::from("pangnote"),
            MB_OK | MB_SETFOREGROUND | icon,
        );
    }
}

#[cfg(not(windows))]
fn show_message(_text: &str, _tone: Tone) {}

/// Windows의 알림 창으로 묻는다. "예"를 누르면 참이다. 단추의 말은 Windows의 언어를 따른다.
/// 뒤이어 열리는 앱의 창에 가려지지 않게 맨 위에 둔다.
#[cfg(windows)]
fn ask(text: &str) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{
        IDYES, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO, MessageBoxW,
    };
    use windows::core::HSTRING;

    let text = HSTRING::from(text);
    // SAFETY: 두 문자열은 대화 상자가 닫힐 때까지 살아 있다.
    let answer = unsafe {
        MessageBoxW(
            None,
            &text,
            &HSTRING::from("pangnote"),
            MB_YESNO | MB_SETFOREGROUND | MB_TOPMOST | MB_ICONQUESTION,
        )
    };
    answer == IDYES
}

#[cfg(not(windows))]
fn ask(_text: &str) -> bool {
    false
}

/// 설치 파일판을 제거할지 묻고 아직 답을 듣지 못했음을 담는 설정 키다.
const ASK_REMOVAL_KEY: &str = "old_app.ask";

/// 메모를 옮긴 실행(`moving`)에서 설치 파일판을 제거할지 묻는다. 답하기 전에 앱이 끝났으면 다음 실행에서 다시 묻는다.
fn offer_removal_once(app: &tauri::AppHandle, moving: bool) {
    let storage = app.state::<Storage>();
    let unanswered =
        || matches!(storage.get_setting(ASK_REMOVAL_KEY), Ok(Some(value)) if value == "1");
    if !package::is_packaged() || !(moving || unanswered()) {
        return;
    }
    let Some(uninstaller) = old_app::uninstaller() else {
        return;
    };
    let mark = |value: &str| {
        let _ = tauri::async_runtime::block_on(
            storage.set_setting(ASK_REMOVAL_KEY.into(), value.into()),
        );
    };
    mark("1");
    offer_removal(&uninstaller, || mark("0"));
}

/// 메모를 옮긴 뒤 남은 설치 파일판을 제거할지 묻고, 그러겠다고 하면 제거한다.
///
/// 설치 파일판을 제거하면 자동 시작 등록도 사라진다. 스토어판은 동의 없이 자동 시작을 켤 수 없으므로(정책 10.2.8)
/// 등록되어 있었으면 이어서 켤지 묻는다. 묻지 않으면 PC를 켤 때 띄워 둔 메모가 말없이 나타나지 않는다.
fn offer_removal(uninstaller: &std::path::Path, answered: impl FnOnce()) {
    let agreed = ask(i18n::t(REMOVE_OLD_APP));
    answered();
    if !agreed {
        return;
    }
    let autostarted = autostart::is_registered();
    if !old_app::remove(uninstaller) {
        show_message(i18n::t(REMOVE_OLD_APP_FAILED), Tone::Error);
        return;
    }
    if autostarted
        && ask(i18n::t(KEEP_AUTOSTART))
        && let Err(error) = autostart::apply(true)
    {
        show_message(i18n::t(&error), Tone::Error);
    }
}

/// 하루에 한 번 자동 백업을 만들고, 보관 기간이 지난 지운 메모를 완전히 지운다.
///
/// 한 시간마다 마지막 백업이 하루보다 오래되었는지 확인하고, 그럴 때만 백업한다. 앱을 시작한 직후에는
/// 시작을 느리게 하지 않도록 잠시 기다린다. 백업에 실패하면 다음 확인 때 다시 시도한다.
/// 지운 메모의 정리는 백업 확인 뒤에 한다. 같은 확인에서 백업했다면 그 백업에 정리 전의 내용이 들어 있다.
/// 백업을 만들지 못했거나 마지막 백업을 확인하지 못한 때에는 정리하지 않는다.
fn start_backup_schedule(app: AppHandle) {
    let _ = std::thread::Builder::new()
        .name("pangnote-backup".into())
        .spawn(move || {
            std::thread::sleep(BACKUP_FIRST_CHECK);
            loop {
                if let Some(storage) = app.try_state::<Storage>() {
                    let since = storage.since_last_backup();
                    let due = since
                        .as_ref()
                        .is_ok_and(|since| since.is_none_or(|elapsed| elapsed >= BACKUP_INTERVAL));
                    // 정리 전의 내용이 담긴 하루 안의 백업이 있을 때만 지운다.
                    let backed_up = if due {
                        tauri::async_runtime::block_on(storage.create_backup()).is_ok()
                    } else {
                        since.is_ok()
                    };
                    // 쓰지 않는 이미지도 백업이 있을 때만 정리한다.
                    if backed_up {
                        let _ = tauri::async_runtime::block_on(storage.sweep_images());
                    }
                    let purged = backed_up
                        && tauri::async_runtime::block_on(storage.purge_expired_notes())
                            .is_ok_and(|count| count > 0);
                    if purged {
                        // 지운 메모에 연결되어 있던 일정은 연결만 끊긴다.
                        commands::notify_calendar(&app);
                    }
                }
                std::thread::sleep(BACKUP_CHECK_INTERVAL);
            }
        });
}

/// 설치 파일판과 스토어판이 함께 쓰는 데이터 폴더의 이름이다. 사용자 폴더 바로 아래에 둔다.
/// 측정용 빌드는 사용자의 폴더를 건드리지 않도록 이름이 다르다.
#[cfg(not(feature = "bench"))]
const SHARED_DIR_NAME: &str = ".pangnote";
#[cfg(feature = "bench")]
const SHARED_DIR_NAME: &str = ".pangnote-bench";

fn installed_data_dir(app: &tauri::App) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    Ok(storage::resolve_data_dir(
        &app.path().home_dir()?.join(SHARED_DIR_NAME),
        &app.path().app_local_data_dir()?,
        DB_FILE_NAME,
        package::is_packaged(),
    )?)
}

#[cfg(not(feature = "bench"))]
fn data_dir(app: &tauri::App) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    installed_data_dir(app)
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
        None => installed_data_dir(app),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 시작하지_못하면_최근_백업의_시각과_폴더를_알린다() {
        let dir = std::path::PathBuf::from(r"C:\앱\backups");
        let text = startup_error_text("오류", Some(("2026년 12월 16일 21:30".into(), dir)));
        assert!(text.contains("2026년 12월 16일 21:30"));
        assert!(text.contains(r"C:\앱\backups"));
        assert!(text.contains("앱을 지우지 말고"));
        assert!(text.ends_with("오류"));

        // 백업이 없으면 백업을 말하지 않는다.
        assert!(!startup_error_text("오류", None).contains("백업"));
    }
}
