import { daysUntil, type DateString } from "../editor/dday";
import { t } from "../i18n";
import { monthDayText, WEEKDAY_LABELS, yearMonthDayText } from "../i18n/dates";
import { clockLabel } from "../time";
import { MAX_REPEAT_COUNT, MAX_REPEAT_INTERVAL, type Repeat, type RepeatFreq } from "../ipc/calendar";
import { addDays, shiftMonths, weekdayOf } from "../ui/calendar";

/** 반복 설정 화면의 값이다. 반복하지 않는 것도 한 가지 선택이다. */
export interface RepeatForm {
  freq: RepeatFreq | "none";
  /** 반복 간격이다. 1 이상이다. */
  interval: number;
  /** 매주 반복하는 요일이다. 월요일이 1, 일요일이 64인 비트 합이다. */
  weekdays: number;
  /** 끝나는 조건이다. 계속 반복, 특정 날짜까지, 정해진 횟수만큼이다. */
  end: "never" | "until" | "count";
  until: DateString;
  count: number;
}

export const FREQ_OPTIONS: { value: RepeatForm["freq"]; label: string }[] = [
  { value: "none", label: t("없음") },
  { value: "daily", label: t("매일") },
  { value: "weekly", label: t("매주") },
  { value: "monthly", label: t("매월") },
  { value: "yearly", label: t("매년") },
];

/** 반복 간격을 쓴다. 예: 2주마다 */
export function intervalLabel(freq: RepeatFreq, interval: number): string {
  switch (freq) {
    case "daily":
      return t("{0}일마다", interval);
    case "weekly":
      return t("{0}주마다", interval);
    case "monthly":
      return t("{0}개월마다", interval);
    case "yearly":
      return t("{0}년마다", interval);
  }
}

/** 요일 버튼의 순서다. 월요일부터 놓는다. 값은 요일의 비트다. */
export const WEEKDAY_BITS = [
  { bit: 1, label: WEEKDAY_LABELS[1] },
  { bit: 2, label: WEEKDAY_LABELS[2] },
  { bit: 4, label: WEEKDAY_LABELS[3] },
  { bit: 8, label: WEEKDAY_LABELS[4] },
  { bit: 16, label: WEEKDAY_LABELS[5] },
  { bit: 32, label: WEEKDAY_LABELS[6] },
  { bit: 64, label: WEEKDAY_LABELS[0] },
] as const;

const DEFAULT_COUNT = 10;

/** 날짜의 요일에 해당하는 비트다. 월요일이 1이다. */
export function weekdayBit(date: DateString): number {
  return 1 << ((weekdayOf(date) + 6) % 7);
}

/**
 * 반복 규칙의 기준이 되는 날짜다. 규칙의 요일과 종료일은 이 날짜에 맞춘다.
 *
 * 반복 일정의 한 날을 고칠 때는 규칙이 정한 그 날의 날짜(`occurrence`)에서, 화면에서 옮긴 만큼 옮긴 날이다.
 * 화면의 날짜는 그 일정만 옮겨 둔 날짜일 수 있다. 그 날짜를 기준으로 삼으면 한 번 옮겨 둔 요일이 규칙에 섞인다.
 * `loaded`는 일정을 불러왔을 때 화면에 보인 날짜다.
 */
export function ruleDateOf(occurrence: DateString | null, loaded: DateString, date: DateString): DateString {
  return occurrence === null ? date : addDays(occurrence, daysUntil(date, loaded));
}

function clamp(value: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(1, Math.trunc(value))) : 1;
}

/** 저장된 규칙을 화면의 값으로 바꾼다. 쓰지 않는 칸에는 고르기 좋은 기본값을 둔다. */
export function repeatForm(repeat: Repeat | null, date: DateString): RepeatForm {
  return {
    freq: repeat?.freq ?? "none",
    interval: repeat?.interval ?? 1,
    weekdays: repeat && repeat.freq === "weekly" && repeat.weekdays !== 0 ? repeat.weekdays : weekdayBit(date),
    end: repeat?.until ? "until" : repeat?.count ? "count" : "never",
    until: repeat?.until ?? shiftMonths(date, 3),
    count: repeat?.count ?? DEFAULT_COUNT,
  };
}

