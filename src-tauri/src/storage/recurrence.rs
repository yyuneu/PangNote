//! 반복 일정의 날짜 계산이다.
//!
//! 반복되는 날짜를 DB에 만들어 두지 않는다. 규칙과 시작일로부터 조회하는 기간의 날짜만 계산한다.
//! 몇 번째 반복인지로 날짜를 바로 구할 수 있으므로, 시작일이 오래되었거나 끝이 없는 반복도 조회하는 기간만큼만 계산한다.

use serde::{Deserialize, Serialize};

use super::dates::{Date, clamped};
use super::error::StorageError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Freq {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

impl Freq {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Daily => "daily",
            Self::Weekly => "weekly",
            Self::Monthly => "monthly",
            Self::Yearly => "yearly",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "daily" => Some(Self::Daily),
            "weekly" => Some(Self::Weekly),
            "monthly" => Some(Self::Monthly),
            "yearly" => Some(Self::Yearly),
            _ => None,
        }
    }
}

/// 반복 규칙이다. 끝나는 조건은 종료일과 횟수 가운데 하나만 둘 수 있고, 둘 다 없으면 계속 반복한다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rule {
    pub freq: Freq,
    /// 반복 간격이다. 2이면 이틀, 2주, 두 달, 2년마다다.
    pub interval: u32,
    /// 매주 반복하는 요일이다. 월요일이 가장 낮은 비트이고 일요일이 일곱 번째 비트다. 0이면 시작일의 요일이다.
    pub weekdays: u8,
    /// 이 날짜까지 반복한다. 이 날짜를 포함한다.
    pub until: Option<Date>,
    /// 이 횟수만큼 반복한다. 시작일의 일정도 한 번으로 센다.
    pub count: Option<u32>,
    /// 매월과 매년 반복에서 날짜를 정하는 기준 일이다. `None`이면 시작일의 일이다.
    /// 짧은 달의 마지막 날에서 나눈 반복이 다음 달부터 원래의 일로 돌아가게 한다.
    pub anchor_day: Option<u32>,
}

pub const MAX_INTERVAL: u32 = 999;
pub const MAX_COUNT: u32 = 999;
/// 한 번의 조회가 한 일정에서 돌려주는 날짜의 최대 수다. 조회 기간이 길어도 계산이 끝없이 이어지지 않는다.
const MAX_OCCURRENCES: usize = 400;

impl Rule {
    pub fn validate(&self, start: Date) -> Result<(), StorageError> {
        let invalid = |message: &str| Err(StorageError::Other(message.into()));
        if !(1..=MAX_INTERVAL).contains(&self.interval) {
            return invalid("반복 간격은 1에서 999 사이로 정해 주세요.");
        }
        if self.weekdays > 0b111_1111 {
            return invalid("반복 요일이 올바르지 않아요.");
        }
        if self.until.is_some() && self.count.is_some() {
            return invalid("종료일과 반복 횟수는 하나만 정할 수 있어요.");
        }
        if self.until.is_some_and(|until| until < start) {
            return invalid("종료일이 시작일보다 빨라요.");
        }
        if self
            .count
            .is_some_and(|count| !(1..=MAX_COUNT).contains(&count))
        {
            return invalid("반복 횟수는 1에서 999 사이로 정해 주세요.");
        }
        Ok(())
    }

    /// 매주 반복하는 요일을 월요일(0)부터 순서대로 돌려준다.
    fn week_days(&self, start: Date) -> Vec<u32> {
        let mask = if self.weekdays == 0 {
            1 << start.weekday()
        } else {
            self.weekdays
        };
        (0..7).filter(|day| mask & (1 << day) != 0).collect()
    }

