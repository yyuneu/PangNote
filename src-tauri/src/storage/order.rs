//! 사용자가 끌어서 정한 목록의 순서다. 폴더와 메모가 함께 쓴다.
//!
//! 순서는 `position` 열에 둔다. 화면이 보낸 항목들이 원래 갖고 있던 번호를 새 순서대로 다시 나눠 준다.
//! 보내지 않은 항목(다른 폴더의 메모, 목록이 읽지 않은 오래된 메모)의 번호와 상대 순서는 그대로다.
//! 메모를 직접 정한 순서가 아닌 목록에서 끌었으면, 그 목록에 들어가는 메모들의 번호를 보던 순서대로 먼저 다시 나눈다.

use std::collections::HashSet;

use rusqlite::{OptionalExtension, ToSql, Transaction, params};

use super::error::StorageError;

/// 순서를 정할 수 있는 표다. 표와 열의 이름은 코드에 적은 값만 쓴다.
pub(super) struct OrderedTable {
    pub table: &'static str,
    /// 순서를 바꿀 수 있는 행의 조건이다.
    pub movable: &'static str,
    /// 번호가 같은 행이 있을 때 번호를 다시 매기는 순서다.
    pub fallback_order: &'static str,
}

/// 모든 행의 번호를 `order` 순서대로 1부터 다시 매긴다.
pub(super) fn renumber(
    tx: &Transaction<'_>,
    target: &OrderedTable,
    order: &str,
) -> Result<(), StorageError> {
    let table = target.table;
    tx.execute(
        &format!(
            "UPDATE {table}
             SET position = ordered.rank
             FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY {order}) AS rank FROM {table}) AS ordered
             WHERE {table}.id = ordered.id"
        ),
        [],
    )?;
    Ok(())
}

/// `scope`에 맞는 행들이 갖고 있던 번호를 `order` 순서대로 그 행들에게 다시 나눠 준다.
/// 다른 행의 번호와 상대 순서는 그대로다. `scope`의 자리표시자 값은 `scope_values`로 준다.
pub(super) fn redeal(
    tx: &Transaction<'_>,
    target: &OrderedTable,
    scope: &str,
    scope_values: &[&dyn ToSql],
    order: &str,
) -> Result<(), StorageError> {
    let table = target.table;
    // 번호가 같은 행끼리는 나눠 줘도 순서가 정해지지 않는다. 지금 순서를 지키면서 번호를 먼저 다시 매긴다.
    let tied: bool = tx.query_row(
        &format!(
            "SELECT EXISTS (
                 SELECT 1 FROM {table} WHERE {scope} GROUP BY position HAVING COUNT(*) > 1
             )"
        ),
        scope_values,
        |row| row.get(0),
    )?;
    if tied {
        renumber(tx, target, target.fallback_order)?;
    }
    tx.execute(
        &format!(
            "UPDATE {table}
             SET position = slots.position
             FROM (
                 SELECT id, ROW_NUMBER() OVER (ORDER BY {order}) AS rank
                 FROM {table} WHERE {scope}
             ) AS ranked
             JOIN (
                 SELECT position, ROW_NUMBER() OVER (ORDER BY position) AS rank
                 FROM {table} WHERE {scope}
             ) AS slots ON slots.rank = ranked.rank
             WHERE {table}.id = ranked.id"
        ),
        scope_values,
    )?;
    Ok(())
}

/// `ids`의 행을 그 순서대로 놓는다. 없는 행이나 같은 ID가 두 번 있으면 아무것도 바꾸지 않고 거부한다.
pub(super) fn reorder(
    tx: &Transaction<'_>,
    target: &OrderedTable,
    ids: &[String],
) -> Result<(), StorageError> {
    let unique: HashSet<&str> = ids.iter().map(String::as_str).collect();
    if unique.len() != ids.len() {
        return Err(StorageError::Other("순서가 올바르지 않아요.".into()));
    }
    let mut positions = positions_of(tx, target, ids)?;
    positions.sort_unstable();
    // 번호가 같은 행끼리는 나눠 줘도 순서가 바뀌지 않는다. 번호를 다시 매긴 뒤에 나눈다.
    if positions.windows(2).any(|pair| pair[0] == pair[1]) {
        renumber(tx, target, target.fallback_order)?;
        positions = positions_of(tx, target, ids)?;
        positions.sort_unstable();
    }
    let mut statement = tx.prepare(&format!(
        "UPDATE {} SET position = ?2 WHERE id = ?1",
        target.table
    ))?;
    for (id, position) in ids.iter().zip(positions) {
        statement.execute(params![id, position])?;
    }
    Ok(())
}

fn positions_of(
    tx: &Transaction<'_>,
    target: &OrderedTable,
    ids: &[String],
) -> Result<Vec<i64>, StorageError> {
    let mut statement = tx.prepare(&format!(
        "SELECT position FROM {} WHERE id = ?1 AND {}",
        target.table, target.movable
    ))?;
    ids.iter()
        .map(|id| {
            statement
                .query_row([id], |row| row.get(0))
                .optional()?
                .ok_or(StorageError::NotFound)
        })
        .collect()
}
