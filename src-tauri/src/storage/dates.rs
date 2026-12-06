//! 달력 날짜 계산이다. 시각과 시간대를 다루지 않고 날짜(`YYYY-MM-DD`)만 다룬다.
//!
//! 날짜를 1970-01-01부터 센 날수로 바꾸어 더하고 빼므로 월말과 윤년을 따로 처리하지 않는다.
//! 변환식은 그레고리력의 400년 주기를 이용한 정수 계산이다.

use super::error::StorageError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Date {
    pub year: i32,
    /// 1부터 12까지다.
    pub month: u32,
    pub day: u32,
}

/// 다룰 수 있는 연도의 범위다. 화면의 날짜 입력과 같다.
const MIN_YEAR: i32 = 1900;
const MAX_YEAR: i32 = 9999;

impl Date {
    /// 실제로 있는 날짜일 때만 만든다.
    pub fn new(year: i32, month: u32, day: u32) -> Option<Self> {
        let valid = (MIN_YEAR..=MAX_YEAR).contains(&year)
            && (1..=12).contains(&month)
            && day >= 1
            && day <= days_in_month(year, month);
        valid.then_some(Self { year, month, day })
    }

    /// `YYYY-MM-DD` 형식의 문자열을 읽는다. 형식이 다르거나 없는 날짜이면 `None`이다.
    pub fn parse(value: &str) -> Option<Self> {
        let bytes = value.as_bytes();
        let shaped = bytes.len() == 10
            && bytes.iter().enumerate().all(|(index, byte)| match index {
                4 | 7 => *byte == b'-',
                _ => byte.is_ascii_digit(),
            });
        if !shaped {
            return None;
        }
        Self::new(
            value[0..4].parse().ok()?,
            value[5..7].parse().ok()?,
            value[8..10].parse().ok()?,
        )
    }

    /// 1970-01-01부터 센 날수다. 그 전의 날짜는 음수다.
    pub fn to_days(self) -> i64 {
        let year = i64::from(self.year) - i64::from(self.month <= 2);
        let era = year.div_euclid(400);
        let year_of_era = year.rem_euclid(400);
        let month = i64::from(self.month);
        let day_of_year =
            (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + i64::from(self.day) - 1;
        let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
        era * 146_097 + day_of_era - 719_468
    }

    pub fn from_days(days: i64) -> Self {
        let shifted = days + 719_468;
        let era = shifted.div_euclid(146_097);
        let day_of_era = shifted.rem_euclid(146_097);
        let year_of_era =
            (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
        let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
        let shifted_month = (5 * day_of_year + 2) / 153;
        let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
        let month = if shifted_month < 10 {
            shifted_month + 3
        } else {
            shifted_month - 9
        };
        let year = year_of_era + era * 400 + i64::from(month <= 2);
        Self {
            year: year as i32,
            month: month as u32,
            day: day as u32,
        }
    }

    pub fn add_days(self, days: i64) -> Self {
        Self::from_days(self.to_days() + days)
    }

    /// 요일이다. 0은 월요일, 6은 일요일이다.
    pub fn weekday(self) -> u32 {
        // 1970-01-01은 목요일이다.
        (self.to_days() + 3).rem_euclid(7) as u32
    }

    /// 0년 1월부터 센 달의 순번이다. 달 단위로 더하고 빼는 데 쓴다.
    pub fn month_index(self) -> i64 {
        i64::from(self.year) * 12 + i64::from(self.month) - 1
    }
}

impl std::fmt::Display for Date {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            formatter,
            "{:04}-{:02}-{:02}",
            self.year, self.month, self.day
        )
    }
}

pub fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => 0,
    }
}

/// 달의 순번과 날로 날짜를 만든다. 그 달에 없는 날이면 그 달의 마지막 날로 한다.
/// 예: 31일을 2월에 맞추면 28일(윤년은 29일)이다.
pub fn clamped(month_index: i64, day: u32) -> Date {
    let year = month_index.div_euclid(12) as i32;
    let month = month_index.rem_euclid(12) as u32 + 1;
    Date {
        year,
        month,
        day: day.min(days_in_month(year, month)),
    }
}

