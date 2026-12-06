//! 세네카 계산기가 보관하는 사용자의 자료다. 사용자 용지, 인쇄소별 프리셋, 즐겨찾기, 최근에 쓴 용지, 계산 기록이다.
//!
//! 앱에 든 용지 카탈로그는 화면의 코드에 있고 여기에 저장하지 않는다. 사용자가 넣은 값은 카탈로그를 덮어쓰지 않는다.
//! 메모와 캘린더의 표는 건드리지 않는다.

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use super::error::StorageError;
use super::notes::changed_one;

/// 이름(용지, 인쇄소, 계산 기록)의 최대 글자 수다.
pub const MAX_NAME_CHARS: usize = 60;
/// 평량의 최댓값이다. 단위는 g/m²다.
const MAX_GSM: f64 = 2_000.0;
/// 한 장 두께의 최댓값이다. 단위는 마이크로미터다. 화면의 계산 한도와 같다.
const MAX_THICKNESS_UM: f64 = 5_000.0;
/// 제본 보정값과 도련의 최댓값이다. 단위는 밀리미터다.
const MAX_ALLOWANCE_MM: f64 = 100.0;
/// 책등 두께의 최댓값이다. 단위는 밀리미터다.
const MAX_SPINE_MM: f64 = 100_000.0;
/// 계산 기록 한 건에 담는 JSON의 최대 길이(바이트)다.
const MAX_SNAPSHOT_LEN: usize = 16 * 1024;
/// 용지를 가리키는 값의 최대 길이(바이트)다.
const MAX_PAPER_REF_LEN: usize = 80;
/// 사용자 용지를 가리키는 값의 접두어다.
const CUSTOM_PREFIX: &str = "custom:";
/// 보관하는 최근 용지의 수다.
pub const KEEP_RECENTS: usize = 12;
/// 보관하는 계산 기록의 수다. 넘으면 즐겨찾지 않은 오래된 기록부터 지운다.
pub const KEEP_HISTORY: usize = 200;
/// 사용자 용지와 프리셋의 최대 수다.
pub const MAX_ROWS: usize = 500;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomPaper {
    pub id: String,
    pub name: String,
    pub maker: String,
    pub gsm: f64,
    pub thickness_um: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomPaperInput {
    pub name: String,
    #[serde(default)]
    pub maker: String,
    pub gsm: f64,
    pub thickness_um: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterPreset {
    pub id: String,
    pub name: String,
    pub allowance_mm: f64,
    pub bleed_mm: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterPresetInput {
    pub name: String,
    pub allowance_mm: f64,
    pub bleed_mm: f64,
}

/// 용지와 평량의 쌍이다. `paper`는 카탈로그 용지의 id이거나 `custom:{id}`다. 평량이 없는 용지는 `gsm`이 0이다.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PaperRef {
    pub paper: String,
    pub gsm: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub title: String,
    pub spine_mm: f64,
    /// 저장한 때의 입력과 결과다. 화면이 만든 JSON을 그대로 보관한다.
    pub snapshot: String,
    pub favorite: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryInput {
    pub title: String,
    pub spine_mm: f64,
    pub snapshot: String,
}

/// 계산기를 열 때 한 번에 읽는 자료다.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SenecaData {
    pub papers: Vec<CustomPaper>,
    pub presets: Vec<PrinterPreset>,
    /// 즐겨찾는 용지다. 먼저 더한 것부터다.
    pub favorites: Vec<PaperRef>,
    /// 최근에 쓴 용지다. 가장 최근 것부터다.
    pub recents: Vec<PaperRef>,
    /// 계산 기록이다. 가장 최근 것부터다.
    pub history: Vec<HistoryEntry>,
}

fn invalid(message: &str) -> StorageError {
    StorageError::Other(message.into())
}

/// 이름의 앞뒤 공백을 지우고 확인한다. `allow_empty`이면 빈 이름을 받는다.
fn clean_name(name: &str, allow_empty: bool) -> Result<String, StorageError> {
    let name = name.trim();
    let length = name.chars().count();
    if (length == 0 && !allow_empty)
        || length > MAX_NAME_CHARS
        || name.chars().any(char::is_control)
    {
        return Err(invalid("이름이 올바르지 않아요."));
    }
    Ok(name.to_owned())
}

/// `min`보다 크고 `max` 이하인 수인지 본다. `NaN`과 무한대는 받지 않는다.
fn check_above(value: f64, min: f64, max: f64, message: &str) -> Result<(), StorageError> {
    if value.is_finite() && value > min && value <= max {
        Ok(())
    } else {
        Err(invalid(message))
    }
}

/// 0 이상 `max` 이하인 수인지 본다.
fn check_from_zero(value: f64, max: f64, message: &str) -> Result<(), StorageError> {
    if value.is_finite() && (0.0..=max).contains(&value) {
        Ok(())
    } else {
        Err(invalid(message))
    }
}

fn check_paper_ref(target: &PaperRef) -> Result<(), StorageError> {
    let paper_ok = !target.paper.is_empty()
        && target.paper.len() <= MAX_PAPER_REF_LEN
        && target
            .paper
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b':'));
    if !paper_ok {
        return Err(invalid("용지가 올바르지 않아요."));
    }
    check_from_zero(target.gsm, MAX_GSM, "평량이 올바르지 않아요.")
}

