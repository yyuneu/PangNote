import { describe, expect, it } from "vitest";

import type { Repeat } from "../ipc/calendar";
import {
  clampsToMonthEnd,
  describeRepeat,
  repeatForm,
  repeatOf,
  ruleDateOf,
  sameRepeat,
  timeLabel,
  weekdayBit,
} from "./repeat";

function rule(change: Partial<Repeat> = {}): Repeat {
  return { freq: "weekly", interval: 1, weekdays: 0, until: null, count: null, ...change };
}

// 2026-12-18은 금요일, 2026-12-07은 월요일, 2026-12-06은 일요일이다.
describe("weekdayBit", () => {
  it("월요일이 1이고 일요일이 64다", () => {
    expect(weekdayBit("2026-12-07")).toBe(1);
    expect(weekdayBit("2026-12-18")).toBe(16);
    expect(weekdayBit("2026-12-06")).toBe(64);
  });
});

describe("repeatForm과 repeatOf", () => {
  it("반복하지 않는 일정은 없음이고 저장할 규칙이 없다", () => {
    const form = repeatForm(null, "2026-12-18");
    expect(form.freq).toBe("none");
    // 매주를 고르면 시작일의 요일이 골라져 있다.
    expect(form.weekdays).toBe(16);
    expect(repeatOf(form, "2026-12-18")).toBeNull();
  });

  it("시작일의 요일만 고른 매주 반복은 요일을 따로 저장하지 않는다", () => {
    const form = { ...repeatForm(null, "2026-12-18"), freq: "weekly" as const };
    expect(repeatOf(form, "2026-12-18")).toEqual(rule());
  });

  it("고른 요일에 시작일의 요일을 더해 저장한다", () => {
    const form = { ...repeatForm(null, "2026-12-18"), freq: "weekly" as const, weekdays: 1 | 4 };
    expect(repeatOf(form, "2026-12-18")?.weekdays).toBe(1 | 4 | 16);
  });

  it("요일은 매주 반복에만 저장한다", () => {
    const form = { ...repeatForm(null, "2026-12-18"), freq: "monthly" as const, weekdays: 1 | 4 };
    expect(repeatOf(form, "2026-12-18")?.weekdays).toBe(0);
  });

  it("끝나는 조건은 고른 것 하나만 저장한다", () => {
    const base = { ...repeatForm(null, "2026-12-18"), freq: "daily" as const, until: "2027-03-31", count: 10 };
    expect(repeatOf({ ...base, end: "never" }, "2026-12-18")).toMatchObject({ until: null, count: null });
    expect(repeatOf({ ...base, end: "until" }, "2026-12-18")).toMatchObject({ until: "2027-03-31", count: null });
    expect(repeatOf({ ...base, end: "count" }, "2026-12-18")).toMatchObject({ until: null, count: 10 });
  });

  it("시작일보다 이른 종료일은 시작일로 맞추고 간격과 횟수는 범위 안으로 맞춘다", () => {
    const base = { ...repeatForm(null, "2026-12-18"), freq: "daily" as const };
    expect(repeatOf({ ...base, end: "until", until: "2026-12-01" }, "2026-12-18")?.until).toBe("2026-12-18");
    expect(repeatOf({ ...base, interval: 0 }, "2026-12-18")?.interval).toBe(1);
    expect(repeatOf({ ...base, interval: 5000 }, "2026-12-18")?.interval).toBe(999);
    expect(repeatOf({ ...base, interval: Number.NaN }, "2026-12-18")?.interval).toBe(1);
    expect(repeatOf({ ...base, end: "count", count: 2.9 }, "2026-12-18")?.count).toBe(2);
  });

  it("저장된 규칙을 화면의 값으로 되돌린다", () => {
    const saved = rule({ interval: 2, weekdays: 1 | 4, count: 6 });
    const form = repeatForm(saved, "2026-12-07");
    expect(form).toMatchObject({ freq: "weekly", interval: 2, weekdays: 1 | 4, end: "count", count: 6 });
    expect(repeatOf(form, "2026-12-07")).toEqual(saved);
  });
});

