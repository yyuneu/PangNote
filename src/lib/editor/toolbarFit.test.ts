import { describe, expect, it } from "vitest";

import { fitTools, toolsWidth } from "./toolbarFit";

const metrics = { button: 32, gap: 2, groupGap: 13 };

describe("fitTools", () => {
  it("다 들어가면 아무것도 숨기지 않는다", () => {
    const all = toolsWidth(new Set(), metrics, false);
    expect(all).toBe(12 * 32 + 9 * 2 + 2 * 13);
    expect(fitTools(all, metrics).size).toBe(0);
  });

  it("조금 모자라면 넣기 묶음의 끝부터 하나씩 숨긴다", () => {
    const all = toolsWidth(new Set(), metrics, false);
    // 숨은 도구 단추의 자리가 더 들기 때문에 하나만 숨겨서는 들어가지 않는다.
    expect([...fitTools(all - 1, metrics)]).toEqual(["image", "link"]);
    expect([...fitTools(all - 40, metrics)]).toEqual(["image", "link", "copy"]);
  });

  it("독립 메모 창의 기본 너비에서는 넣기 묶음만 숨긴다", () => {
    expect([...fitTools(364, metrics)]).toEqual(["image", "link", "copy"]);
  });

  it("아주 좁아도 글자 크기와 체크박스, 마감일은 남긴다", () => {
    const hidden = fitTools(0, metrics);
    expect(hidden.size).toBe(9);
    expect(hidden.has("style") || hidden.has("checkbox") || hidden.has("due")).toBe(false);
  });
});