fn check_paper(input: &CustomPaperInput) -> Result<(String, String), StorageError> {
    let name = clean_name(&input.name, false)?;
    let maker = clean_name(&input.maker, true)?;
    check_above(input.gsm, 0.0, MAX_GSM, "평량이 올바르지 않아요.")?;
    check_above(
        input.thickness_um,
        0.0,
        MAX_THICKNESS_UM,
        "두께가 올바르지 않아요.",
    )?;
    Ok((name, maker))
}

fn check_preset(input: &PrinterPresetInput) -> Result<String, StorageError> {
    let name = clean_name(&input.name, false)?;
    check_from_zero(
        input.allowance_mm,
        MAX_ALLOWANCE_MM,
        "제본 보정값이 올바르지 않아요.",
    )?;
    check_from_zero(input.bleed_mm, MAX_ALLOWANCE_MM, "도련이 올바르지 않아요.")?;
    Ok(name)
}

fn count(conn: &Connection, table: &str) -> Result<usize, StorageError> {
    let rows: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
        row.get(0)
    })?;
    Ok(usize::try_from(rows).unwrap_or(usize::MAX))
}

/// 계산기를 열 때 필요한 자료를 모두 읽는다.
pub fn load(conn: &Connection) -> Result<SenecaData, StorageError> {
    Ok(SenecaData {
        papers: list_papers(conn)?,
        presets: list_presets(conn)?,
        favorites: list_refs(
            conn,
            "SELECT paper, gsm FROM seneca_favorites ORDER BY created_at, paper, gsm",
        )?,
        recents: list_refs(
            conn,
            "SELECT paper, gsm FROM seneca_recents ORDER BY used_at DESC, paper, gsm",
        )?,
        history: list_history(conn)?,
    })
}

