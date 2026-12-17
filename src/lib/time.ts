/** 시와 분을 `오전/오후 h:mm`으로 쓴다. 시각 표기가 쓰는 유일한 원본이다. */
export function clockLabel(hour: number, minute: number): string {
  const period = hour < 12 ? "오전" : "오후";
  return `${period} ${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")}`;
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
  if (days === 0) return `오늘 ${formatClock(date)}`;
  if (days === 1) return `어제 ${formatClock(date)}`;

  const monthDay = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  if (date.getFullYear() === now.getFullYear()) return `${monthDay} ${formatClock(date)}`;
  return `${date.getFullYear()}년 ${monthDay}`;
}

/** 날짜와 시각을 모두 표시한다. 버전과 백업처럼 정확한 시점이 필요한 곳에 쓴다. 예: `2026년 1월 26일 오후 6:40` */
export function formatDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${formatClock(date)}`;
}
