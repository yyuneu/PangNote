//! 독립 메모 창을 머리띠만 남기고 접거나 다시 펴는 명령이다.
//!
//! 접은 상태는 저장하지 않는다. 앱을 다시 실행하면 펼친 크기로 열린다. 창 크기는 화면 주사율에 맞춰 조금씩 바꾼다.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use tauri::{LogicalSize, PhysicalPosition, PhysicalSize, State, WebviewWindow};

use crate::storage::{StorageError, WindowGeometry};

use super::note_windows::{NOTE_WINDOW_MIN_SIZE, note_id_of};
use super::window_error;
use super::windows::{current_geometry, position_on_monitor};

/// 접은 창의 높이다. 화면의 머리띠 높이와 같다.
const ROLLED_HEIGHT: f64 = 36.0;
/// 접은 창이 가질 수 있는 가장 좁은 너비와 가장 넓은 너비다. 제목 길이에 맞춘 값은 화면이 정한다.
const ROLLED_WIDTH: (f64, f64) = (120.0, 480.0);
/// 접고 펴는 시간이다. 화면(`StickyWindow.svelte`)의 애니메이션과 같다.
const ROLL_DURATION: Duration = Duration::from_millis(280);

type Position = PhysicalPosition<i32>;

/// 접은 적이 있는 메모 창의 자리다.
///
/// 화면 끝에 붙여 둔 접은 창을 펴면 화면 안으로 옮겨야 한다. 펴고 접는 동안 창을 옮기지 않았으면 같은 두 자리를 오가도록
/// 접은 자리와 편 자리를 함께 기억한다.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Spot {
    rolled: bool,
    /// 펼친 안쪽 크기다. 접은 채 배율이 다른 화면으로 옮길 수 있으므로 논리 크기로 둔다.
    size: LogicalSize<f64>,
    open: Position,
    bar: Position,
}

impl Spot {
    /// `at`에 펼쳐져 있는 창을 접는다.
    fn roll(previous: Option<Self>, at: Position, size: LogicalSize<f64>) -> Self {
        let bar = previous
            .filter(|spot| spot.open == at)
            .map_or(at, |spot| spot.bar);
        Self {
            rolled: true,
            size,
            open: at,
            bar,
        }
    }

    /// `at`에 접혀 있는 창을 폈을 때의 자리다. `fit`은 그 자리에 폈을 때 화면 안으로 옮긴 자리다.
    fn open_from(&self, at: Position, fit: Position) -> Position {
        if at == self.bar { self.open } else { fit }
    }
}

/// 창 라벨마다 접은 자리를 기억한다. 창이 닫히면 지운다.
#[derive(Default)]
pub struct RolledNotes(Mutex<HashMap<String, Spot>>);

impl RolledNotes {
    fn get(&self, label: &str) -> Option<Spot> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(label)
            .copied()
    }

    fn set(&self, label: &str, spot: Spot) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(label.to_owned(), spot);
    }

    pub fn forget(&self, label: &str) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(label);
    }
}

/// 창의 위치와 크기 가운데 저장할 값이다. 접혀 있으면 지금 펴면 놓일 위치와 펼친 크기다.
pub(super) fn geometry_to_save(
    window: &WebviewWindow,
    notes: &RolledNotes,
) -> Result<Option<WindowGeometry>, StorageError> {
    let geometry = current_geometry(window)?;
    let Some(spot) = notes.get(window.label()).filter(|spot| spot.rolled) else {
        return Ok(geometry);
    };
    let Some(now) = geometry else {
        return Ok(None);
    };
    let (position, size) =
        opened(window, &spot, PhysicalPosition::new(now.x, now.y)).map_err(window_error)?;
    Ok(Some(WindowGeometry {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }))
}

/// `at`에 접혀 있는 창을 폈을 때의 위치와 크기다.
fn opened(
    window: &WebviewWindow,
    spot: &Spot,
    at: Position,
) -> tauri::Result<(Position, PhysicalSize<u32>)> {
    let size = spot.size.to_physical(window.scale_factor()?);
    let fit = position_on_monitor(window, size)?;
    Ok((spot.open_from(at, fit), size))
}