fn list_papers(conn: &Connection) -> Result<Vec<CustomPaper>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT id, name, maker, gsm, thickness_um FROM seneca_papers ORDER BY name, gsm, id",
    )?;
    let rows = statement.query_map([], row_to_paper)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn list_presets(conn: &Connection) -> Result<Vec<PrinterPreset>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT id, name, allowance_mm, bleed_mm FROM seneca_presets ORDER BY created_at, id",
    )?;
    let rows = statement.query_map([], row_to_preset)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn list_refs(conn: &Connection, sql: &str) -> Result<Vec<PaperRef>, StorageError> {
    let mut statement = conn.prepare(sql)?;
    let rows = statement.query_map([], |row| {
        Ok(PaperRef {
            paper: row.get(0)?,
            gsm: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn list_history(conn: &Connection) -> Result<Vec<HistoryEntry>, StorageError> {
    let mut statement = conn.prepare(
        "SELECT id, title, spine_mm, snapshot, favorite, created_at
         FROM seneca_history ORDER BY created_at DESC, id DESC",
    )?;
    let rows = statement.query_map([], row_to_history)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 사용자 용지를 만들거나 고친다. `id`가 없으면 새로 만든다.
///
/// 평량을 고치면 그 용지를 가리키는 즐겨찾기와 최근 사용 기록도 같은 트랜잭션에서 새 평량을 가리키게 한다.
/// 그대로 두면 이전 평량의 기록이 남아 화면에서 풀 수 없는 즐겨찾기가 된다.
pub fn save_paper(
    conn: &mut Connection,
    id: Option<&str>,
    input: &CustomPaperInput,
) -> Result<CustomPaper, StorageError> {
    let (name, maker) = check_paper(input)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let id = match id {
        Some(id) => {
            changed_one(tx.execute(
                "UPDATE seneca_papers SET name = ?2, maker = ?3, gsm = ?4, thickness_um = ?5
                 WHERE id = ?1",
                params![id, name, maker, input.gsm, input.thickness_um],
            )?)?;
            let target = format!("{CUSTOM_PREFIX}{id}");
            tx.execute(
                "UPDATE OR REPLACE seneca_favorites SET gsm = ?2 WHERE paper = ?1",
                params![target, input.gsm],
            )?;
            tx.execute(
                "UPDATE OR REPLACE seneca_recents SET gsm = ?2 WHERE paper = ?1",
                params![target, input.gsm],
            )?;
            id.to_owned()
        }
        None => {
            if count(&tx, "seneca_papers")? >= MAX_ROWS {
                return Err(invalid("사용자 용지를 더 만들 수 없어요."));
            }
            let id = uuid::Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO seneca_papers (id, name, maker, gsm, thickness_um, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![id, name, maker, input.gsm, input.thickness_um],
            )?;
            id
        }
    };
    let saved = tx
        .query_row(
            "SELECT id, name, maker, gsm, thickness_um FROM seneca_papers WHERE id = ?1",
            [&id],
            row_to_paper,
        )
        .optional()?
        .ok_or(StorageError::NotFound)?;
    tx.commit()?;
    Ok(saved)
}

/// 사용자 용지를 지운다. 그 용지의 즐겨찾기와 최근 사용 기록도 함께 지운다. 계산 기록은 남는다.
pub fn delete_paper(conn: &mut Connection, id: &str) -> Result<(), StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    changed_one(tx.execute("DELETE FROM seneca_papers WHERE id = ?1", [id])?)?;
    let target = format!("{CUSTOM_PREFIX}{id}");
    tx.execute("DELETE FROM seneca_favorites WHERE paper = ?1", [&target])?;
    tx.execute("DELETE FROM seneca_recents WHERE paper = ?1", [&target])?;
    tx.commit()?;
    Ok(())
}

/// 인쇄소별 프리셋을 만들거나 고친다. `id`가 없으면 새로 만든다.
pub fn save_preset(
    conn: &Connection,
    id: Option<&str>,
    input: &PrinterPresetInput,
) -> Result<PrinterPreset, StorageError> {
    let name = check_preset(input)?;
    let id = match id {
        Some(id) => {
            changed_one(conn.execute(
                "UPDATE seneca_presets SET name = ?2, allowance_mm = ?3, bleed_mm = ?4
                 WHERE id = ?1",
                params![id, name, input.allowance_mm, input.bleed_mm],
            )?)?;
            id.to_owned()
        }
        None => {
            if count(conn, "seneca_presets")? >= MAX_ROWS {
                return Err(invalid("프리셋을 더 만들 수 없어요."));
            }
            let id = uuid::Uuid::now_v7().to_string();
            conn.execute(
                "INSERT INTO seneca_presets (id, name, allowance_mm, bleed_mm, created_at)
                 VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![id, name, input.allowance_mm, input.bleed_mm],
            )?;
            id
        }
    };
    conn.query_row(
        "SELECT id, name, allowance_mm, bleed_mm FROM seneca_presets WHERE id = ?1",
        [&id],
        row_to_preset,
    )
    .optional()?
    .ok_or(StorageError::NotFound)
}

pub fn delete_preset(conn: &Connection, id: &str) -> Result<(), StorageError> {
    changed_one(conn.execute("DELETE FROM seneca_presets WHERE id = ?1", [id])?)
}

/// 용지를 즐겨찾기에 넣거나 뺀다. 이미 그 상태면 아무것도 바꾸지 않는다.
pub fn set_favorite(
    conn: &Connection,
    target: &PaperRef,
    favorite: bool,
) -> Result<(), StorageError> {
    check_paper_ref(target)?;
    if favorite {
        if count(conn, "seneca_favorites")? >= MAX_ROWS {
            return Err(invalid("즐겨찾기를 더 넣을 수 없어요."));
        }
        conn.execute(
            "INSERT INTO seneca_favorites (paper, gsm, created_at)
             VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT (paper, gsm) DO NOTHING",
            params![target.paper, target.gsm],
        )?;
    } else {
        conn.execute(
            "DELETE FROM seneca_favorites WHERE paper = ?1 AND gsm = ?2",
            params![target.paper, target.gsm],
        )?;
    }
    Ok(())
}

/// 용지를 최근에 쓴 것으로 기록한다. 가장 최근의 `KEEP_RECENTS`개만 남긴다.
pub fn touch_recent(conn: &mut Connection, target: &PaperRef) -> Result<(), StorageError> {
    check_paper_ref(target)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute(
        "INSERT INTO seneca_recents (paper, gsm, used_at)
         VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (paper, gsm) DO UPDATE SET used_at = excluded.used_at",
        params![target.paper, target.gsm],
    )?;
    // 같은 시각의 기록이 여럿이어도 방금 쓴 용지는 남긴다.
    tx.execute(
        "DELETE FROM seneca_recents WHERE (paper, gsm) IN (
            SELECT paper, gsm FROM seneca_recents
            ORDER BY (paper = ?1 AND gsm = ?2) DESC, used_at DESC, paper, gsm
            LIMIT -1 OFFSET ?3
         )",
        params![target.paper, target.gsm, KEEP_RECENTS as i64],
    )?;
    tx.commit()?;
    Ok(())
}

/// 계산 기록을 저장한다. 기록이 `KEEP_HISTORY`개를 넘으면 즐겨찾지 않은 오래된 기록부터 지운다.
pub fn add_history(
    conn: &mut Connection,
    input: &HistoryInput,
) -> Result<HistoryEntry, StorageError> {
    let title = clean_name(&input.title, false)?;
    check_from_zero(input.spine_mm, MAX_SPINE_MM, "책등 두께가 올바르지 않아요.")?;
    if input.snapshot.len() > MAX_SNAPSHOT_LEN {
        return Err(invalid("계산 기록이 너무 길어요."));
    }
    // 화면이 다시 읽을 수 있는 JSON 객체만 받는다.
    let parsed: serde_json::Value = serde_json::from_str(&input.snapshot)
        .map_err(|_| invalid("계산 기록을 읽을 수 없어요."))?;
    if !parsed.is_object() {
        return Err(invalid("계산 기록을 읽을 수 없어요."));
    }

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let id = uuid::Uuid::now_v7().to_string();
    tx.execute(
        "INSERT INTO seneca_history (id, title, spine_mm, snapshot, created_at)
         VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        params![id, title, input.spine_mm, input.snapshot],
    )?;
    tx.execute(
        "DELETE FROM seneca_history WHERE id IN (
            SELECT id FROM seneca_history WHERE favorite = 0 AND id <> ?1
            ORDER BY created_at DESC, id DESC
            LIMIT -1 OFFSET MAX(0, ?2 - 1 - (SELECT COUNT(*) FROM seneca_history WHERE favorite = 1))
         )",
        params![id, KEEP_HISTORY as i64],
    )?;
    let entry = tx.query_row(
        "SELECT id, title, spine_mm, snapshot, favorite, created_at FROM seneca_history WHERE id = ?1",
        [&id],
        row_to_history,
    )?;
    tx.commit()?;
    Ok(entry)
}

pub fn rename_history(conn: &Connection, id: &str, title: &str) -> Result<(), StorageError> {
    let title = clean_name(title, false)?;
    changed_one(conn.execute(
        "UPDATE seneca_history SET title = ?2 WHERE id = ?1",
        params![id, title],
    )?)
}

pub fn set_history_favorite(
    conn: &Connection,
    id: &str,
    favorite: bool,
) -> Result<(), StorageError> {
    changed_one(conn.execute(
        "UPDATE seneca_history SET favorite = ?2 WHERE id = ?1",
        params![id, favorite],
    )?)
}

pub fn delete_history(conn: &Connection, id: &str) -> Result<(), StorageError> {
    changed_one(conn.execute("DELETE FROM seneca_history WHERE id = ?1", [id])?)
}

fn row_to_paper(row: &rusqlite::Row<'_>) -> rusqlite::Result<CustomPaper> {
    Ok(CustomPaper {
        id: row.get(0)?,
        name: row.get(1)?,
        maker: row.get(2)?,
        gsm: row.get(3)?,
        thickness_um: row.get(4)?,
    })
}

fn row_to_preset(row: &rusqlite::Row<'_>) -> rusqlite::Result<PrinterPreset> {
    Ok(PrinterPreset {
        id: row.get(0)?,
        name: row.get(1)?,
        allowance_mm: row.get(2)?,
        bleed_mm: row.get(3)?,
    })
}

fn row_to_history(row: &rusqlite::Row<'_>) -> rusqlite::Result<HistoryEntry> {
    Ok(HistoryEntry {
        id: row.get(0)?,
        title: row.get(1)?,
        spine_mm: row.get(2)?,
        snapshot: row.get(3)?,
        favorite: row.get(4)?,
        created_at: row.get(5)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 이름은_앞뒤_공백을_지우고_길이와_제어_문자를_확인한다() {
        assert_eq!(clean_name("  내 용지  ", false).unwrap(), "내 용지");
        assert!(clean_name("   ", false).is_err());
        assert_eq!(clean_name("   ", true).unwrap(), "");
        assert!(clean_name(&"가".repeat(MAX_NAME_CHARS + 1), false).is_err());
        assert!(clean_name("줄\n바꿈", false).is_err());
    }

    #[test]
    fn 수는_범위_안의_유한한_값만_받는다() {
        assert!(check_above(95.0, 0.0, MAX_THICKNESS_UM, "x").is_ok());
        for bad in [0.0, -1.0, f64::NAN, f64::INFINITY, MAX_THICKNESS_UM + 1.0] {
            assert!(check_above(bad, 0.0, MAX_THICKNESS_UM, "x").is_err());
        }
        assert!(check_from_zero(0.0, MAX_ALLOWANCE_MM, "x").is_ok());
        for bad in [-0.1, f64::NAN, f64::NEG_INFINITY, MAX_ALLOWANCE_MM + 0.1] {
            assert!(check_from_zero(bad, MAX_ALLOWANCE_MM, "x").is_err());
        }
    }

    #[test]
    fn 용지를_가리키는_값은_정해진_글자만_받는다() {
        let good = |paper: &str, gsm: f64| {
            check_paper_ref(&PaperRef {
                paper: paper.into(),
                gsm,
            })
        };
        assert!(good("newplus-white", 100.0).is_ok());
        assert!(good("custom:0198a6b2-7c1e-7000-8000-000000000000", 0.0).is_ok());
        assert!(good("", 100.0).is_err());
        assert!(good("용지", 100.0).is_err());
        assert!(good("a b", 100.0).is_err());
        assert!(good("a", -1.0).is_err());
        assert!(good("a", f64::NAN).is_err());
        assert!(good(&"a".repeat(MAX_PAPER_REF_LEN + 1), 100.0).is_err());
    }
}
