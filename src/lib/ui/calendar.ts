import type { DateString } from "../editor/dday";

/** 달력 한 칸이다. */
export interface CalendarDay {
  date: DateString;
  day: number;
  /** 보고 있는 달의 날짜인지 여부다. 앞뒤 달의 날짜는 흐리게 표시한다. */
  inMonth: boolean;
  /** 0은 일요일, 6은 토요일이다. */
  weekday: number;
}

export interface YearMonth {
  year: number;
  /** 1부터 12까지다. */
  month: number;
}

/** 달력에 표시하는 주의 수다. 달마다 높이가 바뀌어 아래 버튼이 밀리지 않도록 항상 6주를 그린다. */
export const CALENDAR_WEEKS = 6;
export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
/** 마감일 입력이 허용하는 연도 범위다. */
export const MIN_YEAR = 1900;
export const MAX_YEAR = 9999;

const MS_PER_DAY = 86_400_000;

// 날짜만 다루므로 일광 절약 시간의 영향을 받지 않도록 UTC 자정을 기준으로 계산한다.
function toUtc(date: DateString): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function fromUtc(time: number): DateString {
  const date = new Date(time);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toDateString(year: number, month: number, day: number): DateString {
  return fromUtc(Date.UTC(year, month - 1, day));
}

export function yearMonthOf(date: DateString): YearMonth {
  const [year, month] = date.split("-").map(Number);
  return { year, month };
}

export function addDays(date: DateString, days: number): DateString {
  return fromUtc(toUtc(date) + days * MS_PER_DAY);
}

export function addMonths({ year, month }: YearMonth, months: number): YearMonth {
  const index = year * 12 + (month - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * 날짜를 몇 달 옮긴다. 옮긴 달에 같은 날이 없으면 그 달의 마지막 날로 한다.
 * 예: 1월 31일에서 한 달 뒤는 2월 28일(또는 29일)이다.
 */
export function shiftMonths(date: DateString, months: number): DateString {
  const day = Number(date.split("-")[2]);
  const target = addMonths(yearMonthOf(date), months);
  const lastDay = new Date(Date.UTC(target.year, target.month, 0)).getUTCDate();
  return toDateString(target.year, target.month, Math.min(day, lastDay));
}

export function compareYearMonth(a: YearMonth, b: YearMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

export function isWithinRange(date: DateString): boolean {
  const year = yearMonthOf(date).year;
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

/** 한 달의 달력이다. 그 달 1일이 있는 주의 일요일부터 6주, 42칸을 돌려준다. */
export function monthGrid({ year, month }: YearMonth): CalendarDay[] {
  const first = Date.UTC(year, month - 1, 1);
  const start = first - new Date(first).getUTCDay() * MS_PER_DAY;
  return Array.from({ length: CALENDAR_WEEKS * 7 }, (_, index) => {
    const time = start + index * MS_PER_DAY;
    const date = new Date(time);
    return {
      date: fromUtc(time),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month - 1 && date.getUTCFullYear() === year,
      weekday: index % 7,
    };
  });
}

/** 달력 머리글의 문구다. 예: 2026년 11월 */
export function monthLabel({ year, month }: YearMonth): string {
  return `${year}년 ${month}월`;
}
