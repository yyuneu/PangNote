use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};

use super::error::StorageError;

/// 적용 순서대로 나열한 마이그레이션이다. 이미 배포된 항목은 수정하지 않고 새 항목을 추가한다.
const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("../../migrations/0001_notes.sql")),
    (2, include_str!("../../migrations/0002_empty_doc.sql")),
    (3, include_str!("../../migrations/0003_settings.sql")),
];

const BUSY_TIMEOUT: Duration = Duration::from_millis(5000);

/// 쓰기 연결을 열고 영속성 관련 PRAGMA를 설정한다.
pub fn open_write_connection(path: &Path) -> Result<Connection, StorageError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(path)?;
    conn.busy_timeout(BUSY_TIMEOUT)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "FULL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(conn)
}

/// 읽기 전용 연결을 연다. DB 파일은 쓰기 연결이 먼저 생성해야 한다.
pub fn open_read_connection(path: &Path) -> Result<Connection, StorageError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    conn.busy_timeout(BUSY_TIMEOUT)?;
    Ok(conn)
}

/// 적용되지 않은 마이그레이션을 버전 순서대로 실행한다. 항목마다 하나의 트랜잭션으로 처리한다.
pub fn migrate(conn: &mut Connection) -> Result<(), StorageError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version     INTEGER PRIMARY KEY,
            applied_at  TEXT    NOT NULL
        ) STRICT;",
    )?;

    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;

    for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version > current) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at)
             VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
            [version],
        )?;
        tx.commit()?;
    }
    Ok(())
}
