//! SQLite 기반 로컬 저장소다.
//!
//! 쓰기는 `Writer` 스레드 하나가 직렬로 처리하고, 읽기는 별도의 읽기 전용 연결에서 수행한다.

mod backup;
mod calendar;
mod dates;
pub mod db;
mod error;
mod events;
mod folders;
mod images;
mod index;
mod location;
mod notes;
mod order;
mod recurrence;
mod seneca;
mod settings;
mod tasks;
mod versions;
mod widgets;
mod windows;
mod writer;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::Connection;

pub use backup::{
    BACKUP_INTERVAL, BackupInfo, BackupKind, KEEP_BACKUPS, RestoreError, latest as latest_backup,
};
pub use calendar::{CalendarItem, ItemKind};
pub use error::StorageError;
pub use events::{Event, EventInput, Repeat, Scope};
pub use folders::Folder;
pub use images::{ImageData, ImageMeta, ImageUsage, KEEP_UNUSED_DAYS, valid_id as valid_image_id};
pub use location::{needs_move, resolve as resolve_data_dir};
pub use notes::{
    CUSTOM_COLORS, DeletedNotes, EXTRA_COLORS, KEEP_DELETED_DAYS, ListFilter, Note, NoteCounts,
    NoteOrder, NoteSummary, NoteView, PRESET_COLORS, SaveNote, SaveResult,
};
pub use recurrence::Freq;
pub use seneca::{
    CustomPaper, CustomPaperInput, HistoryEntry, HistoryInput, KEEP_HISTORY, KEEP_RECENTS,
    PaperRef, PrinterPreset, PrinterPresetInput, SenecaData,
};
pub use tasks::{TaskChange, TaskPatch};
pub use versions::{NoteVersion, NoteVersionDetail};
pub use widgets::{CALENDAR as CALENDAR_WIDGET, SENECA as SENECA_WIDGET, WidgetWindowState};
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
    /// 이전 버전의 앱이 만든 DB이면 구조를 올리기 전에 업데이트 직전 백업을 남긴다.
    pub fn open(path: &Path) -> Result<Self, StorageError> {
        let backup_dir = backup::dir_for(path);
        let mut write_conn = db::open_write_connection(path)?;
        // 공용 폴더로 옮긴 뒤 그 폴더가 없어져 원본을 다시 여는 경우다.
        db::set_moved(&write_conn, false)?;
        backup::before_update(&write_conn, &backup_dir)?;
        db::migrate(&mut write_conn)?;
        let reader = db::open_read_connection(path)?;
        Ok(Self {
            writer: Writer::spawn(write_conn)?,
            reader: Mutex::new(reader),
            backup_dir,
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

    /// 메모를 조회한다. 지운 메모도 조회한다.
    pub fn get_note(&self, id: &str) -> Result<Note, StorageError> {
        let reader = self.lock_reader()?;
        notes::get(&reader, id)
    }

    /// 메모 한 건의 요약을 조회한다. 지운 메모는 찾지 않는다.
    pub fn get_note_summary(&self, id: &str) -> Result<NoteSummary, StorageError> {
        let reader = self.lock_reader()?;
        notes::summary(&reader, id)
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

    /// 목록에 보이는 메모들을 `ids`의 순서대로 놓는다. `from`은 끌 때 보던 목록이다.
    pub async fn reorder_notes(
        &self,
        ids: Vec<String>,
        from: ListFilter,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::reorder(conn, &ids, &from))
            .await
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

    /// 폴더들을 `ids`의 순서대로 놓는다.
    pub async fn reorder_folders(&self, ids: Vec<String>) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| folders::reorder(conn, &ids))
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
    pub async fn restore_backup(&self, file_name: String) -> Result<(), RestoreError> {
        let dir = self.backup_dir.clone();
        self.writer
            .write(move |conn| Ok(backup::restore(conn, &dir, &file_name)))
            .await?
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

    /// 메모를 지운다. 하나라도 지울 수 없으면 아무것도 지우지 않는다. 내용은 보관 기간 동안 남는다.
    /// `reopen`은 지우면서 닫은 메모 창이며, 되돌릴 때 다시 열도록 기록한다.
    pub async fn delete_notes(
        &self,
        ids: Vec<String>,
        reopen: Vec<String>,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| notes::delete(conn, &ids, &reopen))
            .await
    }

    /// 지운 메모를 되돌린다. 실제로 되돌린 메모의 식별자를 돌려준다.
    pub async fn restore_notes(&self, ids: Vec<String>) -> Result<Vec<String>, StorageError> {
        self.writer
            .write(move |conn| notes::restore(conn, &ids))
            .await
    }

    /// 보관 중인 지운 메모를 모두 되돌린다.
    pub async fn restore_deleted_notes(&self) -> Result<Vec<String>, StorageError> {
        self.writer.write(notes::restore_all).await
    }

    /// 보관 중인 지운 메모의 수다.
    pub fn deleted_notes(&self) -> Result<DeletedNotes, StorageError> {
        let reader = self.lock_reader()?;
        notes::deleted_counts(&reader)
    }

    /// 보관 중인 지운 메모를 모두 완전히 지운다. 사용자가 확인한 뒤에만 부른다.
    pub async fn purge_deleted_notes(&self) -> Result<usize, StorageError> {
        self.writer.write(|conn| notes::purge_all(conn)).await
    }

    /// 보관 기간이 지난 메모를 완전히 지운다. 지운 수를 돌려준다.
    pub async fn purge_expired_notes(&self) -> Result<usize, StorageError> {
        self.writer.write(|conn| notes::purge_expired(conn)).await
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

    /// 기간 안의 할 일과 일정을 조회한다. 두 끝 날짜를 포함한다.
    pub fn list_calendar(&self, from: &str, to: &str) -> Result<Vec<CalendarItem>, StorageError> {
        let reader = self.lock_reader()?;
        calendar::list(&reader, from, to)
    }

    /// 일정을 조회한다. 반복 일정에 날짜를 주면 그 날짜의 일정을 돌려준다.
    pub fn get_event(&self, id: &str, occurrence: Option<&str>) -> Result<Event, StorageError> {
        let reader = self.lock_reader()?;
        events::get(&reader, id, occurrence)
    }

    pub async fn create_event(&self, input: EventInput) -> Result<Event, StorageError> {
        self.writer
            .write(move |conn| events::create(conn, input))
            .await
    }

    /// 일정을 고친다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 고친다.
    pub async fn update_event(
        &self,
        id: String,
        occurrence: Option<String>,
        scope: Scope,
        input: EventInput,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| events::update(conn, &id, occurrence.as_deref(), scope, input))
            .await
    }

    /// 일정을 지운다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 지운다.
    pub async fn delete_event(
        &self,
        id: String,
        occurrence: Option<String>,
        scope: Scope,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| events::delete(conn, &id, occurrence.as_deref(), scope))
            .await
    }

    /// 메모의 문단 하나를 바꾸거나 메모의 끝에 할 일을 더한다. `note_id`가 없으면 새 메모에 더한다.
    pub async fn change_task(
        &self,
        note_id: Option<String>,
        block_id: Option<String>,
        change: TaskChange,
    ) -> Result<TaskPatch, StorageError> {
        self.writer
            .write(move |conn| tasks::apply(conn, note_id.as_deref(), block_id.as_deref(), change))
            .await
    }

    pub fn get_widget_window(&self, kind: &str) -> Result<WidgetWindowState, StorageError> {
        let reader = self.lock_reader()?;
        widgets::get(&reader, kind)
    }

    pub async fn set_widget_window_open(
        &self,
        kind: &'static str,
        is_open: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| widgets::set_open(conn, kind, is_open))
            .await
    }

    pub async fn set_widget_window_pinned(
        &self,
        kind: &'static str,
        pinned: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| widgets::set_pinned(conn, kind, pinned))
            .await
    }

    pub async fn set_widget_window_geometry(
        &self,
        kind: &'static str,
        geometry: WindowGeometry,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| widgets::set_geometry(conn, kind, geometry))
            .await
    }

    /// 세네카 계산기가 보관하는 사용자의 자료를 모두 읽는다.
    pub fn load_seneca(&self) -> Result<SenecaData, StorageError> {
        let reader = self.lock_reader()?;
        seneca::load(&reader)
    }

    /// 사용자 용지를 만들거나 고친다. `id`가 없으면 새로 만든다.
    pub async fn save_seneca_paper(
        &self,
        id: Option<String>,
        input: CustomPaperInput,
    ) -> Result<CustomPaper, StorageError> {
        self.writer
            .write(move |conn| seneca::save_paper(conn, id.as_deref(), &input))
            .await
    }

    pub async fn delete_seneca_paper(&self, id: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::delete_paper(conn, &id))
            .await
    }

    /// 인쇄소별 프리셋을 만들거나 고친다. `id`가 없으면 새로 만든다.
    pub async fn save_seneca_preset(
        &self,
        id: Option<String>,
        input: PrinterPresetInput,
    ) -> Result<PrinterPreset, StorageError> {
        self.writer
            .write(move |conn| seneca::save_preset(conn, id.as_deref(), &input))
            .await
    }

    pub async fn delete_seneca_preset(&self, id: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::delete_preset(conn, &id))
            .await
    }

    pub async fn set_seneca_favorite(
        &self,
        target: PaperRef,
        favorite: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::set_favorite(conn, &target, favorite))
            .await
    }

    pub async fn touch_seneca_recent(&self, target: PaperRef) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::touch_recent(conn, &target))
            .await
    }

    pub async fn add_seneca_history(
        &self,
        input: HistoryInput,
    ) -> Result<HistoryEntry, StorageError> {
        self.writer
            .write(move |conn| seneca::add_history(conn, &input))
            .await
    }

    pub async fn rename_seneca_history(
        &self,
        id: String,
        title: String,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::rename_history(conn, &id, &title))
            .await
    }

    pub async fn set_seneca_history_favorite(
        &self,
        id: String,
        favorite: bool,
    ) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::set_history_favorite(conn, &id, favorite))
            .await
    }

    pub async fn delete_seneca_history(&self, id: String) -> Result<(), StorageError> {
        self.writer
            .write(move |conn| seneca::delete_history(conn, &id))
            .await
    }

    /// 준비한 이미지를 저장한다. 같은 이미지가 이미 있으면 그 정보를 준다.
    pub async fn store_image(
        &self,
        id: String,
        image: crate::image::Prepared,
    ) -> Result<ImageMeta, StorageError> {
        self.writer
            .write(move |conn| images::insert(conn, &id, &image))
            .await
    }

    /// 이미 저장된 이미지를 다시 쓰는 것으로 표시하고 그 정보를 준다.
    pub async fn keep_image(&self, id: String) -> Result<ImageMeta, StorageError> {
        self.writer.write(move |conn| images::keep(conn, &id)).await
    }

    pub fn image_meta(&self, id: &str) -> Result<Option<ImageMeta>, StorageError> {
        let reader = self.lock_reader()?;
        images::meta(&reader, id)
    }

    pub fn read_image(&self, id: &str) -> Result<Option<ImageData>, StorageError> {
        let reader = self.lock_reader()?;
        images::read(&reader, id)
    }

    pub fn image_usage(&self) -> Result<ImageUsage, StorageError> {
        let reader = self.lock_reader()?;
        images::usage(&reader)
    }

    /// 어디에서도 쓰지 않는 이미지를 정리하고 지운 수를 준다.
    pub async fn sweep_images(&self) -> Result<usize, StorageError> {
        self.writer.write(images::sweep).await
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
        self.reader.lock().map_err(|_| {
            StorageError::Other("메모를 읽지 못했어요. 앱을 다시 시작해 주세요.".into())
        })
    }
}
