import { describe, expect, it } from "vitest";

import { WEEKDAY_LABELS } from "./calendar";
import { glyphsOf } from "./warmGlyphs";

const has = (kind: Parameters<typeof glyphsOf>[0], text: string): boolean =>
  [...text].filter((char) => char.charCodeAt(0) > 0x7f && char !== " ").every((char) => glyphsOf(kind).includes(char));

describe("창마다 미리 불러 둘 글자", () => {
  it("날짜 선택기와 사용법 안내처럼 그 창에서 나중에 나오는 글자를 담는다", () => {
    for (const kind of ["main", "sticky"] as const) {
      expect(has(kind, [...WEEKDAY_LABELS, "날짜를 골라 주세요", "오늘", "지우기", "취소", "적용", "·"].join(""))).toBe(true);
    }
    expect(has("seneca", "혼합 내지 추가 도련 포함 제외 최종 작업 크기")).toBe(true);
    expect(has("calendar", "이 날에 일정 추가")).toBe(true);
  });

  it("주석의 글자와 다른 창에만 나오는 글자는 넣지 않는다", () => {

    // 세네카 계산기의 용지 이름은 메모 창에 나오지 않는다.
    expect(has("seneca", "랑데뷰")).toBe(true);
    expect(has("sticky", "랑데뷰")).toBe(false);
  });
});
