//! 여러 스레드가 함께 쓰는 COM 영역(MTA)을 앱이 끝날 때까지 열어 둔다.

use std::sync::Once;

use windows::Win32::System::Com::CoIncrementMTAUsage;

/// MTA를 닫히지 않게 한다. 처음 한 번만 일한다.
///
/// 셸과 이미지 함수는 COM을 초기화하지 않은 스레드에서도 다른 스레드가 연 MTA를 빌려 쓴다. 이미지를 다 읽은
/// 스레드가 마지막으로 MTA를 닫으면 그 순간 빌려 쓰던 스레드가 이미 풀린 메모리를 읽고 앱이 죽는다.
pub fn keep_mta() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        // SAFETY: 인자가 없는 호출이다. 돌려받은 값으로 줄이지 않으므로 앱이 끝날 때까지 열려 있다.
        let _ = unsafe { CoIncrementMTAUsage() };
    });
}