/// 호출한 독립 메모 창을 머리띠만 남기고 접는다. `width`는 제목 길이에 맞춘 너비다. 이미 접혀 있으면 아무것도 하지 않는다.
/// 다 접힌 뒤에 다시 폈을 때의 안쪽 크기를 돌려준다. `animate`가 거짓이면 바로 접는다.
#[tauri::command(async)]
pub fn roll_note_window(
    window: WebviewWindow,
    notes: State<'_, RolledNotes>,
    width: f64,
    animate: bool,
) -> Result<LogicalSize<f64>, StorageError> {
    note_id_of(&window)?;
    if !width.is_finite() {
        return Err(StorageError::Other("창의 크기가 올바르지 않아요.".into()));
    }
    let previous = notes.get(window.label());
    if let Some(spot) = previous.filter(|spot| spot.rolled) {
        return Ok(spot.size);
    }
    if window.is_maximized().map_err(window_error)? {
        window.unmaximize().map_err(window_error)?;
    }
    let now = visible_geometry(&window)?;
    let scale = window.scale_factor().map_err(window_error)?;
    let size = PhysicalSize::new(now.width, now.height);
    let at = PhysicalPosition::new(now.x, now.y);
    let spot = Spot::roll(previous, at, size.to_logical(scale));
    // 크기가 바뀌는 동안 위치를 저장해도 펼친 크기로 저장되도록 먼저 기억한다.
    notes.set(window.label(), spot);
    let bar = LogicalSize::new(width.clamp(ROLLED_WIDTH.0, ROLLED_WIDTH.1), ROLLED_HEIGHT);
    let rolled = || -> tauri::Result<()> {
        window.set_min_size(Some(LogicalSize::new(ROLLED_WIDTH.0, ROLLED_HEIGHT)))?;
        glide(
            &window,
            (at, size),
            (spot.bar, bar.to_physical(scale)),
            animate,
        )?;
        // 접은 동안에는 테두리를 끌어도 크기가 바뀌지 않고, 화면 위로 끌어도 최대화되지 않게 한다.
        window.set_min_size(Some(bar))?;
        window.set_max_size(Some(bar))?;
        window.set_maximizable(false)
    };
    if let Err(error) = rolled() {
        // 접다가 실패하면 펼친 상태로 되돌린다. 화면도 펼친 모습으로 돌아간다.
        notes.forget(window.label());
        let _ = open_up(&window, at, size);
        return Err(window_error(error));
    }
    Ok(spot.size)
}

/// 접고 펼 창의 위치와 크기다. 최소화된 창은 크기를 바꿀 수 없으므로 거부한다.
fn visible_geometry(window: &WebviewWindow) -> Result<WindowGeometry, StorageError> {
    current_geometry(window)?
        .ok_or_else(|| StorageError::Other("최소화된 창은 접거나 펼 수 없어요.".into()))
}

/// 접으면서 건 크기 제한을 풀고 창을 `at`에 `size`로 둔다.
fn open_up(window: &WebviewWindow, at: Position, size: PhysicalSize<u32>) -> tauri::Result<()> {
    window.set_max_size(None::<LogicalSize<f64>>)?;
    window.set_position(at)?;
    window.set_size(size)?;
    let (width, height) = NOTE_WINDOW_MIN_SIZE;
    window.set_min_size(Some(LogicalSize::new(width, height)))?;
    window.set_maximizable(true)
}

/// 접은 독립 메모 창을 원래 크기로 편다. 접혀 있지 않으면 아무것도 하지 않는다. 다 펴진 뒤에 돌아온다.
/// 펴면 화면 밖으로 나가는 자리에서는 나간 만큼 안으로 옮긴다.
#[tauri::command(async)]
pub fn unroll_note_window(
    window: WebviewWindow,
    notes: State<'_, RolledNotes>,
    animate: bool,
) -> Result<(), StorageError> {
    note_id_of(&window)?;
    let Some(spot) = notes.get(window.label()).filter(|spot| spot.rolled) else {
        return Ok(());
    };
    if window.is_minimized().map_err(window_error)? {
        window.unminimize().map_err(window_error)?;
    }
    let now = visible_geometry(&window)?;
    let at = PhysicalPosition::new(now.x, now.y);
    let unrolled = || -> tauri::Result<Position> {
        let (position, size) = opened(&window, &spot, at)?;
        window.set_max_size(None::<LogicalSize<f64>>)?;
        glide(
            &window,
            (at, PhysicalSize::new(now.width, now.height)),
            (position, size),
            animate,
        )?;
        open_up(&window, position, size)?;
        Ok(position)
    };
    let open = unrolled().map_err(window_error)?;
    notes.set(
        window.label(),
        Spot {
            rolled: false,
            open,
            bar: at,
            ..spot
        },
    );
    Ok(())
}

