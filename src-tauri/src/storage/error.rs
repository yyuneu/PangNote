use std::fmt;

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

use crate::i18n;

/// 저장소 계층의 오류다. 프론트엔드에는 `code`와 `message`로 전달한다.
#[derive(Debug)]
pub enum StorageError {
    /// 대상 메모가 없다.
    NotFound,
    /// 저장 요청의 기준 리비전이 저장된 리비전과 다르다.
    RevisionConflict { current: i64 },
    /// 디스크 용량이 부족하다.
    StorageFull,
    /// Writer 스레드가 종료되어 쓰기 요청을 처리할 수 없다.
    WriterStopped,
    /// 그 밖의 DB 또는 파일 오류다.
    Other(String),
}

impl StorageError {
    pub fn code(&self) -> &'static str {
        match self {
            StorageError::NotFound => "NOT_FOUND",
            StorageError::RevisionConflict { .. } => "REVISION_CONFLICT",
            StorageError::StorageFull => "STORAGE_FULL",
            StorageError::WriterStopped | StorageError::Other(_) => "STORAGE_ERROR",
        }
    }
}

impl fmt::Display for StorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            StorageError::NotFound => {
                f.write_str(i18n::t("찾을 수 없어요. 이미 지웠을 수 있어요."))
            }
            StorageError::RevisionConflict { current } => f.write_str(&i18n::fill(
                "다른 창에서 이 메모를 먼저 고쳤어요. (리비전 {0})",
                &[&current.to_string()],
            )),
            StorageError::StorageFull => f.write_str(i18n::t(
                "디스크 공간이 부족해요. 공간을 비운 뒤 다시 해 주세요.",
            )),
            StorageError::WriterStopped => {
                f.write_str(i18n::t("저장 기능이 멈췄어요. 앱을 다시 시작해 주세요."))
            }
            // 문구는 코드에 한국어로 적혀 있다. 사전에 없는 글(운영체제의 설명 등)은 그대로 보인다.
            StorageError::Other(message) => f.write_str(i18n::t(message)),
        }
    }
}

impl std::error::Error for StorageError {}

impl From<rusqlite::Error> for StorageError {
    fn from(error: rusqlite::Error) -> Self {
        if let rusqlite::Error::SqliteFailure(failure, _) = &error
            && failure.code == rusqlite::ErrorCode::DiskFull
        {
            return StorageError::StorageFull;
        }
        // 오류 메시지에는 SQLite 오류 설명만 포함된다. 메모 본문은 포함되지 않는다.
        StorageError::Other(error.to_string())
    }
}

impl From<std::io::Error> for StorageError {
    fn from(error: std::io::Error) -> Self {
        StorageError::Other(error.to_string())
    }
}

impl Serialize for StorageError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut state = serializer.serialize_struct("StorageError", 3)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        match self {
            StorageError::RevisionConflict { current } => {
                state.serialize_field("currentRevision", current)?
            }
            _ => state.skip_field("currentRevision")?,
        }
        state.end()
    }
}
