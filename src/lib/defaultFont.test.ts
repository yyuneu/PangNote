import { afterEach, describe, expect, it } from "vitest";

import { applyDefaultFont, MAX_FONT_CHARS, parseDefaultFont } from "./defaultFont";

describe("기본 글꼴", () => {
  afterEach(() => applyDefaultFont(null));

  it("저장된 이름을 그대로 읽고 앞뒤 공백을 뗀다", () => {
    expect(parseDefaultFont("나눔고딕")).toBe("나눔고딕");
    expect(parseDefaultFont("  Malgun Gothic  ")).toBe("Malgun Gothic");
  });

  it("값이 없거나 비어 있으면 앱의 글꼴이다", () => {
    expect(parseDefaultFont(null)).toBeNull();
    expect(parseDefaultFont(undefined)).toBeNull();
    expect(parseDefaultFont("")).toBeNull();
    expect(parseDefaultFont("   ")).toBeNull();
  });

  it("너무 길거나 제어 문자가 든 이름은 쓰지 않는다", () => {
    expect(parseDefaultFont("가".repeat(MAX_FONT_CHARS))).toBe("가".repeat(MAX_FONT_CHARS));
    expect(parseDefaultFont("가".repeat(MAX_FONT_CHARS + 1))).toBeNull();
    expect(parseDefaultFont("나눔\n고딕")).toBeNull();
  });

  it("고른 글꼴을 본문 글꼴 변수에 넣고 앱의 글꼴을 뒤에 둔다", () => {
    applyDefaultFont("나눔고딕");
    expect(document.documentElement.style.getPropertyValue("--pn-body-font")).toBe('"나눔고딕", var(--pn-font)');
  });

  it("이름의 따옴표와 역슬래시가 CSS 문자열을 끊지 않는다", () => {
    applyDefaultFont('A"B\\C');
    expect(document.documentElement.style.getPropertyValue("--pn-body-font")).toBe('"A\\"B\\\\C", var(--pn-font)');
  });

  it("앱의 글꼴로 되돌리면 변수를 지운다", () => {
    applyDefaultFont("나눔고딕");
    applyDefaultFont(null);
    expect(document.documentElement.style.getPropertyValue("--pn-body-font")).toBe("");
  });
});
