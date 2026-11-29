import { describe, expect, it } from "vitest";

import { formatUpdatedAt } from "./time";

/** 현지 시각으로 날짜를 만든 뒤 저장 형식인 UTC 문자열로 바꾼다. */
function iso(year: number, month: number, day: number, hour: number, minute: number): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

const NOW = new Date(2026, 10, 29, 16, 0);

describe("formatUpdatedAt", () => {
  it("오늘 수정한 메모는 오늘과 시각을 표시한다", () => {
    expect(formatUpdatedAt(iso(2026, 11, 29, 15, 36), NOW)).toBe("오늘 오후 3:36");
    expect(formatUpdatedAt(iso(2026, 11, 29, 9, 5), NOW)).toBe("오늘 오전 9:05");
  });

  it("자정과 정오는 12시로 표시한다", () => {
    expect(formatUpdatedAt(iso(2026, 11, 29, 0, 7), NOW)).toBe("오늘 오전 12:07");
    expect(formatUpdatedAt(iso(2026, 11, 29, 12, 0), NOW)).toBe("오늘 오후 12:00");
  });

  it("어제 수정한 메모는 어제와 시각을 표시한다", () => {
    expect(formatUpdatedAt(iso(2026, 11, 28, 21, 27), NOW)).toBe("어제 오후 9:27");
    // 24시간이 지나지 않았어도 날짜가 다르면 어제다.
    expect(formatUpdatedAt(iso(2026, 11, 28, 23, 59), new Date(2026, 10, 29, 0, 1))).toBe(
      "어제 오후 11:59",
    );
  });

  it("올해의 다른 날은 날짜와 시각을 표시한다", () => {
    expect(formatUpdatedAt(iso(2026, 1, 26, 18, 40), NOW)).toBe("1월 26일 오후 6:40");
  });

  it("다른 해는 연도와 날짜만 표시한다", () => {
    expect(formatUpdatedAt(iso(2025, 1, 26, 18, 40), NOW)).toBe("2025년 1월 26일");
  });

  it("읽을 수 없는 값은 빈 문자열이다", () => {
    expect(formatUpdatedAt("잘못된 값", NOW)).toBe("");
  });
});
