//! 메모에 넣을 이미지를 저장할 모양으로 준비한다.
//!
//! Windows에 들어 있는 이미지 기능(WIC)으로 읽는다. 큰 이미지는 줄 단위로 읽으며 줄이므로 원본 전체를 메모리에
//! 펼치지 않는다. 작은 이미지는 손대지 않고 그대로 쓴다. 파일의 내용만 보고 판단하며 파일 이름과 확장자는 믿지 않는다.

use std::fmt;

/// 받는 파일의 최대 크기다. 이보다 크면 읽지 않는다.
pub const MAX_INPUT_BYTES: usize = 30 * 1024 * 1024;
/// 받는 이미지의 최대 화소 수다. 이보다 크면 줄이는 데도 시간과 메모리가 많이 든다.
pub const MAX_PIXELS: u64 = 50_000_000;
/// 저장하는 이미지의 긴 변의 한도다. 이보다 크면 이 크기로 줄인다.
pub const MAX_SIDE: u32 = 2560;
/// 저장하는 이미지의 최대 크기다. 줄인 뒤에도 이보다 크면 넣지 않는다.
pub const MAX_STORED_BYTES: usize = 8 * 1024 * 1024;
/// 줄인 PNG가 이보다 크고 투명한 부분이 없으면 JPEG로 저장한다. 사진을 PNG로 저장한 경우다.
const PNG_TO_JPEG_BYTES: usize = 4 * 1024 * 1024;

/// 저장할 이미지다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Prepared {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
    /// 화면에 보이는 방향의 가로와 세로다. 사진의 회전 정보를 반영한다.
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageError {
    /// 파일이 너무 크다.
    TooBig,
    /// 화소 수가 너무 많다.
    TooManyPixels,
    /// 이미지가 아니거나 읽을 수 없는 형식이다.
    Unsupported,
    /// 읽거나 줄이는 중에 실패했다.
    Failed,
}

impl fmt::Display for ImageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            ImageError::TooBig => "이미지가 너무 커서 넣지 못했어요. 파일 링크로 넣어 주세요.",
            ImageError::TooManyPixels => {
                "이미지의 크기가 너무 커서 넣지 못했어요. 파일 링크로 넣어 주세요."
            }
            ImageError::Unsupported => "넣을 수 없는 이미지 형식이에요.",
            ImageError::Failed => "이미지를 넣지 못했어요. 다시 해 주세요.",
        })
    }
}

/// 긴 변이 `MAX_SIDE`를 넘지 않게 줄인 크기다. 비율을 지키고 한 변이 0이 되지 않는다.
pub fn fit(width: u32, height: u32) -> (u32, u32) {
    let long = width.max(height);
    if long <= MAX_SIDE {
        return (width, height);
    }
    let scale =
        |side: u32| ((u64::from(side) * u64::from(MAX_SIDE)) / u64::from(long)).max(1) as u32;
    (scale(width), scale(height))
}

/// 화소 수가 받는 한도를 넘는지다.
pub fn too_many_pixels(width: u32, height: u32) -> bool {
    u64::from(width) * u64::from(height) > MAX_PIXELS
}

/// 내용의 SHA-256을 16진수로 준다. 같은 이미지는 같은 값이 되어 한 번만 저장한다.
pub fn digest(bytes: &[u8]) -> Option<String> {
    sha256(bytes).map(|hash| hash.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(windows)]
fn sha256(body: &[u8]) -> Option<[u8; 32]> {
    use windows::Win32::Security::Cryptography::{BCRYPT_SHA256_ALG_HANDLE, BCryptHash};

    let mut hash = [0; 32];
    // SAFETY: 두 버퍼는 부르는 동안 살아 있고 길이를 함께 넘긴다. 알고리즘 핸들은 Windows가 정한 값이라 닫지 않는다.
    unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, None, body, &mut hash) }
        .is_ok()
        .then_some(hash)
}

#[cfg(not(windows))]
fn sha256(_body: &[u8]) -> Option<[u8; 32]> {
    None
}

