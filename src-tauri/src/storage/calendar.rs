//! 캘린더에 보이는 항목이다. 메모의 마감일 문단과 일반 일정을 한 기간으로 함께 조회한다.

use rusqlite::Connection;
use serde::Serialize;

use super::dates;
use super::error::StorageError;
use super::events;
use super::tasks;

/// 한 번에 조회할 수 있는 가장 긴 기간(날 수)이다. 월 보기는 6주, 주 보기는 한 주를 조회한다.
/// 한 일정이 한 번에 돌려주는 날짜의 상한(`recurrence`의 400개)을 넘지 않게 한다.
const MAX_RANGE_DAYS: i64 = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemKind {
    /// 메모의 마감일 문단이다. 원본은 메모에 있다.
    Task,
    /// 일반 일정이다.
    Event,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarItem {
    pub kind: ItemKind,
    pub date: String,
    pub title: String,
    /// 일정의 색상이다. 할 일은 메모가 보이는 색이다.
    pub color: String,
    /// 할 일의 완료 여부다. 체크박스가 아닌 문단과 일반 일정은 `None`이다.
    pub done: Option<bool>,
    /// 일정의 시작과 끝 시각이다. 종일 일정과 할 일은 `None`이다.
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    /// 할 일이 있는 메모, 또는 일정에 연결된 메모다.
    pub note_id: Option<String>,
    /// 할 일이 있는 메모의 제목이다.
    pub note_title: Option<String>,
    /// 할 일인 문단의 식별자다.
    pub block_id: Option<String>,
    pub event_id: Option<String>,
    /// 반복 일정이면 규칙이 정한 원래 날짜다.
    pub occurrence: Option<String>,
    pub repeats: bool,
}

/// 기간 안의 할 일과 일정을 날짜순으로 조회한다. 두 끝 날짜를 포함한다.
/// 같은 날짜에서는 종일 항목이 먼저 오고, 시각이 있는 일정은 시각순이다.
pub fn list(conn: &Connection, from: &str, to: &str) -> Result<Vec<CalendarItem>, StorageError> {
    let (from_date, to_date) = (dates::require(from)?, dates::require(to)?);
    let days = to_date.to_days() - from_date.to_days();
    if !(0..MAX_RANGE_DAYS).contains(&days) {
        return Err(StorageError::Other("조회 기간이 올바르지 않아요.".into()));
    }

    let mut items: Vec<CalendarItem> = events::list_range(conn, from_date, to_date)?
        .into_iter()
        .map(|event| CalendarItem {
            kind: ItemKind::Event,
            date: event.date,
            title: event.title,
            color: event.color,
            done: None,
            start_time: event.start_time,
            end_time: event.end_time,
            note_id: event.note_id,
            note_title: None,
            block_id: None,
            event_id: Some(event.event_id),
            repeats: event.occurrence.is_some(),
            occurrence: event.occurrence,
        })
        .collect();
    items.extend(
        tasks::list_range(conn, from, to)?
            .into_iter()
            .map(|task| CalendarItem {
                kind: ItemKind::Task,
                date: task.due,
                title: task.title,
                color: task.color,
                done: task.checked,
                start_time: None,
                end_time: None,
                note_id: Some(task.note_id),
                note_title: Some(task.note_title),
                block_id: Some(task.block_id),
                event_id: None,
                occurrence: None,
                repeats: false,
            }),
    );
    // 두 목록은 각각 정렬되어 있다. 안정 정렬이므로 같은 날짜의 종일 항목은 일정, 할 일 순서로 남는다.
    items.sort_by(|a, b| {
        (&a.date, a.start_time.is_some(), &a.start_time).cmp(&(
            &b.date,
            b.start_time.is_some(),
            &b.start_time,
        ))
    });
    Ok(items)
}
