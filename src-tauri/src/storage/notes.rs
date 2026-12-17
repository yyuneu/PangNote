use std::collections::HashSet;

use rusqlite::types::Value;
use rusqlite::{
    Connection, OptionalExtension, Transaction, TransactionBehavior, params, params_from_iter,
};
use serde::{Deserialize, Serialize};

use super::error::StorageError;
use super::index::{DocIndex, index_doc};
use super::order::{self, OrderedTable};
use super::tasks;
use super::versions;
use super::windows;

/// 새 메모의 본문이다. 편집기의 문서는 블록을 하나 이상 가져야 하므로 빈 문단 하나를 둔다.
const EMPTY_DOC: &str = r#"{"type":"doc","content":[{"type":"paragraph"}]}"#;

/// 기본 색상이다. 메모, 폴더, 일정에 지정할 수 있다. `color` 열의 제약과 같아야 한다.
pub const PRESET_COLORS: &[&str] = &["lavender", "rose", "butter", "sage", "sky", "white"];

/// 나중에 더한 기본 색상이다. 메모에만 지정할 수 있다. `extra_color` 열의 제약과 같아야 한다.
pub const EXTRA_COLORS: &[&str] = &["whiteblue"];

/// 사용자가 만든 색을 담는 칸이다. 메모에만 지정할 수 있다. `custom_color` 열의 제약과 같아야 한다.
/// 칸의 실제 색은 화면이 설정(`theme.notes`)에 저장한다. 메모에는 칸의 이름만 저장한다.
pub const CUSTOM_COLORS: &[&str] = &[
    "custom1", "custom2", "custom3", "custom4", "custom5", "custom6",
];

/// 지운 메모를 보관하는 날 수다. 이 기간이 지나면 완전히 지운다.
pub const KEEP_DELETED_DAYS: u32 = 30;
/// 한 번에 지우거나 되돌리는 메모의 최대 수다.
const MAX_BATCH: usize = 1000;
/// 글꼴 이름의 최대 글자 수다. Windows의 글꼴 이름보다 넉넉하다.
const MAX_FONT_CHARS: usize = 128;
/// 검색어의 최대 글자 수다.
const MAX_QUERY_CHARS: usize = 100;
/// 검색어를 공백으로 나눈 낱말의 최대 수다. 넘는 낱말은 찾지 않는다.
const MAX_QUERY_TERMS: usize = 8;
/// 목록 조건으로 받는 색상의 최대 수다. 기본 색과 내 색 칸을 모두 더한 수보다 넉넉하다.
const MAX_FILTER_COLORS: usize = 32;
/// 검색 결과에서 찾은 글자 앞뒤로 보여 주는 글자 수다.
const SNIPPET_BEFORE: usize = 16;
const SNIPPET_AFTER: usize = 90;

// 메모가 보이는 색은 `COALESCE(custom_color, extra_color, color)`다. 칸을 정했으면 그 칸이고, 아니면 기본 색이다.
const NOTE_COLUMNS: &str = "id, revision, title, doc, created_at, updated_at, deleted_at, favorite, COALESCE(custom_color, extra_color, color), folder_id, font_family";
const SUMMARY_COLUMNS: &str = "id, revision, title, preview, updated_at, deleted_at, favorite, COALESCE(custom_color, extra_color, color), open_tasks, next_due, folder_id";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub doc: String,
    pub created_at: String,
    pub updated_at: String,
    /// 지운 시각이다. 지우지 않은 메모는 `None`이다.
    pub deleted_at: Option<String>,
    pub favorite: bool,
    pub color: String,
    pub folder_id: Option<String>,
    /// 본문에 쓰는 글꼴의 이름이다. 정하지 않았으면 `None`이고 기본 글꼴로 보인다.
    pub font_family: Option<String>,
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
    pub folder_id: Option<String>,
    /// 검색했을 때 본문에서 찾은 글자의 주변이다. 본문에서 찾지 못했거나 검색이 아니면 `None`이다.
    pub snippet: Option<String>,
}

/// 메모 목록의 종류다.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NoteView {
    /// 지우지 않은 모든 메모
    All,
    /// 완료하지 않은 체크박스가 있는 메모
    Tasks,
    /// 완료하지 않은 문단에 마감일이 있는 메모. 마감일이 이른 순서다.
    Scheduled,
    Favorites,
}