/// 창의 위치와 크기를 조금씩 바꿔 `to`에 맞춘다. 빠르게 시작해 천천히 멈춘다.
fn glide(
    window: &WebviewWindow,
    from: (Position, PhysicalSize<u32>),
    to: (Position, PhysicalSize<u32>),
    animate: bool,
) -> tauri::Result<()> {
    if animate {
        let start = Instant::now();
        loop {
            wait_frame();
            let progress = start.elapsed().as_secs_f64() / ROLL_DURATION.as_secs_f64();
            if progress >= 1.0 {
                break;
            }
            let eased = 1.0 - (1.0 - progress).powi(4);
            if from.0 != to.0 {
                window.set_position(PhysicalPosition::new(
                    between(from.0.x.into(), to.0.x.into(), eased) as i32,
                    between(from.0.y.into(), to.0.y.into(), eased) as i32,
                ))?;
            }
            window.set_size(PhysicalSize::new(
                between(from.1.width.into(), to.1.width.into(), eased) as u32,
                between(from.1.height.into(), to.1.height.into(), eased) as u32,
            ))?;
            // 창이 앞의 크기를 받아들인 뒤에 다음 크기를 보낸다. 밀린 요청이 쌓이지 않게 한다.
            window.inner_size()?;
        }
    }
    if from.0 != to.0 {
        window.set_position(to.0)?;
    }
    window.set_size(to.1)
}

fn between(from: f64, to: f64, progress: f64) -> f64 {
    (from + (to - from) * progress).round()
}

/// 화면이 다음 프레임을 그릴 때까지 기다린다.
fn wait_frame() {
    #[cfg(windows)]
    {
        // SAFETY: 인자가 없는 호출이며 이 스레드만 기다린다.
        if unsafe { windows::Win32::Graphics::Dwm::DwmFlush() }.is_ok() {
            return;
        }
    }
    std::thread::sleep(Duration::from_millis(8));
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: LogicalSize<f64> = LogicalSize {
        width: 420.0,
        height: 520.0,
    };

    fn at(x: i32, y: i32) -> Position {
        PhysicalPosition::new(x, y)
    }

    #[test]
    fn 처음_접으면_제자리에_접고_그대로_펴면_제자리에_펴진다() {
        let spot = Spot::roll(None, at(1700, 900), SIZE);
        assert_eq!(spot.bar, at(1700, 900));
        // 화면 밖에 걸쳐 두었던 창도 옮기지 않았으면 그대로 편다.
        assert_eq!(spot.open_from(at(1700, 900), at(1500, 500)), at(1700, 900));
    }

    #[test]
    fn 접은_창을_옮겼으면_화면_안에_편다() {
        let spot = Spot::roll(None, at(100, 100), SIZE);
        assert_eq!(spot.open_from(at(100, 1000), at(100, 520)), at(100, 520));
    }

    #[test]
    fn 편_창을_옮기지_않고_다시_접으면_접었던_자리로_돌아간다() {
        let opened = Spot {
            rolled: false,
            size: SIZE,
            open: at(100, 520),
            bar: at(100, 1000),
        };
        assert_eq!(
            Spot::roll(Some(opened), at(100, 520), SIZE).bar,
            at(100, 1000)
        );
        assert_eq!(
            Spot::roll(Some(opened), at(300, 520), SIZE).bar,
            at(300, 520)
        );
    }

    #[test]
    fn 닫은_창의_자리는_잊는다() {
        let notes = RolledNotes::default();
        notes.set("note-a", Spot::roll(None, at(0, 0), SIZE));
        assert!(notes.get("note-a").is_some());
        notes.forget("note-a");
        assert!(notes.get("note-a").is_none());
    }
}
