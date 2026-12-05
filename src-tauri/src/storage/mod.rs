//! SQLite 기반 로컬 저장소다.
//!
//! 쓰기는 `Writer` 스레드 하나가 직렬로 처리하고, 읽기는 별도의 읽기 전용 연결에서 수행한다.

mod backup;
pub mod db;
mod error;
mod folders;
mod index;
mod notes;
mod settings;
mod versions;
mod windows;
mod writer;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::Connection;

pub use backup::{BACKUP_INTERVAL, BackupInfo, BackupKind, KEEP_BACKUPS};
pub use error::StorageError;
pub use folders::Folder;
pub use notes::{
    CUSTOM_COLORS, ListFilter, Note, NoteCounts, NoteSummary, NoteView, PRESET_COLORS, SaveNote,
    SaveResult,
};
pub use versions::{NoteVersion, NoteVersionDetail};
pub use windows::{NoteWindowState, WindowGeometry};

use writer::Writer;

pub struct Storage {
    writer: Writer,
    reader: Mutex<Connection>,
    /// 백업 파일을 두는 폴더다. DB 파일과 같은 폴더 안의 `backups`다.
    backup_dir: PathBuf,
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
            backup_dir: backup::dir_for(path),
        })
    }

    /// 새 메모를 만든다. 폴더를 주면 그 폴더에 만든다.
    pub async fn create_note(&self, folder_id: Option<String>) -> Result<Note, StorageError> {
        self.writer
            .write(move |conn| notes::create(conn, folder_id.as_deref()))
            .await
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
        filter: &ListFilter,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<NoteSummary>, StorageError> {
        let reader = self.lock_reader()?;
        notes::list(&reader, filter, limit, offset)
    }

    /// 메모를 폴더로 옮긴다. `None`이면 폴더에서 뺀다.
    pub async fn set_note_folder(
        &self,
        id: String,
        folder_id: Option<String>,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::set_folder(conn, &id, folder_id.as_deref()))
            .await
    }

    pub fn list_folders(&self) -> Result<Vec<Folder>, StorageError> {
        let reader = self.lock_reader()?;
        folders::list(&reader)
    }

    pub async fn create_folder(&self, name: String, color: String) -> Result<Folder, StorageError> {
        self.writer
            .write(move |conn| folders::create(conn, &name, &color))
            .await
    }

    pub async fn rename_folder(&self, id: String, name: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| folders::rename(conn, &id, &name))
            .await
    }

    pub async fn set_folder_color(&self, id: String, color: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| folders::set_color(conn, &id, &color))
            .await
    }

    /// 폴더를 지운다. 폴더에 있던 메모는 지우지 않는다.
    pub async fn delete_folder(&self, id: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| folders::delete(conn, &id))
            .await
    }

    pub fn list_note_versions(&self, note_id: &str) -> Result<Vec<NoteVersion>, StorageError> {
        let reader = self.lock_reader()?;
        versions::list(&reader, note_id)
    }

    pub fn get_note_version(&self, version_id: i64) -> Result<NoteVersionDetail, StorageError> {
        let reader = self.lock_reader()?;
        versions::get(&reader, version_id)
    }

    /// 메모를 버전의 내용으로 되돌린다. 지금 내용은 버전으로 남긴다.
    pub async fn restore_note_version(
        &self,
        note_id: String,
        version_id: i64,
    ) -> Result<SaveResult, StorageError> {
        self.writer
            .write(move |conn| versions::restore(conn, &note_id, version_id))
            .await
    }

    pub fn backup_dir(&self) -> &Path {
        &self.backup_dir
    }

    /// 지금 백업을 만든다.
    pub async fn create_backup(&self) -> Result<BackupInfo, StorageError> {
        let dir = self.backup_dir.clone();
        self.writer
            .write(move |conn| backup::create(conn, &dir))
            .await
    }

    pub fn list_backups(&self) -> Result<Vec<BackupInfo>, StorageError> {
        backup::list(&self.backup_dir)
    }

    /// 가장 최근 정기 백업에서 지난 시간이다. 백업이 없으면 `None`이다.
    pub fn since_last_backup(&self) -> Result<Option<Duration>, StorageError> {
        backup::since_last(&self.backup_dir)
    }

    /// 백업으로 되돌린다. 지금 내용은 복원 직전 백업으로 남긴다.
    pub async fn restore_backup(&self, file_name: String) -> Result<(), StorageError> {
        let dir = self.backup_dir.clone();
        self.writer
            .write(move |conn| backup::restore(conn, &dir, &file_name))
            .await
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

    /// 메모 본문의 글꼴을 바꾼다. `None`이면 기본 글꼴로 되돌린다. 저장한 값을 돌려준다.
    pub async fn set_note_font(
        &self,
        id: String,
        font: Option<String>,
    ) -> Result<Option<String>, StorageError> {
        self.writer
            .write(move |conn| notes::set_font(conn, &id, font.as_deref()))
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
