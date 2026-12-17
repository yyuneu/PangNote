//! 이 실행이 Microsoft Store판(MSIX 패키지)인지 알아낸다.
//!
//! 같은 실행 파일을 설치 파일판과 스토어판에 함께 쓴다. 스토어판은 `AppData`와 레지스트리에 쓴 내용이 앱 전용 공간으로
//! 돌려지고 앱을 지우면 함께 사라지므로, 데이터 폴더와 자동 시작 등록이 달라진다.

/// 패키지로 설치된 앱으로 실행 중인지다.
#[cfg(windows)]
pub fn is_packaged() -> bool {
    use std::sync::OnceLock;

    use windows::Win32::Foundation::APPMODEL_ERROR_NO_PACKAGE;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;

    static PACKAGED: OnceLock<bool> = OnceLock::new();
    *PACKAGED.get_or_init(|| {
        let mut length = 0;
        // SAFETY: 버퍼 없이 길이만 묻는다. 패키지가 아니면 APPMODEL_ERROR_NO_PACKAGE를 돌려준다.
        let result = unsafe { GetCurrentPackageFullName(&mut length, None) };
        result != APPMODEL_ERROR_NO_PACKAGE
    })
}

#[cfg(not(windows))]
pub fn is_packaged() -> bool {
    false
}
