//! 일반 일정과 반복 일정이다.
//!
//! 반복 일정은 규칙을 한 행으로 저장하고 날짜마다 행을 만들지 않는다. 한 번만 바꾸거나 지운 것은
//! `event_exceptions`에 원래 날짜를 키로 저장한다. 조회할 때 기간의 날짜를 계산하고 예외를 겹쳐 돌려준다.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use super::dates::{self, Date, clamped};
use super::error::StorageError;
use super::notes::{PRESET_COLORS, changed_one};
use super::recurrence::{Freq, Rule};

const MAX_TITLE_CHARS: usize = 200;
const MAX_DESCRIPTION_CHARS: usize = 2000;
/// 일곱 요일을 모두 고른 값이다.
const ALL_WEEKDAYS: u8 = 0b111_1111;

/// 반복 규칙이다. 화면과 주고받는 모양이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Repeat {
    pub freq: Freq,
    pub interval: u32,
    /// 매주 반복하는 요일이다. 월요일이 1, 일요일이 64인 비트 합이다. 0이면 시작일의 요일이다.
    #[serde(default)]
    pub weekdays: u8,
    /// 이 날짜까지 반복한다. 이 날짜를 포함한다.
    #[serde(default)]
    pub until: Option<String>,
    /// 이 횟수만큼 반복한다.
    #[serde(default)]
    pub count: Option<u32>,
}

/// 일정을 만들거나 고칠 때의 입력이다.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub date: String,
    /// 시작과 끝 시각이다. 둘 다 없으면 종일 일정이다.
    #[serde(default)]
    pub start_time: Option<String>,
    #[serde(default)]
    pub end_time: Option<String>,
    pub color: String,
    /// 연결할 메모다.
    #[serde(default)]
    pub note_id: Option<String>,
    #[serde(default)]
    pub repeat: Option<Repeat>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub title: String,
    pub description: String,
    /// 일정의 날짜다. 반복 일정을 날짜로 조회했으면 그 날짜의 일정이 실제로 놓인 날짜다.
    pub date: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub color: String,
    /// 연결된 메모다. 지운 메모이거나 완전히 지워졌으면 `None`이다.
    pub note_id: Option<String>,
    pub repeat: Option<Repeat>,
    /// 반복 일정을 날짜로 조회했을 때, 규칙이 정한 그 일정의 원래 날짜다.
    pub occurrence: Option<String>,
}

/// 기간 안의 일정 하나다. 반복 일정은 날짜마다 하나씩 나온다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EventInstance {
    pub event_id: String,
    /// 반복 일정이면 규칙이 정한 원래 날짜다.
    pub occurrence: Option<String>,
    pub date: String,
    pub title: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub color: String,
    pub note_id: Option<String>,
}

/// 반복 일정을 고치거나 지울 때의 범위다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    /// 이 일정만
    One,
    /// 이 일정과 이후의 일정
    Following,
    /// 모든 반복 일정
    All,
}

/// DB의 일정 한 행이다.
struct Row {
    id: String,
    title: String,
    description: String,
    date: String,
    start_time: Option<String>,
    end_time: Option<String>,
    color: String,
    note_id: Option<String>,
    repeat: Option<Repeat>,
    /// 매월·매년 반복의 기준 일이다. `None`이면 첫 일정의 날짜의 일이다.
    anchor_day: Option<u32>,
}

// 연결된 메모는 지우지 않은 메모일 때만 돌려준다.
const SELECT: &str =
    "SELECT e.id, e.title, e.description, e.date, e.start_time, e.end_time, e.color,
        n.id, e.freq, e.interval, e.weekdays, e.until_date, e.count, e.anchor_day
     FROM events e
     LEFT JOIN notes n ON n.id = e.note_id AND n.deleted_at IS NULL";

fn read_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Row> {
    let freq: Option<String> = row.get(8)?;
    let repeat = match freq.as_deref().and_then(Freq::parse) {
        Some(freq) => Some(Repeat {
            freq,
            interval: row.get(9)?,
            weekdays: row.get(10)?,
            until: row.get(11)?,
            count: row.get(12)?,
        }),
        None => None,
    };
    Ok(Row {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        date: row.get(3)?,
        start_time: row.get(4)?,
        end_time: row.get(5)?,
        color: row.get(6)?,
        note_id: row.get(7)?,
        repeat,
        anchor_day: row.get(13)?,
    })
}

impl Row {
    fn rule(&self) -> Option<(Rule, Date)> {
        let repeat = self.repeat.as_ref()?;
        let start = Date::parse(&self.date)?;
        let rule = Rule {
            anchor_day: self.anchor_day,
            ..to_rule(repeat)?
        };
        Some((rule, start))
    }

    fn into_event(self) -> Event {
        Event {
            id: self.id,
            title: self.title,
            description: self.description,
            date: self.date,
            start_time: self.start_time,
            end_time: self.end_time,
            color: self.color,
            note_id: self.note_id,
            repeat: self.repeat,
            occurrence: None,
        }
    }
}