    /// `index`번째 반복의 날짜다. 0번째가 첫 일정이다.
    ///
    /// 매월과 매년 반복에서 그 달에 없는 날은 그 달의 마지막 날로 한다. 31일은 2월에 28일(윤년은 29일)이 되고,
    /// 2월 29일의 매년 반복은 평년에 2월 28일이 된다. 기준 일(`anchor_day`)이 있으면 시작일의 일 대신 쓴다.
    pub fn nth(&self, start: Date, index: u64) -> Date {
        let interval = i64::from(self.interval);
        let index = index as i64;
        let day = self.anchor_day.unwrap_or(start.day);
        match self.freq {
            Freq::Daily => start.add_days(index * interval),
            Freq::Weekly => {
                let days = self.week_days(start);
                let per_week = days.len() as i64;
                // 시작일보다 앞선 요일은 첫 주에서 건너뛴다.
                let skipped = days.iter().filter(|&&day| day < start.weekday()).count() as i64;
                let position = index + skipped;
                let week_start = start.add_days(-i64::from(start.weekday()));
                let day = days[(position % per_week) as usize];
                week_start.add_days((position / per_week) * interval * 7 + i64::from(day))
            }
            Freq::Monthly => clamped(start.month_index() + index * interval, day),
            Freq::Yearly => clamped(start.month_index() + index * interval * 12, day),
        }
    }

    /// `date`와 같거나 그보다 늦은 첫 반복이 몇 번째인지 구한다. `date`보다 앞선 반복의 수와 같다.
    pub fn index_from(&self, start: Date, date: Date) -> u64 {
        if date <= start {
            return 0;
        }
        let interval = i64::from(self.interval);
        // 답에 가까운 순번을 계산으로 구한 뒤 몇 걸음만 맞춘다.
        let guess = match self.freq {
            Freq::Daily => (date.to_days() - start.to_days() + interval - 1) / interval,
            Freq::Weekly => {
                let days = self.week_days(start);
                let per_week = days.len() as i64;
                let skipped = days.iter().filter(|&&day| day < start.weekday()).count() as i64;
                let week_start = start.add_days(-i64::from(start.weekday()));
                let weeks = (date.to_days() - week_start.to_days()) / 7;
                ((weeks / interval) * per_week - skipped).max(0)
            }
            Freq::Monthly => (date.month_index() - start.month_index()) / interval,
            Freq::Yearly => (date.month_index() - start.month_index()) / (interval * 12),
        };
        let mut index = guess.max(0) as u64;
        while self.nth(start, index) < date {
            index += 1;
        }
        index
    }

    /// 기간 안의 반복을 순번과 함께 돌려준다. 두 끝 날짜를 포함한다.
    pub fn occurrences(&self, start: Date, from: Date, to: Date) -> Vec<(u64, Date)> {
        let mut result = Vec::new();
        let mut index = self.index_from(start, from);
        while result.len() < MAX_OCCURRENCES {
            if self.count.is_some_and(|count| index >= u64::from(count)) {
                break;
            }
            let date = self.nth(start, index);
            if date > to || self.until.is_some_and(|until| date > until) {
                break;
            }
            result.push((index, date));
            index += 1;
        }
        result
    }

    /// `date`가 이 규칙의 반복 날짜인지 확인한다. 맞으면 몇 번째인지 돌려준다.
    pub fn index_of(&self, start: Date, date: Date) -> Option<u64> {
        self.occurrences(start, date, date)
            .first()
            .map(|(index, _)| *index)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(value: &str) -> Date {
        Date::parse(value).unwrap()
    }

    fn rule(freq: Freq) -> Rule {
        Rule {
            freq,
            interval: 1,
            weekdays: 0,
            until: None,
            count: None,
            anchor_day: None,
        }
    }

    fn dates(rule: &Rule, start: &str, from: &str, to: &str) -> Vec<String> {
        rule.occurrences(date(start), date(from), date(to))
            .into_iter()
            .map(|(_, date)| date.to_string())
            .collect()
    }

    const MONDAY: u8 = 1;
    const WEDNESDAY: u8 = 1 << 2;
    const FRIDAY: u8 = 1 << 4;

    #[test]
    fn 매일_반복은_간격만큼_건너뛴다() {
        let daily = rule(Freq::Daily);
        assert_eq!(
            dates(&daily, "2026-12-30", "2026-12-29", "2027-01-02"),
            ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]
        );
        let every_third = Rule {
            interval: 3,
            ..daily
        };
        assert_eq!(
            dates(&every_third, "2026-12-01", "2026-12-05", "2026-12-14"),
            ["2026-12-07", "2026-12-10", "2026-12-13"]
        );
    }

