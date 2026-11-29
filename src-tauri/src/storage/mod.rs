//! SQLite 기반 로컬 저장소다.
//!
//! 쓰기는 `Writer` 스레드 하나가 직렬로 처리하고, 읽기는 별도의 읽기 전용 연결에서 수행한다.

pub mod db;
mod error;
mod notes;
mod settings;
mod writer;

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

pub use error::StorageError;
pub use notes::{Note, NoteSummary, SaveNote, SaveResult};

use writer::Writer;

pub struct Storage {
    writer: Writer,
    reader: Mutex<Connection>,
}

impl Storage {
    /// DB 파일을 열고 마이그레이션을 적용한 뒤 Writer 스레드를 시작한다.
    pub fn open(path: &Path) -> Result<Self, StorageError> {
        let mut write_conn = db::open_write_connection(path)?;
        db::migrate(&mut write_conn)?;
        let reader = db::open_read_connection(path)?;
        Ok(Self {
            writer: Writer::spawn(write_conn)?,
            reader: Mutex::new(reader),
        })
    }

    pub async fn create_note(&self) -> Result<Note, StorageError> {
        self.writer.create_note().await
    }

    pub async fn save_note(&self, input: SaveNote) -> Result<SaveResult, StorageError> {
        self.writer.save_note(input).await
    }

    pub fn get_note(&self, id: &str) -> Result<Note, StorageError> {
        let reader = self.lock_reader()?;
        notes::get(&reader, id)
    }

    pub fn list_notes(&self, limit: u32, offset: u32) -> Result<Vec<NoteSummary>, StorageError> {
        let reader = self.lock_reader()?;
        notes::list(&reader, limit, offset)
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, StorageError> {
        settings::validate(key, None)?;
        let reader = self.lock_reader()?;
        settings::get(&reader, key)
    }

    pub async fn set_setting(&self, key: String, value: String) -> Result<(), StorageError> {
        settings::validate(&key, Some(&value))?;
        self.writer.set_setting(key, value).await
    }

    /// 대기 중인 쓰기를 모두 처리하고 저장소를 닫는다. 이후의 쓰기 요청은 실패한다.
    pub fn shutdown(&self) {
        self.writer.shutdown();
    }

    fn lock_reader(&self) -> Result<MutexGuard<'_, Connection>, StorageError> {
        self.reader
            .lock()
            .map_err(|_| StorageError::Other("읽기 연결을 사용할 수 없다".into()))
    }
}