fn to_rule(repeat: &Repeat) -> Option<Rule> {
    let until = match &repeat.until {
        Some(until) => Some(Date::parse(until)?),
        None => None,
    };
    Some(Rule {
        freq: repeat.freq,
        interval: repeat.interval,
        weekdays: repeat.weekdays,
        until,
        count: repeat.count,
        anchor_day: None,
    })
}

/// 입력을 확인하고 다듬는다. 제목과 설명의 앞뒤 공백을 지우고 빈 시각은 없는 것으로 본다.
/// 반복 규칙은 첫 일정의 날짜가 정해진 뒤에 `normalize_repeat`로 따로 확인한다.
fn normalize(mut input: EventInput) -> Result<EventInput, StorageError> {
    let invalid = |message: &str| Err(StorageError::Other(message.into()));
    input.title = input.title.trim().to_owned();
    input.description = input.description.trim().to_owned();
    if input.title.is_empty() || input.title.chars().count() > MAX_TITLE_CHARS {
        return invalid("일정의 제목을 적어 주세요. 200자까지 쓸 수 있어요.");
    }
    if input.description.chars().count() > MAX_DESCRIPTION_CHARS {
        return invalid("일정의 설명이 너무 길어요. 2000자까지 쓸 수 있어요.");
    }
    dates::require(&input.date)?;
    input.start_time = input.start_time.filter(|time| !time.is_empty());
    input.end_time = input.end_time.filter(|time| !time.is_empty());
    let times = [&input.start_time, &input.end_time];
    if times
        .into_iter()
        .flatten()
        .any(|time| !dates::is_time(time))
    {
        return invalid("일정의 시각이 올바르지 않아요.");
    }
    match (&input.start_time, &input.end_time) {
        (None, Some(_)) => return invalid("시작 시각 없이 끝 시각만 정할 수는 없어요."),
        (Some(start), Some(end)) if end < start => {
            return invalid("끝 시각이 시작 시각보다 빨라요.");
        }
        _ => {}
    }
    if !PRESET_COLORS.contains(&input.color.as_str()) {
        return invalid("일정의 색이 올바르지 않아요.");
    }
    Ok(input)
}

/// 반복 규칙을 확인하고 다듬는다. `input.date`가 첫 일정의 날짜여야 한다.
///
/// 반복 일정의 한 날을 고칠 때 화면이 보내는 날짜는 그 날의 날짜다. 그 날짜로 규칙을 확인하면
/// 그 일정만 옮겨 둔 요일이 반복하는 요일에 섞이므로, 첫 일정의 날짜를 구한 뒤에 부른다.
fn normalize_repeat(input: &mut EventInput) -> Result<(), StorageError> {
    let date = dates::require(&input.date)?;
    if let Some(repeat) = &mut input.repeat {
        // 요일은 매주 반복에만 쓴다. 요일을 골랐으면 시작일의 요일도 반복하는 날이다.
        if repeat.freq != Freq::Weekly {
            repeat.weekdays = 0;
        } else if repeat.weekdays != 0 && repeat.weekdays <= ALL_WEEKDAYS {
            repeat.weekdays |= 1 << date.weekday();
        }
        // 시작일의 요일만 고른 것은 요일을 따로 고르지 않은 것과 같다. 한 가지 값으로 저장해야
        // 규칙이 바뀌었는지를 값으로 비교할 수 있다.
        if repeat.weekdays == 1 << date.weekday() {
            repeat.weekdays = 0;
        }
        let rule = to_rule(repeat)
            .ok_or_else(|| StorageError::Other("종료일이 올바르지 않아요.".into()))?;
        rule.validate(date)?;
    }
    Ok(())
}

/// 모든 일정의 날짜나 반복의 모양을 바꿀 때 첫 일정의 새 날짜와 기준 일을 정한다.
///
/// `target`은 `index`번째 일정을 화면에서 `moved`일만큼 옮긴 날이다. 이 날에 반드시 일정이 있도록, 이 날에서
/// 간격의 배수만큼 거슬러 올라간 날 가운데 첫 일정을 고른다. 첫 일정에 옮긴 날 수만 더하면 간격이 2 이상인
/// 반복은 쉬는 주로 밀리고, 매월·매년 반복은 달의 길이만큼 어긋난다.
fn first_date(
    row: &Row,
    repeat: &Repeat,
    index: u64,
    target: Date,
    moved: i64,
) -> Result<(Date, Option<u32>), StorageError> {
    let start = dates::require(&row.date)?;
    let earliest = start.add_days(moved);
    // 0은 `normalize_repeat`가 거절한다. 여기에서는 0으로 나누지 않게만 한다.
    let interval = i64::from(repeat.interval.max(1));
    match repeat.freq {
        Freq::Daily => {
            let skipped = (target.to_days() - earliest.to_days()) % interval;
            Ok((earliest.add_days(skipped), None))
        }
        Freq::Weekly => {
            let week = |date: Date| date.to_days() - i64::from(date.weekday());
            let mut date = earliest;
            // 고른 날은 조건을 모두 만족하므로 그 날을 넘어가지 않는다.
            while date < target
                && (repeat.weekdays & (1 << date.weekday()) == 0
                    || (week(target) - week(date)) % (interval * 7) != 0)
            {
                date = date.add_days(1);
            }
            Ok((date, None))
        }
        Freq::Monthly | Freq::Yearly => {
            let months = |freq: Freq, interval: i64| match freq {
                Freq::Monthly => Some(interval),
                Freq::Yearly => Some(interval * 12),
                _ => None,
            };
            let step = months(repeat.freq, interval).unwrap_or(1);
            let old_step = row
                .repeat
                .as_ref()
                .and_then(|old| months(old.freq, i64::from(old.interval)));
            // 날짜를 옮기지 않았으면 짧은 달로 줄어든 날이 아니라 첫 일정의 일을 따른다.
            let day = if moved == 0 && old_step.is_some() && row.anchor_day.is_none() {
                start.day
            } else {
                target.day
            };
            let last = target.month_index();
            let first = match old_step {
                Some(old_step) => last - index as i64 * old_step,
                None => earliest.month_index(),
            };
            let mut month = last - (last - first) / step * step;
            if old_step.is_none() && clamped(month, day) < earliest {
                month += step;
            }
            let date = clamped(month, day);
            Ok((date, (day > date.day).then_some(day)))
        }
    }
}

