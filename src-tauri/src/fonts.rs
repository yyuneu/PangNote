//! Windows에 설치된 글꼴의 목록을 읽는다.
//!
//! DirectWrite의 시스템 글꼴 모음에서 글꼴 패밀리의 이름만 읽는다. 글꼴 파일을 복사하거나 앱에 싣지 않고,
//! 인터넷에서 받지도 않는다. 목록을 읽을 때마다 그 사이에 설치하거나 지운 글꼴을 반영한다.

use serde::Serialize;

/// 글꼴 패밀리 하나다.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FontFamily {
    /// 저장하고 화면에 적용할 때 쓰는 이름이다. Windows의 표시 언어와 관계없이 같도록 영어 이름을 쓴다.
    pub family: String,
    /// 목록에 보여 주는 이름이다. 한국어 화면에서는 한국어 이름이 있으면 한국어 이름이고, 영어 화면에서는 영어 이름이다.
    pub name: String,
}

/// 설치된 글꼴 패밀리를 이름순으로 돌려준다. 글꼴이 많으면 시간이 걸리므로 별도 스레드에서 부른다.
#[cfg(windows)]
pub fn list() -> Result<Vec<FontFamily>, String> {
    let mut fonts = directwrite::families().map_err(|error| error.message())?;
    fonts.sort_by(|a, b| a.family.cmp(&b.family));
    fonts.dedup_by(|a, b| a.family == b.family);
    Ok(fonts)
}

#[cfg(not(windows))]
pub fn list() -> Result<Vec<FontFamily>, String> {
    Ok(Vec::new())
}

#[cfg(windows)]
mod directwrite {
    use windows::Win32::Graphics::DirectWrite::{
        DWRITE_FACTORY_TYPE_SHARED, DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection,
        IDWriteLocalizedStrings,
    };
    use windows::core::{BOOL, PCWSTR, w};

    use super::FontFamily;

    pub fn families() -> windows::core::Result<Vec<FontFamily>> {
        // SAFETY: DirectWrite의 공유 팩터리는 스레드에 묶이지 않으며 COM 초기화를 요구하지 않는다.
        // 받은 인터페이스는 이 함수 안에서만 쓰고, 범위를 벗어나면 참조가 해제된다.
        let collection = unsafe {
            let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
            let mut collection: Option<IDWriteFontCollection> = None;
            // 두 번째 인자가 true이면 앱을 켠 뒤에 설치하거나 지운 글꼴을 반영한다.
            factory.GetSystemFontCollection(&mut collection, true)?;
            collection
        };
        let Some(collection) = collection else {
            return Ok(Vec::new());
        };

        // SAFETY: 유효한 글꼴 모음의 개수를 읽는다.
        let count = unsafe { collection.GetFontFamilyCount() };
        let mut fonts = Vec::with_capacity(count as usize);
        for index in 0..count {
            // 이름을 읽지 못한 글꼴 하나 때문에 목록 전체를 버리지 않는다.
            // SAFETY: index는 방금 읽은 개수보다 작다.
            let names = unsafe {
                collection
                    .GetFontFamily(index)
                    .and_then(|family| family.GetFamilyNames())
            };
            let Ok(names) = names else { continue };
            let Some(family) = localized(&names, w!("en-us")).or_else(|| string_at(&names, 0))
            else {
                continue;
            };
            let name = if crate::i18n::code() == "en" {
                family.clone()
            } else {
                localized(&names, w!("ko-kr")).unwrap_or_else(|| family.clone())
            };
            fonts.push(FontFamily { family, name });
        }
        Ok(fonts)
    }

    /// 지정한 언어의 이름이다. 그 언어의 이름이 없으면 `None`이다.
    fn localized(names: &IDWriteLocalizedStrings, locale: PCWSTR) -> Option<String> {
        let mut index = 0u32;
        let mut exists = BOOL(0);
        // SAFETY: locale은 NUL로 끝나는 정적 문자열이고, 두 출력 인자는 이 호출 동안 유효하다.
        unsafe { names.FindLocaleName(locale, &mut index, &mut exists) }.ok()?;
        if !exists.as_bool() {
            return None;
        }
        string_at(names, index)
    }

    fn string_at(names: &IDWriteLocalizedStrings, index: u32) -> Option<String> {
        // SAFETY: index가 범위 안인지 먼저 확인하고, 버퍼는 끝의 NUL까지 담을 크기로 만든다.
        unsafe {
            if index >= names.GetCount() {
                return None;
            }
            let length = names.GetStringLength(index).ok()? as usize;
            let mut buffer = vec![0u16; length + 1];
            names.GetString(index, &mut buffer).ok()?;
            let text = String::from_utf16_lossy(&buffer[..length]);
            let text = text.trim();
            (!text.is_empty()).then(|| text.to_owned())
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn 설치된_글꼴을_이름순으로_중복_없이_읽는다() {
        let fonts = list().expect("글꼴 목록을 읽지 못했다");
        // Windows에 늘 들어 있는 글꼴이다.
        assert!(fonts.iter().any(|font| font.family == "Segoe UI"));
        assert!(
            fonts
                .iter()
                .all(|font| !font.family.is_empty() && !font.name.is_empty())
        );
        assert!(fonts.windows(2).all(|pair| pair[0].family < pair[1].family));
    }
}
