//! 로컬 백업이다. PC 안의 폴더에 DB 파일의 사본을 만든다. 서버나 클라우드로 보내지 않는다 (D-19).
//!
//! 사본은 SQLite Online Backup API로 만든다 (D-08). WAL을 쓰는 DB 파일을 그대로 복사하면 일관되지 않은
//! 사본이 생길 수 있기 때문이다. 백업과 복원은 쓰기 스레드 안에서 실행하여 다른 쓰기와 섞이지 않는다.
//! 정기 백업은 무결성을 확인한 뒤에만 남긴다. 복원 직전과 업데이트 직전의 사본은 확인하지 않고 남긴다.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use super::dates::Date;
use super::db;
use super::error::StorageError;
use super::location::copy_file;
use super::notes;

/// 자동 백업 파일의 이름 앞부분이다. 지금 백업하기로 만든 백업도 같은 이름을 쓴다.
const BACKUP_PREFIX: &str = "pangnote-";
/// 복원하기 직전의 내용을 남긴 백업의 이름 앞부분이다.
const BEFORE_RESTORE_PREFIX: &str = "before-restore-";
/// 업데이트한 앱이 DB 구조를 올리기 직전의 내용을 남긴 백업의 이름 앞부분이다.
const BEFORE_UPDATE_PREFIX: &str = "before-update-";
const BACKUP_SUFFIX: &str = ".db";
const TEMP_SUFFIX: &str = ".tmp";
/// 백업 파일을 읽을 때 SQLite가 옆에 만드는 파일의 이름 뒷부분이다.
const WAL_SUFFIX: &str = "-wal";
const SHM_SUFFIX: &str = "-shm";

/// 늘 남기는 최근 정기 백업의 수다. 하루 한 번 만들므로 7일치다.
pub const KEEP_BACKUPS: usize = 7;
/// 늘 남기는 최근 복원 직전 백업의 수다. 업데이트 직전 백업도 같은 수를 따로 남긴다.
const KEEP_BEFORE_RESTORE: usize = 3;
/// 개수와 상관없이 백업을 남기는 날수다. 정기 백업은 이 기간의 날마다 가장 늦은 것을, 복원 직전과
/// 업데이트 직전 백업은 이 기간에 만든 것을 모두 남긴다.
const KEEP_DAYS: u64 = 7;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;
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
    /// 업데이트한 앱이 DB 구조를 올리기 직전의 내용
    BeforeUpdate,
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

/// 백업으로 되돌리지 못한 이유다.
#[derive(Debug)]
pub struct RestoreError {
    /// 지금 내용을 이미 덮어쓴 뒤에 실패했는지다. 거짓이면 지금 내용은 그대로다.
    pub overwritten: bool,
    pub error: StorageError,
}

impl From<StorageError> for RestoreError {
    fn from(error: StorageError) -> Self {
        Self {
            overwritten: false,
            error,
        }
    }
}

/// 백업 파일의 이름이 이 앱이 만든 형식인지 확인한다. 경로 구분자 등이 들어간 이름은 거부한다.
fn kind_of(file_name: &str) -> Option<BackupKind> {
    parse_name(file_name).map(|(kind, _)| kind)
}

/// 백업 파일의 이름을 종류와 이름 속 시각(`YYYYMMDD-HHMMSS-mmm`)으로 나눈다.
fn parse_name(file_name: &str) -> Option<(BackupKind, &str)> {
    let stem = file_name.strip_suffix(BACKUP_SUFFIX)?;
    let (kind, stamp) = if let Some(stamp) = stem.strip_prefix(BEFORE_RESTORE_PREFIX) {
        (BackupKind::BeforeRestore, stamp)
    } else if let Some(stamp) = stem.strip_prefix(BEFORE_UPDATE_PREFIX) {
        (BackupKind::BeforeUpdate, stamp)
    } else {
        (BackupKind::Regular, stem.strip_prefix(BACKUP_PREFIX)?)
    };
    // 형식: YYYYMMDD-HHMMSS-mmm
    let valid = stamp.len() == 19
        && stamp.bytes().enumerate().all(|(i, b)| match i {
            8 | 15 => b == b'-',
            _ => b.is_ascii_digit(),
        });
    valid.then_some((kind, stamp))
}

