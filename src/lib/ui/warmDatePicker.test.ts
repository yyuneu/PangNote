import { describe, expect, it } from "vitest";

import { WEEKDAY_LABELS } from "./calendar";
import { DATE_PICKER_GLYPHS } from "./warmDatePicker";

describe("DATE_PICKER_GLYPHS", () => {
  it("날짜 선택기에 나오는 요일, 단추, 숫자, D-day 글자를 모두 담는다", () => {
    const needed = [...WEEKDAY_LABELS, "오늘", "삭제", "취소", "적용", "날짜를 골라 주세요", "년", "월", "D-Day", "D+", "·", "(", ")"];
    for (const text of needed) {
      for (const char of text) expect(DATE_PICKER_GLYPHS).toContain(char);
    }
    for (let digit = 0; digit <= 9; digit++) expect(DATE_PICKER_GLYPHS).toContain(String(digit));
  });
});
