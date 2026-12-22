import { t } from "../i18n";
import { fullDateText, monthDayWeekdayText, WEEKDAY_LABELS } from "../i18n/dates";

/** 요일의 짧은 이름이다. 0은 일요일이다. */
export { WEEKDAY_LABELS };

/** `YYYY-MM-DD` 형식의 로컬 날짜 문자열이다. 마감일은 시각 없이 날짜만 저장한다. */
export type DateString = string;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** 달력에 실제로 존재하는 날짜인지 확인한다. */
export function isValidDateString(value: unknown): value is DateString {
  if (typeof value !== "string") return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 사용자 로컬 시간대 기준의 오늘 날짜를 반환한다. */
export function todayLocal(now: Date = new Date()): DateString {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toDayNumber(date: DateString): number {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`날짜 형식이 올바르지 않다: ${date}`);
  // 날짜만 비교하므로 일광 절약 시간의 영향을 받지 않도록 UTC 자정을 기준으로 계산한다.
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

/** 마감일까지 남은 일수다. 당일은 0, 지난 날짜는 음수다. */
export function daysUntil(due: DateString, today: DateString): number {
  return toDayNumber(due) - toDayNumber(today);
}

/**
 * `D-7`, `D-Day`, `D+2` 형식의 표기를 반환한다. 영어 화면에서는 `7d left`, `Today`, `2d ago`다.
 * 좁은 메모 창의 칩과 목록에 들어가므로 짧게 쓰고, 일정의 날짜에도 쓰므로 마감이라는 말을 넣지 않는다.
 */
export function formatDday(due: DateString, today: DateString): string {
  const diff = daysUntil(due, today);
  if (diff === 0) return t("D-Day");
  return diff > 0 ? t("D-{0}", diff) : t("D+{0}", -diff);
}

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** 날짜를 `M월 D일 (요일)`로 쓴다. 마감일 칩과 캘린더가 함께 쓰는 표기다. */
export function monthDayLabel(date: DateString): string {
  const [year, month, day] = date.split("-").map(Number);
  return monthDayWeekdayText(month, day, weekdayOf(year, month, day));
}

/**
 * 마감일 칩에 표시하는 날짜다. 디자인 시안의 표기를 따른다.
 * 올해의 날짜는 `12월 6일 (일)`, 다른 해의 날짜는 `2027년 1월 3일 (일)`로 표시한다.
 */
export function formatDueDate(due: DateString, today: DateString): string {
  if (!DATE_PATTERN.test(due)) throw new Error(`날짜 형식이 올바르지 않다: ${due}`);
  const [year, month, day] = due.split("-").map(Number);
  if (year === Number(today.slice(0, 4))) return monthDayLabel(due);
  return fullDateText(year, month, day, weekdayOf(year, month, day));
}

/** 마감일이 지났는지, 오늘인지, 남았는지를 나타낸다. 칩의 색상을 정하는 데 사용한다. */
export type DueState = "overdue" | "today" | "upcoming";

export function dueState(due: DateString, today: DateString): DueState {
  const diff = daysUntil(due, today);
  if (diff === 0) return "today";
  return diff < 0 ? "overdue" : "upcoming";
}

/** 다음 로컬 자정까지 남은 시간(ms)이다. 날짜 변경 타이머에 사용한다. */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}