/// 저장했을 때의 가로와 세로만 알아낸다. 화소를 읽지 않아 빠르다.
pub fn measure(bytes: &[u8]) -> Result<(u32, u32), ImageError> {
    if bytes.is_empty() {
        return Err(ImageError::Unsupported);
    }
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(ImageError::TooBig);
    }
    platform::measure(bytes)
}

/// 이미지를 저장할 모양으로 준비한다. 오래 걸릴 수 있으므로 화면 스레드에서 부르지 않는다.
pub fn prepare(bytes: Vec<u8>) -> Result<Prepared, ImageError> {
    if bytes.is_empty() {
        return Err(ImageError::Unsupported);
    }
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(ImageError::TooBig);
    }
    let prepared = platform::prepare(bytes)?;
    if prepared.bytes.len() > MAX_STORED_BYTES {
        return Err(ImageError::TooBig);
    }
    Ok(prepared)
}

#[cfg(windows)]
mod platform {
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_ContainerFormatGif, GUID_ContainerFormatJpeg,
        GUID_ContainerFormatPng, GUID_ContainerFormatWebp, GUID_WICPixelFormat8bppGray,
        GUID_WICPixelFormat16bppGray, GUID_WICPixelFormat24bppBGR, GUID_WICPixelFormat24bppRGB,
        GUID_WICPixelFormat32bppBGR, GUID_WICPixelFormat32bppBGRA, GUID_WICPixelFormat48bppBGR,
        GUID_WICPixelFormat48bppRGB, IWICBitmapDecoder, IWICBitmapFrameDecode, IWICBitmapSource,
        IWICImagingFactory, IWICStream, WICBitmapEncoderNoCache, WICBitmapInterpolationModeFant,
        WICBitmapTransformFlipHorizontal, WICBitmapTransformFlipVertical,
        WICBitmapTransformOptions, WICBitmapTransformRotate0, WICBitmapTransformRotate90,
        WICBitmapTransformRotate180, WICBitmapTransformRotate270, WICDecodeMetadataCacheOnDemand,
    };
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::StructuredStorage::{IPropertyBag2, PROPBAG2};
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize, IStream, STATFLAG_NONAME, STREAM_SEEK_SET,
    };
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Shell::SHCreateMemStream;
    use windows::core::{GUID, Interface, w};

    use super::{ImageError, MAX_STORED_BYTES, PNG_TO_JPEG_BYTES, Prepared, fit};

    /// 이 스레드에서 COM을 쓰는 동안 살아 있다.
    struct Com(bool);

    impl Com {
        fn new() -> Self {
            crate::com::keep_mta();
            // SAFETY: 이 스레드에서만 쓰고, 성공했을 때만 짝이 되는 해제를 부른다.
            Com(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: 같은 스레드에서 성공한 초기화의 짝이다.
                unsafe { CoUninitialize() };
            }
        }
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Kind {
        Png,
        Jpeg,
        Gif,
        Webp,
        /// 화면에 바로 보일 수 없어 PNG로 바꿔야 하는 형식이다. 클립보드의 BMP가 대표적이다.
        Other,
    }

    impl Kind {
        fn of(format: GUID) -> Self {
            match format {
                f if f == GUID_ContainerFormatPng => Kind::Png,
                f if f == GUID_ContainerFormatJpeg => Kind::Jpeg,
                f if f == GUID_ContainerFormatGif => Kind::Gif,
                f if f == GUID_ContainerFormatWebp => Kind::Webp,
                _ => Kind::Other,
            }
        }

        fn mime(self) -> &'static str {
            match self {
                Kind::Png | Kind::Other => "image/png",
                Kind::Jpeg => "image/jpeg",
                Kind::Gif => "image/gif",
                Kind::Webp => "image/webp",
            }
        }
    }

    /// 투명한 부분이 있을 수 없는 화소 형식인지다. 모르는 형식은 투명할 수 있다고 본다.
    fn opaque(format: GUID) -> bool {
        [
            GUID_WICPixelFormat24bppBGR,
            GUID_WICPixelFormat24bppRGB,
            GUID_WICPixelFormat32bppBGR,
            GUID_WICPixelFormat48bppBGR,
            GUID_WICPixelFormat48bppRGB,
            GUID_WICPixelFormat8bppGray,
            GUID_WICPixelFormat16bppGray,
        ]
        .contains(&format)
    }

    /// 사진에 적힌 방향(EXIF 1~8)이다. 없거나 읽지 못하면 1(그대로)이다.
    fn orientation(frame: &IWICBitmapFrameDecode) -> u16 {
        // SAFETY: 읽기만 하고, 받은 값은 이 함수 안에서만 쓴다.
        unsafe {
            let Ok(reader) = frame.GetMetadataQueryReader() else {
                return 1;
            };
            let mut value = PROPVARIANT::default();
            if reader
                .GetMetadataByName(w!("/app1/ifd/{ushort=274}"), &mut value)
                .is_err()
            {
                return 1;
            }
            u16::try_from(&value)
                .ok()
                .filter(|value| (1..=8).contains(value))
                .unwrap_or(1)
        }
    }

    /// 방향 값에 맞는 돌리기와 뒤집기다.
    fn transform(orientation: u16) -> WICBitmapTransformOptions {
        match orientation {
            2 => WICBitmapTransformFlipHorizontal,
            3 => WICBitmapTransformRotate180,
            4 => WICBitmapTransformFlipVertical,
            5 => WICBitmapTransformOptions(
                WICBitmapTransformRotate270.0 | WICBitmapTransformFlipHorizontal.0,
            ),
            6 => WICBitmapTransformRotate90,
            7 => WICBitmapTransformOptions(
                WICBitmapTransformRotate90.0 | WICBitmapTransformFlipHorizontal.0,
            ),
            8 => WICBitmapTransformRotate270,
            _ => WICBitmapTransformRotate0,
        }
    }

    /// 열어 둔 이미지다. 화소는 아직 읽지 않았다.
    struct Opened {
        factory: IWICImagingFactory,
        frame: IWICBitmapFrameDecode,
        kind: Kind,
        width: u32,
        height: u32,
        /// 사진에 적힌 방향이다.
        turn: u16,
        // 원본 내용을 가리키므로 `frame`보다 늦게 버린다.
        _decoder: IWICBitmapDecoder,
        _input: IWICStream,
    }

    impl Opened {
        /// 저장할 크기다. 방향을 반영하기 전이다.
        fn fitted(&self) -> (u32, u32) {
            // 움직이는 그림은 줄이지 않는다.
            if self.kind == Kind::Gif {
                return (self.width, self.height);
            }
            fit(self.width, self.height)
        }

        /// 화면에 보이는 방향의 크기로 바꾼다.
        fn shown(&self, (width, height): (u32, u32)) -> (u32, u32) {
            if self.turn >= 5 {
                (height, width)
            } else {
                (width, height)
            }
        }
    }

    /// 이미지를 열어 형식과 크기만 읽는다.
    ///
    /// # Safety
    /// 돌려준 값은 `bytes`를 가리킨다. `bytes`보다 먼저 버려야 한다.
    unsafe fn open(bytes: &[u8]) -> Result<Opened, ImageError> {
        let failed = |_| ImageError::Failed;
        let factory: IWICImagingFactory =
            unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }
                .map_err(failed)?;
        let input = unsafe { factory.CreateStream() }.map_err(failed)?;
        unsafe { input.InitializeFromMemory(bytes) }.map_err(failed)?;
        // 해독기를 만들지 못하면 이미지가 아니거나 이 PC가 모르는 형식이다.
        let decoder = unsafe {
            factory.CreateDecoderFromStream(
                &input,
                std::ptr::null(),
                WICDecodeMetadataCacheOnDemand,
            )
        }
        .map_err(|_| ImageError::Unsupported)?;
        let kind = Kind::of(unsafe { decoder.GetContainerFormat() }.map_err(failed)?);
        let frame = unsafe { decoder.GetFrame(0) }.map_err(|_| ImageError::Unsupported)?;
        let (mut width, mut height) = (0, 0);
        unsafe { frame.GetSize(&mut width, &mut height) }.map_err(failed)?;
        // 움직이는 그림은 첫 장면이 전체보다 작을 수 있다. 화면은 머리말에 적힌 전체 크기로 그린다.
        if kind == Kind::Gif && bytes.len() >= 10 {
            let side = |at: usize| u32::from(u16::from_le_bytes([bytes[at], bytes[at + 1]]));
            if side(6) > 0 && side(8) > 0 {
                (width, height) = (side(6), side(8));
            }
        }
        if width == 0 || height == 0 {
            return Err(ImageError::Unsupported);
        }
        if super::too_many_pixels(width, height) {
            return Err(ImageError::TooManyPixels);
        }
        let turn = if kind == Kind::Jpeg {
            orientation(&frame)
        } else {
            1
        };
        Ok(Opened {
            factory,
            frame,
            kind,
            width,
            height,
            turn,
            _decoder: decoder,
            _input: input,
        })
    }

    pub fn measure(bytes: &[u8]) -> Result<(u32, u32), ImageError> {
        let _com = Com::new();
        // SAFETY: 연 이미지는 이 함수 안에서 버린다. `bytes`는 그동안 살아 있다.
        let opened = unsafe { open(bytes) }?;
        Ok(opened.shown(opened.fitted()))
    }

    pub fn prepare(bytes: Vec<u8>) -> Result<Prepared, ImageError> {
        let _com = Com::new();
        // SAFETY: 연 이미지는 `bytes`를 돌려주거나 버리기 전에 버린다.
        let opened = unsafe { open(&bytes) }?;
        let kind = opened.kind;
        let (fit_width, fit_height) = opened.fitted();
        let scaled = (fit_width, fit_height) != (opened.width, opened.height);
        let (width, height) = opened.shown((fit_width, fit_height));

        // 움직이는 그림은 줄이면 움직임이 사라지므로 그대로 둔다. 너무 크면 저장 한도에서 걸린다.
        // 화면에 바로 보일 수 있고 줄일 필요가 없는 그림도 그대로 둔다. 사진의 방향은 화면이 반영한다.
        // 그대로 두면 저장 한도를 넘는 그림은 다시 만든다. 화소가 적어도 용량이 큰 PNG가 거부되지 않는다.
        let keep = !scaled && kind != Kind::Other && bytes.len() <= MAX_STORED_BYTES;
        if kind == Kind::Gif || keep {
            drop(opened);
            return Ok(Prepared {
                bytes,
                mime: kind.mime(),
                width,
                height,
            });
        }
        // SAFETY: `opened`와 그것으로 만든 것은 이 호출 안에서만 쓴다.
        let (bytes_out, mime) = unsafe { reduce(&opened, fit_width, fit_height, width, height) }?;
        drop(opened);
        Ok(Prepared {
            bytes: bytes_out,
            mime,
            width,
            height,
        })
    }

    /// 줄이고 방향을 맞춰 다시 만든다.
    unsafe fn reduce(
        opened: &Opened,
        fit_width: u32,
        fit_height: u32,
        width: u32,
        height: u32,
    ) -> Result<(Vec<u8>, &'static str), ImageError> {
        let failed = |_| ImageError::Failed;
        let Opened {
            factory,
            frame,
            kind,
            turn,
            ..
        } = opened;
        let (kind, turn) = (*kind, *turn);
        let scaled = (fit_width, fit_height) != (opened.width, opened.height);
        let format = unsafe { frame.GetPixelFormat() }.map_err(failed)?;
        let mut source: IWICBitmapSource = frame.cast().map_err(failed)?;
        if scaled {
            let scaler = unsafe { factory.CreateBitmapScaler() }.map_err(failed)?;
            unsafe {
                scaler.Initialize(
                    &source,
                    fit_width,
                    fit_height,
                    WICBitmapInterpolationModeFant,
                )
            }
            .map_err(failed)?;
            source = scaler.cast().map_err(failed)?;
        }
        // 돌리기는 그림 전체를 메모리에 두므로 줄인 뒤에 한다.
        if turn != 1 {
            let rotator = unsafe { factory.CreateBitmapFlipRotator() }.map_err(failed)?;
            unsafe { rotator.Initialize(&source, transform(turn)) }.map_err(failed)?;
            source = rotator.cast().map_err(failed)?;
        }
        if kind == Kind::Jpeg || (kind == Kind::Webp && opaque(format)) {
            return Ok((
                unsafe { encode(factory, &source, width, height, Some(0.85)) }?,
                "image/jpeg",
            ));
        }
        let png = unsafe { encode(factory, &source, width, height, None) }?;
        if png.len() > PNG_TO_JPEG_BYTES && opaque(format) {
            return Ok((
                unsafe { encode(factory, &source, width, height, Some(0.9)) }?,
                "image/jpeg",
            ));
        }
        Ok((png, "image/png"))
    }

    /// `quality`가 있으면 JPEG, 없으면 PNG로 만든다.
    unsafe fn encode(
        factory: &IWICImagingFactory,
        source: &IWICBitmapSource,
        width: u32,
        height: u32,
        quality: Option<f32>,
    ) -> Result<Vec<u8>, ImageError> {
        let failed = |_| ImageError::Failed;
        let output: IStream = unsafe { SHCreateMemStream(None) }.ok_or(ImageError::Failed)?;
        let container = if quality.is_some() {
            GUID_ContainerFormatJpeg
        } else {
            GUID_ContainerFormatPng
        };
        let encoder =
            unsafe { factory.CreateEncoder(&container, std::ptr::null()) }.map_err(failed)?;
        unsafe { encoder.Initialize(&output, WICBitmapEncoderNoCache) }.map_err(failed)?;
        let mut frame = None;
        let mut options: Option<IPropertyBag2> = None;
        unsafe { encoder.CreateNewFrame(&mut frame, &mut options) }.map_err(failed)?;
        let frame = frame.ok_or(ImageError::Failed)?;
        if let (Some(quality), Some(options)) = (quality, options.as_ref()) {
            let name = w!("ImageQuality");
            let bag = PROPBAG2 {
                pstrName: windows::core::PWSTR(name.as_ptr().cast_mut()),
                ..Default::default()
            };
            let value = VARIANT::from(quality);
            unsafe { options.Write(1, &bag, &value) }.map_err(failed)?;
        }
        unsafe { frame.Initialize(options.as_ref()) }.map_err(failed)?;
        unsafe { frame.SetSize(width, height) }.map_err(failed)?;
        // 형식은 부호기가 고른다. JPEG는 투명도가 없는 24비트, PNG는 투명도가 있는 32비트를 청한다.
        let mut pixel = if quality.is_some() {
            GUID_WICPixelFormat24bppBGR
        } else {
            GUID_WICPixelFormat32bppBGRA
        };
        unsafe { frame.SetPixelFormat(&mut pixel) }.map_err(failed)?;
        // 부호기가 정한 형식과 다르면 여기서 바꾼다. 원본은 줄 단위로 읽힌다.
        let converted: IWICBitmapSource = {
            let converter = unsafe { factory.CreateFormatConverter() }.map_err(failed)?;
            unsafe {
                converter.Initialize(
                    source,
                    &pixel,
                    windows::Win32::Graphics::Imaging::WICBitmapDitherTypeNone,
                    None,
                    0.0,
                    windows::Win32::Graphics::Imaging::WICBitmapPaletteTypeCustom,
                )
            }
            .map_err(failed)?;
            converter.cast().map_err(failed)?
        };
        unsafe { frame.WriteSource(&converted, std::ptr::null()) }.map_err(failed)?;
        unsafe { frame.Commit() }.map_err(failed)?;
        unsafe { encoder.Commit() }.map_err(failed)?;

        let mut stat = Default::default();
        unsafe { output.Stat(&mut stat, STATFLAG_NONAME) }.map_err(failed)?;
        let size = usize::try_from(stat.cbSize).map_err(|_| ImageError::Failed)?;
        unsafe { output.Seek(0, STREAM_SEEK_SET, None) }.map_err(failed)?;
        let mut bytes = vec![0u8; size];
        let mut done = 0usize;
        while done < size {
            let mut read = 0u32;
            let want = u32::try_from(size - done).unwrap_or(u32::MAX);
            unsafe { output.Read(bytes[done..].as_mut_ptr().cast(), want, Some(&mut read)) }
                .ok()
                .map_err(failed)?;
            if read == 0 {
                return Err(ImageError::Failed);
            }
            done += read as usize;
        }
        Ok(bytes)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{ImageError, Prepared};

    pub fn prepare(_bytes: Vec<u8>) -> Result<Prepared, ImageError> {
        Err(ImageError::Unsupported)
    }

    pub fn measure(_bytes: &[u8]) -> Result<(u32, u32), ImageError> {
        Err(ImageError::Unsupported)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 긴_변이_한도를_넘으면_비율을_지켜_줄인다() {
        assert_eq!(fit(800, 600), (800, 600));
        assert_eq!(fit(2560, 1440), (2560, 1440));
        assert_eq!(fit(5120, 2880), (2560, 1440));
        assert_eq!(fit(3000, 6000), (1280, 2560));
        assert_eq!(fit(100_000, 10), (2560, 1));
    }

    #[test]
    fn 이미지가_아닌_내용과_빈_내용은_받지_않는다() {
        assert_eq!(prepare(Vec::new()), Err(ImageError::Unsupported));
        assert_eq!(
            prepare(b"not an image at all".to_vec()),
            Err(ImageError::Unsupported)
        );
        assert_eq!(
            prepare(vec![0; MAX_INPUT_BYTES + 1]),
            Err(ImageError::TooBig)
        );
    }

    /// 색이 고르게 변하는 24비트 BMP를 만든다.
    #[cfg(windows)]
    fn bmp(width: u32, height: u32) -> Vec<u8> {
        let row = (width as usize * 3).div_ceil(4) * 4;
        let size = 54 + row * height as usize;
        let mut out = Vec::with_capacity(size);
        out.extend_from_slice(b"BM");
        out.extend_from_slice(&(size as u32).to_le_bytes());
        out.extend_from_slice(&[0; 4]);
        out.extend_from_slice(&54u32.to_le_bytes());
        out.extend_from_slice(&40u32.to_le_bytes());
        out.extend_from_slice(&width.to_le_bytes());
        out.extend_from_slice(&height.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&24u16.to_le_bytes());
        out.extend_from_slice(&[0; 24]);
        for y in 0..height as usize {
            let start = out.len();
            for x in 0..width as usize {
                out.extend_from_slice(&[(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8]);
            }
            out.resize(start + row, 0);
        }
        out
    }

    #[cfg(windows)]
    #[test]
    fn 화면이_못_읽는_형식은_같은_크기의_png로_바꾼다() {
        let prepared = prepare(bmp(120, 80)).unwrap();
        assert_eq!(
            (prepared.mime, prepared.width, prepared.height),
            ("image/png", 120, 80)
        );
        assert!(prepared.bytes.starts_with(b"\x89PNG"));
        // 만든 PNG는 화면이 읽는 형식이므로 다시 넣으면 그대로 둔다.
        let again = prepare(prepared.bytes.clone()).unwrap();
        assert_eq!(again, prepared);
    }

    #[cfg(windows)]
    #[test]
    fn 큰_이미지는_긴_변을_한도에_맞춰_줄인다() {
        let prepared = prepare(bmp(4000, 1000)).unwrap();
        assert_eq!((prepared.width, prepared.height), (2560, 640));
        assert!(prepared.bytes.len() < MAX_STORED_BYTES);
        let again = prepare(prepared.bytes.clone()).unwrap();
        assert_eq!((again.width, again.height), (2560, 640));
        assert_eq!(measure(&bmp(4000, 1000)), Ok((2560, 640)));
    }

    #[test]
    fn 화소_수가_한도를_넘으면_받지_않는다() {
        assert!(!too_many_pixels(8000, 6000));
        assert!(too_many_pixels(10_000, 6000));
        assert!(too_many_pixels(u32::MAX, u32::MAX));
    }

    #[test]
    fn 같은_내용은_같은_해시가_된다() {
        assert_eq!(
            digest(b"abc").as_deref(),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        );
    }
}
