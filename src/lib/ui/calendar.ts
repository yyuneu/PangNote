import { type DateString, monthDayLabel, WEEKDAY_LABELS } from "../editor/dday";
import { fullDateText, monthText, shortDayText, yearMonthText } from "../i18n/dates";
import type { NoteColor } from "../ipc/notes";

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
export { WEEKDAY_LABELS };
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

/** 주가 시작하는 요일이다. 0은 일요일, 1은 월요일이다. */
export type WeekStart = 0 | 1;

/** 날짜의 요일이다. 0은 일요일, 6은 토요일이다. */
export function weekdayOf(date: DateString): number {
  return new Date(toUtc(date)).getUTCDay();
}

/** 날짜가 있는 주의 첫날이다. */
export function startOfWeek(date: DateString, weekStart: WeekStart = 0): DateString {
  return addDays(date, -((weekdayOf(date) - weekStart + 7) % 7));
}

/** 주의 시작 요일부터 차례로 놓은 요일 번호다. 월요일부터면 1, 2, …, 6, 0이다. */
export function weekdayOrder(weekStart: WeekStart = 0): number[] {
  return Array.from({ length: 7 }, (_, index) => (index + weekStart) % 7);
}

function daysFrom(start: DateString, count: number, inMonth: (date: Date) => boolean): CalendarDay[] {
  const first = toUtc(start);
  return Array.from({ length: count }, (_, index) => {
    const time = first + index * MS_PER_DAY;
    const date = new Date(time);
    return { date: fromUtc(time), day: date.getUTCDate(), inMonth: inMonth(date), weekday: date.getUTCDay() };
  });
}

/** 한 달의 달력이다. 그 달 1일이 있는 주의 첫날부터 6주, 42칸을 돌려준다. */
export function monthGrid({ year, month }: YearMonth, weekStart: WeekStart = 0): CalendarDay[] {
  const start = startOfWeek(toDateString(year, month, 1), weekStart);
  return daysFrom(
    start,
    CALENDAR_WEEKS * 7,
    (date) => date.getUTCMonth() === month - 1 && date.getUTCFullYear() === year,
  );
}

/** 날짜가 있는 한 주의 일곱 칸이다. */
export function weekGrid(date: DateString, weekStart: WeekStart = 0): CalendarDay[] {
  return daysFrom(startOfWeek(date, weekStart), 7, () => true);
}

/** 날짜를 읽기 좋게 쓴다. 예: 12월 18일 (금) */
export function dayLabel(date: DateString): string {
  return monthDayLabel(date);
}

/** 연도까지 쓴다. 예: 2026년 12월 18일 (금) */
export function fullDayLabel(date: DateString): string {
  const [year, month, day] = date.split("-").map(Number);
  return fullDateText(year, month, day, weekdayOf(date));
}

/** 달력 머리글의 문구다. 예: 2026년 11월 */
export function monthLabel({ year, month }: YearMonth): string {
  return yearMonthText(year, month);
}

/** 달만 쓴다. 작은 달력의 머리글이다. 예: 12월 */
export function shortMonthLabel(date: DateString): string {
  return monthText(Number(date.split("-")[1]));
}

/** 날짜를 짧게 쓴다. 예: 12.18 금 */
export function shortDayLabel(date: DateString): string {
  const [, month, day] = date.split("-").map(Number);
  return shortDayText(month, day, weekdayOf(date));
}

/**
 * 달력에서 키로 옮겨 갈 날짜다. 방향키는 하루와 한 주, Home과 End는 그 주의 처음과 끝,
 * PageUp과 PageDown은 한 달(Shift를 누르면 한 해)이다. 옮기는 키가 아니면 `null`이다.
 */
export function dateAfterKey(key: string, shift: boolean, date: DateString, weekStart: WeekStart = 0): DateString | null {
  switch (key) {
    case "ArrowLeft":
      return addDays(date, -1);
    case "ArrowRight":
      return addDays(date, 1);
    case "ArrowUp":
      return addDays(date, -7);
    case "ArrowDown":
      return addDays(date, 7);
    case "Home":
      return startOfWeek(date, weekStart);
    case "End":
      return addDays(startOfWeek(date, weekStart), 6);
    case "PageUp":
      return shiftMonths(date, shift ? -12 : -1);
    case "PageDown":
      return shiftMonths(date, shift ? 12 : 1);
    default:
      return null;
  }
}

/**
 * 달력의 날짜 칸을 누른 차례를 기억한다. 앞뒤 달의 칸은 첫 클릭에 달이 바뀌어, 두 번 누르기의 나머지를
 * 같은 자리에 새로 놓인 다른 날짜의 칸이 받는다. 그때에도 처음 누른 날짜로 처리하는 데 쓴다.
 */
export class DayClicks {
  /** 마지막으로 고른 날짜다. 두 번 누르기는 칸의 날짜 대신 이 날짜로 처리한다. */
  date: DateString | null = null;
  #moved = false;

  /**
   * 누른 칸의 날짜를 골라야 하는지 알려 준다. `count`는 이어서 누른 횟수(`event.detail`)이고,
   * `moves`는 그 날짜를 고르면 보이는 달이 바뀌는지다.
   * 달이 바뀌지 않았으면 빠르게 이어 누른 다른 칸도 그대로 고른다.
   */
  accept(count: number, date: DateString, moves: boolean): boolean {
    if (count > 1 && this.#moved) return false;
    this.date = date;
    this.#moved = moves;
    return true;
  }
}

/** 날짜 선택기의 날짜 칸 아래에 찍는 점 하나다. 그날의 할 일이나 일정 하나다. */
export interface DayMark {
  color: NoteColor;
  /** 끝낸 할 일이면 점을 흐리게 찍는다. */
  done: boolean;
}

/** 한 칸에 찍는 점의 최대 수다. 칸의 너비에 넘치지 않는 수다. */
export const DAY_MARK_LIMIT = 3;

/** 캘린더의 항목을 날짜별 점으로 묶는다. 한 날짜에 점은 `limit`개까지이고 항목의 차례를 지킨다. */
export function dayMarks(
  items: readonly { date: DateString; color: NoteColor; done: boolean | null }[],
  limit: number = DAY_MARK_LIMIT,
): Map<DateString, DayMark[]> {
  const marks = new Map<DateString, DayMark[]>();
  for (const item of items) {
    const list = marks.get(item.date) ?? [];
    if (list.length >= limit) continue;
    list.push({ color: item.color, done: item.done === true });
    marks.set(item.date, list);
  }
  return marks;
}

/**
 * 창이 좁아 날짜 선택기가 다 들어가지 않을 때 줄이는 비율이다. 들어가면 1이다.
 * 모양을 그대로 두고 크기만 줄여서 시안의 배치가 흐트러지지 않게 한다.
 */
export function fitScale(width: number, height: number, availableWidth: number, availableHeight: number): number {
  if (width <= 0 || height <= 0) return 1;
  const scale = Math.min(1, availableWidth / width, availableHeight / height);
  return Math.max(0.1, Math.floor(scale * 1000) / 1000);
}