impl NoteView {
    /// 이 목록에 들어가는 메모의 조건이다.
    fn condition(self) -> &'static str {
        match self {
            NoteView::All => "deleted_at IS NULL",
            NoteView::Tasks => "deleted_at IS NULL AND open_tasks > 0",
            NoteView::Scheduled => "deleted_at IS NULL AND next_due IS NOT NULL",
            NoteView::Favorites => "deleted_at IS NULL AND favorite = 1",
        }
    }
}

/// 메모 목록의 순서다. 예정된 항목은 이 값과 관계없이 마감일이 이른 순서다.
#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NoteOrder {
    /// 최근에 고친 메모가 위에 온다.
    #[default]
    Updated,
    /// 최근에 만든 메모가 위에 온다.
    Created,
    /// 제목의 글자순이다. 제목이 없는 메모는 맨 뒤에 온다.
    Title,
    /// 사용자가 끌어서 정한 순서다. 새 메모는 맨 위에 온다.
    Manual,
}

impl NoteOrder {
    fn sql(self) -> &'static str {
        match self {
            NoteOrder::Updated => UPDATED_ORDER,
            NoteOrder::Created => "created_at DESC, id DESC",
            NoteOrder::Title => {
                "title = '' ASC, title COLLATE NOCASE ASC, updated_at DESC, id DESC"
            }
            NoteOrder::Manual => MANUAL_ORDER,
        }
    }
}

/// 메모의 순서를 다루는 표의 정보다. 지운 메모는 순서를 바꾸지 않는다.
const NOTE_ORDER: OrderedTable = OrderedTable {
    table: "notes",
    movable: "deleted_at IS NULL",
    fallback_order: MANUAL_ORDER,
};
const UPDATED_ORDER: &str = "updated_at DESC, id DESC";
const MANUAL_ORDER: &str = "position ASC, updated_at DESC, id DESC";

/// 목록 조회 조건이다.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListFilter {
    pub view: NoteView,
    #[serde(default)]
    pub order: NoteOrder,
    /// 이 폴더의 메모만 조회한다.
    #[serde(default)]
    pub folder_id: Option<String>,
    /// 제목이나 본문에 이 글자가 들어 있는 메모만 조회한다. 공백으로 나눈 낱말이 모두 들어 있어야 한다.
    #[serde(default)]
    pub query: Option<String>,
    /// 이 색상들 가운데 하나인 메모만 조회한다. 비어 있으면 색상을 가리지 않는다.
    #[serde(default)]
    pub colors: Vec<String>,
}

impl ListFilter {
    pub fn view(view: NoteView) -> Self {
        Self {
            view,
            order: NoteOrder::default(),
            folder_id: None,
            query: None,
            colors: Vec::new(),
        }
    }
}

/// 목록의 종류별 메모 수다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteCounts {
    pub all: i64,
    pub tasks: i64,
    pub scheduled: i64,
    pub favorites: i64,
}

/// 보관 중인 지운 메모의 수다.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeletedNotes {
    pub total: i64,
    /// 그 가운데 자동으로 지우지 않는 메모의 수다. 휴지통 화면이 있던 때에 휴지통으로 옮긴 메모다.
    pub kept: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub revision: i64,
    pub saved_at: String,
    /// 캘린더에 보이는 문단이 바뀌었는지 여부다. 캘린더를 다시 그릴지 정하는 데 쓰고 화면에는 보내지 않는다.
    #[serde(skip)]
    pub calendar_changed: bool,
}

#[derive(Debug, Clone)]
pub struct SaveNote {
    pub id: String,
    pub base_revision: i64,
    pub title: String,
    pub doc: String,
}

/// 새 메모를 만든다. 폴더를 주면 그 폴더에 만든다.
pub fn create(conn: &mut Connection, folder_id: Option<&str>) -> Result<Note, StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let note = insert_empty(&tx, folder_id)?;
    tx.commit()?;
    Ok(note)
}

