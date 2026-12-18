use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, Transaction};

use super::error::StorageError;
use super::notes;
use super::tasks;

/// SQL만으로 처리할 수 없는 데이터 변환이다. SQL과 같은 트랜잭션에서 실행한다.
type AfterMigration = fn(&Transaction<'_>) -> Result<(), StorageError>;

struct Migration {
    version: i64,
    sql: &'static str,
    after: Option<AfterMigration>,
}

/// 적용 순서대로 나열한 마이그레이션이다. 이미 배포된 항목은 수정하지 않고 새 항목을 추가한다.
const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        sql: include_str!("../../migrations/0001_notes.sql"),
        after: None,
    },
    Migration {
        version: 2,
        sql: include_str!("../../migrations/0002_empty_doc.sql"),
        after: None,
    },
    Migration {
        version: 3,
        sql: include_str!("../../migrations/0003_settings.sql"),
        after: None,
    },
    Migration {
        version: 4,
        sql: include_str!("../../migrations/0004_note_index.sql"),
        // 기존 메모의 미리보기, 남은 할 일의 수, 마감일을 문서로부터 채운다.
        after: Some(notes::reindex_all),
    },
    Migration {
        version: 5,
        sql: include_str!("../../migrations/0005_folders_versions_search.sql"),
        // 기존 메모의 검색용 본문을 문서로부터 채운다.
        after: Some(notes::reindex_search_text),
    },
    Migration {
        version: 6,
        sql: include_str!("../../migrations/0006_note_custom_color.sql"),
        after: None,
    },
    Migration {
        version: 7,
        sql: include_str!("../../migrations/0007_note_font.sql"),
        after: None,
    },
    Migration {
        version: 8,
        sql: include_str!("../../migrations/0008_calendar.sql"),
        // 기존 메모의 마감일 문단을 캘린더 색인에 채운다.
        after: Some(tasks::reindex_all),
    },
    Migration {
        version: 9,
        sql: include_str!("../../migrations/0009_note_purge.sql"),
        after: None,
    },
    Migration {
        version: 10,
        sql: include_str!("../../migrations/0010_seneca.sql"),
        after: None,
    },
    Migration {
        version: 11,
        sql: include_str!("../../migrations/0011_note_extra_color.sql"),
        after: None,
    },
    Migration {
        version: 12,
        sql: include_str!("../../migrations/0012_event_anchor_day.sql"),
        after: None,
    },
    Migration {
        version: 13,
        sql: include_str!("../../migrations/0013_note_position.sql"),
        after: None,
    },
    Migration {
        version: 14,
        sql: include_str!("../../migrations/0014_images.sql"),
        after: None,
    },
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

fn has_table(conn: &Connection, name: &str) -> Result<bool, StorageError> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
        [name],
        |row| row.get(0),
    )?)
}

/// DB에 적용된 구조의 버전이다. 마이그레이션을 한 번도 적용하지 않은 DB는 0이다.
pub(super) fn schema_version(conn: &Connection) -> Result<i64, StorageError> {
    if !has_table(conn, "schema_migrations")? {
        return Ok(0);
    }
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?)
}

/// 내용을 공용 폴더로 옮긴 원본에서 `schema_migrations`가 갖는 이름이다.
const MOVED_TABLE: &str = "schema_migrations_moved";

/// 내용을 공용 폴더로 옮겼다는 표시를 하거나 지운다. 메모와 설정은 바꾸지 않는다.
///
/// 공용 폴더를 모르는 이전 버전(v0.3.0까지)은 구조의 버전을 담은 표가 없으면 새 DB로 보고 첫 마이그레이션을 실행한다.
/// 이때 이미 있는 `notes`를 만들려다 실패하여 앱이 시작되지 않는다. 더 높은 버전 번호를 적는 방법은 v0.2.2까지의 버전이
/// 확인하지 않고 열어서 쓰지 않는다. 이전 버전에서 적은 메모가 공용 폴더에 없는 일을 막는다.
pub(super) fn set_moved(conn: &Connection, moved: bool) -> Result<(), StorageError> {
    if has_table(conn, MOVED_TABLE)? == moved {
        return Ok(());
    }
    if moved {
        if schema_version(conn)? > 0 {
            conn.execute_batch(&format!(
                "ALTER TABLE schema_migrations RENAME TO {MOVED_TABLE};"
            ))?;
        }
        return Ok(());
    }
    // 이전 버전이 열려다 실패하면 빈 `schema_migrations`가 남는다.
    conn.execute_batch(&format!(
        "BEGIN IMMEDIATE;
         DROP TABLE IF EXISTS schema_migrations;
         ALTER TABLE {MOVED_TABLE} RENAME TO schema_migrations;
         COMMIT;"
    ))?;
    Ok(())
}

/// 이 앱이 아는 가장 높은 구조의 버전이다.
fn latest_version() -> i64 {
    MIGRATIONS.iter().map(|m| m.version).max().unwrap_or(0)
}

/// 이전 버전의 앱이 만든 DB라 올릴 구조가 남아 있으면 참이다. 새로 만든 빈 DB는 거짓이다.
pub fn needs_upgrade(conn: &Connection) -> Result<bool, StorageError> {
    let current = schema_version(conn)?;
    Ok(current > 0 && current < latest_version())
}

/// 이 앱보다 새로운 버전의 앱이 만든 DB이면 참이다. 모르는 구조에 쓰면 내용이 어긋날 수 있다.
pub fn is_newer(conn: &Connection) -> Result<bool, StorageError> {
    Ok(schema_version(conn)? > latest_version())
}

/// 적용되지 않은 마이그레이션을 버전 순서대로 실행한다. 항목마다 하나의 트랜잭션으로 처리한다.
///
/// 이 앱보다 새로운 버전의 앱이 만든 DB는 열지 않고 오류를 돌려준다. 파일은 바꾸지 않는다.
pub fn migrate(conn: &mut Connection) -> Result<(), StorageError> {
    if is_newer(conn)? {
        return Err(StorageError::Other(
            "메모 저장소가 더 새로운 버전의 pangnote에서 만들어졌어요. 앱을 최신 버전으로 업데이트해 주세요."
                .into(),
        ));
    }
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version     INTEGER PRIMARY KEY,
            applied_at  TEXT    NOT NULL
        ) STRICT;",
    )?;

    let current = schema_version(conn)?;

    for migration in MIGRATIONS.iter().filter(|m| m.version > current) {
        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        if let Some(after) = migration.after {
            after(&tx)?;
        }
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at)
             VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
            [migration.version],
        )?;
        tx.commit()?;
    }
    Ok(())
}