describe("ruleDateOf", () => {
  it("반복 일정이 아니면 화면의 날짜다", () => {
    expect(ruleDateOf(null, "2026-12-18", "2026-12-19")).toBe("2026-12-19");
  });

  it("그 일정만 옮겨 둔 날짜가 아니라 규칙이 정한 날짜를 기준으로 한다", () => {
    // 수요일(16일)의 일정을 목요일(17일)로 옮겨 두었다. 날짜를 그대로 두면 기준은 수요일이다.
    expect(ruleDateOf("2026-12-16", "2026-12-17", "2026-12-17")).toBe("2026-12-16");
    // 요일을 고르지 않은 반복은 옮겨 둔 요일이 아니라 원래 요일을 따른다.
    const form = repeatForm(rule({ weekdays: 0b101 }), "2026-12-16");
    expect(repeatOf(form, "2026-12-16")).toEqual(rule({ weekdays: 0b101 }));
  });

  it("화면에서 날짜를 옮기면 기준도 같은 만큼 옮겨진다", () => {
    expect(ruleDateOf("2026-12-16", "2026-12-17", "2026-12-19")).toBe("2026-12-18");
    expect(ruleDateOf("2026-12-16", "2026-12-16", "2026-12-14")).toBe("2026-12-14");
  });
});

describe("sameRepeat", () => {
  it("같은 규칙인지 확인한다", () => {
    expect(sameRepeat(null, null)).toBe(true);
    expect(sameRepeat(rule(), null)).toBe(false);
    expect(sameRepeat(rule(), rule())).toBe(true);
    expect(sameRepeat(rule(), rule({ interval: 2 }))).toBe(false);
    expect(sameRepeat(rule({ until: "2027-01-01" }), rule())).toBe(false);
  });
});

describe("describeRepeat", () => {
  it("반복을 한 줄로 쓴다", () => {
    expect(describeRepeat(null, "2026-12-18")).toBe("반복 안 함");
    expect(describeRepeat(rule({ freq: "daily" }), "2026-12-18")).toBe("매일");
    expect(describeRepeat(rule({ freq: "daily", interval: 3 }), "2026-12-18")).toBe("3일마다");
    expect(describeRepeat(rule(), "2026-12-18")).toBe("매주 금요일");
    expect(describeRepeat(rule({ interval: 2, weekdays: 1 | 4 }), "2026-12-07")).toBe("2주마다 월, 수요일");
    expect(describeRepeat(rule({ weekdays: 0b111_1111 }), "2026-12-07")).toBe("매주 매일");
    expect(describeRepeat(rule({ freq: "monthly" }), "2026-01-31")).toBe("매월 31일");
    expect(describeRepeat(rule({ freq: "yearly" }), "2024-02-29")).toBe("매년 2월 29일");
  });

  it("끝나는 조건을 덧붙인다", () => {
    expect(describeRepeat(rule({ until: "2027-03-31" }), "2026-12-18")).toBe("매주 금요일 · 2027년 3월 31일까지");
    expect(describeRepeat(rule({ freq: "daily", count: 10 }), "2026-12-18")).toBe("매일 · 10회");
  });
});

describe("clampsToMonthEnd", () => {
  it("그 달에 없는 날에 걸리는 반복을 알아낸다", () => {
    expect(clampsToMonthEnd("monthly", "2026-01-31")).toBe(true);
    expect(clampsToMonthEnd("monthly", "2026-01-28")).toBe(false);
    expect(clampsToMonthEnd("yearly", "2024-02-29")).toBe(true);
    expect(clampsToMonthEnd("yearly", "2026-12-31")).toBe(false);
    expect(clampsToMonthEnd("weekly", "2026-01-31")).toBe(false);
  });
});

describe("timeLabel", () => {
  it("오전과 오후로 쓴다", () => {
    expect(timeLabel("00:05")).toBe("오전 12:05");
    expect(timeLabel("09:00")).toBe("오전 9:00");
    expect(timeLabel("12:30")).toBe("오후 12:30");
    expect(timeLabel("14:00")).toBe("오후 2:00");
  });
});