/// 모든 일정에 적용할 때, 화면에서 바꾸지 않은 값은 반복 일정의 값으로 되돌린다.
///
/// 화면은 그 날만 고친 값을 보여 주고 바꾸지 않은 칸까지 모두 보낸다. 그대로 저장하면 그 날만의 값이 전체를
/// 덮는다. 바꾼 값은 그 날의 예외에서 지워 그 날에도 새 값이 보이게 한다. 시작과 끝 시각은 한 묶음이다.
fn apply_changed_only(
    tx: &Transaction<'_>,
    row: &Row,
    occurrence: Date,
    input: &mut EventInput,
) -> Result<(), StorageError> {
    let occurrence = occurrence.to_string();
    let shown = get(tx, &row.id, Some(&occurrence))?;
    let title = input.title != shown.title;
    let description = input.description != shown.description;
    let time = input.start_time != shown.start_time || input.end_time != shown.end_time;
    let color = input.color != shown.color;
    if !title {
        input.title.clone_from(&row.title);
    }
    if !description {
        input.description.clone_from(&row.description);
    }
    if !time {
        input.start_time.clone_from(&row.start_time);
        input.end_time.clone_from(&row.end_time);
    }
    if !color {
        input.color.clone_from(&row.color);
    }
    tx.execute(
        "UPDATE event_exceptions
         SET date = CASE WHEN ?3 THEN NULL ELSE date END,
             title = CASE WHEN ?4 THEN NULL ELSE title END,
             description = CASE WHEN ?5 THEN NULL ELSE description END,
             time_changed = CASE WHEN ?6 THEN 0 ELSE time_changed END,
             start_time = CASE WHEN ?6 THEN NULL ELSE start_time END,
             end_time = CASE WHEN ?6 THEN NULL ELSE end_time END,
             color = CASE WHEN ?7 THEN NULL ELSE color END
         WHERE event_id = ?1 AND occurrence_date = ?2",
        params![
            row.id,
            occurrence,
            input.date != shown.date,
            title,
            description,
            time,
            color,
        ],
    )?;
    // 바꾼 값이 남지 않은 예외는 둘 이유가 없다.
    tx.execute(
        "DELETE FROM event_exceptions
         WHERE event_id = ?1 AND occurrence_date = ?2 AND deleted = 0 AND time_changed = 0
           AND date IS NULL AND title IS NULL AND description IS NULL AND color IS NULL",
        params![row.id, occurrence],
    )?;
    Ok(())
}

/// 연결할 메모가 있는지 확인한다. 지운 메모에는 연결하지 않는다.
fn require_note(tx: &Transaction<'_>, note_id: Option<&str>) -> Result<(), StorageError> {
    let Some(note_id) = note_id else {
        return Ok(());
    };
    let exists: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM notes WHERE id = ?1 AND deleted_at IS NULL)",
        [note_id],
        |row| row.get(0),
    )?;
    if exists {
        Ok(())
    } else {
        Err(StorageError::NotFound)
    }
}

fn insert(
    tx: &Transaction<'_>,
    id: &str,
    input: &EventInput,
    anchor_day: Option<u32>,
) -> Result<(), StorageError> {
    let repeat = input.repeat.as_ref();
    tx.execute(
        "INSERT INTO events (id, title, description, date, start_time, end_time, color, note_id,
                             freq, interval, weekdays, until_date, count, anchor_day,
                             created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                 strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        params![
            id,
            input.title,
            input.description,
            input.date,
            input.start_time,
            input.end_time,
            input.color,
            input.note_id,
            repeat.map(|repeat| repeat.freq.as_str()),
            repeat.map_or(1, |repeat| repeat.interval),
            repeat.map_or(0, |repeat| repeat.weekdays),
            repeat.and_then(|repeat| repeat.until.as_deref()),
            repeat.and_then(|repeat| repeat.count),
            anchor_day,
        ],
    )?;
    Ok(())
}