/**
 * 화면의 값을 저장할 규칙으로 바꾼다. 반복하지 않으면 `null`이다.
 * 매주 반복에서 시작일의 요일만 골랐으면 요일을 따로 저장하지 않는다. 날짜를 옮기면 요일도 따라 옮겨진다.
 */
export function repeatOf(form: RepeatForm, date: DateString): Repeat | null {
  if (form.freq === "none") return null;
  const startBit = weekdayBit(date);
  const weekdays = form.freq === "weekly" ? form.weekdays | startBit : 0;
  return {
    freq: form.freq,
    interval: clamp(form.interval, MAX_REPEAT_INTERVAL),
    weekdays: weekdays === startBit ? 0 : weekdays,
    until: form.end === "until" ? (form.until < date ? date : form.until) : null,
    count: form.end === "count" ? clamp(form.count, MAX_REPEAT_COUNT) : null,
  };
}

/** 두 규칙이 같은 반복인지 확인한다. */
export function sameRepeat(a: Repeat | null, b: Repeat | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.freq === b.freq &&
    a.interval === b.interval &&
    a.weekdays === b.weekdays &&
    (a.until ?? null) === (b.until ?? null) &&
    (a.count ?? null) === (b.count ?? null)
  );
}

function weekdayNames(mask: number): string {
  return WEEKDAY_BITS.filter(({ bit }) => (mask & bit) !== 0)
    .map(({ label }) => label)
    .join(", ");
}

/** 반복 규칙을 한 줄로 쓴다. 예: 매주 금요일, 2주마다 월, 수요일 · 10회 */
export function describeRepeat(repeat: Repeat | null, date: DateString): string {
  if (repeat === null) return t("반복 안 함");
  const [, month, day] = date.split("-").map(Number);
  const every = repeat.interval > 1 ? intervalLabel(repeat.freq, repeat.interval) : null;
  let rule: string;
  switch (repeat.freq) {
    case "daily":
      rule = every ?? t("매일");
      break;
    case "weekly": {
      const mask = repeat.weekdays === 0 ? weekdayBit(date) : repeat.weekdays | weekdayBit(date);
      const days = mask === 0b111_1111 ? t("매일|요일") : t("{0}요일", weekdayNames(mask));
      rule = t("{0} {1}|매주", every ?? t("매주"), days);
      break;
    }
    case "monthly":
      rule = t("{0} {1}일", every ?? t("매월"), day);
      break;
    case "yearly":
      rule = t("{0} {1}|매년", every ?? t("매년"), monthDayText(month, day));
      break;
  }
  if (repeat.until) {
    const [year, untilMonth, untilDay] = repeat.until.split("-").map(Number);
    return t("{0} · {1}까지", rule, yearMonthDayText(year, untilMonth, untilDay));
  }
  if (repeat.count) return t("{0} · {1}회", rule, repeat.count);
  return rule;
}

/**
 * 그 달에 없는 날에 걸리는 반복인지 확인한다. 29일 이후의 매월 반복과 2월 29일의 매년 반복이다.
 * 이런 반복은 그 날이 없는 달에 마지막 날로 옮겨지므로 화면에서 알려 준다.
 */
export function clampsToMonthEnd(freq: RepeatForm["freq"], date: DateString): boolean {
  const [, month, day] = date.split("-").map(Number);
  if (freq === "monthly") return day > 28;
  return freq === "yearly" && month === 2 && day === 29;
}

/** 시각을 읽기 좋게 쓴다. 예: 오후 2:00 */
export function timeLabel(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return clockLabel(hour, minute);
}