/// 날짜 문자열을 읽는다. 올바르지 않으면 오류다.
pub fn require(value: &str) -> Result<Date, StorageError> {
    Date::parse(value).ok_or_else(|| StorageError::Other("날짜가 올바르지 않아요.".into()))
}

/// `HH:MM` 형식의 시각인지 확인한다.
pub fn is_time(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 5
        && bytes[2] == b':'
        && [0, 1, 3, 4]
            .iter()
            .all(|&index| bytes[index].is_ascii_digit())
        && value[0..2].parse::<u32>().is_ok_and(|hour| hour < 24)
        && value[3..5].parse::<u32>().is_ok_and(|minute| minute < 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(value: &str) -> Date {
        Date::parse(value).unwrap()
    }

    #[test]
    fn 날짜_문자열을_읽고_다시_쓴다() {
        assert_eq!(date("2026-12-18").to_string(), "2026-12-18");
        assert_eq!(Date::parse("2026-2-1"), None);
        assert_eq!(Date::parse("2026-13-01"), None);
        assert_eq!(Date::parse("2026-02-30"), None);
        assert_eq!(Date::parse("2027-02-29"), None);
        assert!(Date::parse("2028-02-29").is_some());
        assert_eq!(Date::parse("1899-12-31"), None);
        assert_eq!(Date::parse("잘못된 값"), None);
    }

    #[test]
    fn 날수로_바꿨다가_되돌리면_같은_날짜다() {
        assert_eq!(date("1970-01-01").to_days(), 0);
        assert_eq!(date("2000-03-01").to_days(), 11_017);
        let mut days = date("1900-01-01").to_days();
        let end = date("2101-01-01").to_days();
        let mut previous = Date::from_days(days - 1);
        while days < end {
            let current = Date::from_days(days);
            assert_eq!(current.to_days(), days);
            assert!(current > previous);
            assert!(Date::new(current.year, current.month, current.day).is_some());
            previous = current;
            days += 1;
        }
    }

    #[test]
    fn 월말과_윤년을_넘겨_날짜를_더한다() {
        assert_eq!(date("2026-12-31").add_days(1), date("2027-01-01"));
        assert_eq!(date("2028-02-28").add_days(1), date("2028-02-29"));
        assert_eq!(date("2027-02-28").add_days(1), date("2027-03-01"));
        assert_eq!(date("2026-03-01").add_days(-1), date("2026-02-28"));
        assert_eq!(date("2100-02-28").add_days(1), date("2100-03-01"));
        assert_eq!(date("2000-02-28").add_days(1), date("2000-02-29"));
    }

    #[test]
    fn 요일은_월요일이_0이다() {
        assert_eq!(date("2026-12-18").weekday(), 4);
        assert_eq!(date("2026-12-20").weekday(), 6);
        assert_eq!(date("2026-12-21").weekday(), 0);
        assert_eq!(date("1970-01-01").weekday(), 3);
    }

    #[test]
    fn 없는_날은_그_달의_마지막_날로_맞춘다() {
        let january = date("2027-01-31").month_index();
        assert_eq!(clamped(january + 1, 31), date("2027-02-28"));
        assert_eq!(clamped(january + 13, 31), date("2028-02-29"));
        assert_eq!(clamped(january + 3, 31), date("2027-04-30"));
        assert_eq!(clamped(january + 12, 31), date("2028-01-31"));
    }

    #[test]
    fn 시각은_시와_분이_범위_안이어야_한다() {
        assert!(is_time("00:00"));
        assert!(is_time("23:59"));
        assert!(!is_time("24:00"));
        assert!(!is_time("9:30"));
        assert!(!is_time("09:60"));
        assert!(!is_time("ab:cd"));
    }
}
