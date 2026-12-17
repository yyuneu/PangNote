//! 시작 메뉴와 바탕화면에 있는 pangnote 바로가기의 아이콘을 앱 테마 색으로 바꾼다.
//!
//! 설치한 앱의 창 단추는 같은 앱 사용자 모델 ID를 가진 시작 메뉴 바로가기의 아이콘을 쓰고, 창에 지정한 아이콘은
//! 쓰지 않는다. 작업 표시줄에 고정한 단추도 그 바로가기의 아이콘이다. 그래서 테마 색으로 그린 아이콘 파일을 DB 폴더의
//! `icons`에 만들고, 이 앱의 실행 파일을 가리키는 바로가기가 실행 인자에 맞는 파일을 쓰게 한다. 인자가 없으면 메인
//! 앱이고 `--widget=종류`면 그 위젯이다. 바로가기를 고치고 셸에 알리면 실행 중인 단추도 바로 바뀐다(2026-12-06에
//! 설치한 v0.2.0으로 확인).
//!
//! 기본 테마로 돌아가면 바로가기마다 정해 둔 기본 아이콘으로 되돌리고 만든 파일을 지운다.
//!
//! 창마다 자기 바로가기만 바꾼다. 메모 관리 창은 메인 앱을, 위젯 창은 그 위젯을 맡는다. 그래서 한 번의 호출은
//! 일부 바로가기만 다루고, 아이콘 파일은 이 앱의 어느 바로가기도 쓰지 않을 때만 지운다.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

/// 여러 창이 동시에 바꾸지 않게 한다. 한 호출이 쓴 파일을 다른 호출이 바로가기에 적기 전에 지우는 일을 막는다.
static APPLY_LOCK: Mutex<()> = Mutex::new(());

/// 아이콘 파일을 두는 폴더 이름이다. DB 폴더 안에 있다.
const ICON_DIR: &str = "icons";
/// 이 모듈이 만드는 아이콘 파일 이름의 앞뒤다. 이 이름의 파일만 지운다.
const ICON_PREFIX: &str = "app-";
const ICON_SUFFIX: &str = ".ico";

/// 정사각형 아이콘 그림 하나다. 픽셀은 RGBA 순서다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IconImage {
    pub size: u32,
    pub rgba: Vec<u8>,
}

impl IconImage {
    fn is_valid(&self) -> bool {
        (1..=256).contains(&self.size)
            && self.rgba.len() as u64 == u64::from(self.size) * u64::from(self.size) * 4
    }
}

/// 그림들을 하나의 ICO 파일로 만든다. 모든 크기를 32비트 비트맵으로 넣는다.
pub fn encode_ico(images: &[IconImage]) -> Vec<u8> {
    let header_len = 6 + 16 * images.len();
    let bodies: Vec<Vec<u8>> = images.iter().map(bitmap).collect();
    let mut out = Vec::with_capacity(header_len + bodies.iter().map(Vec::len).sum::<usize>());
    out.extend_from_slice(&[0, 0, 1, 0]);
    out.extend_from_slice(&(images.len() as u16).to_le_bytes());
    let mut offset = header_len as u32;
    for (image, body) in images.iter().zip(&bodies) {
        // 256은 0으로 적는다
        let side = if image.size >= 256 {
            0
        } else {
            image.size as u8
        };
        out.extend_from_slice(&[side, side, 0, 0]);
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&32u16.to_le_bytes());
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(&offset.to_le_bytes());
        offset += body.len() as u32;
    }
    for body in bodies {
        out.extend_from_slice(&body);
    }
    out
}

/// ICO 안의 비트맵 하나다. 머리 정보, 아래 줄부터의 BGRA 픽셀, 모두 0인 1비트 마스크 순서다.
fn bitmap(image: &IconImage) -> Vec<u8> {
    let size = image.size;
    let mask_row = size.div_ceil(32) * 4;
    let mut out = Vec::new();
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(size as i32).to_le_bytes());
    // 높이는 그림과 마스크를 합한 두 배다
    out.extend_from_slice(&((size * 2) as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(size * size * 4 + mask_row * size).to_le_bytes());
    out.extend_from_slice(&[0; 16]);
    for row in (0..size as usize).rev() {
        let start = row * size as usize * 4;
        let (pixels, _) = image.rgba[start..start + size as usize * 4].as_chunks::<4>();
        for pixel in pixels {
            out.extend_from_slice(&[pixel[2], pixel[1], pixel[0], pixel[3]]);
        }
    }
    out.resize(out.len() + (mask_row * size) as usize, 0);
    out
}