/// 빈 메모 한 행을 넣는다. 직접 정한 순서에서는 맨 위에 놓인다.
pub(super) fn insert_empty(
    tx: &Transaction<'_>,
    folder_id: Option<&str>,
) -> Result<Note, StorageError> {
    let id = uuid::Uuid::now_v7().to_string();
    Ok(tx.query_row(
        &format!(
            "INSERT INTO notes (id, title, doc, revision, created_at, updated_at, folder_id, position)
             VALUES (?1, '', ?2, 0,
                     strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     ?3,
                     (SELECT COALESCE(MIN(position), 1) - 1 FROM notes))
             RETURNING {NOTE_COLUMNS}"
        ),
        params![id, EMPTY_DOC, folder_id],
        row_to_note,
    )?)
}

/// 기준 리비전이 저장된 리비전과 같을 때만 메모를 갱신한다.
/// 지운 메모는 저장하지 않는다. 마지막 버전 기록이 오래되었으면 덮어쓰기 전의 내용을 버전으로 남긴다.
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

    // 오랜만에 고치기 시작할 때 그 전까지의 내용이 남는다. 실수로 지우거나 덮어써도 되돌릴 수 있다.
    if versions::is_due(&tx, &input.id)? {
        versions::record_current(&tx, &input.id)?;
    }
    let result = write_content(&tx, &input.id, &input.title, &input.doc, &index)?;

    tx.commit()?;
    Ok(result)
}

/// 메모의 내용과 파생 값을 쓰고 리비전을 올린다.
pub(super) fn write_content(
    tx: &Transaction<'_>,
    id: &str,
    title: &str,
    doc: &str,
    index: &DocIndex,
) -> Result<SaveResult, StorageError> {
    let mut result = tx.query_row(
        "UPDATE notes
         SET title = ?2,
             doc = ?3,
             preview = ?4,
             open_tasks = ?5,
             next_due = ?6,
             plain_text = ?7,
             revision = revision + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1
         RETURNING revision, updated_at",
        params![
            id,
            title,
            doc,
            index.preview,
            index.open_tasks,
            index.next_due,
            index.text
        ],
        |row| {
            Ok(SaveResult {
                revision: row.get(0)?,
                saved_at: row.get(1)?,
                calendar_changed: false,
            })
        },
    )?;
    result.calendar_changed = tasks::sync(tx, id, &index.tasks)?;
    Ok(result)
}

/// 문서의 문단 하나만 고친 결과를 쓴다. 파생 값과 캘린더 색인을 함께 고치고 리비전은 올리지 않는다.
///
/// 리비전을 올리면 그 메모를 편집 중인 창의 다음 저장이 충돌로 막힌다. 편집 중인 창은 같은 변경을
/// 자기 문서에 적용해 다시 저장하므로 리비전을 그대로 두어도 내용이 어긋나지 않는다.
/// 지운 메모는 고치지 않는다.
pub(super) fn write_patched_doc(
    tx: &Transaction<'_>,
    id: &str,
    doc: &str,
) -> Result<(), StorageError> {
    let index = index_doc(doc);
    changed_one(tx.execute(
        "UPDATE notes
         SET doc = ?2,
             preview = ?3,
             open_tasks = ?4,
             next_due = ?5,
             plain_text = ?6,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1 AND deleted_at IS NULL",
        params![
            id,
            doc,
            index.preview,
            index.open_tasks,
            index.next_due,
            index.text
        ],
    )?)?;
    tasks::sync(tx, id, &index.tasks)?;
    Ok(())
}