fn update_row(
    tx: &Transaction<'_>,
    id: &str,
    input: &EventInput,
    anchor_day: Option<u32>,
) -> Result<(), StorageError> {
    let repeat = input.repeat.as_ref();
    changed_one(tx.execute(
        "UPDATE events
         SET title = ?2, description = ?3, date = ?4, start_time = ?5, end_time = ?6, color = ?7,
             note_id = ?8, freq = ?9, interval = ?10, weekdays = ?11, until_date = ?12, count = ?13,
             anchor_day = ?14, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![
            id,
            input.title,
            input.description,
            input.date,
            input.start_time,
            input.end_time,
            input.color,
            input.note_id,
            repeat.map(|repeat| repeat.freq.as_str()),
            repeat.map_or(1, |repeat| repeat.interval),
            repeat.map_or(0, |repeat| repeat.weekdays),
            repeat.and_then(|repeat| repeat.until.as_deref()),
            repeat.and_then(|repeat| repeat.count),
            anchor_day,
        ],
    )?)
}

fn find(conn: &Connection, id: &str) -> Result<Row, StorageError> {
    conn.query_row(&format!("{SELECT} WHERE e.id = ?1"), [id], read_row)
        .optional()?
        .ok_or(StorageError::NotFound)
}

pub fn create(conn: &mut Connection, input: EventInput) -> Result<Event, StorageError> {
    let mut input = normalize(input)?;
    normalize_repeat(&mut input)?;
    let id = uuid::Uuid::now_v7().to_string();
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    require_note(&tx, input.note_id.as_deref())?;
    insert(&tx, &id, &input, None)?;
    let event = find(&tx, &id)?.into_event();
    tx.commit()?;
    Ok(event)
}

/// 일정을 조회한다. 반복 일정에 날짜(`occurrence`)를 주면 그 날짜의 일정을 돌려준다.
/// 그 일정만 바꾼 값이 있으면 바꾼 값이 들어 있다. 반복 규칙은 전체 일정의 것이다.
pub fn get(conn: &Connection, id: &str, occurrence: Option<&str>) -> Result<Event, StorageError> {
    let row = find(conn, id)?;
    let Some(occurrence) = occurrence.filter(|_| row.repeat.is_some()) else {
        return Ok(row.into_event());
    };
    let date = dates::require(occurrence)?;
    let (rule, start) = row.rule().ok_or(StorageError::NotFound)?;
    rule.index_of(start, date).ok_or(StorageError::NotFound)?;
    let exception = exceptions_between(conn, occurrence, occurrence)?
        .remove(&(row.id.clone(), occurrence.to_owned()));
    if exception
        .as_ref()
        .is_some_and(|exception| exception.deleted)
    {
        return Err(StorageError::NotFound);
    }
    let mut event = row.into_event();
    event.date = occurrence.to_owned();
    event.occurrence = Some(occurrence.to_owned());
    if let Some(exception) = exception {
        exception.overlay(
            &mut event.date,
            &mut event.title,
            &mut event.start_time,
            &mut event.end_time,
            &mut event.color,
        );
        if let Some(description) = exception.description {
            event.description = description;
        }
    }
    Ok(event)
}

