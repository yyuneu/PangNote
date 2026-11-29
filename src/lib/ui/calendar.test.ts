import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  monthGrid,
  monthLabel,
  shiftMonths,
  toDateString,
  yearMonthOf,
} from "./calendar";

describe("monthGrid", () => {
  it("1일이 있는 주의 일요일부터 6주를 그린다", () => {
    // 2026년 11월 1일은 일요일이다
    const grid = monthGrid({ year: 2026, month: 11 });
    expect(grid).toHaveLength(42);
    expect(grid[0]).toMatchObject({ date: "2026-11-01", inMonth: true, weekday: 0 });
    expect(grid[29]).toMatchObject({ date: "2026-11-30", inMonth: true });
    expect(grid[30]).toMatchObject({ date: "2026-12-01", inMonth: false, day: 1 });
    expect(grid[41].date).toBe("2026-12-12");
  });

  it("1일이 주 중간이면 앞 달의 날짜로 채운다", () => {
    // 2026년 12월 1일은 화요일이다
    const grid = monthGrid({ year: 2026, month: 12 });
    expect(grid[0]).toMatchObject({ date: "2026-11-29", inMonth: false, weekday: 0 });
    expect(grid[2]).toMatchObject({ date: "2026-12-01", inMonth: true, weekday: 2 });
  });

  it("윤년의 2월을 맞게 그린다", () => {
    const leap = monthGrid({ year: 2028, month: 2 }).filter((day) => day.inMonth);
    const common = monthGrid({ year: 2027, month: 2 }).filter((day) => day.inMonth);
    expect(leap).toHaveLength(29);
    expect(common).toHaveLength(28);
  });

  it("어느 달이든 칸 수가 같아 높이가 바뀌지 않는다", () => {
    for (let month = 1; month <= 12; month++) {
      expect(monthGrid({ year: 2026, month })).toHaveLength(42);
    }
  });
});

describe("날짜 이동", () => {
  it("하루씩, 한 주씩 옮기며 달과 해를 넘긴다", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-11-29", 7)).toBe("2026-12-06");
  });

  it("달을 옮기면 해를 넘기고, 없는 날은 그 달의 마지막 날로 한다", () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(shiftMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(shiftMonths("2026-03-15", -12)).toBe("2025-03-15");
  });

  it("문자열과 연월을 서로 바꾼다", () => {
    expect(toDateString(2026, 2, 5)).toBe("2026-02-05");
    expect(yearMonthOf("2026-11-29")).toEqual({ year: 2026, month: 11 });
    expect(monthLabel({ year: 2026, month: 11 })).toBe("2026년 11월");
  });
});
