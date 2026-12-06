import { describe, expect, it } from "vitest";

import { MAX_OPACITY, MIN_OPACITY } from "../calendar/widgetAppearance";
import { contrast, hexToHsl } from "../theme/color";
import { EMPTY_THEME, widgetPresets } from "../theme/theme";
import {
  colorNotice,
  DEFAULT_SENECA_APPEARANCE,
  parseSenecaAppearance,
  senecaStyle,
  senecaTokens,
  serializeSenecaAppearance,
} from "./appearance";

describe("세네카 계산기 창의 모양", () => {
  it("없거나 깨진 값은 기본값으로 읽는다", () => {
    expect(parseSenecaAppearance(null)).toEqual(DEFAULT_SENECA_APPEARANCE);
    expect(parseSenecaAppearance("{")).toEqual(DEFAULT_SENECA_APPEARANCE);
    expect(parseSenecaAppearance("3")).toEqual(DEFAULT_SENECA_APPEARANCE);
    expect(parseSenecaAppearance('{"opacity":"x","colors":{"background":"red"}}')).toEqual(DEFAULT_SENECA_APPEARANCE);
  });

  it("저장한 값을 글자색까지 그대로 읽는다", () => {
    const appearance = { opacity: 80, colors: { background: "#f0f0f0", accent: "#0068b7", text: "#111111" } };
    expect(parseSenecaAppearance(serializeSenecaAppearance(appearance))).toEqual(appearance);
    expect(parseSenecaAppearance('{"opacity":90,"colors":{"background":"#E6EBE4","text":"#000"}}')).toEqual({
      opacity: 90,
      colors: { background: "#e6ebe4", text: "#000000" },
    });
    // 올바르지 않은 강조색과 글자색은 비워 둔 것으로 읽는다. 바탕색에서 자동으로 만든다.
    expect(parseSenecaAppearance('{"colors":{"background":"#ffffff","accent":"blue","text":7}}').colors).toEqual({
      background: "#ffffff",
    });
  });

  it("직접 정한 글자색은 고치지 않고 그대로 쓴다", () => {
    const style = senecaStyle({ opacity: 100, colors: { background: "#ffffff", accent: "#0068b7", text: "#000000" } });
    expect(style).toContain("--pn-text:#000000");
    expect(style).toContain("--pn-bg:#ffffff");
    const auto = senecaTokens({ background: "#ffffff", accent: "#0068b7" });
    expect(auto["--pn-text"]).not.toBe("#000000");
  });

  it("투명도는 한도 안으로 맞춘다", () => {
    expect(parseSenecaAppearance('{"opacity":1}').opacity).toBe(MIN_OPACITY);
    expect(parseSenecaAppearance('{"opacity":500}').opacity).toBe(MAX_OPACITY);
    expect(JSON.parse(serializeSenecaAppearance({ opacity: 999, colors: null }))).toEqual({
      opacity: MAX_OPACITY,
      colors: null,
    });
  });

  it("색을 정하지 않으면 앱의 테마 변수를 그대로 쓴다", () => {
    expect(senecaStyle(DEFAULT_SENECA_APPEARANCE)).toBe("");
    const style = senecaStyle({ opacity: 100, colors: { background: "#f0f0f0", accent: "#0068b7" } });
    expect(style).toContain("--pn-accent:#0068b7");
    expect(style).toContain("--pn-danger:");
    expect(style).not.toContain(";;");
  });
});

describe("사용자가 정한 색에서 만든 색", () => {
  // 위젯의 기본 색 일곱 가지와, 강조색이 바탕색에 묻히는 색이다. 메모의 기본 색은 강조색을 바탕색에서 만든다.
  const cases = [
    ...widgetPresets(EMPTY_THEME).map((preset) => ({ name: preset.label, colors: preset.colors })),
    ...[
      { background: "#F0F0F0", accent: "#0068B7" },
      { background: "#E6EBE4", accent: "#6B8C76" },
      { background: "#2c2e33", accent: "#8fb4e8" },
      { background: "#101014", accent: "#ff5a5a" },
      { background: "#ffffff", accent: "#ffffff" },
      { background: "#000000", accent: "#000000" },
      { background: "#7f7f7f", accent: "#808080" },
    ].map((colors) => ({ name: `${colors.background} 바탕과 ${colors.accent} 강조색`, colors })),
  ];

  it.each(cases)("$name에서 글자와 버튼이 읽힌다", ({ colors }) => {
    const tokens = senecaTokens(colors);
    const surface = tokens["--pn-surface"];
    expect(contrast(tokens["--pn-text"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-text"], tokens["--pn-bg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-text-subtle"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-on-accent"], tokens["--pn-accent"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-accent-text"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-accent"], surface)).toBeGreaterThanOrEqual(3);
  });

  it.each(cases)("$name에서 오류 색과 주의 색이 읽히고 색상을 지킨다", ({ colors }) => {
    const tokens = senecaTokens(colors);
    const surface = tokens["--pn-surface"];
    expect(contrast(tokens["--pn-danger"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-warning"], surface)).toBeGreaterThanOrEqual(4.5);
    // 오류와 주의의 글은 카드 밖의 창 바탕에도 놓인다.
    expect(contrast(tokens["--pn-danger"], tokens["--pn-bg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-warning"], tokens["--pn-bg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-warning"], tokens["--pn-warning-soft"])).toBeGreaterThanOrEqual(3);
    // 오류는 붉은 계열, 주의는 누런 계열로 남는다. 강조색이 무엇이든 오류와 섞이지 않는다.
    const danger = hexToHsl(tokens["--pn-danger"]).h;
    const warning = hexToHsl(tokens["--pn-warning"]).h;
    expect(danger < 20 || danger > 340).toBe(true);
    expect(warning).toBeGreaterThan(20);
    expect(warning).toBeLessThan(55);
  });

  it("강조색을 그대로 썼으면 알리지 않는다", () => {
    expect(colorNotice(null)).toBeNull();
    expect(colorNotice({ background: "#f0f0f0" })).toBeNull();
    expect(colorNotice({ background: "#f0f0f0", accent: "#0068b7" })).toBeNull();
    expect(colorNotice({ background: "#e6ebe4", accent: "#6b8c76" })).toBeNull();
  });

  it("강조색이 바탕색과 비슷해 맞췄으면 바뀐 색을 알린다", () => {
    const notice = colorNotice({ background: "#ffffff", accent: "#fafafa" });
    expect(notice).toContain("강조색이 바탕색과 비슷해요");
    expect(notice).toContain(senecaTokens({ background: "#ffffff", accent: "#fafafa" })["--pn-accent"].toUpperCase());
  });
});
