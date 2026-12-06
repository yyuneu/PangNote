import { describe, expect, it } from "vitest";

import {
  appearanceStyle,
  clampOpacity,
  DEFAULT_APPEARANCE,
  MAX_OPACITY,
  MIN_OPACITY,
  parseAppearance,
  serializeAppearance,
} from "./widgetAppearance";

describe("위젯의 모양 읽기", () => {
  it("저장된 값이 없거나 깨져 있으면 기본값이다", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("{깨진 값")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("[1,2]")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("null")).toEqual(DEFAULT_APPEARANCE);
  });

  it("저장한 값을 다시 읽으면 같다", () => {
    const appearance = {
      type: "mini" as const,
      opacity: 70,
      colors: { background: "#fff4d6", accent: "#c98a1a", text: "#3b3347" },
    };
    expect(parseAppearance(serializeAppearance(appearance))).toEqual(appearance);
    expect(parseAppearance(serializeAppearance(DEFAULT_APPEARANCE))).toEqual(DEFAULT_APPEARANCE);
  });

  it("모르는 종류와 이전 형식의 값은 기본형으로 읽는다", () => {
    expect(parseAppearance('{"type":"weekly"}').type).toBe("basic");
    expect(parseAppearance('{"view":"week","opacity":70}')).toEqual({ type: "basic", opacity: 70, colors: null });
  });

  it("세 종류를 모두 읽는다", () => {
    for (const type of ["basic", "today", "mini"] as const) {
      expect(parseAppearance(JSON.stringify({ type })).type).toBe(type);
    }
  });

  it("바탕색이 올바르지 않으면 색을 정하지 않은 것으로 본다", () => {
    expect(parseAppearance('{"colors":{"background":"빨강","accent":"#112233"}}').colors).toBeNull();
    expect(parseAppearance('{"colors":"#ffffff"}').colors).toBeNull();
  });

  it("올바르지 않은 강조색과 글자색은 자동으로 되돌린다", () => {
    expect(parseAppearance('{"colors":{"background":"#ABC","accent":"없음","text":12}}').colors).toEqual({
      background: "#aabbcc",
    });
  });
});

describe("창의 불투명도", () => {
  it("범위를 벗어나면 가장 가까운 값으로 맞춘다", () => {
    expect(clampOpacity(0)).toBe(MIN_OPACITY);
    expect(clampOpacity(250)).toBe(MAX_OPACITY);
  });

  it("단계에 맞춰 반올림한다", () => {
    expect(clampOpacity(72)).toBe(70);
    expect(clampOpacity(73)).toBe(75);
  });

  it("숫자가 아니면 비치지 않는 값이다", () => {
    expect(clampOpacity("70")).toBe(MAX_OPACITY);
    expect(clampOpacity(Number.NaN)).toBe(MAX_OPACITY);
    expect(parseAppearance('{"opacity":"절반"}').opacity).toBe(MAX_OPACITY);
  });
});

describe("위젯에 입히는 색", () => {
  it("색을 정하지 않으면 앱의 테마를 그대로 쓴다", () => {
    expect(appearanceStyle(DEFAULT_APPEARANCE)).toBe("");
  });

  it("색을 정하면 바탕색과 파생 색을 변수로 만든다", () => {
    const style = appearanceStyle({ type: "basic", opacity: 100, colors: { background: "#fff4d6", accent: "#c98a1a" } });
    expect(style).toContain("--pn-bg:#fff4d6");
    expect(style).toContain("--pn-surface:");
    expect(style).toContain("--pn-text:");
    expect(style).toContain("--pn-accent:");
  });
});
