//! Windows의 WinHTTP로 HTTPS 내용을 받는다. 프록시 설정과 인증서 확인을 그대로 쓴다.

use std::ffi::c_void;

use windows::Win32::Networking::WinHttp::{
    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE, WINHTTP_QUERY_FLAG_NUMBER,
    WINHTTP_QUERY_STATUS_CODE, WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
    WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest,
    WinHttpSetTimeouts,
};
use windows::core::{Error, HSTRING, PCWSTR, Result, w};

const TIMEOUT_MS: i32 = 10_000;
const HTTPS_PORT: u16 = 443;

struct Handle(*mut c_void);

impl Handle {
    fn new(raw: *mut c_void) -> Result<Self> {
        if raw.is_null() {
            Err(Error::from_thread())
        } else {
            Ok(Self(raw))
        }
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: 이 값이 연 핸들이며 한 번만 닫는다.
        let _ = unsafe { WinHttpCloseHandle(self.0) };
    }
}

/// 내용을 받는다. `max`바이트를 넘으면 실패한다. 받을 때마다 지금까지 받은 크기로 `on_read`를 부른다.
/// 다른 주소로 넘겨지면 따라가지만 HTTPS가 아닌 주소로는 넘어가지 않는다(WinHTTP의 기본 동작).
pub fn get(host: &str, path: &str, max: usize, mut on_read: impl FnMut(usize)) -> Result<Vec<u8>> {
    let fail = || Error::new(windows::Win32::Foundation::E_FAIL, "응답을 읽지 못했다");
    // SAFETY: 핸들은 만든 순서의 반대로 닫힌다. 버퍼는 부르는 동안 살아 있고 길이를 함께 넘긴다.
    unsafe {
        let session = Handle::new(WinHttpOpen(
            w!("pangnote"),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        ))?;
        WinHttpSetTimeouts(session.0, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS)?;
        let connection = Handle::new(WinHttpConnect(
            session.0,
            &HSTRING::from(host),
            HTTPS_PORT,
            0,
        ))?;
        let request = Handle::new(WinHttpOpenRequest(
            connection.0,
            w!("GET"),
            &HSTRING::from(path),
            PCWSTR::null(),
            PCWSTR::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        WinHttpSendRequest(request.0, None, None, 0, 0, 0)?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut())?;

        let mut status = 0u32;
        let mut size = size_of::<u32>() as u32;
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some((&raw mut status).cast()),
            &mut size,
            std::ptr::null_mut(),
        )?;
        if status != 200 {
            return Err(fail());
        }
        let mut body = Vec::new();
        let mut buffer = [0u8; 32 * 1024];
        loop {
            let mut read = 0;
            WinHttpReadData(
                request.0,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut read,
            )?;
            if read == 0 {
                return Ok(body);
            }
            body.extend_from_slice(&buffer[..read as usize]);
            if body.len() > max {
                return Err(fail());
            }
            on_read(body.len());
        }
    }
}
