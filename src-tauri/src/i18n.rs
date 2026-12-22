//! 앱의 언어다. 화면의 문구는 화면 코드가 맡고, 여기에서는 Rust가 직접 보이는 문구(오류, 알림 영역, 창의 제목, 파일 선택 창)를
//! 바꾼다.
//!
//! 문구는 코드에 한국어로 적는다. 영어 화면에서는 그 한국어를 열쇠로 `EN`에서 찾는다. 저장소의 오류는 화면으로 넘기거나 글로
//! 바꿀 때 한 번만 바꾸므로(`StorageError`의 `Display`), 저장소 코드는 언어를 모른다.

use std::sync::atomic::{AtomicBool, Ordering};

/// 고른 언어를 저장하는 설정의 이름이다. 값은 `ko`나 `en`이고, 비어 있으면 Windows의 언어를 따른다.
pub const SETTING_KEY: &str = "ui.language";

static ENGLISH: AtomicBool = AtomicBool::new(false);

/// 저장된 값에 맞게 언어를 정한다. 고르지 않았으면 Windows가 한국어일 때 한국어, 아니면 영어다.
pub fn apply(saved: Option<&str>) {
    ENGLISH.store(is_english(saved, system_is_korean()), Ordering::Relaxed);
}

fn is_english(saved: Option<&str>, system_korean: bool) -> bool {
    match saved {
        Some("ko") => false,
        Some("en") => true,
        _ => !system_korean,
    }
}

#[cfg(windows)]
fn system_is_korean() -> bool {
    /// 언어 식별자의 아래 10비트는 언어이고, 0x12가 한국어다.
    const PRIMARY_LANGUAGE: u16 = 0x3FF;
    const KOREAN: u16 = 0x12;
    // SAFETY: 인자가 없고 값만 돌려주는 함수다.
    let language = unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() };
    language & PRIMARY_LANGUAGE == KOREAN
}

#[cfg(not(windows))]
fn system_is_korean() -> bool {
    true
}

/// 화면에 넘기는 언어의 이름이다.
pub fn code() -> &'static str {
    if ENGLISH.load(Ordering::Relaxed) {
        "en"
    } else {
        "ko"
    }
}

/// WebView에 따로 정해 줄 언어다. 앱의 언어가 Windows와 같으면 WebView의 기본값을 쓴다.
pub fn webview_language() -> Option<&'static str> {
    webview_override(ENGLISH.load(Ordering::Relaxed), system_is_korean())
}

fn webview_override(english: bool, system_korean: bool) -> Option<&'static str> {
    match (english, system_korean) {
        (true, true) => Some("en-US"),
        (false, false) => Some("ko"),
        _ => None,
    }
}

/// 문구를 지금 언어로 바꾼다. 사전에 없으면 그대로 돌려준다.
pub fn t(text: &str) -> &str {
    if ENGLISH.load(Ordering::Relaxed) {
        english(text).unwrap_or(text)
    } else {
        text
    }
}

fn english(text: &str) -> Option<&'static str> {
    EN.iter()
        .find(|(korean, _)| *korean == text)
        .map(|(_, english)| *english)
}

/// 문구를 바꾸고 `{0}`, `{1}` 자리에 값을 차례로 넣는다.
pub fn fill(text: &str, values: &[&str]) -> String {
    let mut filled = t(text).to_owned();
    for (index, value) in values.iter().enumerate() {
        filled = filled.replace(&format!("{{{index}}}"), value);
    }
    filled
}

/// 창의 주소다. 화면은 주소의 `lang` 값으로 언어를 안다. `query`는 `이름=값`을 `&`로 이은 것이다.
pub fn page(query: &str) -> tauri::WebviewUrl {
    let separator = if query.is_empty() { "" } else { "&" };
    tauri::WebviewUrl::App(format!("index.html?{query}{separator}lang={}", code()).into())
}

