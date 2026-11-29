import { describe, expect, it } from "vitest";

import {
  daysUntil,
  formatDday,
  formatDueLabel,
  isValidDateString,
  msUntilNextLocalMidnight,
  todayLocal,
} from "./dday";

describe("isValidDateString", () => {
  it("YYYY-MM-DD 형식의 실제 날짜만 허용한다", () => {
    expect(isValidDateString("2026-12-06")).toBe(true);
    expect(isValidDateString("2028-02-29")).toBe(true);
  });

  it("형식이 다르거나 달력에 없는 날짜를 거부한다", () => {
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2027-02-29")).toBe(false);
    expect(isValidDateString("2026-13-01")).toBe(false);
    expect(isValidDateString("2026-1-5")).toBe(false);
    expect(isValidDateString("2026-12-06T00:00")).toBe(false);
    expect(isValidDateString("")).toBe(false);
    expect(isValidDateString(null)).toBe(false);
    expect(isValidDateString(20261206)).toBe(false);
  });
});

describe("todayLocal", () => {
  it("로컬 날짜를 두 자리 월과 일로 반환한다", () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59, 59))).toBe("2026-01-05");
    expect(todayLocal(new Date(2026, 10, 29, 0, 0, 0))).toBe("2026-11-29");
  });
});

describe("daysUntil", () => {
  it("당일은 0, 미래는 양수, 과거는 음수다", () => {
    expect(daysUntil("2026-11-29", "2026-11-29")).toBe(0);
    expect(daysUntil("2026-12-06", "2026-11-29")).toBe(7);
    expect(daysUntil("2026-11-27", "2026-11-29")).toBe(-2);
  });

  it("월, 연도, 윤년 경계를 넘어 계산한다", () => {
    expect(daysUntil("2027-01-01", "2026-12-31")).toBe(1);
    expect(daysUntil("2028-03-01", "2028-02-28")).toBe(2);
    expect(daysUntil("2027-11-29", "2026-11-29")).toBe(365);
  });

  it("형식이 잘못된 날짜는 오류를 던진다", () => {
    expect(() => daysUntil("2026/12/06", "2026-11-29")).toThrow();
  });
});

describe("표시 형식", () => {
  it("요구사항의 D-Day 표기를 따른다", () => {
    expect(formatDday("2026-12-06", "2026-11-29")).toBe("D-7");
    expect(formatDday("2026-11-29", "2026-11-29")).toBe("D-Day");
    expect(formatDday("2026-11-27", "2026-11-29")).toBe("D+2");
  });

  it("날짜와 D-Day를 함께 표시한다", () => {
    expect(formatDueLabel("2026-12-06", "2026-11-29")).toBe("12.06 · D-7");
    expect(formatDueLabel("2026-11-29", "2026-11-29")).toBe("11.29 · D-Day");
    expect(formatDueLabel("2026-11-27", "2026-11-29")).toBe("11.27 · D+2");
  });
});

describe("msUntilNextLocalMidnight", () => {
  it("다음 로컬 자정까지의 시간을 반환한다", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 29, 23, 59, 59, 0))).toBe(1000);
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 29, 0, 0, 0, 0))).toBe(86_400_000);
    // 연말에도 다음 날 자정으로 넘어간다.
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 23, 0, 0, 0))).toBe(3_600_000);
  });
});
