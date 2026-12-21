//! 메모에 넣는 이미지를 저장하고 읽는 명령이다.

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::i18n;
use crate::image::{self, ImageError, MAX_INPUT_BYTES};
use crate::storage::{ImageMeta, ImageUsage, Storage, StorageError};

use super::windows::reveal_later;
use super::{BROWSER_KEYS, IMAGE_WINDOW, browser_args, window_error};

fn failed(error: ImageError) -> StorageError {
    StorageError::Other(error.to_string())
}

fn join_failed(_: tauri::Error) -> StorageError {
    failed(ImageError::Failed)
}

/// 원본 내용을 준비해 저장한다. 같은 내용을 이미 저장했으면 다시 준비하지 않는다.
///
/// 줄이는 일은 화면과 저장을 막지 않게 별도 스레드에서 한다.
async fn store(storage: &Storage, bytes: Vec<u8>) -> Result<ImageMeta, StorageError> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(failed(ImageError::TooBig));
    }
    let (id, bytes) = tauri::async_runtime::spawn_blocking(move || {
        let id = image::digest(&bytes);
        (id, bytes)
    })
    .await
    .map_err(join_failed)?;
    let id = id.ok_or_else(|| failed(ImageError::Failed))?;
    let prepared = if storage.image_meta(&id)?.is_some() {
        None
    } else {
        Some(
            tauri::async_runtime::spawn_blocking(move || image::prepare(bytes))
                .await
                .map_err(join_failed)?
                .map_err(failed)?,
        )
    };
    match prepared {
        Some(prepared) => storage.store_image(id, prepared).await,
        // 정리 대상으로 표시되어 있었으면 표시를 지운다.
        None => storage.keep_image(id).await,
    }
}

/// 붙여넣은 이미지를 저장한다. 요청의 본문이 이미지의 원본 내용이다.
#[tauri::command]
pub async fn store_image(
    request: Request<'_>,
    storage: State<'_, Storage>,
) -> Result<ImageMeta, StorageError> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(failed(ImageError::Unsupported));
    };
    // 한도를 넘는 내용은 복사하지 않는다.
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(failed(ImageError::TooBig));
    }
    store(&storage, bytes.clone()).await
}

/// 끌어오거나 고른 파일이 넣을 수 있는 이미지인지와 넣었을 때의 크기다.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageProbe {
    pub id: String,
    pub width: u32,
    pub height: u32,
}

/// 파일을 읽는다. 너무 크면 읽지 않는다. 폴더이거나 읽을 수 없으면 실패한다.
fn read_file(path: &str) -> Result<Vec<u8>, ImageError> {
    let meta = std::fs::metadata(path).map_err(|_| ImageError::Failed)?;
    if !meta.is_file() {
        return Err(ImageError::Unsupported);
    }
    if meta.len() > MAX_INPUT_BYTES as u64 {
        return Err(ImageError::TooBig);
    }
    std::fs::read(path).map_err(|_| ImageError::Failed)
}

/// 파일이 이미지이면 식별자와 넣었을 때의 크기를 준다. 화소를 읽지 않아 빠르다.
/// 이미지가 아니면 `None`이다. 너무 크면 이유를 알린다.
#[tauri::command]
pub async fn probe_image_file(path: String) -> Result<Option<ImageProbe>, StorageError> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = match read_file(&path) {
            Ok(bytes) => bytes,
            Err(ImageError::TooBig) => return Err(failed(ImageError::TooBig)),
            Err(_) => return Ok(None),
        };
        match image::measure(&bytes) {
            Ok((width, height)) => {
                Ok(image::digest(&bytes).map(|id| ImageProbe { id, width, height }))
            }
            Err(ImageError::Unsupported | ImageError::Failed) => Ok(None),
            Err(error) => Err(failed(error)),
        }
    })
    .await
    .map_err(join_failed)?
}

/// 파일의 이미지를 저장한다. 원본 파일은 건드리지 않는다.
#[tauri::command]
pub async fn import_image_file(
    path: String,
    storage: State<'_, Storage>,
) -> Result<ImageMeta, StorageError> {
    let bytes = tauri::async_runtime::spawn_blocking(move || read_file(&path))
        .await
        .map_err(join_failed)?
        .map_err(failed)?;
    store(&storage, bytes).await
}

/// 저장된 이미지의 정보다. 없으면 `None`이다.
#[tauri::command]
pub async fn image_meta(
    id: String,
    storage: State<'_, Storage>,
) -> Result<Option<ImageMeta>, StorageError> {
    storage.image_meta(&id)
}

/// 저장된 이미지의 내용이다. 복사하거나 파일로 저장할 때 쓴다.
#[tauri::command]
pub async fn read_image(app: AppHandle, id: String) -> Result<Response, StorageError> {
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        storage
            .read_image(&id)?
            .map(|image| Response::new(image.data))
            .ok_or(StorageError::NotFound)
    })
    .await
    .map_err(join_failed)?
}

