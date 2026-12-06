import { describe, expect, it } from "vitest";

import type { CalendarItem } from "../ipc/calendar";
import { chipLayout, dayItemsOf, daySummary, groupByDate, itemKey, itemName, timeRange, withTaskDone } from "./items";

function task(change: Partial<CalendarItem> = {}): CalendarItem {
  return {
    kind: "task",
    date: "2026-12-18",
    title: "콘텐츠 정리",
    color: "lavender",
    done: false,
    startTime: null,
    endTime: null,
    noteId: "n1",
    noteTitle: "기획",
    blockId: "b1",
    eventId: null,
    occurrence: null,
    repeats: false,
    ...change,
  };
}

function event(change: Partial<CalendarItem> = {}): CalendarItem {
  return task({ kind: "event", title: "팀 회의", done: null, noteId: null, noteTitle: null, blockId: null, eventId: "e1", ...change });
}

describe("itemKey", () => {
  it("할 일은 메모와 문단으로, 반복 일정은 원래 날짜로 구분한다", () => {
    expect(itemKey(task())).toBe("t:n1:b1");
    expect(itemKey(event())).toBe("e:e1:2026-12-18");
    const moved = event({ date: "2026-12-19", occurrence: "2026-12-18", repeats: true });
    const next = event({ date: "2026-12-25", occurrence: "2026-12-25", repeats: true });
    expect(itemKey(moved)).toBe("e:e1:2026-12-18");
    expect(itemKey(next)).not.toBe(itemKey(moved));
  });
});

describe("groupByDate", () => {
  it("날짜별로 묶고 받은 순서를 지킨다", () => {
    const items = [event(), task(), task({ date: "2026-12-20", blockId: "b2" })];
    const groups = groupByDate(items);
    expect([...groups.keys()]).toEqual(["2026-12-18", "2026-12-20"]);
    expect(groups.get("2026-12-18")?.map((item) => item.kind)).toEqual(["event", "task"]);
    expect(groups.get("2026-12-19")).toBeUndefined();
  });
});

describe("chipLayout", () => {
  it("다 들어가면 모두 보인다", () => {
    expect(chipLayout(0, 3)).toEqual({ shown: 0, more: 0 });
    expect(chipLayout(3, 3)).toEqual({ shown: 3, more: 0 });
  });

  it("넘치면 마지막 줄을 나머지의 수로 쓴다", () => {
    expect(chipLayout(4, 3)).toEqual({ shown: 2, more: 2 });
    expect(chipLayout(5, 1)).toEqual({ shown: 0, more: 5 });
  });

  it("줄이 없으면 아무것도 보이지 않고 수만 센다", () => {
    expect(chipLayout(2, 0)).toEqual({ shown: 0, more: 2 });
  });
});

describe("timeRange", () => {
  it("종일 일정은 시각이 없다", () => {
    expect(timeRange(event())).toBeNull();
  });

  it("시작과 끝을 쓰고 끝이 없으면 시작만 쓴다", () => {
    expect(timeRange(event({ startTime: "14:00", endTime: "15:30" }))).toBe("오후 2:00 – 오후 3:30");
    expect(timeRange(event({ startTime: "09:00" }))).toBe("오전 9:00");
    expect(timeRange(event({ startTime: "09:00", endTime: "09:00" }))).toBe("오전 9:00");
  });
});

describe("withTaskDone", () => {
  it("같은 메모의 같은 문단만 바꾼다", () => {
    const items = [task(), task({ blockId: "b2" }), task({ noteId: "n2" }), event()];
    const next = withTaskDone(items, "n1", "b1", true);
    expect(next.map((item) => item.done)).toEqual([true, false, false, null]);
    // 원래 목록은 그대로다.
    expect(items[0].done).toBe(false);
  });
});

describe("daySummary", () => {
  it("할 일과 일정의 수를 쓴다", () => {
    expect(daySummary([])).toBe("");
    expect(daySummary([task()])).toBe("Todo 1개");
    expect(daySummary([task(), event(), event({ eventId: "e2" })])).toBe("Todo 1개, 일정 2개");
  });
});

describe("dayItemsOf", () => {
  it("할 일을 먼저, 일정을 뒤에 두고 종류 안의 순서는 그대로 둔다", () => {
    const first = event({ eventId: "e1" });
    const second = task({ blockId: "b1" });
    const third = event({ eventId: "e2" });
    const fourth = task({ blockId: "b2" });
    const byDate = groupByDate([first, second, third, fourth]);
    expect(dayItemsOf(byDate, "2026-12-18")).toEqual([second, fourth, first, third]);
  });

  it("항목이 없는 날은 빈 목록이다", () => {
    expect(dayItemsOf(groupByDate([task()]), "2026-12-19")).toEqual([]);
  });
});

describe("itemName", () => {
  it("제목이 있으면 그대로 쓴다", () => {
    expect(itemName(task())).toBe("콘텐츠 정리");
  });

  it("비어 있으면 종류에 맞는 말을 쓴다", () => {
    expect(itemName(task({ title: "  " }))).toBe("내용 없는 Todo");
    expect(itemName(event({ title: "" }))).toBe("제목 없음");
  });
});
