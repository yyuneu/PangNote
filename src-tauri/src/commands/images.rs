//! 메모에 넣는 이미지를 저장하고 읽는 명령이다.

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

use crate::image::{self, ImageError, MAX_INPUT_BYTES};
use crate::storage::{ImageMeta, ImageUsage, Storage, StorageError};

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
pub fn image_meta(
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

/// 이미지가 차지하는 용량이다.
#[tauri::command]
pub fn image_usage(storage: State<'_, Storage>) -> Result<ImageUsage, StorageError> {
    storage.image_usage()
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
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new()),
    };
    response.unwrap_or_default()
}
