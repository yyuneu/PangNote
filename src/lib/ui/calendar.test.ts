import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  dateAfterKey,
  DayClicks,
  dayLabel,
  dayMarks,
  fitScale,
  fullDayLabel,
  monthGrid,
  monthLabel,
  shiftMonths,
  shortDayLabel,
  shortMonthLabel,
  startOfWeek,
  toDateString,
  weekdayOf,
  weekdayOrder,
  weekGrid,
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

describe("주의 시작 요일", () => {
  // 2026년 12월 1일은 화요일, 6일은 일요일, 7일은 월요일이다
  it("요일을 구한다", () => {
    expect(weekdayOf("2026-12-06")).toBe(0);
    expect(weekdayOf("2026-12-07")).toBe(1);
    expect(weekdayOf("2026-12-18")).toBe(5);
  });

  it("주의 첫날을 일요일이나 월요일로 구한다", () => {
    expect(startOfWeek("2026-12-18")).toBe("2026-12-13");
    expect(startOfWeek("2026-12-18", 1)).toBe("2026-12-14");
    // 일요일은 월요일부터 놓은 주의 마지막 날이다
    expect(startOfWeek("2026-12-06", 1)).toBe("2026-11-30");
    expect(startOfWeek("2026-12-07", 1)).toBe("2026-12-07");
    expect(startOfWeek("2026-12-06", 0)).toBe("2026-12-06");
  });

  it("요일의 순서를 시작 요일부터 놓는다", () => {
    expect(weekdayOrder()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  it("월요일부터 놓은 달력은 1일이 있는 주의 월요일부터 6주다", () => {
    const grid = monthGrid({ year: 2026, month: 12 }, 1);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toMatchObject({ date: "2026-11-30", inMonth: false, weekday: 1 });
    expect(grid[1]).toMatchObject({ date: "2026-12-01", inMonth: true, weekday: 2 });
    expect(grid[6]).toMatchObject({ date: "2026-12-06", weekday: 0 });
    expect(grid[41].date).toBe("2027-01-10");
  });

  it("1일이 일요일인 달은 앞 주의 월요일부터 그린다", () => {
    // 2026년 11월 1일은 일요일이다
    const grid = monthGrid({ year: 2026, month: 11 }, 1);
    expect(grid[0]).toMatchObject({ date: "2026-10-26", inMonth: false });
    expect(grid[6]).toMatchObject({ date: "2026-11-01", inMonth: true, weekday: 0 });
  });

  it("한 달의 어느 날이든 그 주는 그 달의 달력 안에 있다", () => {
    for (let month = 1; month <= 12; month++) {
      const grid = monthGrid({ year: 2028, month }, 1).map((day) => day.date);
      const inMonth = monthGrid({ year: 2028, month }, 1).filter((day) => day.inMonth);
      for (const day of inMonth) {
        for (const cell of weekGrid(day.date, 1)) expect(grid).toContain(cell.date);
      }
    }
  });
});

describe("weekGrid", () => {
  it("날짜가 있는 한 주의 일곱 칸이다", () => {
    const week = weekGrid("2026-12-18", 1);
    expect(week.map((day) => day.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(week.every((day) => day.inMonth)).toBe(true);
    expect(week[6].weekday).toBe(0);
  });

  it("해를 넘는 주를 그린다", () => {
    const week = weekGrid("2026-12-31", 1);
    expect(week[0].date).toBe("2026-12-28");
    expect(week[6]).toMatchObject({ date: "2027-01-03", day: 3 });
  });
});

describe("dayLabel", () => {
  it("날짜와 요일을 쓴다", () => {
    expect(dayLabel("2026-12-18")).toBe("12월 18일 (금)");
    expect(dayLabel("2027-01-03")).toBe("1월 3일 (일)");
    expect(fullDayLabel("2026-12-18")).toBe("2026년 12월 18일 (금)");
  });
});

describe("짧은 날짜 표기", () => {
  it("달만 쓴다", () => {
    expect(shortMonthLabel("2026-12-18")).toBe("12월");
    expect(shortMonthLabel("2027-03-01")).toBe("3월");
  });

  it("월과 일, 요일을 쓴다", () => {
    expect(shortDayLabel("2026-12-18")).toBe("12.18 금");
    expect(shortDayLabel("2027-03-07")).toBe("3.7 일");
  });
});

describe("dayMarks", () => {
  it("날짜별로 묶고 항목의 차례를 지킨다", () => {
    const marks = dayMarks([
      { date: "2026-12-18", color: "rose", done: false },
      { date: "2026-12-20", color: "sky", done: null },
      { date: "2026-12-18", color: "sage", done: true },
    ]);
    expect(marks.get("2026-12-18")).toEqual([
      { color: "rose", done: false },
      { color: "sage", done: true },
    ]);
    // 일정은 끝냄 여부가 없으므로 흐리게 찍지 않는다
    expect(marks.get("2026-12-20")).toEqual([{ color: "sky", done: false }]);
    expect(marks.has("2026-12-19")).toBe(false);
  });

  it("한 날짜의 점은 정한 수까지만 찍는다", () => {
    const items = Array.from({ length: 5 }, () => ({ date: "2026-12-18", color: "butter" as const, done: false }));
    expect(dayMarks(items).get("2026-12-18")).toHaveLength(3);
    expect(dayMarks(items, 1).get("2026-12-18")).toHaveLength(1);
  });
});

describe("fitScale", () => {
  it("자리가 넉넉하면 줄이지 않는다", () => {
    expect(fitScale(370, 410, 800, 600)).toBe(1);
  });

  it("좁은 쪽에 맞춰 같은 비율로 줄인다", () => {
    expect(fitScale(370, 410, 185, 600)).toBe(0.5);
    expect(fitScale(370, 400, 800, 300)).toBe(0.75);
  });

  it("크기를 모르면 1, 자리가 없어도 0.1보다 작게 줄이지 않는다", () => {
    expect(fitScale(0, 0, 100, 100)).toBe(1);
    expect(fitScale(370, 410, 0, 0)).toBe(0.1);
  });
});

describe("DayClicks", () => {
  it("첫 클릭에 달이 바뀌면 두 번 누르기는 처음 누른 날짜로 처리한다", () => {
    const clicks = new DayClicks();
    expect(clicks.accept(1, "2027-01-05", true)).toBe(true);
    // 달이 바뀌어 같은 자리에 2월 2일의 칸이 놓였다
    expect(clicks.accept(2, "2027-02-02", true)).toBe(false);
    expect(clicks.date).toBe("2027-01-05");
    expect(clicks.accept(3, "2027-02-02", true)).toBe(false);
    expect(clicks.date).toBe("2027-01-05");
  });

  it("달이 바뀌지 않았으면 빠르게 이어 누른 다른 칸도 고른다", () => {
    const clicks = new DayClicks();
    expect(clicks.accept(1, "2026-12-09", false)).toBe(true);
    expect(clicks.accept(2, "2026-12-10", false)).toBe(true);
    expect(clicks.date).toBe("2026-12-10");
  });

  it("새로 누르기 시작하거나 키보드로 누르면 앞의 클릭과 상관없이 고른다", () => {
    const clicks = new DayClicks();
    clicks.accept(1, "2027-01-05", true);
    expect(clicks.accept(1, "2027-01-12", false)).toBe(true);
    expect(clicks.date).toBe("2027-01-12");
    clicks.accept(1, "2027-02-02", true);
    // 키보드로 누른 단추는 횟수가 0이다
    expect(clicks.accept(0, "2027-02-03", false)).toBe(true);
    expect(clicks.date).toBe("2027-02-03");
  });
});

describe("dateAfterKey", () => {
  it("방향키는 하루와 한 주를 옮긴다", () => {
    expect(dateAfterKey("ArrowLeft", false, "2026-12-01")).toBe("2026-11-30");
    expect(dateAfterKey("ArrowRight", false, "2026-12-31")).toBe("2027-01-01");
    expect(dateAfterKey("ArrowUp", false, "2026-12-18")).toBe("2026-12-11");
    expect(dateAfterKey("ArrowDown", false, "2026-12-18")).toBe("2026-12-25");
  });

  it("Home과 End는 주의 시작 요일에 맞춘 처음과 끝이다", () => {
    // 2026년 12월 18일은 금요일이다
    expect(dateAfterKey("Home", false, "2026-12-18", 1)).toBe("2026-12-14");
    expect(dateAfterKey("End", false, "2026-12-18", 1)).toBe("2026-12-20");
    expect(dateAfterKey("Home", false, "2026-12-18", 0)).toBe("2026-12-13");
    expect(dateAfterKey("End", false, "2026-12-18", 0)).toBe("2026-12-19");
  });

  it("PageUp과 PageDown은 한 달, Shift를 누르면 한 해를 옮긴다", () => {
    expect(dateAfterKey("PageUp", false, "2026-12-18")).toBe("2026-11-18");
    expect(dateAfterKey("PageDown", false, "2027-01-31")).toBe("2027-02-28");
    expect(dateAfterKey("PageUp", true, "2026-12-18")).toBe("2025-12-18");
    expect(dateAfterKey("PageDown", true, "2026-12-18")).toBe("2027-12-18");
  });

  it("옮기는 키가 아니면 null이다", () => {
    expect(dateAfterKey("Enter", false, "2026-12-18")).toBeNull();
    expect(dateAfterKey("a", false, "2026-12-18")).toBeNull();
  });
});
