//! 마감일이 있는 문단의 색인과, 캘린더에서 그 문단을 바꾸는 부분 변경이다.
//!
//! 할 일의 원본은 메모의 문단이다. 캘린더에 따로 저장하지 않고 메모 ID와 문단 ID로 가리킨다.
//! `note_tasks`는 기간으로 빨리 찾기 위한 색인이며 메모를 저장하는 트랜잭션에서 문서로부터 다시 만든다.
//!
//! 캘린더에서 완료나 마감일을 바꾸면 메모의 문서에서 그 문단만 고친다. 이 부분 변경은 리비전을 올리지 않는다.
//! 리비전은 문서 전체를 저장하는 편집기가 다른 저장을 덮어쓰지 않게 하는 값이다. 그 메모가 편집기에 열려 있으면
//! 편집기가 같은 변경을 자기 문서에 적용해 다시 저장하므로, 리비전을 올리지 않아도 결과가 같고 편집기의 저장이 막히지 않는다.

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::dates;
use super::error::StorageError;
use super::index::{TaskEntry, index_doc};
use super::notes;

/// 캘린더에서 만드는 할 일 제목의 최대 글자 수다.
const MAX_TITLE_CHARS: usize = 200;
/// 메모에 더하는 글의 최대 줄 수와 한 줄의 최대 글자 수다.
const MAX_TEXT_LINES: usize = 40;
const MAX_LINE_CHARS: usize = 200;

/// 기간 안의 마감일 문단이다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskRow {
    pub note_id: String,
    pub block_id: String,
    pub title: String,
    pub due: String,
    pub checked: Option<bool>,
    pub note_title: String,
    /// 메모가 보이는 색이다.
    pub color: String,
}

/// 문단 하나에 대한 변경이다. 명령의 입력이자, 열려 있는 편집기에 알리는 내용이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum TaskChange {
    /// 완료 여부를 바꾼다.
    Done { done: bool },
    /// 마감일을 바꾼다. `None`이면 마감일을 지운다. 문단은 메모에 남는다.
    Due { due: Option<String> },
    /// 메모의 끝에 할 일 문단을 더한다.
    Append { title: String, due: String },
    /// 메모의 끝에 일반 문단 하나를 더한다. 줄은 문단 안의 줄바꿈으로 나뉜다.
    /// 세네카 계산 내역처럼 여러 줄의 글을 메모에 넣을 때 쓴다.
    Text { lines: Vec<String> },
}

/// 적용한 변경이다. 열려 있는 편집기가 같은 변경을 자기 문서에 적용한다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskPatch {
    pub note_id: String,
    pub block_id: String,
    pub change: TaskChange,
}

/// 메모의 색인을 문서에서 뽑은 목록과 같게 만든다. 바뀐 것이 있으면 `true`다.
/// 메모를 저장할 때마다 불리므로 같으면 아무것도 쓰지 않는다.
pub fn sync(
    tx: &Transaction<'_>,
    note_id: &str,
    entries: &[TaskEntry],
) -> Result<bool, StorageError> {
    let current: Vec<TaskEntry> = {
        let mut statement = tx.prepare_cached(
            "SELECT block_id, title, due, checked FROM note_tasks
             WHERE note_id = ?1 ORDER BY position",
        )?;
        let rows = statement.query_map([note_id], |row| {
            Ok(TaskEntry {
                block_id: row.get(0)?,
                title: row.get(1)?,
                due: row.get(2)?,
                checked: row.get(3)?,
            })
        })?;
        rows.collect::<Result<_, _>>()?
    };
    if current == entries {
        return Ok(false);
    }
    tx.execute("DELETE FROM note_tasks WHERE note_id = ?1", [note_id])?;
    let mut insert = tx.prepare_cached(
        "INSERT INTO note_tasks (note_id, block_id, position, title, due, checked)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    for (position, entry) in entries.iter().enumerate() {
        insert.execute(params![
            note_id,
            entry.block_id,
            position as i64,
            entry.title,
            entry.due,
            entry.checked
        ])?;
    }
    Ok(true)
}