    #[test]
    fn 매주_반복은_요일을_정하지_않으면_시작일의_요일이다() {
        let weekly = rule(Freq::Weekly);
        // 2026-12-18은 금요일이다.
        assert_eq!(
            dates(&weekly, "2026-12-18", "2026-12-01", "2027-01-10"),
            ["2026-12-18", "2026-12-25", "2027-01-01", "2027-01-08"]
        );
    }

    #[test]
    fn 특정_요일_반복은_시작일_이후의_요일만_나온다() {
        let rule = Rule {
            weekdays: MONDAY | WEDNESDAY | FRIDAY,
            ..rule(Freq::Weekly)
        };
        // 수요일에 시작하면 그 주의 월요일은 나오지 않는다.
        assert_eq!(
            dates(&rule, "2026-12-16", "2026-12-14", "2026-12-25"),
            [
                "2026-12-16",
                "2026-12-18",
                "2026-12-21",
                "2026-12-23",
                "2026-12-25"
            ]
        );
        // 시작일의 요일이 고른 요일에 없으면 그 뒤의 첫 요일부터 나온다.
        assert_eq!(
            dates(&rule, "2026-12-15", "2026-12-14", "2026-12-18"),
            ["2026-12-16", "2026-12-18"]
        );
    }

    #[test]
    fn 격주_반복은_시작한_주를_기준으로_한_주씩_건너뛴다() {
        let rule = Rule {
            interval: 2,
            weekdays: MONDAY | FRIDAY,
            ..rule(Freq::Weekly)
        };
        assert_eq!(
            dates(&rule, "2026-12-18", "2026-12-14", "2027-01-17"),
            [
                "2026-12-18",
                "2026-12-28",
                "2027-01-01",
                "2027-01-11",
                "2027-01-15"
            ]
        );
    }

    #[test]
    fn 매월_31일_반복은_짧은_달에_마지막_날로_맞춘다() {
        let monthly = rule(Freq::Monthly);
        assert_eq!(
            dates(&monthly, "2027-01-31", "2027-01-01", "2027-05-31"),
            [
                "2027-01-31",
                "2027-02-28",
                "2027-03-31",
                "2027-04-30",
                "2027-05-31"
            ]
        );
        assert_eq!(
            dates(&monthly, "2027-01-31", "2028-02-01", "2028-02-29"),
            ["2028-02-29"]
        );
        let every_other = Rule {
            interval: 2,
            ..monthly
        };
        assert_eq!(
            dates(&every_other, "2026-12-30", "2026-12-01", "2027-06-30"),
            ["2026-12-30", "2027-02-28", "2027-04-30", "2027-06-30"]
        );
    }

    #[test]
    fn 매년_2월_29일_반복은_평년에_28일이다() {
        let yearly = rule(Freq::Yearly);
        assert_eq!(
            dates(&yearly, "2028-02-29", "2028-01-01", "2032-12-31"),
            [
                "2028-02-29",
                "2029-02-28",
                "2030-02-28",
                "2031-02-28",
                "2032-02-29"
            ]
        );
    }