/// 선택 창이 앞에 놓일 창의 핸들이다.
fn owner_of(window: &WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    {
        window.hwnd().ok().map(|handle| handle.0 as isize)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        None
    }
}

/// 메모에 넣을 이미지 파일을 Windows 기본 선택 창으로 고른다. 고르지 않으면 `None`이다.
#[tauri::command]
pub async fn pick_image_file(window: WebviewWindow) -> Result<Option<String>, StorageError> {
    let owner = owner_of(&window);
    tauri::async_runtime::spawn_blocking(move || crate::links::pick_image(owner))
        .await
        .map_err(join_failed)?
        .map_err(StorageError::Other)
}

/// 형식에 맞는 확장자다.
fn extension_of(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => "png",
    }
}

/// 저장된 이미지를 사용자가 고른 자리에 파일로 저장한다. 저장했으면 `true`, 고르지 않았으면 `false`다.
#[tauri::command]
pub async fn save_image_as(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<bool, StorageError> {
    let owner = owner_of(&window);
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let image = storage.read_image(&id)?.ok_or(StorageError::NotFound)?;
        let extension = extension_of(&image.mime);
        let Some(path) = crate::links::save_as(i18n::t("이미지"), extension, owner)
            .map_err(StorageError::Other)?
        else {
            return Ok(false);
        };
        std::fs::write(path, image.data)
            .map_err(|_| StorageError::Other("이미지를 저장하지 못했어요.".into()))?;
        Ok(true)
    })
    .await
    .map_err(join_failed)?
}

/// 이미지가 차지하는 용량이다.
#[tauri::command]
pub async fn image_usage(storage: State<'_, Storage>) -> Result<ImageUsage, StorageError> {
    storage.image_usage()
}

/// 이미지 창이 보여 줄 이미지의 식별자다. 창이 뜨는 사이에 다른 이미지를 열면 알림을 놓칠 수 있으므로,
/// 창의 화면이 준비된 뒤 이 값을 한 번 읽어 맞춘다.
#[derive(Default)]
pub struct ImageWindowTarget(std::sync::Mutex<String>);

/// 이미지 창이 지금 보여 줄 이미지의 식별자다.
#[tauri::command]
pub async fn image_window_target(
    target: State<'_, ImageWindowTarget>,
) -> Result<String, StorageError> {
    Ok(target.0.lock().map(|id| id.clone()).unwrap_or_default())
}

/// 이미지 창이 이미 열려 있을 때 보여 줄 이미지를 알리는 이벤트다. 페이로드는 이미지의 식별자다.
const IMAGE_VIEW: &str = "image-view";
const IMAGE_WINDOW_MIN_SIZE: (f64, f64) = (360.0, 280.0);
/// 이미지 창이 화면에서 차지하는 가장 큰 비율이다.
const IMAGE_WINDOW_SCREEN_SHARE: f64 = 0.8;
/// 이미지 둘레에 두는 여백이다. 화면의 값과 같다.
const IMAGE_WINDOW_MARGIN: f64 = 24.0;
/// 창 위쪽의 막대 높이다. 창을 끌고 닫는 단추가 있다. 화면의 값과 같다.
const IMAGE_WINDOW_BAR: f64 = 36.0;

/// 이미지 창의 크기를 정한다. 이미지가 제 크기로 들어가게 하되 화면의 일정 비율을 넘지 않고 최소 크기보다 작지 않다.
fn image_window_size(image: (u32, u32), screen: (f64, f64)) -> (f64, f64) {
    let (width, height) = (f64::from(image.0.max(1)), f64::from(image.1.max(1)));
    let room = (
        screen.0 * IMAGE_WINDOW_SCREEN_SHARE - IMAGE_WINDOW_MARGIN,
        screen.1 * IMAGE_WINDOW_SCREEN_SHARE - IMAGE_WINDOW_MARGIN - IMAGE_WINDOW_BAR,
    );
    let scale = (room.0 / width).min(room.1 / height).min(1.0);
    (
        (width * scale + IMAGE_WINDOW_MARGIN)
            .round()
            .max(IMAGE_WINDOW_MIN_SIZE.0),
        (height * scale + IMAGE_WINDOW_MARGIN + IMAGE_WINDOW_BAR)
            .round()
            .max(IMAGE_WINDOW_MIN_SIZE.1),
    )
}

/// 이미지를 따로 뜨는 창에서 크게 본다. 창이 이미 있으면 그 창의 그림을 바꾸고 앞으로 가져온다.
/// 창은 부른 창이 있는 모니터의 가운데에 이미지 크기에 맞춰 연다.
#[tauri::command]
pub async fn open_image_window(
    app: AppHandle,
    window: WebviewWindow,
    id: String,
) -> Result<(), StorageError> {
    let meta = app
        .state::<Storage>()
        .image_meta(&id)?
        .ok_or(StorageError::NotFound)?;
    show_image_window(&app, &window, &meta).map_err(window_error)
}

