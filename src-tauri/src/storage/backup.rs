//! 로컬 백업이다. PC 안의 폴더에 DB 파일의 사본을 만든다. 서버나 클라우드로 보내지 않는다 (D-19).
//!
//! 사본은 SQLite Online Backup API로 만든다 (D-08). WAL을 쓰는 DB 파일을 그대로 복사하면 일관되지 않은
//! 사본이 생길 수 있기 때문이다. 백업과 복원은 쓰기 스레드 안에서 실행하여 다른 쓰기와 섞이지 않는다.
//! 만든 사본은 무결성을 확인한 뒤에만 백업으로 남긴다.

use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use super::db;
use super::error::StorageError;

/// 자동 백업 파일의 이름 앞부분이다. 지금 백업하기로 만든 백업도 같은 이름을 쓴다.
const BACKUP_PREFIX: &str = "pangnote-";
/// 복원하기 직전의 내용을 남긴 백업의 이름 앞부분이다.
const BEFORE_RESTORE_PREFIX: &str = "before-restore-";
const BACKUP_SUFFIX: &str = ".db";
const TEMP_SUFFIX: &str = ".tmp";

/// 보관하는 백업의 수다. 하루 한 번 만들므로 7일치다.
pub const KEEP_BACKUPS: usize = 7;
/// 보관하는 복원 직전 백업의 수다.
const KEEP_BEFORE_RESTORE: usize = 3;
/// 자동 백업의 간격이다.
pub const BACKUP_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);

/// 다른 연결이 잠그고 있을 때 백업 단계를 다시 시도하는 횟수와 간격이다.
const STEP_RETRIES: u32 = 50;
const STEP_PAUSE: Duration = Duration::from_millis(20);

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BackupKind {
    /// 자동 백업과 지금 백업하기로 만든 백업
    Regular,
    /// 복원하기 직전의 내용
    BeforeRestore,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub file_name: String,
    pub kind: BackupKind,
    /// 만든 시각이다. 유닉스 시간의 밀리초다.
    pub created_ms: u64,
    pub size: u64,
}

/// 백업 파일의 이름이 이 앱이 만든 형식인지 확인한다. 경로 구분자 등이 들어간 이름은 거부한다.
fn kind_of(file_name: &str) -> Option<BackupKind> {
    let stem = file_name.strip_suffix(BACKUP_SUFFIX)?;
    let (kind, stamp) = if let Some(stamp) = stem.strip_prefix(BEFORE_RESTORE_PREFIX) {
        (BackupKind::BeforeRestore, stamp)
    } else {
        (BackupKind::Regular, stem.strip_prefix(BACKUP_PREFIX)?)
    };
    // 형식: YYYYMMDD-HHMMSS-mmm
    let valid = stamp.len() == 19
        && stamp.bytes().enumerate().all(|(i, b)| match i {
            8 | 15 => b == b'-',
            _ => b.is_ascii_digit(),
        });
    valid.then_some(kind)
}

fn backup_name(conn: &Connection, prefix: &str) -> Result<String, StorageError> {
    // 이름의 시각은 UTC다. 이름순이 만든 순서와 같다.
    let stamp: String = conn.query_row(
        "SELECT strftime('%Y%m%d-%H%M%S-', 'now') || substr(strftime('%f', 'now'), 4, 3)",
        [],
        |row| row.get(0),
    )?;
    Ok(format!("{prefix}{stamp}{BACKUP_SUFFIX}"))
}

