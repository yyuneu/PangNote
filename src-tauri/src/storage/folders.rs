//! 폴더다. 메모는 폴더 하나에 속하거나 속하지 않는다. 폴더를 지워도 메모는 지우지 않는다.

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;

use super::error::StorageError;
use super::notes::{PRESET_COLORS, changed_one};
use super::order::{self, OrderedTable};

/// 폴더 이름의 최대 글자 수다.
pub const MAX_FOLDER_NAME_CHARS: usize = 40;
/// 한 번에 순서를 바꾸는 폴더의 최대 수다.
const MAX_REORDER: usize = 1000;

const FOLDER_ORDER: OrderedTable = OrderedTable {
    table: "folders",
    movable: "1",
    fallback_order: "position, created_at, id",
};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub color: String,
    pub position: i64,
    /// 지우지 않은 메모의 수다.
    pub note_count: i64,
}

/// 폴더 이름의 앞뒤 공백을 지우고 확인한다.
fn clean_name(name: &str) -> Result<String, StorageError> {
    let name = name.trim();
    let length = name.chars().count();
    if length == 0 || length > MAX_FOLDER_NAME_CHARS || name.chars().any(char::is_control) {
        return Err(StorageError::Other("폴더 이름이 올바르지 않아요.".into()));
    }
    Ok(name.to_owned())
}

fn check_color(color: &str) -> Result<(), StorageError> {
    if PRESET_COLORS.contains(&color) {
        Ok(())
    } else {
        Err(StorageError::Other("폴더 색이 올바르지 않아요.".into()))
    }
}

pub fn list(conn: &Connection) -> Result<Vec<Folder>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT f.id, f.name, f.color, f.position,
                (SELECT COUNT(*) FROM notes n WHERE n.folder_id = f.id AND n.deleted_at IS NULL)
         FROM folders f ORDER BY f.position, f.created_at",
    )?;
    let rows = statement.query_map([], row_to_folder)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 폴더를 만든다. 목록의 맨 뒤에 놓인다.
pub fn create(conn: &Connection, name: &str, color: &str) -> Result<Folder, StorageError> {
    let name = clean_name(name)?;
    check_color(color)?;
    let id = uuid::Uuid::now_v7().to_string();
    conn.execute(
        "INSERT INTO folders (id, name, color, position, created_at)
         VALUES (?1, ?2, ?3,
                 (SELECT COALESCE(MAX(position), -1) + 1 FROM folders),
                 strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        params![id, name, color],
    )?;
    get(conn, &id)
}

pub fn get(conn: &Connection, id: &str) -> Result<Folder, StorageError> {
    conn.query_row(
        "SELECT f.id, f.name, f.color, f.position,
                (SELECT COUNT(*) FROM notes n WHERE n.folder_id = f.id AND n.deleted_at IS NULL)
         FROM folders f WHERE f.id = ?1",
        [id],
        row_to_folder,
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

pub fn rename(conn: &Connection, id: &str, name: &str) -> Result<(), StorageError> {
    let name = clean_name(name)?;
    changed_one(conn.execute(
        "UPDATE folders SET name = ?2 WHERE id = ?1",
        params![id, name],
    )?)
}

pub fn set_color(conn: &Connection, id: &str, color: &str) -> Result<(), StorageError> {
    check_color(color)?;
    changed_one(conn.execute(
        "UPDATE folders SET color = ?2 WHERE id = ?1",
        params![id, color],
    )?)
}

/// 폴더들을 `ids`의 순서대로 놓는다.
pub fn reorder(conn: &mut Connection, ids: &[String]) -> Result<(), StorageError> {
    if ids.len() > MAX_REORDER {
        return Err(StorageError::Other(
            "한 번에 옮길 수 있는 폴더 수를 넘었어요.".into(),
        ));
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    order::reorder(&tx, &FOLDER_ORDER, ids)?;
    tx.commit()?;
    Ok(())
}

/// 폴더를 지운다. 폴더에 있던 메모는 폴더가 없는 메모가 된다. 메모는 지우지 않는다.
pub fn delete(conn: &Connection, id: &str) -> Result<(), StorageError> {
    changed_one(conn.execute("DELETE FROM folders WHERE id = ?1", [id])?)
}

fn row_to_folder(row: &rusqlite::Row<'_>) -> rusqlite::Result<Folder> {
    Ok(Folder {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        position: row.get(3)?,
        note_count: row.get(4)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 폴더_이름은_앞뒤_공백을_지우고_길이를_확인한다() {
        assert_eq!(clean_name("  업무  ").unwrap(), "업무");
        assert!(clean_name("   ").is_err());
        assert!(clean_name(&"가".repeat(41)).is_err());
        assert!(clean_name("줄\n바꿈").is_err());
        assert_eq!(clean_name(&"가".repeat(40)).unwrap().chars().count(), 40);
    }
}