/// 파일 이름은 내용에 따라 정한다. 셸은 아이콘을 경로로 기억하므로 테마가 바뀌면 새 이름이어야 다시 읽는다.
pub fn icon_file_name(ico: &[u8]) -> String {
    // FNV-1a 64비트
    let hash = ico.iter().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{ICON_PREFIX}{hash:016x}{ICON_SUFFIX}")
}

/// 아이콘을 바꿀 바로가기 한 종류다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    /// 바로가기의 실행 인자다. 메인 앱은 빈 문자열이다.
    pub arguments: String,
    /// 테마 아이콘을 쓰지 않을 때의 아이콘 파일이다. 빈 문자열이면 실행 파일의 아이콘이다.
    pub default_icon: String,
    /// 테마 색으로 그린 그림이다. `None`이면 `default_icon`을 쓴다.
    pub images: Option<Vec<IconImage>>,
}

/// 아이콘 파일을 만들고 바로가기에 적용한다. 바꾼 바로가기의 수를 돌려준다.
///
/// `data_dir`은 DB 폴더, `exe`는 이 앱의 실행 파일, `link_dirs`는 바로가기를 찾을 폴더다. 폴더 안의 `.lnk`만 보고
/// 하위 폴더는 보지 않는다. 실행 인자가 `targets`의 어느 것과도 같지 않은 바로가기는 건드리지 않는다.
pub fn apply(
    data_dir: &Path,
    exe: &Path,
    targets: &[Target],
    link_dirs: &[PathBuf],
) -> Result<usize, String> {
    let _lock = APPLY_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
    let icon_dir = data_dir.join(ICON_DIR);
    let mut wanted = Vec::with_capacity(targets.len());
    let mut keep = Vec::new();
    for target in targets {
        let icon = match &target.images {
            Some(images) => {
                let path = write_icon(&icon_dir, images)?;
                let icon = path.to_string_lossy().into_owned();
                keep.push(path);
                icon
            }
            None => target.default_icon.clone(),
        };
        wanted.push((target.arguments.trim().to_owned(), icon));
    }
    let updated = platform::update_links(link_dirs, exe, &wanted);
    // 바꾸지 못한 바로가기가 이전 아이콘 파일을 가리키고 있을 수 있으므로 그때는 지우지 않는다. 다음에 지운다.
    if !updated.failed {
        remove_old_icons(&icon_dir, &keep, &updated.in_use);
    }
    Ok(updated.changed)
}

/// 그림을 아이콘 파일로 쓴다. 같은 내용의 파일이 이미 있으면 그대로 쓴다.
fn write_icon(icon_dir: &Path, images: &[IconImage]) -> Result<PathBuf, String> {
    if images.is_empty() || !images.iter().all(IconImage::is_valid) {
        return Err("아이콘의 크기가 올바르지 않아요.".into());
    }
    let ico = encode_ico(images);
    let path = icon_dir.join(icon_file_name(&ico));
    if !path.is_file() {
        std::fs::create_dir_all(icon_dir).map_err(|error| error.to_string())?;
        let temp = path.with_extension("ico.tmp");
        std::fs::write(&temp, &ico).map_err(|error| error.to_string())?;
        std::fs::rename(&temp, &path).map_err(|error| error.to_string())?;
    }
    Ok(path)
}

/// 바로가기를 고친 결과다.
#[derive(Debug, Default)]
struct Updated {
    /// 아이콘을 바꾼 바로가기의 수다.
    changed: usize,
    /// 이 앱의 바로가기 가운데 고치지 못한 것이 있었는지다.
    failed: bool,
    /// 고친 뒤에 이 앱의 바로가기들이 쓰는 아이콘 파일이다. `platform::normalize`로 맞춘 경로다.
    in_use: Vec<String>,
}