fn show_image_window(
    app: &AppHandle,
    opener: &WebviewWindow,
    meta: &ImageMeta,
) -> tauri::Result<()> {
    if let Ok(mut target) = app.state::<ImageWindowTarget>().0.lock() {
        target.clone_from(&meta.id);
    }
    if let Some(window) = app.get_webview_window(IMAGE_WINDOW) {
        let _ = window.emit_to(IMAGE_WINDOW, IMAGE_VIEW, &meta.id);
        let _ = window.show();
        let _ = window.unminimize();
        return window.set_focus();
    }
    let monitor = opener.current_monitor()?;
    let screen = monitor.as_ref().map_or((1280.0, 720.0), |monitor| {
        let size = monitor.size().to_logical::<f64>(monitor.scale_factor());
        (size.width, size.height)
    });
    let (width, height) = image_window_size((meta.width, meta.height), screen);
    // 식별자는 저장소에서 찾은 것이라 16진수 글자뿐이다.
    let url = i18n::page(&format!("widget=image&id={}", meta.id));
    let window = super::build_webview_window(app, IMAGE_WINDOW, || {
        WebviewWindowBuilder::new(app, IMAGE_WINDOW, url.clone())
            .title(i18n::t("pangnote 이미지"))
            .inner_size(width, height)
            .min_inner_size(IMAGE_WINDOW_MIN_SIZE.0, IMAGE_WINDOW_MIN_SIZE.1)
            // 메모 창처럼 창 틀 없이 만든다. 끌기와 닫기는 화면의 막대가 맡는다.
            .decorations(false)
            // 화면의 바탕색과 같다. 창이 보이는 순간 흰 화면이 비치지 않게 한다.
            .background_color(Color(0x15, 0x13, 0x1c, 0xff))
            .visible(false)
            .browser_accelerator_keys(BROWSER_KEYS)
            .additional_browser_args(&browser_args())
            .build()
    })?;
    if let Some(monitor) = monitor {
        // 배율이 다른 모니터로 옮기면 Windows가 크기를 바꾸므로 옮긴 뒤에 크기를 다시 정한다.
        window.set_position(*monitor.position())?;
        window.set_size(LogicalSize::new(width, height))?;
        let outer = window.outer_size()?;
        let (area, origin) = (monitor.size(), monitor.position());
        let middle = |start: i32, room: u32, size: u32| {
            start + (i64::from(room) - i64::from(size)).max(0) as i32 / 2
        };
        window.set_position(PhysicalPosition::new(
            middle(origin.x, area.width, outer.width),
            middle(origin.y, area.height, outer.height),
        ))?;
    }
    reveal_later(window);
    Ok(())
}

/// 화면이 이미지를 읽는 주소의 이름이다. `http://pnimg.localhost/{id}`로 읽는다.
pub const SCHEME: &str = "pnimg";

/// 이미지 주소의 요청에 답한다. 식별자가 내용의 해시이므로 같은 주소의 내용은 바뀌지 않는다.
pub fn serve(app: &AppHandle, path: &str) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{Response, StatusCode, header};

    let id = path.trim_start_matches('/');
    let found = app
        .try_state::<Storage>()
        .and_then(|storage| storage.read_image(id).ok().flatten());
    let response = match found {
        Some(image) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, image.mime)
            // 형식을 내용으로 짐작해 다른 것으로 다루지 않게 한다.
            .header("X-Content-Type-Options", "nosniff")
            .header(
                header::CACHE_CONTROL,
                "private, max-age=31536000, immutable",
            )
            .body(image.data),
        // 저장하는 중이거나 백업으로 되돌린 뒤에는 같은 주소가 나중에 생길 수 있으므로 없다는 답을 기억하지 않게 한다.
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::CACHE_CONTROL, "no-store")
            .body(Vec::new()),
    };
    response.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::image_window_size;

    #[test]
    fn image_window_fits_the_image_within_the_screen() {
        // 작은 이미지는 최소 크기다.
        assert_eq!(
            image_window_size((100, 80), (1920.0, 1080.0)),
            (360.0, 280.0)
        );
        // 화면에 들어가는 이미지는 제 크기에 여백을 더한다.
        assert_eq!(
            image_window_size((800, 600), (1920.0, 1080.0)),
            (824.0, 660.0)
        );
        // 큰 이미지는 화면의 80%에 맞춰 비율대로 줄인다.
        assert_eq!(
            image_window_size((2560, 1440), (1920.0, 1080.0)),
            (1453.0, 864.0)
        );
        // 세로로 긴 이미지는 높이에 맞추고 폭은 최소 크기다.
        assert_eq!(
            image_window_size((600, 3000), (1920.0, 1080.0)),
            (360.0, 864.0)
        );
        assert_eq!(image_window_size((0, 0), (1920.0, 1080.0)), (360.0, 280.0));
    }
}
