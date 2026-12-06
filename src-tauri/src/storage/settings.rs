use rusqlite::{Connection, OptionalExtension, params};

use super::error::StorageError;

/// 설정 키의 최대 길이다.
const MAX_KEY_LEN: usize = 64;
/// 설정 값의 최대 길이(바이트)다.
const MAX_VALUE_LEN: usize = 4096;

/// 설정 키는 영문 소문자, 숫자, `.`, `_`, `-`만 사용한다.
pub fn validate(key: &str, value: Option<&str>) -> Result<(), StorageError> {
    let key_ok = !key.is_empty()
        && key.len() <= MAX_KEY_LEN
        && key.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-')
        });
    if !key_ok {
        return Err(StorageError::Other("설정 이름이 올바르지 않아요.".into()));
    }
    if value.is_some_and(|value| value.len() > MAX_VALUE_LEN) {
        return Err(StorageError::Other("설정 값이 너무 길어요.".into()));
    }
    Ok(())
}

pub fn get(conn: &Connection, key: &str) -> Result<Option<String>, StorageError> {
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()?)
}

pub fn set(conn: &Connection, key: &str, value: &str) -> Result<(), StorageError> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}