/// 이름 속 시각(UTC)을 유닉스 시간의 밀리초로 바꾼다. 날짜나 시각이 올바르지 않으면 `None`이다.
fn stamp_ms(stamp: &str) -> Option<u64> {
    let number = |range: std::ops::Range<usize>| stamp.get(range)?.parse::<u32>().ok();
    let date = Date::new(
        i32::try_from(number(0..4)?).ok()?,
        number(4..6)?,
        number(6..8)?,
    )?;
    let (hour, minute, second, milli) = (
        number(9..11)?,
        number(11..13)?,
        number(13..15)?,
        number(16..19)?,
    );
    if hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let days = u64::try_from(date.to_days()).ok()?;
    let seconds = u64::from(hour * 3600 + minute * 60 + second);
    Some(days * DAY_MS + seconds * 1000 + u64::from(milli))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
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

/// 열린 DB의 사본을 임시 파일에 만든 뒤 이름을 바꾸어 남긴다.
/// `verify`이면 사본의 무결성을 확인하고, 손상되어 있으면 남기지 않는다.
fn copy_database(source: &Connection, target: &Path, verify: bool) -> Result<(), StorageError> {
    let temp = target.with_extension(format!("db{TEMP_SUFFIX}"));
    let result = (|| {
        let _ = std::fs::remove_file(&temp);
        let mut destination = Connection::open(&temp)?;
        run_backup(source, &mut destination)?;
        if verify && !is_intact(&destination) {
            return Err(StorageError::Other(
                "메모 저장소에 손상된 부분이 있어 백업하지 못했어요. 이전 백업은 그대로 있어요."
                    .into(),
            ));
        }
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

/// 무결성 검사를 통과하는지 확인한다. 검사 자체가 실패해도 손상된 것으로 본다.
pub(super) fn is_intact(conn: &Connection) -> bool {
    conn.query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
        .is_ok_and(|result| result == "ok")
}

/// 백업을 만든다. 쓰기 연결에서 호출한다.
pub fn create(conn: &Connection, dir: &Path) -> Result<BackupInfo, StorageError> {
    let target = create_copy(conn, dir, BACKUP_PREFIX, true)?;
    prune(dir, &[&target]);
    info(&target)
}

fn create_copy(
    conn: &Connection,
    dir: &Path,
    prefix: &str,
    verify: bool,
) -> Result<PathBuf, StorageError> {
    std::fs::create_dir_all(dir)?;
    let target = dir.join(backup_name(conn, prefix)?);
    copy_database(conn, &target, verify)?;
    Ok(target)
}

/// 백업으로 되돌린다. 쓰기 연결에서 호출한다.
///
/// 백업 파일의 무결성을 먼저 확인하고, 지금 내용을 복원 직전 백업으로 남긴 뒤 덮어쓴다.
/// 지금 DB가 손상되었을 때도 되돌릴 수 있도록 복원 직전 백업은 무결성을 따지지 않는다. 그 사본을 만들지
/// 못하면 덮어쓰지 않는다. 백업이 이전 버전의 앱에서 만들어졌을 수 있으므로 덮어쓴 뒤 마이그레이션을 적용한다.
/// 이 앱보다 새로운 버전의 앱이 만든 백업은 되돌리지 않는다.
pub fn restore(conn: &mut Connection, dir: &Path, file_name: &str) -> Result<(), RestoreError> {
    let (path, saved) = overwrite(conn, dir, file_name)?;
    db::migrate(conn)
        .and_then(|()| notes::renew_purge_after_restore(conn))
        .map_err(|error| RestoreError {
            overwritten: true,
            error,
        })?;
    // 되돌린 백업 파일과 방금 남긴 사본은 지우지 않는다. 원본을 닫은 뒤에 정리한다.
    prune(dir, &[&path, &saved]);
    Ok(())
}

/// 백업 파일을 확인하고 지금 내용을 덮어쓴다. 되돌린 백업 파일과 복원 직전 백업의 경로를 돌려준다.
/// 실패하면 지금 내용은 그대로다. 덮어쓰는 중의 실패는 SQLite가 되돌린다.
fn overwrite(
    conn: &mut Connection,
    dir: &Path,
    file_name: &str,
) -> Result<(PathBuf, PathBuf), StorageError> {
    if kind_of(file_name).is_none() {
        return Err(StorageError::Other("백업 파일을 찾을 수 없어요.".into()));
    }
    let path = dir.join(file_name);
    if !path.is_file() {
        return Err(StorageError::NotFound);
    }
    let source = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    // 복사가 끊긴 0바이트 파일은 무결성 검사를 통과하는 빈 DB로 열린다. 구조가 없으면 손상된 것으로 본다.
    if !is_intact(&source) || db::schema_version(&source)? < 1 {
        return Err(StorageError::Other(
            "백업 파일이 손상되어 있어요. 다른 백업을 골라 주세요.".into(),
        ));
    }
    // 덮어쓴 뒤에는 되돌릴 수 없으므로 덮어쓰기 전에 확인한다.
    if db::is_newer(&source)? {
        return Err(StorageError::Other(
            "이 백업은 더 새로운 버전의 pangnote에서 만들어졌어요. 앱을 업데이트한 뒤에 되돌려 주세요."
                .into(),
        ));
    }

    let saved = create_copy(conn, dir, BEFORE_RESTORE_PREFIX, false)?;
    run_backup(&source, conn)?;
    Ok((path, saved))
}

/// 업데이트한 앱이 처음 DB를 열 때 구조를 올리기 직전의 내용을 남긴다. 쓰기 연결에서 마이그레이션 전에 호출한다.
///
/// 올릴 구조가 없거나 새로 만든 DB이면 아무것도 하지 않는다. 손상된 DB도 남길 수 있도록 무결성을 따지지
/// 않는다. 사본을 만들지 못하면 오류를 돌려주어, 백업 없이 구조를 올리지 않게 한다.
pub fn before_update(conn: &Connection, dir: &Path) -> Result<(), StorageError> {
    if !db::needs_upgrade(conn)? {
        return Ok(());
    }
    let saved = create_copy(conn, dir, BEFORE_UPDATE_PREFIX, false)?;
    prune(dir, &[&saved]);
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
    // 최근에 만든 것부터 놓는다. 종류마다 이름의 앞부분이 달라 이름으로는 시각순이 되지 않는다.
    backups.sort_by(|a, b| {
        b.created_ms
            .cmp(&a.created_ms)
            .then_with(|| b.file_name.cmp(&a.file_name))
    });
    Ok(backups)
}

/// DB를 열지 못했을 때 알려 줄 가장 최근 정기 백업의 시각(지역 시각)과 백업 폴더다. 없으면 `None`이다.
pub fn latest(db_path: &Path) -> Option<(String, PathBuf)> {
    let dir = dir_for(db_path);
    let backup = list(&dir)
        .ok()?
        .into_iter()
        .find(|backup| backup.kind == BackupKind::Regular)?;
    let seconds = i64::try_from(backup.created_ms / 1000).ok()?;
    let created = Connection::open_in_memory()
        .ok()?
        .query_row(
            "SELECT strftime(?1, ?2, 'unixepoch', 'localtime')",
            rusqlite::params![crate::i18n::t("%Y년 %m월 %d일 %H:%M"), seconds],
            |row| row.get(0),
        )
        .ok()?;
    Some((created, dir))
}

/// 가장 최근 정기 백업에서 지난 시간이다. 백업이 없으면 `None`이다.
///
/// 시계가 잘못 맞춰져 있던 때에 만든 미래 시각의 백업은 보지 않는다. 그 백업 때문에 자동 백업이
/// 그 시각까지 멈추지 않게 한다.
pub fn since_last(dir: &Path) -> Result<Option<Duration>, StorageError> {
    let now = now_ms();
    let latest = list(dir)?
        .into_iter()
        .find(|backup| backup.kind == BackupKind::Regular && backup.created_ms <= now);
    Ok(latest.map(|backup| Duration::from_millis(now - backup.created_ms)))
}

/// 보관 기준을 넘은 오래된 백업과 남은 임시 파일을 지운다. 이 앱이 만든 이름의 파일만 지운다.
///
/// - 정기 백업: 최근 7개와, 최근 7일의 날마다 가장 늦은 백업을 남긴다. 지금 백업하기를 여러 번 눌러도
///   앞선 날의 백업이 밀려나지 않는다.
/// - 복원 직전 백업: 최근 3개와, 최근 7일 안에 만든 것을 남긴다. 여러 번 이어서 되돌려도 처음 되돌리기
///   직전의 내용이 남는다.
/// - 업데이트 직전 백업: 복원 직전 백업과 같은 기준을 따로 센다.
///
/// `protect`의 파일은 지우지 않는다. 정리는 백업의 성공과 상관이 없으므로 지우지 못한 파일은 건너뛴다.
fn prune(dir: &Path, protect: &[&Path]) {
    let Ok(backups) = list(dir) else {
        return;
    };
    let today = now_ms() / DAY_MS;
    let mut days = HashSet::new();
    let (mut regular, mut before_restore, mut before_update) = (0, 0, 0);
    for backup in &backups {
        let day = backup.created_ms / DAY_MS;
        // 미래 시각의 백업도 최근 것으로 본다.
        let recent = today.saturating_sub(day) < KEEP_DAYS;
        let keep = match backup.kind {
            BackupKind::Regular => {
                regular += 1;
                let latest_of_day = days.insert(day);
                regular <= KEEP_BACKUPS || (recent && latest_of_day)
            }
            BackupKind::BeforeRestore => {
                before_restore += 1;
                before_restore <= KEEP_BEFORE_RESTORE || recent
            }
            BackupKind::BeforeUpdate => {
                before_update += 1;
                before_update <= KEEP_BEFORE_RESTORE || recent
            }
        };
        let path = dir.join(&backup.file_name);
        if !keep && !protect.contains(&path.as_path()) {
            let _ = std::fs::remove_file(&path);
        }
    }
    remove_leftover_temps(dir);
}

/// 사본을 만들다 앱이 끝나 남은 임시 파일을 지운다. 정리는 쓰기 스레드에서 사본을 다 만든 뒤에 하므로
/// 이때 남아 있는 임시 파일은 쓰이지 않는다.
///
/// 되돌릴 때 백업 파일을 읽으며 생긴 `-wal`과 `-shm`도 지운다. 다른 도구로 백업을 고쳐 `-wal`에 내용이
/// 있으면 둘 다 남긴다.
fn remove_leftover_temps(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        let is_temp = name
            .strip_suffix(TEMP_SUFFIX)
            .is_some_and(|name| kind_of(name).is_some());
        let is_unused_wal = name
            .strip_suffix(WAL_SUFFIX)
            .or_else(|| name.strip_suffix(SHM_SUFFIX))
            .is_some_and(|name| {
                kind_of(name).is_some()
                    && is_absent_or_empty(&dir.join(format!("{name}{WAL_SUFFIX}")))
            });
        if is_temp || is_unused_wal {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn is_absent_or_empty(path: &Path) -> bool {
    match std::fs::metadata(path) {
        Ok(metadata) => metadata.len() == 0,
        Err(error) => error.kind() == std::io::ErrorKind::NotFound,
    }
}

fn info(path: &Path) -> Result<BackupInfo, StorageError> {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_owned();
    let (kind, stamp) = parse_name(&file_name)
        .ok_or_else(|| StorageError::Other("백업 파일을 찾을 수 없어요.".into()))?;
    let metadata = std::fs::metadata(path)?;
    // 만든 시각은 이름의 시각이다. 파일을 옮기거나 복사해 수정 시각이 바뀌어도 그대로다.
    let created_ms = stamp_ms(stamp)
        .or_else(|| {
            let modified = metadata.modified().ok()?;
            Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
        })
        .unwrap_or_default();
    Ok(BackupInfo {
        file_name,
        kind,
        created_ms,
        size: metadata.len(),
    })
}

/// 백업 파일을 모두 다른 폴더로 복사한다. 같은 이름의 파일이 이미 있으면 건너뛴다.
/// 읽지 못하는 백업 하나 때문에 메모를 옮기지 못하는 일이 없도록 복사하지 못한 파일도 건너뛴다. 원본은 그대로 있다.
pub(super) fn copy_all(from: &Path, to: &Path) -> Result<(), StorageError> {
    let backups = list(from)?;
    if backups.is_empty() {
        return Ok(());
    }
    std::fs::create_dir_all(to)?;
    for backup in backups {
        let target = to.join(&backup.file_name);
        if !target.try_exists()? {
            let _ = copy_file(&from.join(&backup.file_name), &target);
        }
    }
    Ok(())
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
        assert_eq!(
            kind_of("before-update-20261129-221530-123.db"),
            Some(BackupKind::BeforeUpdate)
        );
        assert_eq!(kind_of("pangnote.db"), None);
        assert_eq!(kind_of("pangnote-20261129-221530-123.db.tmp"), None);
        assert_eq!(kind_of("../pangnote-20261129-221530-123.db"), None);
        assert_eq!(kind_of("pangnote-2026112a-221530-123.db"), None);
    }

    #[test]
    fn 이름의_시각을_밀리초로_읽는다() {
        // 2026-11-29T22:15:30.123Z
        assert_eq!(stamp_ms("20261129-221530-123"), Some(1_795_990_530_123));
        assert_eq!(stamp_ms("19700101-000000-000"), Some(0));
        assert_eq!(stamp_ms("20261332-221530-123"), None);
        assert_eq!(stamp_ms("20261129-246030-123"), None);
    }
}
