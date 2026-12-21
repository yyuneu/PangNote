//! 메모의 버전 기록이다.
//!
//! 저장할 때 마지막 기록이 일정 시간보다 오래되었으면 덮어쓰기 전의 내용을 남긴다 (D-93). 되돌리기 직전의
//! 내용은 시간과 관계없이 남긴다. 메모마다 최근 기록만 보관한다.

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::Serialize;

use super::error::StorageError;
use super::index::index_doc;
use super::notes::{self, SaveResult};

/// 새 버전을 남기는 최소 간격이다. 입력할 때마다 남기지 않는다.
const VERSION_INTERVAL_SECONDS: i64 = 600;
/// 메모마다 보관하는 버전 수다.
pub const MAX_VERSIONS_PER_NOTE: i64 = 50;

/// 버전 목록의 항목이다. 본문은 포함하지 않는다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteVersion {
    pub id: i64,
    pub revision: i64,
    pub title: String,
    pub preview: String,
    pub created_at: String,
}

/// 버전 하나의 전체 내용이다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteVersionDetail {
    pub id: i64,
    pub note_id: String,
    pub revision: i64,
    pub title: String,
    pub doc: String,
    pub created_at: String,
}

/// 마지막 기록에서 일정 시간이 지났거나 기록이 없으면 새 버전을 남길 때다.
///
/// 시계가 앞서 있던 때에 남은 미래 시각의 기록이면 바로 남긴다. 그 시각까지 버전 기록이 멈추지 않게 한다.
pub(super) fn is_due(tx: &Transaction<'_>, note_id: &str) -> Result<bool, StorageError> {
    let elapsed: Option<f64> = tx
        .query_row(
            "SELECT (julianday('now') - julianday(created_at)) * 86400.0
             FROM note_versions WHERE note_id = ?1 ORDER BY id DESC LIMIT 1",
            [note_id],
            |row| row.get(0),
        )
        .optional()?;
    Ok(elapsed.is_none_or(|seconds| !(0.0..VERSION_INTERVAL_SECONDS as f64).contains(&seconds)))
}

/// 메모의 지금 내용을 버전으로 남긴다. 제목과 본문이 모두 비어 있으면(막 만든 메모) 남기지 않는다.
/// 이미지만 있는 메모는 본문 글자는 없지만 미리보기에 이미지 표시가 있으므로 남긴다.
pub(super) fn record_current(tx: &Transaction<'_>, note_id: &str) -> Result<(), StorageError> {
    let current: Option<(i64, String, String, String, bool)> = tx
        .query_row(
            "SELECT revision, title, doc, preview,
                    trim(title) = '' AND trim(plain_text) = '' AND trim(preview) = ''
             FROM notes WHERE id = ?1",
            [note_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()?;
    match current {
        Some((revision, title, doc, preview, false)) => {
            record(tx, note_id, revision, &title, &doc, &preview)
        }
        _ => Ok(()),
    }
}

/// 버전을 남기고 오래된 버전을 정리한다.
pub(super) fn record(
    tx: &Transaction<'_>,
    note_id: &str,
    revision: i64,
    title: &str,
    doc: &str,
    preview: &str,
) -> Result<(), StorageError> {
    tx.execute(
        "INSERT INTO note_versions (note_id, revision, title, doc, preview, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        params![note_id, revision, title, doc, preview],
    )?;
    tx.execute(
        "DELETE FROM note_versions
         WHERE note_id = ?1
           AND id NOT IN (SELECT id FROM note_versions WHERE note_id = ?1 ORDER BY id DESC LIMIT ?2)",
        params![note_id, MAX_VERSIONS_PER_NOTE],
    )?;
    Ok(())
}

/// 메모의 버전을 최근 것부터 조회한다.
pub fn list(conn: &Connection, note_id: &str) -> Result<Vec<NoteVersion>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT id, revision, title, preview, created_at
         FROM note_versions WHERE note_id = ?1 ORDER BY id DESC",
    )?;
    let rows = statement.query_map([note_id], |row| {
        Ok(NoteVersion {
            id: row.get(0)?,
            revision: row.get(1)?,
            title: row.get(2)?,
            preview: row.get(3)?,
            created_at: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, version_id: i64) -> Result<NoteVersionDetail, StorageError> {
    conn.query_row(
        "SELECT id, note_id, revision, title, doc, created_at FROM note_versions WHERE id = ?1",
        [version_id],
        |row| {
            Ok(NoteVersionDetail {
                id: row.get(0)?,
                note_id: row.get(1)?,
                revision: row.get(2)?,
                title: row.get(3)?,
                doc: row.get(4)?,
                created_at: row.get(5)?,
            })
        },
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

/// 메모를 버전의 내용으로 되돌린다.
///
/// 지금 내용을 먼저 버전으로 남기므로 되돌리기도 되돌릴 수 있다. 지운 메모는 되돌리지 않는다.
/// 리비전이 올라가므로 메모를 편집 중인 창은 다시 불러와야 한다.
pub fn restore(
    conn: &mut Connection,
    note_id: &str,
    version_id: i64,
) -> Result<SaveResult, StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let target: (String, String) = tx
        .query_row(
            "SELECT title, doc FROM note_versions WHERE id = ?1 AND note_id = ?2",
            params![version_id, note_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .ok_or(StorageError::NotFound)?;
    let current: (i64, String, String, String) = tx
        .query_row(
            "SELECT revision, title, doc, preview FROM notes WHERE id = ?1 AND deleted_at IS NULL",
            [note_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?
        .ok_or(StorageError::NotFound)?;

    record(&tx, note_id, current.0, &current.1, &current.2, &current.3)?;
    let index = index_doc(&target.1);
    let result = notes::write_content(&tx, note_id, &target.0, &target.1, &index)?;
    tx.commit()?;
    Ok(result)
}
