use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use super::error::StorageError;
use super::index::index_doc;

/// 새 메모의 본문이다. 편집기의 문서는 블록을 하나 이상 가져야 하므로 빈 문단 하나를 둔다.
const EMPTY_DOC: &str = r#"{"type":"doc","content":[{"type":"paragraph"}]}"#;

/// 메모에 지정할 수 있는 색상이다. 디자인 시안의 메모 색상과 같다.
pub const NOTE_COLORS: &[&str] = &["lavender", "rose", "butter", "sage", "sky", "white"];

const NOTE_COLUMNS: &str =
    "id, revision, title, doc, created_at, updated_at, deleted_at, favorite, color";
const SUMMARY_COLUMNS: &str =
    "id, revision, title, preview, updated_at, deleted_at, favorite, color, open_tasks, next_due";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub doc: String,
    pub created_at: String,
    pub updated_at: String,
    /// 휴지통으로 옮긴 시각이다. 휴지통에 없으면 `None`이다.
    pub deleted_at: Option<String>,
    pub favorite: bool,
    pub color: String,
}

/// 목록에 표시하는 메모의 요약이다. 본문은 포함하지 않는다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub preview: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub favorite: bool,
    pub color: String,
    pub open_tasks: i64,
    pub next_due: Option<String>,
}

/// 메모 목록의 종류다.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NoteView {
    /// 휴지통에 없는 모든 메모
    All,
    /// 완료하지 않은 체크박스가 있는 메모
    Tasks,
    /// 완료하지 않은 문단에 마감일이 있는 메모. 마감일이 이른 순서다.
    Scheduled,
    Favorites,
    Trash,
}

/// 목록의 종류별 메모 수다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteCounts {
    pub all: i64,
    pub tasks: i64,
    pub scheduled: i64,
    pub favorites: i64,
    pub trash: i64,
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
        &format!(
            "INSERT INTO notes (id, title, doc, revision, created_at, updated_at)
             VALUES (?1, '', ?2, 0,
                     strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             RETURNING {NOTE_COLUMNS}"
        ),
        params![id, EMPTY_DOC],
        row_to_note,
    )?;
    tx.commit()?;
    Ok(note)
}