/// 이 모듈이 만든 아이콘 파일 가운데 이번에 쓴 것도 아니고 이 앱의 바로가기가 쓰지도 않는 것을 지운다.
/// 이번 호출이 다루지 않은 바로가기의 아이콘은 `in_use`에 있어 남는다. 지우지 못한 파일은 건너뛴다.
fn remove_old_icons(icon_dir: &Path, keep: &[PathBuf], in_use: &[String]) {
    let Ok(entries) = std::fs::read_dir(icon_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let ours = path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| {
                name.starts_with(ICON_PREFIX)
                    && (name.ends_with(ICON_SUFFIX) || name.ends_with(".ico.tmp"))
            });
        let used = in_use.contains(&platform::normalize(&path.to_string_lossy()));
        if ours && !used && !keep.contains(&path) {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// 바로가기를 찾을 폴더다. 시작 메뉴의 프로그램, 바탕화면, 작업 표시줄 고정 폴더다.
pub fn link_dirs() -> Vec<PathBuf> {
    let mut dirs = platform::known_dirs();
    dirs.extend(pinned_dir());
    dirs
}

/// 작업 표시줄에 고정한 바로가기가 있는 폴더다.
pub fn pinned_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|app_data| {
        PathBuf::from(app_data)
            .join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
    })
}

/// 폴더에 이 앱을 `arguments`로 실행하는 바로가기가 있는지다.
pub fn has_link(dir: &Path, exe: &Path, arguments: &str) -> bool {
    platform::has_link(dir, exe, arguments)
}

#[cfg(windows)]
mod platform {
    use std::path::{Path, PathBuf};

    use windows::Win32::Storage::FileSystem::WIN32_FIND_DATAW;