/// 모든 메모의 색인을 문서로부터 만든다. 마이그레이션 버전 8에서 사용한다.
pub fn reindex_all(tx: &Transaction<'_>) -> Result<(), StorageError> {
    let docs: Vec<(String, String)> = {
        let mut statement = tx.prepare("SELECT id, doc FROM notes")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    for (id, doc) in docs {
        sync(tx, &id, &index_doc(&doc).tasks)?;
    }
    Ok(())
}

/// 마감일이 기간 안에 있는 문단을 조회한다. 지운 메모의 문단은 제외한다. 두 끝 날짜를 포함한다.
pub fn list_range(conn: &Connection, from: &str, to: &str) -> Result<Vec<TaskRow>, StorageError> {
    let mut statement = conn.prepare_cached(
        "SELECT t.note_id, t.block_id, t.title, t.due, t.checked, n.title,
                COALESCE(n.custom_color, n.extra_color, n.color)
         FROM note_tasks t
         JOIN notes n ON n.id = t.note_id
         WHERE t.due BETWEEN ?1 AND ?2 AND n.deleted_at IS NULL
         ORDER BY t.due, t.note_id, t.position",
    )?;
    let rows = statement.query_map([from, to], |row| {
        Ok(TaskRow {
            note_id: row.get(0)?,
            block_id: row.get(1)?,
            title: row.get(2)?,
            due: row.get(3)?,
            checked: row.get(4)?,
            note_title: row.get(5)?,
            color: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 메모의 문단 하나를 바꾸거나 메모의 끝에 할 일이나 글을 더한다. 한 트랜잭션에서 문서와 색인을 함께 고친다.
///
/// `note_id`가 `None`이면 새 메모를 만들어 거기에 더한다. 할 일이나 글을 더할 때만 쓸 수 있다.
/// 지운 메모와 없는 문단은 `NotFound`다.
pub fn apply(
    conn: &mut Connection,
    note_id: Option<&str>,
    block_id: Option<&str>,
    change: TaskChange,
) -> Result<TaskPatch, StorageError> {
    let change = normalize(change)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    let note_id = match (note_id, &change) {
        (Some(id), _) => id.to_owned(),
        (None, TaskChange::Append { .. } | TaskChange::Text { .. }) => {
            notes::insert_empty(&tx, None)?.id
        }
        (None, _) => return Err(StorageError::NotFound),
    };
    let doc: String = tx
        .query_row(
            "SELECT doc FROM notes WHERE id = ?1 AND deleted_at IS NULL",
            [&note_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(StorageError::NotFound)?;
    let mut root: Value = serde_json::from_str(&doc)
        .map_err(|_| StorageError::Other("메모의 내용을 읽을 수 없어요.".into()))?;

    let block_id = match &change {
        TaskChange::Append { title, due } => {
            let id = uuid::Uuid::now_v7().to_string();
            append_task(&mut root, &id, title, due)?;
            id
        }
        TaskChange::Text { lines } => {
            let id = uuid::Uuid::now_v7().to_string();
            append_text(&mut root, &id, lines)?;
            id
        }
        TaskChange::Done { .. } | TaskChange::Due { .. } => {
            let id = block_id.ok_or(StorageError::NotFound)?;
            let mut edit = |attrs: &mut Map<String, Value>| match &change {
                TaskChange::Done { done } => {
                    attrs.insert("checked".into(), Value::Bool(*done));
                }
                TaskChange::Due { due } => {
                    attrs.insert("due".into(), due.clone().map_or(Value::Null, Value::String));
                }
                TaskChange::Append { .. } | TaskChange::Text { .. } => {}
            };
            // 식별자가 같은 문단이 여럿이면 색인과 같이 마감일이 있는 첫 문단을 고친다.
            let found = edit_paragraph(&mut root, id, true, &mut edit)
                || edit_paragraph(&mut root, id, false, &mut edit);
            if !found {
                return Err(StorageError::NotFound);
            }
            id.to_owned()
        }
    };

    let doc = serde_json::to_string(&root)
        .map_err(|_| StorageError::Other("메모의 내용을 만들지 못했어요.".into()))?;
    notes::write_patched_doc(&tx, &note_id, &doc)?;
    tx.commit()?;
    Ok(TaskPatch {
        note_id,
        block_id,
        change,
    })
}

/// 입력을 확인하고 다듬는다.
fn normalize(change: TaskChange) -> Result<TaskChange, StorageError> {
    Ok(match change {
        TaskChange::Done { done } => TaskChange::Done { done },
        TaskChange::Due { due } => {
            if let Some(due) = &due {
                dates::require(due)?;
            }
            TaskChange::Due { due }
        }
        TaskChange::Append { title, due } => {
            dates::require(&due)?;
            // 문단 하나이므로 줄바꿈과 제어 문자는 공백으로 바꾼다.
            let title = title
                .split(|ch: char| ch.is_control() || ch.is_whitespace())
                .filter(|word| !word.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
                return Err(StorageError::Other(
                    "할 일의 내용이 올바르지 않아요.".into(),
                ));
            }
            TaskChange::Append { title, due }
        }
        TaskChange::Text { lines } => {
            // 줄 안의 제어 문자는 공백으로 바꾸고 빈 줄은 뺀다. 문단 안에 빈 글자 노드를 둘 수 없다.
            let lines: Vec<String> = lines
                .iter()
                .map(|line| {
                    line.chars()
                        .map(|ch| if ch.is_control() { ' ' } else { ch })
                        .collect::<String>()
                        .trim()
                        .to_owned()
                })
                .filter(|line| !line.is_empty())
                .collect();
            if lines.is_empty()
                || lines.len() > MAX_TEXT_LINES
                || lines
                    .iter()
                    .any(|line| line.chars().count() > MAX_LINE_CHARS)
            {
                return Err(StorageError::Other(
                    "메모에 더할 글이 올바르지 않아요.".into(),
                ));
            }
            TaskChange::Text { lines }
        }
    })
}

/// 식별자가 `block_id`인 첫 문단을 찾아 속성을 고친다. 찾았으면 `true`다.
/// `with_due`이면 마감일이 올바른 문단만 찾는다. 색인이 캘린더에 올리는 문단과 같은 조건이다.
fn edit_paragraph(
    node: &mut Value,
    block_id: &str,
    with_due: bool,
    edit: &mut dyn FnMut(&mut Map<String, Value>),
) -> bool {
    let Some(object) = node.as_object_mut() else {
        return false;
    };
    let attrs = object.get("attrs");
    let is_target = object.get("type").and_then(Value::as_str) == Some("paragraph")
        && attrs
            .and_then(|attrs| attrs.get("id"))
            .and_then(Value::as_str)
            == Some(block_id)
        && (!with_due
            || attrs
                .and_then(|attrs| attrs.get("due"))
                .and_then(Value::as_str)
                .is_some_and(|due| dates::Date::parse(due).is_some()));
    if is_target {
        if let Some(attrs) = object.get_mut("attrs").and_then(Value::as_object_mut) {
            edit(attrs);
            return true;
        }
        return false;
    }
    object
        .get_mut("content")
        .and_then(Value::as_array_mut)
        .is_some_and(|children| {
            children
                .iter_mut()
                .any(|child| edit_paragraph(child, block_id, with_due, edit))
        })
}

/// 문서의 끝에 완료하지 않은 할 일 문단을 더한다.
fn append_task(
    root: &mut Value,
    block_id: &str,
    title: &str,
    due: &str,
) -> Result<(), StorageError> {
    append_paragraph(
        root,
        json!({
            "type": "paragraph",
            "attrs": { "id": block_id, "checked": false, "due": due },
            "content": [{ "type": "text", "text": title }],
        }),
    )
}

/// 문서의 끝에 일반 문단 하나를 더한다. 줄 사이에는 문단 안의 줄바꿈을 둔다.
fn append_text(root: &mut Value, block_id: &str, lines: &[String]) -> Result<(), StorageError> {
    let mut content = Vec::with_capacity(lines.len() * 2);
    for (index, line) in lines.iter().enumerate() {
        if index > 0 {
            content.push(json!({ "type": "hardBreak" }));
        }
        content.push(json!({ "type": "text", "text": line }));
    }
    append_paragraph(
        root,
        json!({
            "type": "paragraph",
            "attrs": { "id": block_id, "checked": null, "due": null },
            "content": content,
        }),
    )
}

/// 문서의 끝에 문단을 더한다. 빈 문단 하나뿐인 메모는 그 문단을 바꾼다.
/// 체크박스나 마감일이 있는 문단은 글자가 없어도 비어 있지 않다.
fn append_paragraph(root: &mut Value, paragraph: Value) -> Result<(), StorageError> {
    let content = root
        .as_object_mut()
        .filter(|object| object.get("type").and_then(Value::as_str) == Some("doc"))
        .map(|object| object.entry("content").or_insert_with(|| json!([])))
        .and_then(Value::as_array_mut)
        .ok_or_else(|| StorageError::Other("메모의 내용을 읽을 수 없어요.".into()))?;
    // 새 메모의 빈 문단 하나는 더하는 문단으로 바꾼다. 빈 줄 아래에 놓이지 않는다.
    let only_empty = content.len() == 1
        && content[0].get("type").and_then(Value::as_str) == Some("paragraph")
        && content[0]
            .get("content")
            .and_then(Value::as_array)
            .is_none_or(Vec::is_empty)
        && ["checked", "due"].iter().all(|name| {
            content[0]
                .get("attrs")
                .and_then(|attrs| attrs.get(name))
                .is_none_or(Value::is_null)
        });
    if only_empty {
        content[0] = paragraph;
    } else {
        content.push(paragraph);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 목록_안의_문단도_식별자로_찾아_고친다() {
        let mut root: Value = serde_json::from_str(
            r#"{"type":"doc","content":[
                {"type":"paragraph","attrs":{"id":"a","checked":null,"due":null}},
                {"type":"bulletList","content":[{"type":"listItem","content":[
                    {"type":"paragraph","attrs":{"id":"b","checked":false,"due":"2026-12-18"},
                     "content":[{"type":"text","text":"목록 안"}]}]}]}]}"#,
        )
        .unwrap();
        let found = edit_paragraph(&mut root, "b", false, &mut |attrs| {
            attrs.insert("checked".into(), Value::Bool(true));
        });
        assert!(found);
        let index = index_doc(&root.to_string());
        assert_eq!(index.tasks[0].checked, Some(true));
        assert_eq!(index.tasks[0].title, "목록 안");
        assert!(!edit_paragraph(&mut root, "없는 문단", false, &mut |_| {}));
    }

    #[test]
    fn 식별자가_겹치면_캘린더에_보이는_마감일_있는_문단을_고친다() {
        let mut root: Value = serde_json::from_str(
            r#"{"type":"doc","content":[
                {"type":"paragraph","attrs":{"id":"x","checked":null,"due":null}},
                {"type":"paragraph","attrs":{"id":"x","checked":false,"due":"2026-12-18"}}]}"#,
        )
        .unwrap();
        let mut check = |attrs: &mut Map<String, Value>| {
            attrs.insert("checked".into(), Value::Bool(true));
        };
        assert!(edit_paragraph(&mut root, "x", true, &mut check));
        // 색인이 가리키는 문단이 바뀌고 앞의 문단은 그대로다.
        assert_eq!(root["content"][0]["attrs"]["checked"], Value::Null);
        assert_eq!(root["content"][1]["attrs"]["checked"], true);
        assert_eq!(index_doc(&root.to_string()).tasks[0].checked, Some(true));
    }

    #[test]
    fn 빈_메모에는_빈_문단을_할_일로_바꾸고_아니면_끝에_더한다() {
        let mut empty: Value =
            serde_json::from_str(r#"{"type":"doc","content":[{"type":"paragraph"}]}"#).unwrap();
        append_task(&mut empty, "x", "콘텐츠 정리", "2026-12-18").unwrap();
        assert_eq!(empty["content"].as_array().unwrap().len(), 1);
        assert_eq!(empty["content"][0]["attrs"]["id"], "x");

        append_task(&mut empty, "y", "발표 준비", "2026-12-07").unwrap();
        let index = index_doc(&empty.to_string());
        let titles: Vec<_> = index.tasks.iter().map(|task| task.title.as_str()).collect();
        assert_eq!(titles, ["콘텐츠 정리", "발표 준비"]);
        assert_eq!(index.open_tasks, 2);
    }

    #[test]
    fn 마감일만_있는_빈_문단은_남기고_그_아래에_더한다() {
        let mut root: Value = serde_json::from_str(
            r#"{"type":"doc","content":[
                {"type":"paragraph","attrs":{"id":"a","checked":null,"due":"2026-12-18"}}]}"#,
        )
        .unwrap();
        append_task(&mut root, "x", "할 일", "2026-12-20").unwrap();
        append_text(&mut root, "y", &["세네카 계산".into()]).unwrap();
        let content = root["content"].as_array().unwrap();
        let ids: Vec<_> = content.iter().map(|node| &node["attrs"]["id"]).collect();
        assert_eq!(ids, ["a", "x", "y"]);
        assert_eq!(content[0]["attrs"]["due"], "2026-12-18");
    }

    #[test]
    fn 글은_줄마다_줄바꿈으로_나눈_문단_하나로_더한다() {
        let mut root: Value =
            serde_json::from_str(r#"{"type":"doc","content":[{"type":"paragraph"}]}"#).unwrap();
        append_text(
            &mut root,
            "x",
            &["세네카 계산".into(), "책등 12.50 mm".into()],
        )
        .unwrap();
        // 빈 문단 하나뿐인 메모는 그 문단을 바꾼다.
        assert_eq!(root["content"].as_array().unwrap().len(), 1);
        let paragraph = &root["content"][0];
        assert_eq!(paragraph["attrs"]["id"], "x");
        assert_eq!(paragraph["attrs"]["checked"], Value::Null);
        assert_eq!(paragraph["attrs"]["due"], Value::Null);
        let kinds: Vec<_> = paragraph["content"]
            .as_array()
            .unwrap()
            .iter()
            .map(|node| node["type"].as_str().unwrap())
            .collect();
        assert_eq!(kinds, ["text", "hardBreak", "text"]);

        append_text(&mut root, "y", &["둘째".into()]).unwrap();
        assert_eq!(root["content"].as_array().unwrap().len(), 2);
        // 할 일이 아니므로 캘린더의 색인에 들어가지 않는다.
        let index = index_doc(&root.to_string());
        assert!(index.tasks.is_empty());
        assert_eq!(index.open_tasks, 0);
        assert!(index.text.contains("책등 12.50 mm"));
    }

    #[test]
    fn 글의_줄은_다듬고_비었거나_너무_길면_거부한다() {
        let change = normalize(TaskChange::Text {
            lines: vec![
                "  세네카\t계산 ".into(),
                "\n".into(),
                "책등 12.50 mm".into(),
            ],
        })
        .unwrap();
        assert_eq!(
            change,
            TaskChange::Text {
                lines: vec!["세네카 계산".into(), "책등 12.50 mm".into()]
            }
        );
        let invalid = |lines: Vec<String>| normalize(TaskChange::Text { lines }).is_err();
        assert!(invalid(vec![]));
        assert!(invalid(vec![" ".into(), "\n".into()]));
        assert!(invalid(vec!["가".repeat(MAX_LINE_CHARS + 1)]));
        assert!(invalid(vec!["줄".to_owned(); MAX_TEXT_LINES + 1]));
        assert!(!invalid(vec!["줄".to_owned(); MAX_TEXT_LINES]));
    }

    #[test]
    fn 할_일의_제목은_한_줄로_다듬고_비어_있으면_거부한다() {
        let change = normalize(TaskChange::Append {
            title: "  콘텐츠\n정리\t하기 ".into(),
            due: "2026-12-18".into(),
        })
        .unwrap();
        assert_eq!(
            change,
            TaskChange::Append {
                title: "콘텐츠 정리 하기".into(),
                due: "2026-12-18".into()
            }
        );
        let invalid = |title: &str, due: &str| {
            normalize(TaskChange::Append {
                title: title.into(),
                due: due.into(),
            })
            .is_err()
        };
        assert!(invalid("  \n ", "2026-12-18"));
        assert!(invalid(&"가".repeat(MAX_TITLE_CHARS + 1), "2026-12-18"));
        assert!(invalid("제목", "2026-02-30"));
        assert!(
            normalize(TaskChange::Due {
                due: Some("내일".into())
            })
            .is_err()
        );
    }
}
