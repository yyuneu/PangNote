import { clockText, monthDayText, yearMonthDayText } from "./i18n/dates";
import { t } from "./i18n";

/** 시와 분을 `오전/오후 h:mm`으로 쓴다. 시각 표기가 쓰는 유일한 원본이다. */
export function clockLabel(hour: number, minute: number): string {
  return clockText(hour, minute);
}

/** 오전/오후와 시:분으로 시각을 표시한다. 예: `오후 3:36` */
function formatClock(date: Date): string {
  return clockLabel(date.getHours(), date.getMinutes());
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 메모 목록에 표시할 수정 시각을 만든다. 디자인 시안의 형식을 따른다.
 *
 * - 오늘: `오늘 오후 3:36`
 * - 어제: `어제 오후 9:27`
 * - 올해: `1월 26일 오후 6:40`
 * - 그 밖: `2025년 1월 26일`
 */
export function formatUpdatedAt(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  // 날짜가 바뀌는 날의 길이가 24시간이 아닐 수 있으므로 반올림한다.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days === 0) return t("오늘 {0}", formatClock(date));
  if (days === 1) return t("어제 {0}", formatClock(date));

  if (date.getFullYear() === now.getFullYear()) {
    return t("{0} {1}", monthDayText(date.getMonth() + 1, date.getDate()), formatClock(date));
  }
  return yearMonthDayText(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** 날짜와 시각을 모두 표시한다. 버전과 백업처럼 정확한 시점이 필요한 곳에 쓴다. 예: `2026년 1월 26일 오후 6:40` */
export function formatDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const day = yearMonthDayText(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return t("{0} {1}", day, formatClock(date));
}