#[rustfmt::skip]
const EN: &[(&str, &str)] = &[
    // 알림 영역과 창의 제목
    ("pangnote 열기", "Open pangnote"),
    ("새 메모", "New note"),
    ("캘린더 위젯", "Calendar widget"),
    ("세네카 계산기", "Spine calculator"),
    ("종료", "Quit"),
    ("새 버전으로 업데이트", "Update to the new version"),
    ("pangnote 캘린더", "pangnote Calendar"),
    ("pangnote 세네카 계산기", "pangnote Spine Calculator"),
    ("pangnote 메모", "pangnote Note"),
    ("pangnote 새 메모", "pangnote New Note"),
    ("pangnote 이미지", "pangnote Image"),
    // 파일 선택 창
    ("링크할 폴더 선택", "Choose a folder to link"),
    ("링크할 파일 선택", "Choose a file to link"),
    ("이미지", "Image"),
    ("넣을 이미지 선택", "Choose an image to insert"),
    ("이미지를 다른 이름으로 저장", "Save image as"),
    // 시작할 때의 안내
    ("가장 최근 백업은 {0}에 만들었어요. 앱을 지우지 말고 이 백업 폴더를 그대로 보관해 주세요.\n{1}\n\n",
     "The latest backup was made on {0}. Don't uninstall the app, and keep this backup folder as it is.\n{1}\n\n"),
    ("메모 저장소를 열지 못해 pangnote를 시작하지 못했어요. 메모 파일은 그대로 있어요.\nPC를 다시 시작한 뒤에도 같으면 저장 공간과 폴더 권한을 확인해 주세요.\n\n{0}{1}",
     "pangnote couldn't start because it couldn't open your notes. Your note files are still there.\nIf this keeps happening after you restart your PC, check your disk space and folder permissions.\n\n{0}{1}"),
    ("화면을 그리는 Microsoft Edge WebView2 Runtime이 없어 pangnote를 시작하지 못했어요. 메모 파일은 그대로 있어요.\n\n아래 주소에서 WebView2 Runtime을 설치한 뒤 다시 실행해 주세요.\nhttps://developer.microsoft.com/microsoft-edge/webview2",
     "pangnote couldn't start because the Microsoft Edge WebView2 Runtime is missing. Your note files are still there.\n\nInstall the WebView2 Runtime from the address below, then open pangnote again.\nhttps://developer.microsoft.com/microsoft-edge/webview2"),
    ("새 버전의 설치를 시작하지 못했어요. 메모와 설정은 그대로 있어요.\n\npangnote를 다시 실행해 한 번 더 업데이트해 주세요.",
     "The new version couldn't start installing. Your notes and settings are unchanged.\n\nOpen pangnote again and try the update once more."),
    ("설치 파일로 설치한 pangnote가 실행 중이라 메모를 아직 옮기지 못했어요.\n\n알림 영역의 pangnote 아이콘을 오른쪽 클릭해 종료한 뒤 다시 실행해 주세요. 메모와 설정을 모두 옮겨 드려요.\n\n이미 종료했다면 메모를 옮기는 중일 수 있어요. 잠시 기다린 뒤 다시 실행해 주세요.",
     "Your notes haven't been moved yet because the version of pangnote you installed with the setup file is still running.\n\nRight-click the pangnote icon in the notification area and quit it, then open pangnote again. All your notes and settings will be moved.\n\nIf you've already quit it, your notes may still be moving. Wait a moment, then open pangnote again."),
    ("메모와 설정을 모두 옮겼어요.\n\n설치 파일로 설치한 이전 pangnote를 지금 제거할까요? 제거해도 메모는 그대로 있어요.\n\n작업 표시줄에 고정한 이전 아이콘은 사라지니 새로 고정해 주세요.",
     "All your notes and settings have been moved.\n\nUninstall the earlier version of pangnote you installed with the setup file now? Your notes will stay.\n\nIf you pinned it to the taskbar, that icon will disappear, so pin pangnote again."),
    ("이전 pangnote를 제거하지 못했어요. 메모는 그대로 있어요.\n\nWindows 설정의 앱 목록에서 제거해 주세요.",
     "The earlier version of pangnote couldn't be uninstalled. Your notes are still there.\n\nUninstall it from the app list in Windows Settings."),
    ("PC를 켤 때 pangnote를 자동으로 실행할까요?\n\n이전 pangnote에서 켜 두었던 설정이에요. 나중에 설정에서 바꿀 수 있어요.",
     "Open pangnote when your PC starts?\n\nThis was turned on in the earlier version. You can change it later in Settings."),
    ("%Y년 %m월 %d일 %H:%M", "%Y-%m-%d %H:%M"),
    // 저장소
    ("찾을 수 없어요. 이미 지웠을 수 있어요.", "Not found. It may already have been deleted."),
    ("다른 창에서 이 메모를 먼저 고쳤어요. (리비전 {0})", "This note was changed in another window first. (revision {0})"),
    ("디스크 공간이 부족해요. 공간을 비운 뒤 다시 해 주세요.", "Your disk is full. Free up some space and try again."),
    ("저장 기능이 멈췄어요. 앱을 다시 시작해 주세요.", "Saving has stopped. Restart the app."),
    ("메모를 읽지 못했어요. 앱을 다시 시작해 주세요.", "Your notes couldn't be read. Restart the app."),
    ("메모 저장소가 더 새로운 버전의 pangnote에서 만들어졌어요. 앱을 최신 버전으로 업데이트해 주세요.", "Your notes were saved by a newer version of pangnote. Update the app to the latest version."),
    ("메모 저장소에 손상된 부분이 있어 옮기지 못했어요. 원래 메모는 그대로 있어요.", "Your notes couldn't be moved because part of the note storage is damaged. The original notes are still there."),
    ("다른 pangnote가 메모를 쓰고 있어 옮기지 못했어요. 알림 영역에서 pangnote를 종료한 뒤 다시 실행해 주세요.", "Your notes couldn't be moved because another pangnote is using them. Quit pangnote from the notification area, then open it again."),
    ("메모 저장소에 손상된 부분이 있어 백업하지 못했어요. 이전 백업은 그대로 있어요.", "The backup failed because part of the note storage is damaged. Your earlier backups are still there."),
    ("메모 저장소가 사용 중이라 백업하지 못했어요. 잠시 뒤에 다시 해 주세요.", "The backup failed because the note storage is busy. Try again in a moment."),
    ("백업하지 못했어요.", "The backup failed."),
    ("백업 파일을 찾을 수 없어요.", "The backup file couldn't be found."),
    ("백업 파일이 손상되어 있어요. 다른 백업을 골라 주세요.", "This backup file is damaged. Choose another backup."),
    ("이 백업은 더 새로운 버전의 pangnote에서 만들어졌어요. 앱을 업데이트한 뒤에 되돌려 주세요.", "This backup was made by a newer version of pangnote. Update the app before restoring it."),
    ("메모 창에서 열려 있는 메모는 되돌릴 수 없어요. 그 창을 닫은 뒤에 되돌려 주세요.", "A note that is open in a note window can't be restored. Close that window first."),
    ("바탕화면의 메모 창을 모두 닫은 뒤에 되돌릴 수 있어요.", "Close all note windows on the desktop before restoring."),
    ("문서를 읽지 못해 이미지를 정리하지 않았어요.", "Unused images weren't cleaned up because a note couldn't be read."),
    ("메모의 내용을 읽을 수 없어요.", "The note's contents couldn't be read."),
    ("메모의 내용을 만들지 못했어요.", "The note's contents couldn't be created."),
    ("한 번에 옮길 수 있는 메모 수를 넘었어요.", "That's too many notes to move at once."),
    ("한 번에 옮길 수 있는 폴더 수를 넘었어요.", "That's too many folders to move at once."),
    ("한 번에 처리할 수 있는 메모의 수를 넘었어요.", "That's too many notes to handle at once."),
    ("이 목록에서는 순서를 바꿀 수 없어요.", "You can't change the order in this list."),
    // 값의 검사
    ("날짜가 올바르지 않아요.", "That date isn't valid."),
    ("조회 기간이 올바르지 않아요.", "That date range isn't valid."),
    ("일정의 제목을 적어 주세요. 200자까지 쓸 수 있어요.", "Enter a title for the event, up to 200 characters."),
    ("일정의 설명이 너무 길어요. 2000자까지 쓸 수 있어요.", "The description is too long. The limit is 2,000 characters."),
    ("일정의 시각이 올바르지 않아요.", "The event time isn't valid."),
    ("시작 시각 없이 끝 시각만 정할 수는 없어요.", "Set a start time before setting an end time."),
    ("끝 시각이 시작 시각보다 빨라요.", "The end time is before the start time."),
    ("일정의 색이 올바르지 않아요.", "The event color isn't valid."),
    ("종료일이 올바르지 않아요.", "The end date isn't valid."),
    ("반복 간격은 1에서 999 사이로 정해 주세요.", "Set the repeat interval between 1 and 999."),
    ("반복 요일이 올바르지 않아요.", "The repeat days aren't valid."),
    ("종료일과 반복 횟수는 하나만 정할 수 있어요.", "Set either an end date or a number of times, not both."),
    ("종료일이 시작일보다 빨라요.", "The end date is before the start date."),
    ("반복 횟수는 1에서 999 사이로 정해 주세요.", "Set the number of times between 1 and 999."),
    ("폴더 이름이 올바르지 않아요.", "That folder name isn't valid."),
    ("폴더 색이 올바르지 않아요.", "That folder color isn't valid."),
    ("메모 색이 올바르지 않아요.", "That note color isn't valid."),
    ("글꼴 이름이 올바르지 않아요.", "That font name isn't valid."),
    ("순서가 올바르지 않아요.", "That order isn't valid."),
    ("설정 이름이 올바르지 않아요.", "That setting name isn't valid."),
    ("설정 값이 너무 길어요.", "That setting value is too long."),
    ("할 일의 내용이 올바르지 않아요.", "The to-do text isn't valid."),
    ("메모에 더할 글이 올바르지 않아요.", "The text to add to the note isn't valid."),
    ("위젯의 종류가 올바르지 않아요.", "That widget type isn't valid."),
    ("창의 크기가 올바르지 않아요.", "That window size isn't valid."),
    ("메모 식별자가 올바르지 않아요.", "That note ID isn't valid."),
    ("아이콘은 정사각형이어야 해요.", "The icon must be square."),
    ("아이콘의 크기가 올바르지 않아요.", "That icon size isn't valid."),
    ("이름이 올바르지 않아요.", "That name isn't valid."),
    ("용지가 올바르지 않아요.", "That paper isn't valid."),
    ("평량이 올바르지 않아요.", "That paper weight isn't valid."),
    ("두께가 올바르지 않아요.", "That thickness isn't valid."),
    ("제본 보정값이 올바르지 않아요.", "That binding allowance isn't valid."),
    ("도련이 올바르지 않아요.", "That bleed isn't valid."),
    ("책등 두께가 올바르지 않아요.", "That spine width isn't valid."),
    ("사용자 용지를 더 만들 수 없어요.", "You can't add any more custom papers."),
    ("프리셋을 더 만들 수 없어요.", "You can't add any more presets."),
    ("즐겨찾기를 더 넣을 수 없어요.", "You can't add any more favorites."),
    ("계산 기록이 너무 길어요.", "That calculation is too long to save."),
    ("계산 기록을 읽을 수 없어요.", "That saved calculation couldn't be read."),
    // 창
    ("최소화된 창은 접거나 펼 수 없어요.", "A minimized window can't be rolled up or unrolled."),
    ("독립 메모 창에서만 쓸 수 있어요.", "This only works in a note window."),
    ("위젯 창에서만 쓸 수 있어요.", "This only works in a widget window."),
    ("캘린더 위젯 창에서만 쓸 수 있어요.", "This only works in the calendar widget."),
    ("데이터 폴더를 찾지 못했어요.", "The data folder couldn't be found."),
    ("자동 시작을 바꾸지 못했어요.", "The startup setting couldn't be changed."),
    ("Windows에서 자동 시작이 꺼져 있어요. Windows 설정의 앱 > 시작프로그램에서 pangnote를 켜 주세요.", "Startup is turned off in Windows. Turn on pangnote in Windows Settings > Apps > Startup."),
    // 이미지
    ("이미지가 너무 커서 넣지 못했어요. 파일 링크로 넣어 주세요.", "The image file is too large to insert. Add it as a file link instead."),
    ("이미지의 크기가 너무 커서 넣지 못했어요. 파일 링크로 넣어 주세요.", "The image dimensions are too large to insert. Add it as a file link instead."),
    ("넣을 수 없는 이미지 형식이에요.", "This image format isn't supported."),
    ("이미지를 넣지 못했어요. 다시 해 주세요.", "The image couldn't be inserted. Try again."),
    ("이미지를 저장하지 못했어요.", "The image couldn't be saved."),
    ("이미지를 찾을 수 없어요.", "The image couldn't be found."),
    // 링크
    ("경로를 입력해 주세요.", "Enter a path."),
    ("경로가 너무 길어요.", "The path is too long."),
    ("경로에 쓸 수 없는 문자가 있어요.", "The path contains characters that aren't allowed."),
    ("인터넷 주소나 다른 프로그램의 주소는 연결할 수 없어요. 파일, 폴더, 네트워크 경로를 적어 주세요.", "Web and app addresses can't be linked here. Enter a file, folder, or network path."),
    ("D:\\폴더\\파일.pdf나 \\\\NAS\\공유 폴더처럼 드라이브나 네트워크 위치부터 적어 주세요.", "Start with a drive or network location, such as D:\\Folder\\File.pdf or \\\\NAS\\Shared."),
    ("점(.)으로만 된 이름은 경로에 쓸 수 없어요.", "A path can't contain a name made only of dots."),
    ("파일이나 폴더를 찾을 수 없어요. 옮겨졌거나 이름이 바뀌지 않았는지, 저장장치나 NAS가 연결되어 있는지 확인해 주세요.", "The file or folder couldn't be found. Check whether it was moved or renamed, and whether the drive or NAS is connected."),
    ("이 경로에 접근할 권한이 없어요.", "You don't have permission to open this path."),
    ("네트워크 위치에 연결할 수 없어요. NAS나 공유 폴더가 켜져 있고 연결되어 있는지 확인해 주세요.", "The network location can't be reached. Check that the NAS or shared folder is on and connected."),
    ("저장장치가 연결되어 있지 않아요. 연결한 뒤 다시 눌러 주세요.", "The drive isn't connected. Connect it and try again."),
    ("응답이 없어요. 네트워크 연결을 확인한 뒤 다시 눌러 주세요.", "There's no response. Check your network connection and try again."),
    ("이 파일을 열 프로그램이 없어요.", "There's no app to open this file."),
    ("열지 못했어요. (오류 {0})", "It couldn't be opened. (error {0})"),
    ("열지 못했어요.", "It couldn't be opened."),
    ("http나 https로 시작하는 주소만 열 수 있어요.", "Only addresses that start with http or https can be opened."),
    ("주소가 올바르지 않아 열지 못했어요.", "The address isn't valid, so it couldn't be opened."),
    ("기본 브라우저를 열지 못했어요. Windows 설정에서 기본 브라우저를 확인해 주세요.", "Your default browser couldn't be opened. Check the default browser in Windows Settings."),
    ("Microsoft Store를 열지 못했어요.", "Microsoft Store couldn't be opened."),
    ("Windows에서만 열 수 있어요.", "This can only be opened on Windows."),
    ("Windows에서만 고를 수 있어요.", "This can only be chosen on Windows."),
    ("Windows에서만 저장할 수 있어요.", "This can only be saved on Windows."),
    // 업데이트
    ("새 버전을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.", "Couldn't check for a new version. Check your internet connection and try again."),
    ("새 버전을 받지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.", "The new version couldn't be downloaded. Check your internet connection and try again."),
    ("받은 파일이 올바르지 않아 설치하지 않았어요. 다시 해 주세요.", "The downloaded file wasn't valid, so it wasn't installed. Try again."),
    ("받은 파일을 저장하지 못했어요. 저장 공간을 확인하고 다시 해 주세요.", "The downloaded file couldn't be saved. Check your disk space and try again."),
    ("닫히지 않은 창이 있어 업데이트를 멈췄어요. 저장하지 못한 메모가 있는지 확인하고 다시 해 주세요.", "The update stopped because a window didn't close. Check for unsaved notes and try again."),
    ("저장하지 못한 내용이 있어 업데이트를 멈췄어요. 메모가 저장된 뒤에 다시 해 주세요.", "The update stopped because something isn't saved yet. Try again once your notes are saved."),
    ("작성하던 내용이 열려 있어 업데이트를 멈췄어요. 저장하거나 닫고 다시 해 주세요.", "The update stopped because something is still being edited. Save or close it, then try again."),
    ("Microsoft Store에서 업데이트하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.", "The update from Microsoft Store failed. Check your internet connection and try again."),
    ("패치노트를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.", "The release notes couldn't be loaded. Check your internet connection and try again."),
    ("이미지를 불러오지 못했어요.", "The image couldn't be loaded."),
    ("버전을 알 수 없어요.", "The version isn't known."),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 고른_언어가_없으면_windows의_언어를_따른다() {
        assert!(!is_english(None, true));
        assert!(is_english(None, false));
        assert!(!is_english(Some(""), true));
        assert!(is_english(Some(""), false));
        assert!(!is_english(Some("ko"), false));
        assert!(is_english(Some("en"), true));
    }

    #[test]
    fn 앱의_언어가_windows와_다를_때만_webview의_언어를_정한다() {
        assert_eq!(webview_override(true, true), Some("en-US"));
        assert_eq!(webview_override(false, false), Some("ko"));
        assert_eq!(webview_override(false, true), None);
        assert_eq!(webview_override(true, false), None);
    }

    #[test]
    fn 사전의_열쇠는_겹치지_않고_값의_자리가_같다() {
        for (index, (korean, english)) in EN.iter().enumerate() {
            assert!(
                EN[..index].iter().all(|(other, _)| other != korean),
                "{korean}"
            );
            for place in ["{0}", "{1}"] {
                assert_eq!(korean.contains(place), english.contains(place), "{korean}");
            }
        }
    }

    /// 소스에서 주석과 시험을 뺀 나머지의 문자열을 모은다.
    fn strings(source: &str) -> Vec<String> {
        let source = source.split("\n#[cfg(test)]").next().unwrap();
        let mut found = Vec::new();
        let mut chars = source.chars().peekable();
        while let Some(char) = chars.next() {
            match char {
                // 역슬래시를 그대로 적는 글(r"...")이다.
                'r' if chars.peek() == Some(&'"') => {
                    chars.next();
                    found.push(chars.by_ref().take_while(|char| *char != '"').collect());
                }
                '/' if chars.peek() == Some(&'/') => {
                    for char in chars.by_ref() {
                        if char == '\n' {
                            break;
                        }
                    }
                }
                // 글자 하나('"')는 문자열의 시작이 아니다.
                '\'' if chars.peek() == Some(&'"') => {
                    chars.next();
                }
                '"' => {
                    let mut text = String::new();
                    while let Some(char) = chars.next() {
                        match char {
                            '"' => break,
                            '\\' => match chars.next() {
                                Some('n') => text.push('\n'),
                                // 줄을 이어 쓴 자리다. 다음 줄의 앞 공백까지 뺀다.
                                Some('\r' | '\n') => {
                                    while chars.next_if(|char| char.is_whitespace()).is_some() {}
                                }
                                Some(other) => text.push(other),
                                None => break,
                            },
                            other => text.push(other),
                        }
                    }
                    found.push(text);
                }
                _ => {}
            }
        }
        found
    }

    fn sources(dir: &std::path::Path, found: &mut Vec<std::path::PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                sources(&path, found);
            } else if path.extension().is_some_and(|extension| extension == "rs") {
                found.push(path);
            }
        }
    }

    #[test]
    fn 코드의_한국어_문구는_모두_사전에_있다() {
        // 저장하는 미리보기의 글이다. 화면이 보일 때 바꾼다(`noteLabel.ts`).
        const STORED: &[&str] = &["[이미지]"];
        // 화면에 보이지 않는 개발용 설명과, 부른 쪽이 화면의 문구로 바꾸는 오류다.
        const INTERNAL: &[&str] = &[
            "응답을 읽지 못했다",
            "릴리스 정보를 읽지 못했다",
            "글꼴 목록을 읽지 못했다",
            "세 번 모두 실패했을 때만 온다",
            "Tauri 애플리케이션 초기화 실패",
            "측정을 실행하려면 {}을 지정해야 한다",
        ];
        let mut files = Vec::new();
        sources(
            &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut files,
        );
        let mut missing = Vec::new();
        let mut used = std::collections::HashSet::new();
        for file in files {
            let name = file.file_name().unwrap().to_str().unwrap().to_owned();
            if name == "i18n.rs" || name.contains("bench") || name.contains("test") {
                continue;
            }
            for text in strings(&std::fs::read_to_string(&file).unwrap()) {
                if !text.chars().any(|char| ('가'..='힣').contains(&char)) {
                    continue;
                }
                let kept = STORED.iter().chain(INTERNAL).any(|kept| *kept == text);
                if english(&text).is_none() && !kept {
                    missing.push(format!("{name}: {text}"));
                }
                used.insert(text);
            }
        }
        assert!(
            missing.is_empty(),
            "사전에 없는 문구\n{}",
            missing.join("\n")
        );
        let unused: Vec<_> = EN
            .iter()
            .filter(|(korean, _)| !used.contains(*korean))
            .collect();
        assert!(unused.is_empty(), "쓰지 않는 문구\n{unused:?}");
    }

    #[test]
    fn 자리에_값을_차례로_넣는다() {
        assert_eq!(fill("{0}과 {1}", &["가", "나"]), "가과 나");
    }
}
