import { t } from "../i18n";
import type { DateString } from "../editor/dday";
import { dayLabel } from "../ui/calendar";
import type { CalendarItem } from "../ipc/calendar";
import { timeLabel } from "./repeat";

/** 일정 창이 다루는 대상이다. 새로 더하거나, 캘린더의 항목 하나를 고친다. */
export type DialogTarget =
  | { type: "new"; date: DateString; kind: "task" | "event" }
  | { type: "edit"; item: CalendarItem };

/** 목록에서 항목을 구분하는 값이다. 반복 일정은 날짜마다 다르다. */
export function itemKey(item: CalendarItem): string {
  return item.kind === "task"
    ? `t:${item.noteId}:${item.blockId}`
    : `e:${item.eventId}:${item.occurrence ?? item.date}`;
}

/** 항목을 날짜별로 묶는다. 받은 순서를 그대로 둔다. */
export function groupByDate(items: CalendarItem[]): Map<DateString, CalendarItem[]> {
  const groups = new Map<DateString, CalendarItem[]>();
  for (const item of items) {
    const group = groups.get(item.date);
    if (group) group.push(item);
    else groups.set(item.date, [item]);
  }
  return groups;
}

/**
 * 달력 한 칸에 보일 항목의 수와 줄여 쓸 나머지의 수다. `slots`는 칸에 들어가는 줄 수다.
 * 다 들어가지 않으면 마지막 줄을 "+N"으로 쓴다.
 */
export function chipLayout(count: number, slots: number): { shown: number; more: number } {
  if (count <= slots) return { shown: count, more: 0 };
  const shown = Math.max(0, slots - 1);
  return { shown, more: count - shown };
}

/** 일정의 시각을 쓴다. 종일 일정은 `null`이다. 예: 오후 2:00 – 오후 3:30 */
export function timeRange(item: Pick<CalendarItem, "startTime" | "endTime">): string | null {
  if (!item.startTime) return null;
  const start = timeLabel(item.startTime);
  return item.endTime && item.endTime !== item.startTime ? `${start} – ${timeLabel(item.endTime)}` : start;
}

/** 할 일 하나의 완료 여부만 바꾼 새 목록이다. 저장소의 응답을 기다리지 않고 화면에 먼저 보인다. */
export function withTaskDone(items: CalendarItem[], noteId: string, blockId: string, done: boolean): CalendarItem[] {
  return items.map((item) =>
    item.kind === "task" && item.noteId === noteId && item.blockId === blockId ? { ...item, done } : item,
  );
}

/** 날짜 칸의 접근성 레이블이다. 메인 캘린더와 미니 달력이 함께 쓴다. 예: 12월 18일 (금), 오늘, Todo 2개 */
export function dayAriaLabel(date: DateString, today: DateString, items: CalendarItem[]): string {
  const summary = daySummary(items);
  return [dayLabel(date), date === today ? t("오늘") : null, summary === "" ? null : summary]
    .filter((part) => part !== null)
    .join(", ");
}

/** 하루의 항목 수를 문장으로 만든다. 화면 읽기 프로그램이 읽는다. 예: 할 일 2개, 일정 1개 */
export function daySummary(items: CalendarItem[]): string {
  const tasks = items.filter((item) => item.kind === "task").length;
  const events = items.length - tasks;
  return [tasks > 0 ? t("Todo {0}개", tasks) : null, events > 0 ? t("일정 {0}개", events) : null]
    .filter((part) => part !== null)
    .join(", ");
}

const NO_ITEMS: CalendarItem[] = [];

/** 하루의 항목을 보이는 순서로 놓는다. 할 일을 먼저, 일정을 다음에 놓는다. */
export function dayItemsOf(byDate: Map<DateString, CalendarItem[]>, date: DateString): CalendarItem[] {
  const list = byDate.get(date) ?? NO_ITEMS;
  if (list.length < 2) return list;
  return [...list.filter((item) => item.kind === "task"), ...list.filter((item) => item.kind === "event")];
}

/** 항목의 이름이다. 비어 있으면 종류에 맞는 말을 쓴다. */
export function itemName(item: Pick<CalendarItem, "title" | "kind">): string {
  return item.title.trim() || (item.kind === "task" ? t("내용 없는 Todo") : t("제목 없음"));
}