/// 일정을 고친다. 반복 일정은 범위에 따라 다르게 고친다.
///
/// - 이 일정만: 그 날짜의 예외로 저장한다. 반복 규칙은 바꾸지 않는다.
/// - 이 일정과 이후: 기존 일정을 그 전날까지로 끝내고, 그 날짜부터의 새 일정을 만든다.
/// - 모든 일정: 일정 자체를 고친다. 화면에서 바꾼 값만 적용하고, 날짜를 옮겼으면 첫 일정의 날짜도 옮긴다.
///
/// 입력의 날짜는 화면에 보인 그 날의 날짜다. 그 일정만 옮겨 둔 날짜일 수 있으므로, 화면에서 옮긴 날 수만
/// 반복에 적용하고 한 번 옮겨 둔 것은 반복의 날짜와 요일에 섞지 않는다.
/// 날짜나 반복 규칙이 바뀌면 원래 날짜를 키로 하는 예외가 맞지 않게 되므로 지운다. 모든 일정을 고칠 때
/// 화면에서 연 날의 예외는 그 날의 새 날짜로 옮겨 남긴다.
pub fn update(
    conn: &mut Connection,
    id: &str,
    occurrence: Option<&str>,
    scope: Scope,
    input: EventInput,
) -> Result<(), StorageError> {
    let mut input = normalize(input)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    require_note(&tx, input.note_id.as_deref())?;
    let row = find(&tx, id)?;
    // 지운 메모와의 연결은 화면에 보이지 않아 입력에 없다. 일정을 고쳐도 그 연결을 끊지 않는다.
    if input.note_id.is_none() {
        input.note_id = hidden_note(&tx, id)?;
    }

    let target = match (&row.repeat, occurrence) {
        (Some(_), Some(occurrence)) => Some(valid_occurrence(&row, occurrence)?),
        _ => None,
    };
    match (target, scope) {
        (Some((occurrence, _)), Scope::One) => {
            // 반복 규칙은 한 번의 일정에 적용하지 않으므로 입력의 규칙은 보지 않는다.
            // 일정과 다른 값만 저장한다. 나중에 모든 일정을 고치면 바꾸지 않은 값은 따라 바뀐다.
            let occurrence = occurrence.to_string();
            let time_changed = input.start_time != row.start_time || input.end_time != row.end_time;
            let differs = |changed: bool, value: &String| changed.then(|| value.clone());
            tx.execute(
                "INSERT INTO event_exceptions
                    (event_id, occurrence_date, deleted, date, title, description,
                     time_changed, start_time, end_time, color)
                 VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT (event_id, occurrence_date) DO UPDATE SET
                    deleted = 0, date = excluded.date, title = excluded.title,
                    description = excluded.description, time_changed = excluded.time_changed,
                    start_time = excluded.start_time, end_time = excluded.end_time,
                    color = excluded.color",
                params![
                    id,
                    occurrence,
                    differs(input.date != occurrence, &input.date),
                    differs(input.title != row.title, &input.title),
                    differs(input.description != row.description, &input.description),
                    time_changed,
                    input.start_time.as_ref().filter(|_| time_changed),
                    input.end_time.as_ref().filter(|_| time_changed),
                    differs(input.color != row.color, &input.color),
                ],
            )?;
        }
        (Some((occurrence, index)), Scope::Following) if index > 0 => {
            // 새 반복은 규칙이 정한 날짜에서 화면에서 옮긴 만큼 옮긴 날에 시작한다.
            // 반복을 없애면 화면에 보인 날짜의 일정 하나가 된다.
            let shown = input.date.clone();
            let mut anchor_day = None;
            if input.repeat.is_some() {
                let moved = moved_days(&tx, id, occurrence, &input.date)?;
                input.date = occurrence.add_days(moved).to_string();
                if moved == 0 {
                    anchor_day = carried_anchor(&row, occurrence, input.repeat.as_ref());
                }
            }
            normalize_repeat(&mut input)?;
            // 횟수로 끝나는 반복에서 횟수를 그대로 두었으면, 앞에서 이미 지나간 횟수를 뺀다.
            if let (Some(old), Some(new)) = (&row.repeat, &mut input.repeat)
                && old.count.is_some()
                && new.count == old.count
            {
                new.count = old
                    .count
                    .map(|count| count.saturating_sub(index as u32).max(1));
            }
            end_before(&tx, id, occurrence)?;
            remove_if_all_deleted(&tx, id)?;
            let new_id = uuid::Uuid::now_v7().to_string();
            insert(&tx, &new_id, &input, anchor_day)?;
            // 이 일정만 다른 날로 옮겨 두었으면 새 반복의 첫 일정도 그 날에 보이게 한다.
            if shown != input.date {
                tx.execute(
                    "INSERT INTO event_exceptions (event_id, occurrence_date, date)
                     VALUES (?1, ?2, ?3)",
                    params![new_id, input.date, shown],
                )?;
            }
        }
        (target, _) => {
            // 화면은 고른 날짜의 일정을 보여 주었다. 그 날짜에서 옮긴 만큼 첫 일정의 날짜를 옮긴다.
            // 반복을 없애면 화면에 보인 날짜의 일정 하나가 남는다.
            let mut anchor_day = None;
            // 예외를 남길 연 날의 원래 날짜와 새 날짜다.
            let mut opened = None;
            // 첫 일정부터 이후를 모두 고치면 일정을 나누지 않고, 새로 시작하는 것처럼 예외를 모두 지운다.
            let restart = target.is_some() && scope == Scope::Following && input.repeat.is_some();
            let shown = input.date.clone();
            if let Some((occurrence, index)) = target
                && input.repeat.is_some()
            {
                let moved = moved_days(&tx, id, occurrence, &input.date)?;
                let target = occurrence.add_days(moved);
                if scope == Scope::All {
                    apply_changed_only(&tx, &row, occurrence, &mut input)?;
                    opened = Some((occurrence.to_string(), target.to_string()));
                }
                // 날짜와 반복의 모양이 그대로면 첫 일정의 날짜와 기준 일도 그대로 둔다.
                if moved == 0 && same_pattern(&input.repeat, &row.repeat) {
                    input.date.clone_from(&row.date);
                    anchor_day = row.anchor_day;
                } else if let Some(repeat) = &mut input.repeat {
                    // 요일을 따로 고르지 않은 매주 반복은 화면에 보인 그 날의 요일에 반복한다.
                    if repeat.freq == Freq::Weekly {
                        repeat.weekdays |= 1 << target.weekday();
                    }
                    let (date, day) = first_date(&row, repeat, index, target, moved)?;
                    input.date = date.to_string();
                    anchor_day = day;
                }
            }
            normalize_repeat(&mut input)?;
            // 날짜를 고르지 않고 일정 자체를 고칠 때도 첫 날짜와 모양이 그대로면 기준 일을 지킨다.
            if target.is_none()
                && input.date == row.date
                && same_pattern(&input.repeat, &row.repeat)
            {
                anchor_day = row.anchor_day;
            }
            let same_dates = input.date == row.date
                && anchor_day == row.anchor_day
                && same_pattern(&input.repeat, &row.repeat);
            update_row(&tx, id, &input, anchor_day)?;
            if restart {
                tx.execute("DELETE FROM event_exceptions WHERE event_id = ?1", [id])?;
                // 첫 일정만 다른 날로 옮겨 두었으면 그 날에 보이게 한다.
                if shown != input.date {
                    tx.execute(
                        "INSERT INTO event_exceptions (event_id, occurrence_date, date)
                         VALUES (?1, ?2, ?3)",
                        params![id, input.date, shown],
                    )?;
                }
            } else if !same_dates {
                // 반복의 날짜가 바뀌면 원래 날짜를 키로 하는 예외가 맞지 않는다.
                let (from, to) = opened.unzip();
                tx.execute(
                    "DELETE FROM event_exceptions WHERE event_id = ?1 AND occurrence_date IS NOT ?2",
                    params![id, from],
                )?;
                // 연 날은 새 날짜를 안다. 그 날만의 값은 전체에 적용하지 않았으므로 지우면 사라진다.
                if let Some(to) = to {
                    tx.execute(
                        "UPDATE event_exceptions SET occurrence_date = ?2 WHERE event_id = ?1",
                        params![id, to],
                    )?;
                    remove_exceptions_after_end(&tx, id)?;
                }
            } else if input.repeat != row.repeat {
                // 끝나는 조건만 바뀌었으면 날짜는 그대로이므로 예외를 남긴다. 새 끝보다 뒤의 예외만 지운다.
                remove_exceptions_after_end(&tx, id)?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

/// 일정을 지운다. 반복 일정은 범위에 따라 그 날짜만, 그 날짜부터, 또는 전부 지운다.
pub fn delete(
    conn: &mut Connection,
    id: &str,
    occurrence: Option<&str>,
    scope: Scope,
) -> Result<(), StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let row = find(&tx, id)?;
    let target = match (&row.repeat, occurrence) {
        (Some(_), Some(occurrence)) => Some(valid_occurrence(&row, occurrence)?),
        _ => None,
    };
    match (target, scope) {
        (Some((occurrence, _)), Scope::One) => {
            tx.execute(
                "INSERT INTO event_exceptions (event_id, occurrence_date, deleted)
                 VALUES (?1, ?2, 1)
                 ON CONFLICT (event_id, occurrence_date) DO UPDATE SET
                    deleted = 1, date = NULL, title = NULL, description = NULL,
                    time_changed = 0, start_time = NULL, end_time = NULL, color = NULL",
                params![id, occurrence.to_string()],
            )?;
            // 끝이 있는 반복에서 남은 일정이 없으면 일정을 지운다. 어디에도 보이지 않는 행을 남기지 않는다.
            if all_deleted(&tx, &row)? {
                changed_one(tx.execute("DELETE FROM events WHERE id = ?1", [id])?)?;
            }
        }
        (Some((occurrence, index)), Scope::Following) if index > 0 => {
            end_before(&tx, id, occurrence)?;
            remove_if_all_deleted(&tx, id)?;
        }
        _ => {
            changed_one(tx.execute("DELETE FROM events WHERE id = ?1", [id])?)?;
        }
    }
    tx.commit()?;
    Ok(())
}

/// 화면에 보인 그 날의 일정에서 입력의 날짜까지 옮긴 날 수다. 그 일정만 옮겨 둔 날짜가 있으면 거기서부터 센다.
fn moved_days(
    tx: &Transaction<'_>,
    id: &str,
    occurrence: Date,
    date: &str,
) -> Result<i64, StorageError> {
    let shown = get(tx, id, Some(&occurrence.to_string()))?.date;
    Ok(dates::require(date)?.to_days() - dates::require(&shown)?.to_days())
}

/// 지운 메모라서 화면에 보이지 않는 메모 연결이다.
fn hidden_note(tx: &Transaction<'_>, id: &str) -> Result<Option<String>, StorageError> {
    Ok(tx
        .query_row(
            "SELECT e.note_id FROM events e
             JOIN notes n ON n.id = e.note_id
             WHERE e.id = ?1 AND n.deleted_at IS NOT NULL",
            [id],
            |row| row.get(0),
        )
        .optional()?)
}

/// 끝이 있는 반복 일정의 모든 날짜를 하나씩 지웠는지 확인한다. 끝이 없는 반복은 항상 남는다.
fn all_deleted(tx: &Transaction<'_>, row: &Row) -> Result<bool, StorageError> {
    let Some((rule, start)) = row.rule() else {
        return Ok(false);
    };
    let total = match (rule.count, rule.until) {
        (Some(count), _) => u64::from(count),
        // 종료일까지의 반복 수는 종료일 다음 날보다 앞선 반복의 수다.
        (None, Some(until)) => rule.index_from(start, until.add_days(1)),
        (None, None) => return Ok(false),
    };
    let deleted: i64 = tx.query_row(
        "SELECT COUNT(*) FROM event_exceptions WHERE event_id = ?1 AND deleted = 1",
        [&row.id],
        |row| row.get(0),
    )?;
    Ok(u64::try_from(deleted).is_ok_and(|deleted| deleted >= total))
}

/// 앞쪽 일정을 하나씩 모두 지운 반복 일정을 지운다. 어디에도 보이지 않는 행을 남기지 않는다.
fn remove_if_all_deleted(tx: &Transaction<'_>, id: &str) -> Result<(), StorageError> {
    let row = find(tx, id)?;
    if all_deleted(tx, &row)? {
        changed_one(tx.execute("DELETE FROM events WHERE id = ?1", [id])?)?;
    }
    Ok(())
}

/// 반복의 날짜를 정하는 모양(주기, 간격, 요일)이 같은지 확인한다. 끝나는 조건은 보지 않는다.
fn same_pattern(a: &Option<Repeat>, b: &Option<Repeat>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => {
            a.freq == b.freq && a.interval == b.interval && a.weekdays == b.weekdays
        }
        (None, None) => true,
        _ => false,
    }
}

/// 반복의 마지막 일정보다 뒤의 예외를 지운다. 끝이 없는 반복은 그대로 둔다.
fn remove_exceptions_after_end(tx: &Transaction<'_>, id: &str) -> Result<(), StorageError> {
    let row = find(tx, id)?;
    let Some((rule, start)) = row.rule() else {
        return Ok(());
    };
    let last = match (rule.count, rule.until) {
        (Some(count), _) => rule.nth(start, u64::from(count.max(1) - 1)),
        (None, Some(until)) => until,
        (None, None) => return Ok(()),
    };
    tx.execute(
        "DELETE FROM event_exceptions WHERE event_id = ?1 AND occurrence_date > ?2",
        params![id, last.to_string()],
    )?;
    Ok(())
}

/// "이 일정과 이후"로 나눈 새 반복이 이어받을 기준 일이다.
///
/// 31일의 매월 반복을 2월 28일에서 나누면 새 반복은 28일에 시작하지만 3월부터는 다시 31일이어야 한다.
/// 날짜를 옮기지 않았고 주기가 같은 매월·매년 반복일 때, 나눈 날이 원래의 일보다 이르면 원래의 일을 남긴다.
fn carried_anchor(row: &Row, occurrence: Date, repeat: Option<&Repeat>) -> Option<u32> {
    let old = row.repeat.as_ref()?;
    let new = repeat?;
    if !matches!(new.freq, Freq::Monthly | Freq::Yearly) || new.freq != old.freq {
        return None;
    }
    let day = row
        .anchor_day
        .or_else(|| Date::parse(&row.date).map(|start| start.day))?;
    (day > occurrence.day).then_some(day)
}

/// 날짜가 이 반복 일정의 날짜인지 확인하고 몇 번째인지 돌려준다.
fn valid_occurrence(row: &Row, occurrence: &str) -> Result<(Date, u64), StorageError> {
    let date = dates::require(occurrence)?;
    let (rule, start) = row.rule().ok_or(StorageError::NotFound)?;
    let index = rule.index_of(start, date).ok_or(StorageError::NotFound)?;
    Ok((date, index))
}

/// 반복 일정을 `occurrence`의 전날까지로 끝낸다. 그 날짜부터의 예외는 지운다.
fn end_before(tx: &Transaction<'_>, id: &str, occurrence: Date) -> Result<(), StorageError> {
    tx.execute(
        "UPDATE events SET until_date = ?2, count = NULL,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![id, occurrence.add_days(-1).to_string()],
    )?;
    tx.execute(
        "DELETE FROM event_exceptions WHERE event_id = ?1 AND occurrence_date >= ?2",
        params![id, occurrence.to_string()],
    )?;
    Ok(())
}

/// 반복 일정 가운데 한 번만 바꾸거나 지운 것이다.
struct Exception {
    deleted: bool,
    date: Option<String>,
    title: Option<String>,
    description: Option<String>,
    time_changed: bool,
    start_time: Option<String>,
    end_time: Option<String>,
    color: Option<String>,
}

impl Exception {
    /// 바꾼 값만 덮어쓴다.
    fn overlay(
        &self,
        date: &mut String,
        title: &mut String,
        start_time: &mut Option<String>,
        end_time: &mut Option<String>,
        color: &mut String,
    ) {
        if let Some(value) = &self.date {
            date.clone_from(value);
        }
        if let Some(value) = &self.title {
            title.clone_from(value);
        }
        if self.time_changed {
            start_time.clone_from(&self.start_time);
            end_time.clone_from(&self.end_time);
        }
        if let Some(value) = &self.color {
            color.clone_from(value);
        }
    }
}

const EXCEPTION_COLUMNS: &str = "event_id, occurrence_date, deleted, date, title, description, time_changed, start_time, end_time, color";

fn read_exception(row: &rusqlite::Row<'_>) -> rusqlite::Result<((String, String), Exception)> {
    Ok((
        (row.get(0)?, row.get(1)?),
        Exception {
            deleted: row.get(2)?,
            date: row.get(3)?,
            title: row.get(4)?,
            description: row.get(5)?,
            time_changed: row.get(6)?,
            start_time: row.get(7)?,
            end_time: row.get(8)?,
            color: row.get(9)?,
        },
    ))
}

/// 원래 날짜가 기간 안에 있는 예외를 일정 ID와 원래 날짜로 찾을 수 있게 돌려준다.
fn exceptions_between(
    conn: &Connection,
    from: &str,
    to: &str,
) -> Result<HashMap<(String, String), Exception>, StorageError> {
    let mut statement = conn.prepare_cached(&format!(
        "SELECT {EXCEPTION_COLUMNS} FROM event_exceptions WHERE occurrence_date BETWEEN ?1 AND ?2"
    ))?;
    let rows = statement.query_map([from, to], read_exception)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 기간 안의 일정을 조회한다. 두 끝 날짜를 포함한다. 반복 일정은 기간에 해당하는 날짜만 계산한다.
pub fn list_range(
    conn: &Connection,
    from: Date,
    to: Date,
) -> Result<Vec<EventInstance>, StorageError> {
    let (from_text, to_text) = (from.to_string(), to.to_string());
    let mut result = Vec::new();

    // 기간 안의 반복하지 않는 일정과, 기간이 끝나기 전에 시작한 반복 일정이다.
    let rows: Vec<Row> = {
        let mut statement = conn.prepare_cached(&format!(
            "{SELECT}
             WHERE (e.freq IS NULL AND e.date BETWEEN ?1 AND ?2)
                OR (e.freq IS NOT NULL AND e.date <= ?2
                    AND (e.until_date IS NULL OR e.until_date >= ?1))"
        ))?;
        let rows = statement.query_map([&from_text, &to_text], read_row)?;
        rows.collect::<Result<_, _>>()?
    };
    let exceptions = exceptions_between(conn, &from_text, &to_text)?;

    let mut repeating: HashMap<String, Row> = HashMap::new();
    for row in rows {
        let Some((rule, start)) = row.rule() else {
            if row.repeat.is_none() {
                result.push(instance(&row, None, None));
            }
            continue;
        };
        for (_, date) in rule.occurrences(start, from, to) {
            let occurrence = date.to_string();
            let exception = exceptions.get(&(row.id.clone(), occurrence.clone()));
            if exception.is_some_and(|exception| exception.deleted) {
                continue;
            }
            let item = instance(&row, Some(occurrence), exception);
            // 다른 날짜로 옮긴 일정은 옮긴 날짜가 기간 안일 때만 나온다.
            if item.date >= from_text && item.date <= to_text {
                result.push(item);
            }
        }
        repeating.insert(row.id.clone(), row);
    }

    // 원래 날짜는 기간 밖이지만 기간 안으로 옮긴 일정이다.
    let moved_in: Vec<((String, String), Exception)> = {
        let mut statement = conn.prepare_cached(&format!(
            "SELECT {EXCEPTION_COLUMNS} FROM event_exceptions
             WHERE deleted = 0 AND date BETWEEN ?1 AND ?2
               AND occurrence_date NOT BETWEEN ?1 AND ?2"
        ))?;
        let rows = statement.query_map([&from_text, &to_text], read_exception)?;
        rows.collect::<Result<_, _>>()?
    };
    for ((event_id, occurrence), exception) in moved_in {
        if !repeating.contains_key(&event_id) {
            let Ok(row) = find(conn, &event_id) else {
                continue;
            };
            repeating.insert(event_id.clone(), row);
        }
        result.push(instance(
            &repeating[&event_id],
            Some(occurrence),
            Some(&exception),
        ));
    }

    result.sort_by(|a, b| {
        (
            &a.date,
            a.start_time.is_some(),
            &a.start_time,
            &a.title,
            &a.event_id,
        )
            .cmp(&(
                &b.date,
                b.start_time.is_some(),
                &b.start_time,
                &b.title,
                &b.event_id,
            ))
    });
    Ok(result)
}

fn instance(row: &Row, occurrence: Option<String>, exception: Option<&Exception>) -> EventInstance {
    let mut item = EventInstance {
        event_id: row.id.clone(),
        date: occurrence.clone().unwrap_or_else(|| row.date.clone()),
        occurrence,
        title: row.title.clone(),
        start_time: row.start_time.clone(),
        end_time: row.end_time.clone(),
        color: row.color.clone(),
        note_id: row.note_id.clone(),
    };
    if let Some(exception) = exception {
        exception.overlay(
            &mut item.date,
            &mut item.title,
            &mut item.start_time,
            &mut item.end_time,
            &mut item.color,
        );
    }
    item
}
