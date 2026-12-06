//! 메모가 아닌 위젯 창의 상태다. 위치와 크기, 항상 위 고정 여부, 열림 여부를 종류별로 보관한다.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::error::StorageError;
use super::windows::WindowGeometry;

/// 독립 캘린더 위젯이다. `widget_windows.kind` 열의 제약과 같아야 한다.
pub const CALENDAR: &str = "calendar";
/// 세네카 계산기 위젯이다. `widget_windows.kind` 열의 제약과 같아야 한다.
pub const SENECA: &str = "seneca";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetWindowState {
    pub kind: String,
    /// 창의 위치와 크기다. 단위는 물리 픽셀이며 저장된 적이 없으면 `None`이다.
    pub geometry: Option<WindowGeometry>,
    /// 다른 창 위에 항상 표시하는지 여부다.
    pub pinned: bool,
    /// 사용자가 닫지 않은 창인지 여부다. 앱을 다시 실행하면 열려 있던 창을 다시 연다.
    pub is_open: bool,
}

fn require_kind(kind: &str) -> Result<(), StorageError> {
    if kind == CALENDAR || kind == SENECA {
        Ok(())
    } else {
        Err(StorageError::Other("위젯의 종류가 올바르지 않아요.".into()))
    }
}

/// 위젯 창의 상태를 조회한다. 연 적이 없으면 기본값이다.
pub fn get(conn: &Connection, kind: &str) -> Result<WidgetWindowState, StorageError> {
    require_kind(kind)?;
    let state = conn
        .query_row(
            "SELECT x, y, width, height, pinned, is_open FROM widget_windows WHERE kind = ?1",
            [kind],
            |row| {
                let x: Option<i32> = row.get(0)?;
                let y: Option<i32> = row.get(1)?;
                let width: Option<u32> = row.get(2)?;
                let height: Option<u32> = row.get(3)?;
                let geometry = match (x, y, width, height) {
                    (Some(x), Some(y), Some(width), Some(height)) => Some(WindowGeometry {
                        x,
                        y,
                        width,
                        height,
                    }),
                    _ => None,
                };
                Ok(WidgetWindowState {
                    kind: kind.to_owned(),
                    geometry,
                    pinned: row.get(4)?,
                    is_open: row.get(5)?,
                })
            },
        )
        .optional()?;
    Ok(state.unwrap_or_else(|| WidgetWindowState {
        kind: kind.to_owned(),
        geometry: None,
        pinned: false,
        is_open: false,
    }))
}

pub fn set_open(conn: &Connection, kind: &str, is_open: bool) -> Result<(), StorageError> {
    require_kind(kind)?;
    conn.execute(
        "INSERT INTO widget_windows (kind, is_open) VALUES (?1, ?2)
         ON CONFLICT (kind) DO UPDATE SET is_open = excluded.is_open",
        params![kind, is_open],
    )?;
    Ok(())
}

pub fn set_pinned(conn: &Connection, kind: &str, pinned: bool) -> Result<(), StorageError> {
    require_kind(kind)?;
    conn.execute(
        "INSERT INTO widget_windows (kind, pinned) VALUES (?1, ?2)
         ON CONFLICT (kind) DO UPDATE SET pinned = excluded.pinned",
        params![kind, pinned],
    )?;
    Ok(())
}

pub fn set_geometry(
    conn: &Connection,
    kind: &str,
    geometry: WindowGeometry,
) -> Result<(), StorageError> {
    require_kind(kind)?;
    conn.execute(
        "INSERT INTO widget_windows (kind, x, y, width, height) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (kind) DO UPDATE SET
            x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height",
        params![
            kind,
            geometry.x,
            geometry.y,
            geometry.width,
            geometry.height
        ],
    )?;
    Ok(())
}