/// 메모를 조회한다. 지운 메모도 조회한다.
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
    filter: &ListFilter,
    limit: u32,
    offset: u32,
) -> Result<Vec<NoteSummary>, StorageError> {
    let view_filter = filter.view.condition();
    let order = match filter.view {
        NoteView::Scheduled => "next_due ASC, updated_at DESC, id DESC",
        _ => filter.order.sql(),
    };
    let terms = search_terms(filter.query.as_deref());
    let mut values: Vec<Value> = vec![
        Value::from(i64::from(limit)),
        Value::from(i64::from(offset)),
        filter.folder_id.clone().map_or(Value::Null, Value::from),
    ];
    // 낱말과 색상은 수가 정해져 있지 않아 조건을 그 수만큼 잇는다. 값은 모두 바인딩한다.
    let mut conditions = String::new();
    for term in &terms {
        values.push(Value::from(like_pattern(term)));
        let at = values.len();
        conditions.push_str(&format!(
            " AND (title LIKE ?{at} ESCAPE '\\' OR plain_text LIKE ?{at} ESCAPE '\\')"
        ));
    }
    let colors: Vec<&String> = filter.colors.iter().take(MAX_FILTER_COLORS).collect();
    if !colors.is_empty() {
        let mut marks = Vec::with_capacity(colors.len());
        for color in colors {
            values.push(Value::from(color.clone()));
            marks.push(format!("?{}", values.len()));
        }
        conditions.push_str(&format!(
            " AND COALESCE(custom_color, extra_color, color) IN ({})",
            marks.join(", ")
        ));
    }
    // 본문은 찾은 곳의 주변 글자를 만들 때만 읽는다.
    let text_column = if terms.is_empty() { "''" } else { "plain_text" };

    let mut statement = conn.prepare(&format!(
        "SELECT {SUMMARY_COLUMNS}, {text_column}
         FROM notes
         WHERE {view_filter}
           AND (?3 IS NULL OR folder_id = ?3){conditions}
         ORDER BY {order}
         LIMIT ?1 OFFSET ?2"
    ))?;
    let rows = statement.query_map(params_from_iter(values), |row| {
        let text: String = row.get(11)?;
        let mut summary = row_to_summary(row)?;
        summary.snippet = snippet(&text, &terms);
        Ok(summary)
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 목록에 보이는 메모들을 `ids`의 순서대로 놓는다. 메모의 내용, 리비전, 수정 시각은 바꾸지 않는다.
///
/// `from`은 끌 때 보던 목록이다. 직접 정한 순서로 보던 목록이 아니면, 그 목록에 들어가는 메모(같은 보기, 같은 폴더)의
/// 번호를 보던 순서대로 먼저 다시 나눠 화면에 보이던 순서에서 끈 메모만 옮겨지게 한다.
/// 다른 폴더의 메모처럼 그 목록에 없던 메모의 순서는 바꾸지 않는다.
/// 예정된 항목과 검색어나 색상으로 가린 목록은 순서를 정할 수 없어 거부한다.
pub fn reorder(
    conn: &mut Connection,
    ids: &[String],
    from: &ListFilter,
) -> Result<(), StorageError> {
    if ids.len() > MAX_BATCH {
        return Err(StorageError::Other(
            "한 번에 옮길 수 있는 메모 수를 넘었어요.".into(),
        ));
    }
    let narrowed = !search_terms(from.query.as_deref()).is_empty() || !from.colors.is_empty();
    if from.view == NoteView::Scheduled || narrowed {
        return Err(StorageError::Other(
            "이 목록에서는 순서를 바꿀 수 없어요.".into(),
        ));
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if from.order != NoteOrder::Manual {
        let scope = format!(
            "{} AND (?1 IS NULL OR folder_id = ?1)",
            from.view.condition()
        );
        order::redeal(
            &tx,
            &NOTE_ORDER,
            &scope,
            &[&from.folder_id],
            from.order.sql(),
        )?;
    }
    order::reorder(&tx, &NOTE_ORDER, ids)?;
    tx.commit()?;
    Ok(())
}

/// 메모 한 건의 요약을 조회한다. 지운 메모는 찾지 않는다.
/// 목록은 최근 메모만 읽는다. 캘린더에서 목록 밖의 메모를 열 때 그 항목을 목록에 더하는 데 쓴다.
pub fn summary(conn: &Connection, id: &str) -> Result<NoteSummary, StorageError> {
    conn.query_row(
        &format!("SELECT {SUMMARY_COLUMNS} FROM notes WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        row_to_summary,
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

fn row_to_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<NoteSummary> {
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
        folder_id: row.get(10)?,
        snippet: None,
    })
}

/// 검색어를 공백으로 나눈 낱말이다. 영문 대소문자만 다른 낱말은 한 번만 둔다. 비어 있으면 검색하지 않는다.
fn search_terms(query: Option<&str>) -> Vec<String> {
    let limited: String = query
        .unwrap_or_default()
        .chars()
        .take(MAX_QUERY_CHARS)
        .collect();
    let mut terms: Vec<String> = Vec::new();
    for word in limited.split_whitespace() {
        if terms.len() == MAX_QUERY_TERMS {
            break;
        }
        if !terms.iter().any(|term| term.eq_ignore_ascii_case(word)) {
            terms.push(word.to_owned());
        }
    }
    terms
}

/// LIKE 패턴을 만든다. 검색어의 `%`, `_`, `\`는 글자 그대로 찾는다.
fn like_pattern(query: &str) -> String {
    let mut pattern = String::with_capacity(query.len() + 2);
    pattern.push('%');
    for ch in query.chars() {
        if matches!(ch, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(ch);
    }
    pattern.push('%');
    pattern
}

/// 본문에서 낱말 가운데 가장 먼저 나오는 것을 찾은 곳의 주변 글자다. 영문은 대소문자를 구분하지 않는다.
/// 낱말이 제목에만 있으면 `None`이다.
fn snippet(text: &str, terms: &[String]) -> Option<String> {
    // 본문이 아주 길 수 있으므로(행마다 최대 SEARCH_TEXT_CHARS자) 복사하지 않고 제자리에서 찾는다.
    // 이 함수는 읽기 연결의 잠금 안에서 행마다 불린다.
    let (start, length) = terms
        .iter()
        .filter_map(|term| Some((find_ignore_ascii_case(text, term)?, term.len())))
        .min()?;
    let from = text[..start]
        .char_indices()
        .rev()
        .take(SNIPPET_BEFORE)
        .last()
        .map_or(start, |(at, _)| at);
    let tail = start + length;
    let to = text[tail..]
        .char_indices()
        .nth(SNIPPET_AFTER)
        .map_or(text.len(), |(at, _)| tail + at);
    let mut result = String::new();
    if from > 0 {
        result.push('…');
    }
    result.push_str(&text[from..to]);
    Some(result)
}

/// 낱말이 처음 나오는 곳의 바이트 위치다. 영문만 대소문자를 가리지 않으며, 글자 경계에서만 비교한다.
/// ASCII가 아닌 바이트는 그대로 비교하므로 맞은 자리의 바이트 길이는 낱말과 같다.
fn find_ignore_ascii_case(text: &str, term: &str) -> Option<usize> {
    if term.is_empty() || term.len() > text.len() {
        return None;
    }
    let needle = term.as_bytes();
    let bytes = text.as_bytes();
    text.char_indices().map(|(at, _)| at).find(|&at| {
        bytes
            .get(at..at + needle.len())
            .is_some_and(|window| window.eq_ignore_ascii_case(needle))
    })
}

pub fn counts(conn: &Connection) -> Result<NoteCounts, StorageError> {
    Ok(conn.query_row(
        "SELECT
            COUNT(*) FILTER (WHERE deleted_at IS NULL),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND open_tasks > 0),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND next_due IS NOT NULL),
            COUNT(*) FILTER (WHERE deleted_at IS NULL AND favorite = 1)
         FROM notes",
        [],
        |row| {
            Ok(NoteCounts {
                all: row.get(0)?,
                tasks: row.get(1)?,
                scheduled: row.get(2)?,
                favorites: row.get(3)?,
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
/// 기본 색을 고르면 칸을 비우고, 칸을 고르면 기본 색은 그대로 둔다.
/// 나중에 더한 기본 색은 `extra_color`에 담고, 처음부터 있던 기본 색을 고르면 비운다.
pub fn set_color(conn: &Connection, id: &str, color: &str) -> Result<(), StorageError> {
    let sql = if PRESET_COLORS.contains(&color) {
        "UPDATE notes SET color = ?2, custom_color = NULL, extra_color = NULL WHERE id = ?1 AND deleted_at IS NULL"
    } else if EXTRA_COLORS.contains(&color) {
        "UPDATE notes SET extra_color = ?2, custom_color = NULL WHERE id = ?1 AND deleted_at IS NULL"
    } else if CUSTOM_COLORS.contains(&color) {
        "UPDATE notes SET custom_color = ?2 WHERE id = ?1 AND deleted_at IS NULL"
    } else {
        return Err(StorageError::Other("메모 색이 올바르지 않아요.".into()));
    };
    changed_one(conn.execute(sql, params![id, color])?)
}

/// 메모 본문의 글꼴을 바꾼다. `None`이면 기본 글꼴로 되돌린다. 저장한 값을 돌려준다.
/// 본문이 바뀌지 않으므로 리비전과 수정 시각은 그대로 둔다.
/// 글꼴이 설치되어 있는지는 확인하지 않는다. 다른 PC에서 가져온 메모의 글꼴 이름도 그대로 남긴다.
pub fn set_font(
    conn: &Connection,
    id: &str,
    font: Option<&str>,
) -> Result<Option<String>, StorageError> {
    let font = normalize_font(font)?;
    changed_one(conn.execute(
        "UPDATE notes SET font_family = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, font],
    )?)?;
    Ok(font)
}

/// 글꼴 이름의 앞뒤 공백을 지운다. 비어 있으면 기본 글꼴(`None`)이다. 너무 길거나 제어 문자가 있으면 거부한다.
fn normalize_font(font: Option<&str>) -> Result<Option<String>, StorageError> {
    let Some(font) = font.map(str::trim).filter(|font| !font.is_empty()) else {
        return Ok(None);
    };
    if font.chars().count() > MAX_FONT_CHARS || font.chars().any(char::is_control) {
        return Err(StorageError::Other("글꼴 이름이 올바르지 않아요.".into()));
    }
    Ok(Some(font.to_owned()))
}

/// 메모를 폴더로 옮긴다. `None`이면 폴더에서 뺀다. 리비전과 수정 시각은 그대로 둔다.
pub fn set_folder(
    conn: &Connection,
    id: &str,
    folder_id: Option<&str>,
) -> Result<(), StorageError> {
    if let Some(folder_id) = folder_id {
        let exists: bool = conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM folders WHERE id = ?1)",
            [folder_id],
            |row| row.get(0),
        )?;
        if !exists {
            return Err(StorageError::NotFound);
        }
    }
    changed_one(conn.execute(
        "UPDATE notes SET folder_id = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, folder_id],
    )?)
}

/// 메모를 지운다. 내용은 남기고 지운 시각과 완전히 지울 시각만 적는다. 보관 기간 안에는 되돌릴 수 있다.
///
/// 여러 메모를 한 트랜잭션으로 지운다. 하나라도 지울 수 없으면(없는 메모, 이미 지운 메모) 아무것도 지우지 않는다.
/// `reopen`은 지우면서 닫은 메모 창이다. 되돌릴 때 다시 열도록 열려 있던 것으로 남긴다.
/// 나머지 메모의 창은 닫힌 것으로 적는다.
pub fn delete(
    conn: &mut Connection,
    ids: &[String],
    reopen: &[String],
) -> Result<(), StorageError> {
    let ids = unique(ids)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    {
        let mut mark = tx.prepare(
            "UPDATE notes
             SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                 purge_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?2)
             WHERE id = ?1 AND deleted_at IS NULL",
        )?;
        let mut close = tx.prepare("UPDATE note_windows SET is_open = 0 WHERE note_id = ?1")?;
        let keep = format!("+{KEEP_DELETED_DAYS} days");
        for id in &ids {
            // 실패하면 트랜잭션을 커밋하지 않고 버리므로 앞에서 지운 것도 되돌아간다.
            changed_one(mark.execute(params![id, keep])?)?;
            if reopen.contains(id) {
                windows::set_open(&tx, id, true)?;
            } else {
                close.execute([id])?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

/// 지운 메모를 되돌린다. 실제로 되돌린 메모의 식별자를 돌려준다.
///
/// 이미 되돌렸거나 완전히 지워진 메모는 건너뛴다. 같은 요청을 다시 받아도 결과가 같다.
/// 메모에 달려 있던 할 일, 일정과의 연결, 폴더, 버전 기록, 창 상태는 지울 때 건드리지 않으므로 그대로 돌아온다.
pub fn restore(conn: &mut Connection, ids: &[String]) -> Result<Vec<String>, StorageError> {
    let ids = unique(ids)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut restored = Vec::new();
    {
        let mut unmark = tx.prepare(
            "UPDATE notes SET deleted_at = NULL, purge_at = NULL
             WHERE id = ?1 AND deleted_at IS NOT NULL",
        )?;
        for id in ids {
            if unmark.execute([&id])? == 1 {
                restored.push(id);
            }
        }
    }
    tx.commit()?;
    Ok(restored)
}

/// 보관 중인 지운 메모를 모두 되돌린다. 되돌린 메모의 식별자를 돌려준다.
pub fn restore_all(conn: &mut Connection) -> Result<Vec<String>, StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let restored = {
        let mut statement = tx.prepare(
            "UPDATE notes SET deleted_at = NULL, purge_at = NULL
             WHERE deleted_at IS NOT NULL
             RETURNING id",
        )?;
        let rows = statement.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<String>, _>>()?
    };
    tx.commit()?;
    Ok(restored)
}

/// 보관 중인 지운 메모의 수다.
pub fn deleted_counts(conn: &Connection) -> Result<DeletedNotes, StorageError> {
    Ok(conn.query_row(
        "SELECT
            COUNT(*) FILTER (WHERE deleted_at IS NOT NULL),
            COUNT(*) FILTER (WHERE deleted_at IS NOT NULL AND purge_at IS NULL)
         FROM notes",
        [],
        |row| {
            Ok(DeletedNotes {
                total: row.get(0)?,
                kept: row.get(1)?,
            })
        },
    )?)
}

/// 보관 중인 지운 메모를 모두 완전히 지운다. 지운 수를 돌려준다. 되돌릴 수 없다.
/// 사용자가 확인한 뒤에만 부른다. 지우지 않은 메모는 건드리지 않는다.
pub fn purge_all(conn: &Connection) -> Result<usize, StorageError> {
    Ok(conn.execute("DELETE FROM notes WHERE deleted_at IS NOT NULL", [])?)
}

/// 보관 기간이 지난 메모를 완전히 지운다. 지운 수를 돌려준다.
/// 완전히 지울 시각이 없는 메모(이전 휴지통의 메모)는 지우지 않는다.
pub fn purge_expired(conn: &Connection) -> Result<usize, StorageError> {
    Ok(conn.execute(
        "DELETE FROM notes
         WHERE deleted_at IS NOT NULL
           AND purge_at IS NOT NULL
           AND purge_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        [],
    )?)
}

/// 백업으로 되돌린 뒤 휴지통의 메모를 되돌린 때부터 다시 보관 기간만큼 둔다.
///
/// 백업에 들어 있던 지운 메모는 그 사이에 보관 기간이 지났을 수 있다. 되돌린 직후의 정리에서 바로
/// 완전히 지워지지 않게 한다. 남은 보관 기간을 줄이지는 않는다.
pub(super) fn renew_purge_after_restore(conn: &Connection) -> Result<(), StorageError> {
    conn.execute(
        "UPDATE notes
         SET purge_at = max(purge_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?1))
         WHERE deleted_at IS NOT NULL AND purge_at IS NOT NULL",
        [format!("+{KEEP_DELETED_DAYS} days")],
    )?;
    Ok(())
}

/// 식별자의 중복을 없앤다. 비어 있거나 너무 많으면 거부한다.
fn unique(ids: &[String]) -> Result<Vec<String>, StorageError> {
    if ids.is_empty() || ids.len() > MAX_BATCH {
        return Err(StorageError::Other(
            "한 번에 처리할 수 있는 메모의 수를 넘었어요.".into(),
        ));
    }
    let mut seen = HashSet::new();
    Ok(ids
        .iter()
        .filter(|id| seen.insert(id.as_str()))
        .cloned()
        .collect())
}

/// 모든 메모의 목록용 파생 값을 문서로부터 다시 만든다. 마이그레이션 버전 4에서 사용한다.
pub fn reindex_all(tx: &Transaction<'_>) -> Result<(), StorageError> {
    for (id, doc) in all_docs(tx)? {
        let index = index_doc(&doc);
        tx.execute(
            "UPDATE notes SET preview = ?2, open_tasks = ?3, next_due = ?4 WHERE id = ?1",
            params![id, index.preview, index.open_tasks, index.next_due],
        )?;
    }
    Ok(())
}

/// 모든 메모의 검색용 본문을 문서로부터 만든다. 마이그레이션 버전 5에서 사용한다.
pub fn reindex_search_text(tx: &Transaction<'_>) -> Result<(), StorageError> {
    for (id, doc) in all_docs(tx)? {
        let index = index_doc(&doc);
        tx.execute(
            "UPDATE notes SET plain_text = ?2 WHERE id = ?1",
            params![id, index.text],
        )?;
    }
    Ok(())
}

fn all_docs(tx: &Transaction<'_>) -> Result<Vec<(String, String)>, StorageError> {
    let mut statement = tx.prepare("SELECT id, doc FROM notes")?;
    let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 대상 행이 없으면 `NotFound`로 바꾼다.
pub(super) fn changed_one(changed: usize) -> Result<(), StorageError> {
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
        folder_id: row.get(9)?,
        font_family: row.get(10)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 글꼴_이름은_공백을_지우고_비어_있으면_기본_글꼴이다() {
        assert_eq!(normalize_font(None).unwrap(), None);
        assert_eq!(normalize_font(Some("   ")).unwrap(), None);
        assert_eq!(
            normalize_font(Some("  Malgun Gothic ")).unwrap().as_deref(),
            Some("Malgun Gothic")
        );
        assert_eq!(
            normalize_font(Some("나눔고딕")).unwrap().as_deref(),
            Some("나눔고딕")
        );
    }

    #[test]
    fn 너무_길거나_제어_문자가_있는_글꼴_이름은_거부한다() {
        assert!(normalize_font(Some(&"가".repeat(MAX_FONT_CHARS))).is_ok());
        assert!(normalize_font(Some(&"가".repeat(MAX_FONT_CHARS + 1))).is_err());
        assert!(normalize_font(Some("Arial\nserif")).is_err());
        assert!(normalize_font(Some("Arial\u{0}")).is_err());
    }

    #[test]
    fn 검색어를_낱말로_나누고_비어_있으면_검색하지_않는다() {
        assert_eq!(search_terms(Some("  장보기   목록 ")), ["장보기", "목록"]);
        assert!(search_terms(Some("   ")).is_empty());
        assert!(search_terms(None).is_empty());
    }

    #[test]
    fn 같은_낱말은_한_번만_찾고_낱말_수와_길이를_제한한다() {
        assert_eq!(
            search_terms(Some("Print print 인쇄 인쇄")),
            ["Print", "인쇄"]
        );
        let many: Vec<String> = (0..20).map(|index| format!("낱말{index}")).collect();
        assert_eq!(search_terms(Some(&many.join(" "))).len(), MAX_QUERY_TERMS);
        let long = "가".repeat(MAX_QUERY_CHARS + 50);
        assert_eq!(
            search_terms(Some(&long))[0].chars().count(),
            MAX_QUERY_CHARS
        );
    }

    #[test]
    fn like_특수문자는_글자_그대로_찾는다() {
        assert_eq!(like_pattern("50%"), "%50\\%%");
        assert_eq!(like_pattern("a_b\\c"), "%a\\_b\\\\c%");
    }

    #[test]
    fn 찾은_글자의_주변을_보여_준다() {
        let text = format!("{}포스터 인쇄 맡기기", "가".repeat(40));
        let terms = |words: &[&str]| -> Vec<String> {
            words.iter().map(|word| (*word).to_owned()).collect()
        };
        let found = snippet(&text, &terms(&["포스터"])).unwrap();
        assert!(found.starts_with('…'));
        assert!(found.contains("포스터 인쇄"));
        assert_eq!(
            snippet("Order Booklets", &terms(&["booklets"])).as_deref(),
            Some("Order Booklets")
        );
        assert_eq!(snippet("본문", &terms(&["없는"])), None);
        assert_eq!(snippet("본문", &[]), None);
    }

    #[test]
    fn 낱말이_여럿이면_가장_먼저_나오는_곳의_주변을_보여_준다() {
        let text = format!("포스터 인쇄{}맡기기", "가".repeat(200));
        let terms = vec!["맡기기".to_owned(), "인쇄".to_owned()];
        let found = snippet(&text, &terms).unwrap();
        assert!(found.starts_with("포스터 인쇄"));
        // 본문에 없는 낱말은 건너뛴다.
        let partly = vec!["제목에만".to_owned(), "인쇄".to_owned()];
        assert!(snippet(&text, &partly).unwrap().starts_with("포스터 인쇄"));
    }
}