    use super::Updated;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
        CoTaskMemFree, CoUninitialize, IPersistFile, STGM_READ,
    };
    use windows::Win32::UI::Shell::{
        FOLDERID_Desktop, FOLDERID_Programs, IShellLinkW, KF_FLAG_DEFAULT, SHCNE_ASSOCCHANGED,
        SHCNE_UPDATEITEM, SHCNF_FLUSH, SHCNF_IDLIST, SHCNF_PATHW, SHChangeNotify,
        SHGetKnownFolderPath, ShellLink,
    };
    use windows::core::{GUID, HSTRING, Interface};

    const MAX_TEXT: usize = 1024;

    /// 이 스레드에서 COM을 쓰는 동안 초기화해 둔다. 이 값이 초기화했을 때만 해제한다.
    struct Com(bool);

    impl Com {
        fn init() -> Self {
            // SAFETY: 이 스레드의 COM을 초기화한다. 이미 초기화되어 있으면 실패하거나 S_FALSE를 돌려준다.
            Self(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: 위에서 성공한 초기화와 짝을 맞춘다.
                unsafe { CoUninitialize() };
            }
        }
    }

    pub fn known_dirs() -> Vec<PathBuf> {
        [FOLDERID_Programs, FOLDERID_Desktop]
            .iter()
            .filter_map(known_dir)
            .collect()
    }

    fn known_dir(id: &GUID) -> Option<PathBuf> {
        // SAFETY: 받은 문자열은 읽은 뒤 CoTaskMemFree로 해제한다.
        unsafe {
            let path = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
            let text = path.to_string().ok();
            CoTaskMemFree(Some(path.0 as *const _));
            text.map(PathBuf::from)
        }
    }

    /// `wanted`는 실행 인자와 그 바로가기가 쓸 아이콘 파일의 짝이다.
    pub fn update_links(dirs: &[PathBuf], exe: &Path, wanted: &[(String, String)]) -> Updated {
        let _com = Com::init();
        let exe = normalize(&exe.to_string_lossy());
        let mut updated = Updated::default();
        for dir in dirs {
            let Ok(entries) = std::fs::read_dir(dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let is_link = path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("lnk"));
                if !is_link {
                    continue;
                }
                // 이 앱의 바로가기를 저장하지 못하면 이전 아이콘 파일을 가리킬 수 있으므로 알려 둔다.
                match update_link(&path, &exe, wanted) {
                    Ok(Some((changed, icon))) => {
                        if changed {
                            notify_item(&path);
                            updated.changed += 1;
                        }
                        updated.in_use.push(normalize(&icon));
                    }
                    Ok(None) => {}
                    Err(_) => updated.failed = true,
                }
            }
        }
        if updated.changed > 0 {
            // SAFETY: 인자가 없는 알림이다.
            unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST | SHCNF_FLUSH, None, None) };
        }
        updated
    }

    pub fn has_link(dir: &Path, exe: &Path, arguments: &str) -> bool {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return false;
        };
        let _com = Com::init();
        let exe = normalize(&exe.to_string_lossy());
        entries.flatten().any(|entry| {
            let path = entry.path();
            path.extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("lnk"))
                && matches!(open_link(&path, &exe), Ok(Some((_, found))) if found.trim() == arguments)
        })
    }

    /// 바로가기를 읽어 실행 인자와 함께 돌려준다. 읽지 못하거나 이 앱의 실행 파일을 가리키지 않으면 `None`이다.
    fn open_link(path: &Path, exe: &str) -> windows::core::Result<Option<(IShellLinkW, String)>> {
        // SAFETY: 이 함수 안에서 만든 COM 객체만 쓰고, 버퍼는 각 호출이 끝날 때까지 유효하다.
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let file: IPersistFile = link.cast()?;
            let mut target = [0u16; MAX_TEXT];
            let mut find = WIN32_FIND_DATAW::default();
            if file
                .Load(&HSTRING::from(path.as_os_str()), STGM_READ)
                .is_err()
                || link.GetPath(&mut target, &mut find, 0).is_err()
                || normalize(&text(&target)) != exe
            {
                return Ok(None);
            }
            let mut arguments = [0u16; MAX_TEXT];
            link.GetArguments(&mut arguments)?;
            Ok(Some((link, text(&arguments))))
        }
    }

    /// 바로가기가 이 앱의 실행 파일을 `wanted`에 있는 인자로 가리키면 그 아이콘으로 바꾼다.
    /// 이 앱의 바로가기면 바꿨는지 여부와 지금 쓰는 아이콘 위치를 돌려주고, 아니면 `None`이다.
    fn update_link(
        path: &Path,
        exe: &str,
        wanted: &[(String, String)],
    ) -> windows::core::Result<Option<(bool, String)>> {
        // SAFETY: 이 함수 안에서 만든 COM 객체만 쓰고, 버퍼는 각 호출이 끝날 때까지 유효하다.
        unsafe {
            // 읽지 못하는 바로가기는 이 앱의 것인지 알 수 없으므로 건드리지 않는다. 실패로 세지 않아야 다른 앱의
            // 깨진 바로가기 때문에 이전 아이콘 파일의 정리가 멈추지 않는다.
            let Some((link, arguments)) = open_link(path, exe)? else {
                return Ok(None);
            };
            let mut current = [0u16; MAX_TEXT];
            let mut index = 0;
            link.GetIconLocation(&mut current, &mut index)?;
            let current = text(&current);
            let Some((_, icon)) = wanted
                .iter()
                .find(|(wanted, _)| wanted.as_str() == arguments.trim())
            else {
                return Ok(Some((false, current)));
            };
            if normalize(&current) == normalize(icon) && index == 0 {
                return Ok(Some((false, current)));
            }
            link.SetIconLocation(&HSTRING::from(icon.as_str()), 0)?;
            let file: IPersistFile = link.cast()?;
            file.Save(&HSTRING::from(path.as_os_str()), true)?;
            Ok(Some((true, icon.clone())))
        }
    }

    fn notify_item(path: &Path) {
        let wide = HSTRING::from(path.as_os_str());
        // SAFETY: 문자열은 호출이 끝날 때까지 유효하다. FLUSH로 알림을 처리할 때까지 기다린다.
        unsafe {
            SHChangeNotify(
                SHCNE_UPDATEITEM,
                SHCNF_PATHW | SHCNF_FLUSH,
                Some(wide.as_ptr() as *const _),
                None,
            );
        }
    }

    fn text(buffer: &[u16]) -> String {
        let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..end])
    }

    /// 경로를 비교할 수 있게 긴 경로 접두어를 떼고 소문자로 맞춘다.
    pub fn normalize(path: &str) -> String {
        path.trim_start_matches(r"\\?\").to_lowercase()
    }

    /// 시험에서 바로가기를 만들고 읽는다.
    #[cfg(test)]
    pub mod testing {
        use std::path::Path;

        use windows::Win32::Foundation::PROPERTYKEY;
        use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
        use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PropVariantClear};
        use windows::Win32::System::Com::{
            CLSCTX_INPROC_SERVER, CoCreateInstance, IPersistFile, STGM_READ,
        };
        use windows::Win32::System::Variant::VT_LPWSTR;
        use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
        use windows::Win32::UI::Shell::{IShellLinkW, SHStrDupW, ShellLink};
        use windows::core::{HSTRING, Interface};

        use super::{Com, MAX_TEXT, text};

        pub fn create(path: &Path, target: &Path, arguments: &str, app_id: &str) {
            let _com = Com::init();
            // SAFETY: 이 함수 안에서 만든 COM 객체만 쓴다.
            unsafe {
                let link: IShellLinkW =
                    CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
                link.SetPath(&HSTRING::from(target.as_os_str())).unwrap();
                link.SetArguments(&HSTRING::from(arguments)).unwrap();
                let store: IPropertyStore = link.cast().unwrap();
                let mut value = PROPVARIANT::default();
                let inner = &mut *value.Anonymous.Anonymous;
                inner.vt = VT_LPWSTR;
                inner.Anonymous.pwszVal = SHStrDupW(&HSTRING::from(app_id)).unwrap();
                store.SetValue(&PKEY_AppUserModel_ID, &value).unwrap();
                let _ = PropVariantClear(&mut value);
                store.Commit().unwrap();
                let file: IPersistFile = link.cast().unwrap();
                file.Save(&HSTRING::from(path.as_os_str()), true).unwrap();
            }
        }

        /// 아이콘 위치와 앱 사용자 모델 ID를 읽는다.
        pub fn read(path: &Path) -> (String, i32, Option<String>) {
            let _com = Com::init();
            // SAFETY: 이 함수 안에서 만든 COM 객체만 쓴다. 문자열 값일 때만 포인터를 읽는다.
            unsafe {
                let link: IShellLinkW =
                    CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
                let file: IPersistFile = link.cast().unwrap();
                file.Load(&HSTRING::from(path.as_os_str()), STGM_READ)
                    .unwrap();
                let mut icon = [0u16; MAX_TEXT];
                let mut index = 0;
                link.GetIconLocation(&mut icon, &mut index).unwrap();
                let store: IPropertyStore = link.cast().unwrap();
                let key: &PROPERTYKEY = &PKEY_AppUserModel_ID;
                let mut value = store.GetValue(key).unwrap();
                let inner = &*value.Anonymous.Anonymous;
                let app_id = (inner.vt == VT_LPWSTR && !inner.Anonymous.pwszVal.is_null())
                    .then(|| inner.Anonymous.pwszVal.to_string().unwrap());
                let _ = PropVariantClear(&mut value);
                (text(&icon), index, app_id)
            }
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use std::path::{Path, PathBuf};

    pub fn known_dirs() -> Vec<PathBuf> {
        Vec::new()
    }

    pub fn has_link(_dir: &Path, _exe: &Path, _arguments: &str) -> bool {
        false
    }

    pub fn update_links(
        _dirs: &[PathBuf],
        _exe: &Path,
        _wanted: &[(String, String)],
    ) -> super::Updated {
        super::Updated::default()
    }

    pub fn normalize(path: &str) -> String {
        path.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(size: u32, rgba: [u8; 4]) -> IconImage {
        IconImage {
            size,
            rgba: rgba.repeat((size * size) as usize),
        }
    }

    fn u32_at(bytes: &[u8], at: usize) -> u32 {
        u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
    }

    #[test]
    fn 여러_크기의_그림을_ico_파일로_만든다() {
        let ico = encode_ico(&[image(16, [1, 2, 3, 4]), image(256, [5, 6, 7, 8])]);
        assert_eq!(&ico[..6], &[0, 0, 1, 0, 2, 0]);
        // 크기 칸: 16과, 256을 뜻하는 0
        assert_eq!((ico[6], ico[7]), (16, 16));
        assert_eq!((ico[22], ico[23]), (0, 0));
        let (first_len, first_at) = (u32_at(&ico, 14) as usize, u32_at(&ico, 18) as usize);
        let (second_len, second_at) = (u32_at(&ico, 30) as usize, u32_at(&ico, 34) as usize);
        assert_eq!(first_at, 6 + 16 * 2);
        assert_eq!(second_at, first_at + first_len);
        assert_eq!(ico.len(), second_at + second_len);
        // 16×16: 머리 40 + 픽셀 1024 + 마스크(줄마다 4바이트) 64
        assert_eq!(first_len, 40 + 16 * 16 * 4 + 16 * 4);
        let bitmap = &ico[first_at..];
        assert_eq!(u32_at(bitmap, 4), 16);
        assert_eq!(u32_at(bitmap, 8), 32, "높이는 마스크를 합한 두 배다");
        // 픽셀은 BGRA 순서다
        assert_eq!(&bitmap[40..44], &[3, 2, 1, 4]);
    }

    #[test]
    fn 내용이_다르면_파일_이름이_다르다() {
        let a = icon_file_name(&encode_ico(&[image(16, [1, 2, 3, 255])]));
        let b = icon_file_name(&encode_ico(&[image(16, [3, 2, 1, 255])]));
        assert_ne!(a, b);
        assert!(a.starts_with("app-") && a.ends_with(".ico"));
        assert_eq!(a, icon_file_name(&encode_ico(&[image(16, [1, 2, 3, 255])])));
    }

    #[test]
    fn 크기가_맞지_않는_그림은_받지_않는다() {
        let dir = tempfile::tempdir().unwrap();
        let broken = IconImage {
            size: 16,
            rgba: vec![0; 10],
        };
        let target = |images| Target {
            arguments: String::new(),
            default_icon: String::new(),
            images: Some(images),
        };
        assert!(apply(dir.path(), Path::new("a.exe"), &[target(vec![broken])], &[]).is_err());
        assert!(apply(dir.path(), Path::new("a.exe"), &[target(Vec::new())], &[]).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn 이_앱을_가리키는_바로가기만_실행_인자에_맞는_아이콘으로_바꾸고_되돌린다() {
        use super::platform::testing;

        let data = tempfile::tempdir().unwrap();
        let links = tempfile::tempdir().unwrap();
        let exe = links.path().join("pangnote.exe");
        let other = links.path().join("다른 앱.exe");
        let main = links.path().join("pangnote.lnk");
        let seneca = links.path().join("pangnote 세네카 계산기.lnk");
        let unknown = links.path().join("pangnote 다른 인자.lnk");
        let foreign = links.path().join("다른 앱.lnk");
        testing::create(&main, &exe, "", "com.pangnote.desktop");
        testing::create(
            &seneca,
            &exe,
            "--widget=seneca",
            "com.pangnote.desktop.seneca",
        );
        testing::create(&unknown, &exe, "--other", "com.pangnote.desktop");
        testing::create(&foreign, &other, "", "다른.앱");
        // 지우면 안 되는 파일이다
        std::fs::create_dir_all(data.path().join("icons")).unwrap();
        std::fs::write(data.path().join("icons").join("다른 파일.ico"), b"").unwrap();
        // 읽지 못하는 다른 앱의 바로가기가 있어도 정리를 멈추지 않는다
        std::fs::write(links.path().join("깨진 바로가기.lnk"), b"not a link").unwrap();
        let dirs = [links.path().to_path_buf()];
        let seneca_default = links
            .path()
            .join("widget-seneca.ico")
            .to_string_lossy()
            .into_owned();
        let targets = |main_images: Option<Vec<IconImage>>, seneca_images| {
            [
                Target {
                    arguments: String::new(),
                    default_icon: String::new(),
                    images: main_images,
                },
                Target {
                    arguments: "--widget=seneca".into(),
                    default_icon: seneca_default.clone(),
                    images: seneca_images,
                },
            ]
        };

        let first = vec![
            image(16, [155, 126, 219, 255]),
            image(32, [155, 126, 219, 255]),
        ];
        let apply_with = |targets: &[Target]| apply(data.path(), &exe, targets, &dirs).unwrap();
        assert!(has_link(links.path(), &exe, "--widget=seneca"));
        assert!(!has_link(links.path(), &exe, "--widget=calendar"));
        assert!(!has_link(
            &links.path().join("없는 폴더"),
            &exe,
            "--widget=seneca"
        ));
        assert_eq!(apply_with(&targets(Some(first.clone()), None)), 2);
        let (icon, index, app_id) = testing::read(&main);
        assert!(Path::new(&icon).starts_with(data.path().join("icons")));
        assert!(Path::new(&icon).is_file());
        assert_eq!(index, 0);
        assert_eq!(
            app_id.as_deref(),
            Some("com.pangnote.desktop"),
            "앱 사용자 모델 ID가 남는다"
        );
        let (seneca_icon, _, seneca_id) = testing::read(&seneca);
        assert_eq!(seneca_icon, seneca_default, "위젯은 기본 아이콘을 쓴다");
        assert_eq!(seneca_id.as_deref(), Some("com.pangnote.desktop.seneca"));
        assert_eq!(testing::read(&unknown).0, "");
        assert_eq!(testing::read(&foreign).0, "");

        // 같은 그림이면 다시 쓰지 않는다
        assert_eq!(apply_with(&targets(Some(first.clone()), None)), 0);

        // 다른 그림이면 새 파일을 쓰고 이전 파일을 지운다. 바로가기마다 다른 파일을 쓴다.
        let second = vec![image(16, [208, 110, 140, 255])];
        let seneca_art = vec![image(16, [120, 180, 150, 255])];
        assert_eq!(apply_with(&targets(Some(second), Some(seneca_art))), 2);
        let (next_icon, _, _) = testing::read(&main);
        let (next_seneca, _, _) = testing::read(&seneca);
        assert_ne!(next_icon, icon);
        assert_ne!(next_icon, next_seneca);
        assert!(!Path::new(&icon).exists());
        assert!(Path::new(&next_icon).is_file() && Path::new(&next_seneca).is_file());

        // 한 바로가기만 다루는 호출은 다른 바로가기가 쓰는 파일을 지우지 않는다. 창마다 자기 바로가기만 바꾼다.
        let third = vec![image(16, [90, 140, 200, 255])];
        let seneca_only = [Target {
            arguments: "--widget=seneca".into(),
            default_icon: seneca_default.clone(),
            images: Some(third),
        }];
        assert_eq!(apply_with(&seneca_only), 1);
        assert_eq!(testing::read(&main).0, next_icon);
        assert!(Path::new(&next_icon).is_file(), "메인 앱의 아이콘이 남는다");
        assert!(
            !Path::new(&next_seneca).exists(),
            "바뀐 위젯의 이전 파일은 지운다"
        );
        let next_seneca = testing::read(&seneca).0;
        assert!(Path::new(&next_seneca).is_file());

        // 기본 테마로 돌아가면 기본 아이콘을 쓰고 만든 파일을 지운다
        assert_eq!(apply_with(&targets(None, None)), 2);
        assert_eq!(testing::read(&main).0, "");
        assert_eq!(testing::read(&seneca).0, seneca_default);
        assert!(!Path::new(&next_icon).exists() && !Path::new(&next_seneca).exists());
        assert!(data.path().join("icons").join("다른 파일.ico").is_file());
        assert_eq!(testing::read(&unknown).0, "");
    }
}
