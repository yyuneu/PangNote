//! 설치 파일판과 스토어판이 함께 쓰는 데이터 폴더를 정한다.
//!
//! 스토어판(MSIX)이 `AppData`에 새로 만드는 파일은 앱 전용 공간으로 돌려지고, 스토어판을 지우면 함께 사라진다.
//! 이미 있는 파일은 원래 자리에서 고쳐진다. 그래서 설치 파일판의 폴더를 그대로 쓰면 DB와 `-wal`이 다른 곳에 놓여
//! 내용이 손상될 수 있다. 스토어판은 `AppData` 밖의 공용 폴더를 쓴다.
//!
//! - 공용 폴더에 DB가 있으면 두 판 모두 그 폴더를 쓴다.
//! - 없으면 설치 파일판은 원래 폴더를 그대로 쓴다. 스토어판을 쓰지 않는 사람의 파일은 옮기지 않는다.
//! - 없으면 스토어판은 원래 폴더의 DB와 백업을 공용 폴더로 복사한다. 원본은 지우지 않는다.
//!
//! 앱은 하나만 실행되지만(single instance) 관리자 권한으로 실행한 앱은 알아보지 못하므로, 복사하는 동안 다른
//! 프로세스가 원본을 열고 있지 않은지 파일로도 확인한다.

use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::Connection;

use super::error::StorageError;
use super::{backup, db};

/// 복사하는 동안 쓰는 DB 이름이다. 다 만든 뒤 이름을 바꾸므로, DB가 있으면 복사가 끝난 것이다.
const STAGED_FILE: &str = "moving.db";

/// DB를 둘 폴더를 정한다. 스토어판이 처음 실행되었으면 원래 폴더의 내용을 공용 폴더로 복사한다.
///
/// 공용 폴더를 확인하지 못하면 오류를 돌려준다. 없는 것으로 보고 원래 폴더를 열면 메모가 두 곳으로 나뉜다.
pub fn resolve(
    shared: &Path,
    original: &Path,
    db_name: &str,
    packaged: bool,
) -> Result<PathBuf, StorageError> {
    if shared.join(db_name).try_exists()? {
        return Ok(shared.to_path_buf());
    }
    if !packaged {
        return Ok(original.to_path_buf());
    }
    if original.join(db_name).try_exists()? {
        copy_into(shared, original, db_name)?;
    }
    Ok(shared.to_path_buf())
}

/// 스토어판을 처음 실행해 원래 폴더의 내용을 옮겨야 하는지 여부다.
pub fn needs_move(shared: &Path, original: &Path, db_name: &str) -> bool {
    matches!(shared.join(db_name).try_exists(), Ok(false))
        && matches!(original.join(db_name).try_exists(), Ok(true))
}

/// 백업을 먼저, DB를 마지막에 놓는다. 중간에 끊기면 DB가 없으므로 다음 실행에서 처음부터 다시 한다.
fn copy_into(shared: &Path, original: &Path, db_name: &str) -> Result<(), StorageError> {
    fs::create_dir_all(shared)?;
    backup::copy_all(
        &backup::dir_for(&original.join(db_name)),
        &backup::dir_for(&shared.join(db_name)),
    )?;

    let source = original.join(db_name);
    let staged = shared.join(STAGED_FILE);
    remove_if_exists(&staged)?;
    remove_if_exists(&with_suffix(&staged, "-wal"))?;
    remove_if_exists(&with_suffix(&staged, "-shm"))?;
    let guard = lock_source(&source)?;
    copy_contents(&source, &staged)?;
    // 앱이 갑자기 꺼졌으면 마지막 내용이 아직 `-wal`에만 있다.
    let wal = with_suffix(&source, "-wal");
    if wal.try_exists()? {
        copy_contents(&wal, &with_suffix(&staged, "-wal"))?;
    }
    drop(guard);

    {
        let conn = Connection::open(&staged)?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        // `-wal`의 내용을 DB 파일 하나로 합친다.
        conn.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(()))?;
        if !backup::is_intact(&conn) {
            return Err(StorageError::Other(
                "메모 저장소에 손상된 부분이 있어 옮기지 못했어요. 원래 메모는 그대로 있어요."
                    .into(),
            ));
        }
    }
    OpenOptions::new().write(true).open(&staged)?.sync_all()?;

    // DB 없이 남은 `-wal`은 다른 DB의 것이다. 새 DB에 섞이지 않도록 이름을 바꿔 둔다.
    for suffix in ["-wal", "-shm"] {
        let stale = with_suffix(&shared.join(db_name), suffix);
        if stale.try_exists()? {
            fs::rename(&stale, with_suffix(&stale, ".old"))?;
        }
    }
    // 표시를 먼저 한다. 나중에 하면 그사이 끊겼을 때 이전 버전이 원본을 계속 열어 메모가 두 곳으로 나뉜다.
    // 표시만 하고 끊겼으면 공용 폴더에 DB가 없으므로 다음 실행에서 다시 복사한다.
    mark_moved(&source)?;
    fs::rename(&staged, shared.join(db_name))?;
    Ok(())
}

/// 복사하는 동안 다른 프로세스가 원본에 쓰지 못하게 잡아 둔다. 누가 열고 있으면 오류를 돌려준다.
#[cfg(windows)]
fn lock_source(path: &Path) -> Result<File, StorageError> {
    use std::os::windows::fs::OpenOptionsExt;

    const FILE_SHARE_READ: u32 = 1;
    /// 방금 끝난 앱이나 백신이 파일을 놓기를 기다리는 횟수다.
    const TRIES: u32 = 30;
    let mut tries = 0;
    loop {
        match File::options()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(path)
        {
            Ok(file) => return Ok(file),
            Err(_) if tries < TRIES => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(_) => {
                return Err(StorageError::Other(
                    "다른 pangnote가 메모를 쓰고 있어 옮기지 못했어요. 알림 영역에서 pangnote를 종료한 뒤 다시 실행해 주세요."
                        .into(),
                ));
            }
        }
    }
}

#[cfg(not(windows))]
fn lock_source(path: &Path) -> Result<File, StorageError> {
    Ok(File::open(path)?)
}

/// 원본에 옮겼다는 표시를 해 공용 폴더를 모르는 이전 버전이 열지 못하게 한다(`db::set_moved`).
fn mark_moved(path: &Path) -> Result<(), StorageError> {
    let conn = db::open_write_connection(path)?;
    db::set_moved(&conn, true)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name: OsString = path.as_os_str().to_owned();
    name.push(suffix);
    name.into()
}

fn remove_if_exists(path: &Path) -> Result<(), StorageError> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

/// 파일을 임시 이름으로 복사한 뒤 이름을 바꾼다. 끊긴 복사본이 온전한 파일로 보이지 않게 한다.
pub(super) fn copy_file(from: &Path, to: &Path) -> Result<(), StorageError> {
    let temp = with_suffix(to, ".tmp");
    copy_contents(from, &temp)?;
    fs::rename(&temp, to)?;
    Ok(())
}

/// 내용만 복사한다. 읽기 전용 속성까지 옮기면 복사본을 고치거나 다시 만들 수 없다.
fn copy_contents(from: &Path, to: &Path) -> Result<(), StorageError> {
    let mut target = File::create(to)?;
    std::io::copy(&mut File::open(from)?, &mut target)?;
    target.sync_all()?;
    Ok(())
}
