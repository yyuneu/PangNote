//! SQLite 기반 로컬 저장소다.
//!
//! 쓰기는 `Writer` 스레드 하나가 직렬로 처리하고, 읽기는 별도의 읽기 전용 연결에서 수행한다.

pub mod db;
mod error;
mod index;
mod notes;
mod settings;
mod windows;
mod writer;

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

pub use error::StorageError;
pub use notes::{NOTE_COLORS, Note, NoteCounts, NoteSummary, NoteView, SaveNote, SaveResult};
pub use windows::{NoteWindowState, WindowGeometry};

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
        self.writer.write(notes::create).await
    }

    pub async fn save_note(&self, input: SaveNote) -> Result<SaveResult, StorageError> {
        self.writer
            .write(move |conn| notes::save(conn, &input))
            .await
    }

    /// 메모를 조회한다. 휴지통에 있는 메모도 조회한다.
    pub fn get_note(&self, id: &str) -> Result<Note, StorageError> {
        let reader = self.lock_reader()?;
        notes::get(&reader, id)
    }

    pub fn list_notes(
        &self,
        view: NoteView,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<NoteSummary>, StorageError> {
        let reader = self.lock_reader()?;
        notes::list(&reader, view, limit, offset)
    }

    pub fn count_notes(&self) -> Result<NoteCounts, StorageError> {
        let reader = self.lock_reader()?;
        notes::counts(&reader)
    }

    pub async fn set_note_favorite(&self, id: String, favorite: bool) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::set_favorite(conn, &id, favorite))
            .await
    }

    pub async fn set_note_color(&self, id: String, color: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::set_color(conn, &id, &color))
            .await
    }

    /// 메모를 휴지통으로 옮긴다.
    pub async fn trash_note(&self, id: String) -> Result<(), StorageError> {
        self.writer.write(move |conn| notes::trash(conn, &id)).await
    }

    /// 휴지통의 메모를 되돌린다.
    pub async fn restore_note(&self, id: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::restore(conn, &id))
            .await
    }

    /// 휴지통의 메모를 완전히 지운다.
    pub async fn purge_note(&self, id: String) -> Result<(), StorageError> {
        self.writer.write(move |conn| notes::purge(conn, &id)).await
    }

    pub fn get_note_window(&self, note_id: &str) -> Result<Option<NoteWindowState>, StorageError> {
        let reader = self.lock_reader()?;
        windows::get(&reader, note_id)
    }

    /// 사용자가 닫지 않은 독립 메모 창의 상태를 조회한다.
    pub fn list_open_note_windows(&self) -> Result<Vec<NoteWindowState>, StorageError> {
        let reader = self.lock_reader()?;
        windows::list_open(&reader)
    }

    pub async fn set_note_window_open(
        &self,
        note_id: String,
        is_open: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| windows::set_open(conn, &note_id, is_open))
            .await
    }

    pub async fn set_note_window_pinned(
        &self,
        note_id: String,
        pinned: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| windows::set_pinned(conn, &note_id, pinned))
            .await
    }

    pub async fn set_note_window_geometry(
        &self,
        note_id: String,
        geometry: WindowGeometry,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| windows::set_geometry(conn, &note_id, geometry))
            .await
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, StorageError> {
        settings::validate(key, None)?;
        let reader = self.lock_reader()?;
        settings::get(&reader, key)
    }

    pub async fn set_setting(&self, key: String, value: String) -> Result<(), StorageError> {
        settings::validate(&key, Some(&value))?;
        self.writer
            .write(move |conn| settings::set(conn, &key, &value))
            .await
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