/// 열린 DB의 사본을 만든다. 사본의 무결성을 확인한 뒤 이름을 바꾸어 남긴다.
fn copy_database(source: &Connection, target: &Path) -> Result<(), StorageError> {
    let temp = target.with_extension(format!("db{TEMP_SUFFIX}"));
    let result = (|| {
        let _ = std::fs::remove_file(&temp);
        let mut destination = Connection::open(&temp)?;
        run_backup(source, &mut destination)?;
        check_integrity(&destination)?;
        drop(destination);
        std::fs::rename(&temp, target)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

/// 원본 전체를 대상으로 복사한다. 잠겨 있으면 잠시 뒤 다시 시도한다.
fn run_backup(source: &Connection, destination: &mut Connection) -> Result<(), StorageError> {
    let backup = Backup::new(source, destination)?;
    let mut retries = 0;
    loop {
        match backup.step(-1)? {
            StepResult::Done => return Ok(()),
            StepResult::More => {}
            StepResult::Busy | StepResult::Locked => {
                retries += 1;
                if retries > STEP_RETRIES {
                    return Err(StorageError::Other(
                        "메모 저장소가 사용 중이라 백업하지 못했어요. 잠시 뒤에 다시 해 주세요."
                            .into(),
                    ));
                }
                thread::sleep(STEP_PAUSE);
            }
            _ => return Err(StorageError::Other("백업하지 못했어요.".into())),
        }
    }
}

fn check_integrity(conn: &Connection) -> Result<(), StorageError> {
    let result: String = conn.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
    if result == "ok" {
        Ok(())
    } else {
        Err(StorageError::Other(
            "백업 파일이 손상되어 있어요. 다른 백업을 골라 주세요.".into(),
        ))
    }
}

/// 백업을 만든다. 쓰기 연결에서 호출한다.
pub fn create(conn: &Connection, dir: &Path) -> Result<BackupInfo, StorageError> {
    create_with_prefix(conn, dir, BACKUP_PREFIX)
}

fn create_with_prefix(
    conn: &Connection,
    dir: &Path,
    prefix: &str,
) -> Result<BackupInfo, StorageError> {
    std::fs::create_dir_all(dir)?;
    let name = backup_name(conn, prefix)?;
    let target = dir.join(&name);
    copy_database(conn, &target)?;
    prune(dir)?;
    info(&target)
}

/// 백업으로 되돌린다. 쓰기 연결에서 호출한다.
///
/// 백업 파일의 무결성을 먼저 확인하고, 지금 내용을 복원 직전 백업으로 남긴 뒤 덮어쓴다.
/// 백업이 이전 버전의 앱에서 만들어졌을 수 있으므로 덮어쓴 뒤 마이그레이션을 적용한다.
pub fn restore(conn: &mut Connection, dir: &Path, file_name: &str) -> Result<(), StorageError> {
    if kind_of(file_name).is_none() {
        return Err(StorageError::Other("백업 파일을 찾을 수 없어요.".into()));
    }
    let path = dir.join(file_name);
    if !path.is_file() {
        return Err(StorageError::NotFound);
    }
    let source = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    check_integrity(&source)?;

    create_with_prefix(conn, dir, BEFORE_RESTORE_PREFIX)?;
    run_backup(&source, conn)?;
    drop(source);
    db::migrate(conn)?;
    Ok(())
}

/// 백업을 최근 것부터 조회한다.
pub fn list(dir: &Path) -> Result<Vec<BackupInfo>, StorageError> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut backups = Vec::new();
    for entry in entries {
        let path = entry?.path();
        if path
            .file_name()
            .and_then(|name| name.to_str())
            .and_then(kind_of)
            .is_some()
        {
            backups.push(info(&path)?);
        }
    }
    // 이름의 시각순이 만든 순서다
    backups.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    Ok(backups)
}

/// 가장 최근 정기 백업에서 지난 시간이다. 백업이 없으면 `None`이다.
pub fn since_last(dir: &Path) -> Result<Option<Duration>, StorageError> {
    let latest = list(dir)?
        .into_iter()
        .find(|backup| backup.kind == BackupKind::Regular);
    Ok(latest.map(|backup| {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        Duration::from_millis(now.saturating_sub(backup.created_ms))
    }))
}

/// 보관 개수를 넘는 오래된 백업과 남은 임시 파일을 지운다. 이 앱이 만든 이름의 파일만 지운다.
fn prune(dir: &Path) -> Result<(), StorageError> {
    let backups = list(dir)?;
    for (kind, keep) in [
        (BackupKind::Regular, KEEP_BACKUPS),
        (BackupKind::BeforeRestore, KEEP_BEFORE_RESTORE),
    ] {
        for old in backups.iter().filter(|b| b.kind == kind).skip(keep) {
            std::fs::remove_file(dir.join(&old.file_name))?;
        }
    }
    Ok(())
}

fn info(path: &Path) -> Result<BackupInfo, StorageError> {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_owned();
    let kind = kind_of(&file_name)
        .ok_or_else(|| StorageError::Other("백업 파일을 찾을 수 없어요.".into()))?;
    let metadata = std::fs::metadata(path)?;
    let created_ms = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default();
    Ok(BackupInfo {
        file_name,
        kind,
        created_ms,
        size: metadata.len(),
    })
}

/// DB 파일이 있는 폴더 안의 백업 폴더다.
pub fn dir_for(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .map(|parent| parent.join("backups"))
        .unwrap_or_else(|| PathBuf::from("backups"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 이_앱이_만든_이름의_백업만_알아본다() {
        assert_eq!(
            kind_of("pangnote-20261129-221530-123.db"),
            Some(BackupKind::Regular)
        );
        assert_eq!(
            kind_of("before-restore-20261129-221530-123.db"),
            Some(BackupKind::BeforeRestore)
        );
        assert_eq!(kind_of("pangnote.db"), None);
        assert_eq!(kind_of("pangnote-20261129-221530-123.db.tmp"), None);
        assert_eq!(kind_of("../pangnote-20261129-221530-123.db"), None);
        assert_eq!(kind_of("pangnote-2026112a-221530-123.db"), None);
    }
}
