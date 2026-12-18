//! 메모에 넣은 이미지의 저장소다. 문서에는 이미지의 `id`만 있고 내용은 `images` 표에 있다.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;

use super::error::StorageError;
use crate::image::Prepared;

/// 어디에서도 쓰지 않는 이미지를 지우기 전에 두는 날수다. 지운 메모를 보관하는 기간과 같다.
/// 편집기에서 이미지를 지운 뒤 실행 취소로 되살릴 수 있어야 하므로 바로 지우지 않는다.
pub const KEEP_UNUSED_DAYS: u32 = 30;

/// 저장된 이미지의 정보다. 내용은 담지 않는다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageMeta {
    pub id: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    /// 저장된 내용의 바이트 수다.
    pub bytes: i64,
}

/// 저장된 이미지의 내용이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageData {
    pub mime: String,
    pub data: Vec<u8>,
}

/// 이미지가 차지하는 용량이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageUsage {
    pub count: i64,
    pub bytes: i64,
}

/// 이미지의 식별자 모양인지 확인한다. SHA-256을 소문자 16진수로 적은 64자다.
pub fn valid_id(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn check_id(id: &str) -> Result<(), StorageError> {
    if valid_id(id) {
        Ok(())
    } else {
        Err(StorageError::Other("이미지를 찾을 수 없어요.".into()))
    }
}

pub fn meta(conn: &Connection, id: &str) -> Result<Option<ImageMeta>, StorageError> {
    check_id(id)?;
    Ok(conn
        .query_row(
            "SELECT id, mime, width, height, length(data) FROM images WHERE id = ?1",
            [id],
            |row| {
                Ok(ImageMeta {
                    id: row.get(0)?,
                    mime: row.get(1)?,
                    width: row.get(2)?,
                    height: row.get(3)?,
                    bytes: row.get(4)?,
                })
            },
        )
        .optional()?)
}

pub fn read(conn: &Connection, id: &str) -> Result<Option<ImageData>, StorageError> {
    check_id(id)?;
    Ok(conn
        .query_row("SELECT mime, data FROM images WHERE id = ?1", [id], |row| {
            Ok(ImageData {
                mime: row.get(0)?,
                data: row.get(1)?,
            })
        })
        .optional()?)
}

/// 이미지를 저장한다. 같은 식별자가 이미 있으면 내용을 바꾸지 않고 다시 쓰이는 것으로만 표시한다.
pub fn insert(conn: &Connection, id: &str, image: &Prepared) -> Result<ImageMeta, StorageError> {
    check_id(id)?;
    conn.execute(
        "INSERT INTO images (id, mime, width, height, data, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (id) DO UPDATE SET unused_since = NULL",
        params![id, image.mime, image.width, image.height, image.bytes],
    )?;
    meta(conn, id)?.ok_or(StorageError::NotFound)
}

/// 이미 저장된 이미지를 다시 쓰는 것으로 표시한다. 정리 대상에서 뺀다.
pub fn keep(conn: &Connection, id: &str) -> Result<ImageMeta, StorageError> {
    check_id(id)?;
    conn.execute("UPDATE images SET unused_since = NULL WHERE id = ?1", [id])?;
    meta(conn, id)?.ok_or(StorageError::NotFound)
}

pub fn usage(conn: &Connection) -> Result<ImageUsage, StorageError> {
    Ok(conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(length(data)), 0) FROM images",
        [],
        |row| {
            Ok(ImageUsage {
                count: row.get(0)?,
                bytes: row.get(1)?,
            })
        },
    )?)
}

/// 문서가 쓰는 이미지의 식별자를 모은다.
fn collect(node: &Value, used: &mut HashSet<String>) {
    let Some(object) = node.as_object() else {
        return;
    };
    if object.get("type").and_then(Value::as_str) == Some("image")
        && let Some(id) = object
            .get("attrs")
            .and_then(|attrs| attrs.get("id"))
            .and_then(Value::as_str)
    {
        used.insert(id.to_owned());
    }
    if let Some(children) = object.get("content").and_then(Value::as_array) {
        for child in children {
            collect(child, used);
        }
    }
}

/// 메모와 버전 기록이 쓰는 이미지의 식별자다. 지운 메모도 보관 기간 동안은 쓰는 것으로 센다.
fn used_ids(conn: &Connection) -> Result<HashSet<String>, StorageError> {
    let mut used = HashSet::new();
    for table in ["notes", "note_versions"] {
        // 이미지가 없는 문서는 읽지 않는다.
        let mut statement = conn.prepare(&format!(
            "SELECT doc FROM {table} WHERE instr(doc, '\"image\"') > 0"
        ))?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let doc: String = row.get(0)?;
            // 읽지 못하는 문서가 하나라도 있으면 어떤 이미지를 쓰는지 알 수 없으므로 정리를 그만둔다.
            let doc: Value = serde_json::from_str(&doc).map_err(|_| {
                StorageError::Other("문서를 읽지 못해 이미지를 정리하지 않았어요.".into())
            })?;
            collect(&doc, &mut used);
        }
    }
    Ok(used)
}

/// 쓰지 않는 이미지를 정리하고 지운 수를 준다.
///
/// 쓰지 않는 것을 처음 확인하면 시각만 적고, 그 뒤 `KEEP_UNUSED_DAYS`일 동안 계속 쓰이지 않은 것만 지운다.
/// 다시 쓰이면 적어 둔 시각을 비운다.
pub fn sweep(conn: &mut Connection) -> Result<usize, StorageError> {
    let tx = conn.transaction()?;
    let used = used_ids(&tx)?;
    let stored: Vec<(String, bool)> = {
        let mut statement = tx.prepare("SELECT id, unused_since IS NOT NULL FROM images")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    for (id, marked) in &stored {
        match (used.contains(id), *marked) {
            (true, true) => {
                tx.execute("UPDATE images SET unused_since = NULL WHERE id = ?1", [id])?;
            }
            (false, false) => {
                tx.execute(
                    "UPDATE images SET unused_since = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [id],
                )?;
            }
            _ => {}
        }
    }
    let removed = tx.execute(
        "DELETE FROM images
         WHERE unused_since IS NOT NULL
           AND unused_since <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?1)",
        [format!("-{KEEP_UNUSED_DAYS} days")],
    )?;
    tx.commit()?;
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 식별자는_소문자_16진수_64자다() {
        assert!(valid_id(&"a1".repeat(32)));
        assert!(!valid_id(&"A1".repeat(32)));
        assert!(!valid_id(&"a1".repeat(31)));
        assert!(!valid_id("../../etc/passwd"));
    }

    #[test]
    fn 문서_안의_이미지_식별자를_깊이와_상관없이_모은다() {
        let doc: Value = serde_json::from_str(
            r#"{"type":"doc","content":[
                {"type":"paragraph","content":[{"type":"text","text":"image"},{"type":"image","attrs":{"id":"aa"}}]},
                {"type":"bulletList","content":[{"type":"listItem","content":[
                    {"type":"paragraph","content":[{"type":"image","attrs":{"id":"bb"}}]}]}]}]}"#,
        )
        .unwrap();
        let mut used = HashSet::new();
        collect(&doc, &mut used);
        assert_eq!(used, HashSet::from(["aa".to_owned(), "bb".to_owned()]));
    }
}