    #[test]
    fn 기준_일이_있으면_짧은_달_다음에_원래의_일로_돌아간다() {
        let monthly = Rule {
            anchor_day: Some(31),
            ..rule(Freq::Monthly)
        };
        assert_eq!(
            dates(&monthly, "2027-02-28", "2027-02-01", "2027-05-31"),
            ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]
        );
        let yearly = Rule {
            anchor_day: Some(29),
            ..rule(Freq::Yearly)
        };
        assert_eq!(
            dates(&yearly, "2027-02-28", "2027-01-01", "2028-12-31"),
            ["2027-02-28", "2028-02-29"]
        );
    }

    #[test]
    fn 종료일은_그_날짜를_포함한다() {
        let rule = Rule {
            until: Some(date("2026-12-20")),
            ..rule(Freq::Daily)
        };
        assert_eq!(
            dates(&rule, "2026-12-18", "2026-12-01", "2026-12-31"),
            ["2026-12-18", "2026-12-19", "2026-12-20"]
        );
        assert!(dates(&rule, "2026-12-18", "2026-12-21", "2026-12-31").is_empty());
    }

    #[test]
    fn 횟수는_조회하는_기간과_관계없이_처음부터_센다() {
        let rule = Rule {
            count: Some(5),
            weekdays: MONDAY | FRIDAY,
            ..rule(Freq::Weekly)
        };
        // 12-18(금), 12-21(월), 12-25(금), 12-28(월), 01-01(금)까지 다섯 번이다.
        assert_eq!(
            dates(&rule, "2026-12-18", "2026-12-26", "2027-01-31"),
            ["2026-12-28", "2027-01-01"]
        );
        assert!(dates(&rule, "2026-12-18", "2027-01-02", "2027-12-31").is_empty());
    }

    #[test]
    fn 오래전에_시작한_끝없는_반복도_조회하는_기간만_계산한다() {
        let daily = rule(Freq::Daily);
        let found = daily.occurrences(date("1950-01-01"), date("2090-06-01"), date("2090-06-03"));
        assert_eq!(found.len(), 3);
        assert_eq!(found[0].1, date("2090-06-01"));
        assert_eq!(
            found[0].0,
            (date("2090-06-01").to_days() - date("1950-01-01").to_days()) as u64
        );

        let weekly = Rule {
            interval: 2,
            weekdays: WEDNESDAY,
            ..rule(Freq::Weekly)
        };
        let found = weekly.occurrences(date("1950-01-04"), date("2090-06-01"), date("2090-06-30"));
        assert!(found.len() >= 2);
        for (index, day) in &found {
            assert_eq!(day.weekday(), 2);
            assert_eq!(weekly.nth(date("1950-01-04"), *index), *day);
        }
    }

    #[test]
    fn 기간이_길어도_돌려주는_날짜의_수에_상한이_있다() {
        let found = rule(Freq::Daily).occurrences(
            date("2026-01-01"),
            date("2026-01-01"),
            date("2036-01-01"),
        );
        assert_eq!(found.len(), MAX_OCCURRENCES);
    }

    #[test]
    fn 날짜가_반복에_해당하는지와_몇_번째인지_구한다() {
        let rule = Rule {
            weekdays: MONDAY | FRIDAY,
            ..rule(Freq::Weekly)
        };
        let start = date("2026-12-18");
        assert_eq!(rule.index_of(start, date("2026-12-18")), Some(0));
        assert_eq!(rule.index_of(start, date("2026-12-21")), Some(1));
        assert_eq!(rule.index_of(start, date("2026-12-22")), None);
        assert_eq!(rule.index_from(start, date("2026-12-22")), 2);
        assert_eq!(rule.index_from(start, date("2020-01-01")), 0);
    }

    #[test]
    fn 순번으로_구한_날짜는_항상_늘어난다() {
        let rules = [
            rule(Freq::Daily),
            Rule {
                interval: 3,
                weekdays: MONDAY | WEDNESDAY | FRIDAY,
                ..rule(Freq::Weekly)
            },
            rule(Freq::Monthly),
            rule(Freq::Yearly),
        ];
        for rule in rules {
            for start in ["2027-01-31", "2028-02-29", "2026-12-20"] {
                let start = date(start);
                let mut previous = rule.nth(start, 0);
                assert!(previous >= start);
                for index in 1..200 {
                    let current = rule.nth(start, index);
                    assert!(current > previous, "{rule:?} {start} {index}");
                    assert_eq!(rule.index_from(start, current), index);
                    previous = current;
                }
            }
        }
    }

    #[test]
    fn 올바르지_않은_규칙은_거부한다() {
        let start = date("2026-12-18");
        let base = rule(Freq::Weekly);
        assert!(base.validate(start).is_ok());
        assert!(
            Rule {
                interval: 0,
                ..base
            }
            .validate(start)
            .is_err()
        );
        assert!(
            Rule {
                interval: 1000,
                ..base
            }
            .validate(start)
            .is_err()
        );
        assert!(
            Rule {
                weekdays: 0b1000_0000,
                ..base
            }
            .validate(start)
            .is_err()
        );
        assert!(
            Rule {
                until: Some(date("2026-12-17")),
                ..base
            }
            .validate(start)
            .is_err()
        );
        assert!(
            Rule {
                until: Some(date("2026-12-31")),
                count: Some(3),
                ..base
            }
            .validate(start)
            .is_err()
        );
        assert!(
            Rule {
                count: Some(0),
                ..base
            }
            .validate(start)
            .is_err()
        );
    }
}
