use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;

use super::error::StorageError;

/// 새 메모의 본문이다. 편집기의 문서는 블록을 하나 이상 가져야 하므로 빈 문단 하나를 둔다.
const EMPTY_DOC: &str = r#"{"type":"doc","content":[{"type":"paragraph"}]}"#;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub doc: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub revision: i64,
    pub saved_at: String,
}

#[derive(Debug, Clone)]
pub struct SaveNote {
    pub id: String,
    pub base_revision: i64,
    pub title: String,
    pub doc: String,
}

pub fn create(conn: &mut Connection) -> Result<Note, StorageError> {
    let id = uuid::Uuid::now_v7().to_string();
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let note = tx.query_row(
        "INSERT INTO notes (id, title, doc, revision, created_at, updated_at)
         VALUES (?1, '', ?2, 0,
                 strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                 strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         RETURNING id, revision, title, doc, created_at, updated_at",
        params![id, EMPTY_DOC],
        row_to_note,
    )?;
    tx.commit()?;
    Ok(note)
}

/// 기준 리비전이 저장된 리비전과 같을 때만 메모를 갱신한다.
pub fn save(conn: &mut Connection, input: &SaveNote) -> Result<SaveResult, StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    let current: Option<i64> = tx
        .query_row(
            "SELECT revision FROM notes WHERE id = ?1 AND deleted_at IS NULL",
            [&input.id],
            |row| row.get(0),
        )
        .optional()?;

    let current = current.ok_or(StorageError::NotFound)?;
    if current != input.base_revision {
        return Err(StorageError::RevisionConflict { current });
    }

    let result = tx.query_row(
        "UPDATE notes
         SET title = ?2,
             doc = ?3,
             revision = revision + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1
         RETURNING revision, updated_at",
        params![input.id, input.title, input.doc],
        |row| {
            Ok(SaveResult {
                revision: row.get(0)?,
                saved_at: row.get(1)?,
            })
        },
    )?;

    tx.commit()?;
    Ok(result)
}

pub fn get(conn: &Connection, id: &str) -> Result<Note, StorageError> {
    conn.query_row(
        "SELECT id, revision, title, doc, created_at, updated_at
         FROM notes WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        row_to_note,
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

/// 최근 수정순으로 메모 요약을 조회한다. 본문은 포함하지 않는다.
pub fn list(conn: &Connection, limit: u32, offset: u32) -> Result<Vec<NoteSummary>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT id, revision, title, updated_at
         FROM notes WHERE deleted_at IS NULL
         ORDER BY updated_at DESC, id DESC
         LIMIT ?1 OFFSET ?2",
    )?;
    let rows = statement.query_map(params![limit, offset], |row| {
        Ok(NoteSummary {
            id: row.get(0)?,
            revision: row.get(1)?,
            title: row.get(2)?,
            updated_at: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn row_to_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        revision: row.get(1)?,
        title: row.get(2)?,
        doc: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
    })
}
