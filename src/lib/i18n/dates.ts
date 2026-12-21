/**
 * 날짜와 시각의 표기다. 낱말의 차례가 언어마다 달라 문구 사전 대신 여기에서 언어별로 쓴다.
 * 다른 모듈은 이 표기만 쓴다. 월은 1부터, 요일은 0(일요일)부터다.
 */
import { language, t } from ".";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const english = language === "en";
const shortMonth = (month: number): string => MONTHS[month - 1].slice(0, 3);

/** 요일의 짧은 이름이다. 0은 일요일이다. */
export const WEEKDAY_LABELS: readonly string[] = [
  t("일|요일"),
  t("월|요일"),
  t("화|요일"),
  t("수|요일"),
  t("목|요일"),
  t("금|요일"),
  t("토|요일"),
];

/** 예: `오후 3:36`, `3:36 PM` */
export function clockText(hour: number, minute: number): string {
  const time = `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")}`;
  if (english) return `${time} ${hour < 12 ? "AM" : "PM"}`;
  return `${hour < 12 ? "오전" : "오후"} ${time}`;
}

/** 예: `12월 18일`, `Dec 18` */
export function monthDayText(month: number, day: number): string {
  return english ? `${shortMonth(month)} ${day}` : `${month}월 ${day}일`;
}

/** 예: `2026년 12월 18일`, `Dec 18, 2026` */
export function yearMonthDayText(year: number, month: number, day: number): string {
  const text = monthDayText(month, day);
  return english ? `${text}, ${year}` : `${year}년 ${text}`;
}

/** 요일까지 쓴다. 예: `12월 18일 (금)`, `Fri, Dec 18` */
export function monthDayWeekdayText(month: number, day: number, weekday: number): string {
  const text = monthDayText(month, day);
  return english ? `${WEEKDAY_LABELS[weekday]}, ${text}` : `${text} (${WEEKDAY_LABELS[weekday]})`;
}

/** 연도와 요일까지 쓴다. 예: `2026년 12월 18일 (금)`, `Fri, Dec 18, 2026` */
export function fullDateText(year: number, month: number, day: number, weekday: number): string {
  const text = monthDayWeekdayText(month, day, weekday);
  return english ? `${text}, ${year}` : `${year}년 ${text}`;
}

/** 예: `2026년 12월`, `December 2026` */
export function yearMonthText(year: number, month: number): string {
  return english ? `${MONTHS[month - 1]} ${year}` : `${year}년 ${month}월`;
}

/** 예: `12월`, `December` */
export function monthText(month: number): string {
  return english ? MONTHS[month - 1] : `${month}월`;
}

/** 짧게 쓴다. 예: `12.18 금`, `Fri 12/18` */
export function shortDayText(month: number, day: number, weekday: number): string {
  return english ? `${WEEKDAY_LABELS[weekday]} ${month}/${day}` : `${month}.${day} ${WEEKDAY_LABELS[weekday]}`;
}