/// 기준 리비전이 저장된 리비전과 같을 때만 메모를 갱신한다.
/// 휴지통에 있는 메모는 저장하지 않는다.
pub fn save(conn: &mut Connection, input: &SaveNote) -> Result<SaveResult, StorageError> {
    // 문서에서 파생되는 값은 원본과 같은 트랜잭션에서 저장한다.
    let index = index_doc(&input.doc);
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
             preview = ?4,
             open_tasks = ?5,
             next_due = ?6,
             revision = revision + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1
         RETURNING revision, updated_at",
        params![
            input.id,
            input.title,
            input.doc,
            index.preview,
            index.open_tasks,
            index.next_due
        ],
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

/// 메모를 조회한다. 휴지통에 있는 메모도 조회한다.
pub fn get(conn: &Connection, id: &str) -> Result<Note, StorageError> {
    conn.query_row(
        &format!("SELECT {NOTE_COLUMNS} FROM notes WHERE id = ?1"),
        [id],
        row_to_note,
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

/// 메모 요약을 조회한다. 본문은 포함하지 않는다.
pub fn list(
    conn: &Connection,
    view: NoteView,
    limit: u32,
    offset: u32,
) -> Result<Vec<NoteSummary>, StorageError> {
    let (filter, order) = match view {
        NoteView::All => ("deleted_at IS NULL", "updated_at DESC, id DESC"),
        NoteView::Tasks => (
            "deleted_at IS NULL AND open_tasks > 0",
            "updated_at DESC, id DESC",
        ),
        NoteView::Scheduled => (
            "deleted_at IS NULL AND next_due IS NOT NULL",
            "next_due ASC, updated_at DESC, id DESC",
        ),
        NoteView::Favorites => (
            "deleted_at IS NULL AND favorite = 1",
            "updated_at DESC, id DESC",
        ),
        NoteView::Trash => ("deleted_at IS NOT NULL", "deleted_at DESC, id DESC"),
    };
    let mut statement = conn.prepare(&format!(
        "SELECT {SUMMARY_COLUMNS} FROM notes WHERE {filter} ORDER BY {order} LIMIT ?1 OFFSET ?2"
    ))?;
    let rows = statement.query_map(params![limit, offset], |row| {
        Ok(NoteSummary {
            id: row.get(0)?,
            revision: row.get(1)?,
            title: row.get(2)?,
            preview: row.get(3)?,
            updated_at: row.get(4)?,
            deleted_at: row.get(5)?,
            favorite: row.get(6)?,
            color: row.get(7)?,
            open_tasks: row.get(8)?,
            next_due: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn counts(conn: &Connection) -> Result<NoteCounts, StorageError> {
    Ok(conn.query_row(
        "SELECT
            COUNT(*) FILTER (WHERE deleted_at IS NULL),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND open_tasks > 0),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND next_due IS NOT NULL),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND favorite = 1),
            COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)
         FROM notes",
        [],
        |row| {
            Ok(NoteCounts {
                all: row.get(0)?,
                tasks: row.get(1)?,
                scheduled: row.get(2)?,
                favorites: row.get(3)?,
                trash: row.get(4)?,
            })
        },
    )?)
}

/// 즐겨찾기 여부를 바꾼다. 본문이 바뀌지 않으므로 리비전과 수정 시각은 그대로 둔다.
pub fn set_favorite(conn: &Connection, id: &str, favorite: bool) -> Result<(), StorageError> {
    changed_one(conn.execute(
        "UPDATE notes SET favorite = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, favorite],
    )?)
}

/// 메모의 색상을 바꾼다. 리비전과 수정 시각은 그대로 둔다.
pub fn set_color(conn: &Connection, id: &str, color: &str) -> Result<(), StorageError> {
    if !NOTE_COLORS.contains(&color) {
        return Err(StorageError::Other("메모 색상이 올바르지 않다".into()));
    }
    changed_one(conn.execute(
        "UPDATE notes SET color = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, color],
    )?)
}

/// 메모를 휴지통으로 옮긴다. 내용은 지우지 않는다.
pub fn trash(conn: &mut Connection, id: &str) -> Result<(), StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    changed_one(tx.execute(
        "UPDATE notes SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1 AND deleted_at IS NULL",
        [id],
    )?)?;
    // 휴지통의 메모는 다음 실행 때 독립 창으로 다시 열지 않는다.
    tx.execute(
        "UPDATE note_windows SET is_open = 0 WHERE note_id = ?1",
        [id],
    )?;
    tx.commit()?;
    Ok(())
}

/// 휴지통의 메모를 되돌린다.
pub fn restore(conn: &Connection, id: &str) -> Result<(), StorageError> {
    changed_one(conn.execute(
        "UPDATE notes SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
        [id],
    )?)
}

/// 휴지통의 메모를 완전히 지운다. 휴지통에 없는 메모는 지우지 않는다.
pub fn purge(conn: &Connection, id: &str) -> Result<(), StorageError> {
    changed_one(conn.execute(
        "DELETE FROM notes WHERE id = ?1 AND deleted_at IS NOT NULL",
        [id],
    )?)
}

/// 모든 메모의 파생 값을 문서로부터 다시 만든다. 파생 컬럼을 추가한 마이그레이션에서 사용한다.
pub fn reindex_all(tx: &Transaction<'_>) -> Result<(), StorageError> {
    let docs: Vec<(String, String)> = {
        let mut statement = tx.prepare("SELECT id, doc FROM notes")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    for (id, doc) in docs {
        let index = index_doc(&doc);
        tx.execute(
            "UPDATE notes SET preview = ?2, open_tasks = ?3, next_due = ?4 WHERE id = ?1",
            params![id, index.preview, index.open_tasks, index.next_due],
        )?;
    }
    Ok(())
}

/// 대상 행이 없으면 `NotFound`로 바꾼다.
fn changed_one(changed: usize) -> Result<(), StorageError> {
    if changed == 0 {
        Err(StorageError::NotFound)
    } else {
        Ok(())
    }
}

fn row_to_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        revision: row.get(1)?,
        title: row.get(2)?,
        doc: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        deleted_at: row.get(6)?,
        favorite: row.get(7)?,
        color: row.get(8)?,
    })
}
