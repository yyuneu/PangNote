//! 독립 메모 창의 상태다. 위치와 크기, 항상 위 고정 여부, 열림 여부를 메모별로 보관한다.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::error::StorageError;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteWindowState {
    pub note_id: String,
    /// 창의 위치와 크기다. 단위는 물리 픽셀이며 저장된 적이 없으면 `None`이다.
    pub geometry: Option<WindowGeometry>,
    /// 다른 창 위에 항상 표시하는지 여부다.
    pub pinned: bool,
    /// 사용자가 닫지 않은 창인지 여부다. 앱을 다시 실행하면 열려 있던 창을 다시 연다.
    pub is_open: bool,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

const COLUMNS: &str = "note_id, x, y, width, height, pinned, is_open";

pub fn get(conn: &Connection, note_id: &str) -> Result<Option<NoteWindowState>, StorageError> {
    Ok(conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM note_windows WHERE note_id = ?1"),
            [note_id],
            row_to_state,
        )
        .optional()?)
}

/// 열려 있던 창의 상태를 조회한다. 휴지통에 있는 메모의 창은 제외한다.
pub fn list_open(conn: &Connection) -> Result<Vec<NoteWindowState>, StorageError> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM note_windows
         WHERE is_open = 1
           AND note_id IN (SELECT id FROM notes WHERE deleted_at IS NULL)
         ORDER BY note_id"
    ))?;
    let rows = statement.query_map([], row_to_state)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn set_open(conn: &Connection, note_id: &str, is_open: bool) -> Result<(), StorageError> {
    conn.execute(
        "INSERT INTO note_windows (note_id, is_open) VALUES (?1, ?2)
         ON CONFLICT (note_id) DO UPDATE SET is_open = excluded.is_open",
        params![note_id, is_open],
    )?;
    Ok(())
}

pub fn set_pinned(conn: &Connection, note_id: &str, pinned: bool) -> Result<(), StorageError> {
    conn.execute(
        "INSERT INTO note_windows (note_id, pinned) VALUES (?1, ?2)
         ON CONFLICT (note_id) DO UPDATE SET pinned = excluded.pinned",
        params![note_id, pinned],
    )?;
    Ok(())
}

pub fn set_geometry(
    conn: &Connection,
    note_id: &str,
    geometry: WindowGeometry,
) -> Result<(), StorageError> {
    conn.execute(
        "INSERT INTO note_windows (note_id, x, y, width, height) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (note_id) DO UPDATE SET
            x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height",
        params![
            note_id,
            geometry.x,
            geometry.y,
            geometry.width,
            geometry.height
        ],
    )?;
    Ok(())
}

fn row_to_state(row: &rusqlite::Row<'_>) -> rusqlite::Result<NoteWindowState> {
    let x: Option<i32> = row.get(1)?;
    let y: Option<i32> = row.get(2)?;
    let width: Option<u32> = row.get(3)?;
    let height: Option<u32> = row.get(4)?;
    let geometry = match (x, y, width, height) {
        (Some(x), Some(y), Some(width), Some(height)) => Some(WindowGeometry {
            x,
            y,
            width,
            height,
        }),
        _ => None,
    };
    Ok(NoteWindowState {
        note_id: row.get(0)?,
        geometry,
        pinned: row.get(5)?,
        is_open: row.get(6)?,
    })
}
