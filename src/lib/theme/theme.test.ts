import { describe, expect, it } from "vitest";

import { CUSTOM_COLORS, NOTE_COLORS } from "../ipc/notes";
import { contrast, ensureContrast, isDark, mix, normalizeHex } from "./color";
import { appTokens, EMPTY_THEME, NOTE_PRESETS, noteColors, noteTokens, parseTheme, themeCss } from "./theme";

describe("HEX 검사", () => {
  it("여섯 자리와 세 자리, # 유무를 받고 소문자로 정리한다", () => {
    expect(normalizeHex("#F5D5CE")).toBe("#f5d5ce");
    expect(normalizeHex("f5d5ce")).toBe("#f5d5ce");
    expect(normalizeHex(" #abc ")).toBe("#aabbcc");
  });

  it("잘못된 값은 받지 않는다", () => {
    for (const value of ["", "#", "#12345", "#1234567", "#ggg000", "red", "rgb(0,0,0)", "#12 34 56", "javascript:1"]) {
      expect(normalizeHex(value), value).toBeNull();
    }
  });
});

describe("색 계산", () => {
  it("섞기와 명암비", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(isDark("#2b2730")).toBe(true);
    expect(isDark("#f5d5ce")).toBe(false);
  });

  it("명암비가 모자라면 밝기를 바꿔 맞춘다", () => {
    const fixed = ensureContrast("#f0e0e0", "#ffffff", 4.5);
    expect(contrast(fixed, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    const onDark = ensureContrast("#202030", "#101018", 4.5);
    expect(contrast(onDark, "#101018")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("메모 색", () => {
  it("저장소 소유자가 준 여섯 색이 기본이고 글자는 #3e3a39, 완료는 #888888이다", () => {
    expect(NOTE_PRESETS).toEqual({
      rose: "#f5d5ce",
      sage: "#c1c9a1",
      sky: "#bfd4e3",
      lavender: "#d9c3d6",
      butter: "#f4d7b0",
      white: "#e6dbd1",
    });
    const tokens = noteTokens({ background: NOTE_PRESETS.rose });
    expect(tokens["--note-body"]).toBe("#f5d5ce");
    expect(tokens["--pn-text"]).toBe("#3e3a39");
    expect(tokens["--pn-text-done"]).toBe("#888888");
  });

  it("어떤 바탕색이어도 글자와 강조색의 명암비를 지킨다", () => {
    const backgrounds = [...Object.values(NOTE_PRESETS), "#ffffff", "#000000", "#1f1d2b", "#ffff00", "#ff0000", "#808080"];
    for (const background of backgrounds) {
      const tokens = noteTokens({ background });
      expect(contrast(tokens["--pn-text"], background), `${background} 글자`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens["--pn-text-subtle"], background), `${background} 보조 글자`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens["--pn-accent"], background), `${background} 강조색`).toBeGreaterThanOrEqual(3);
      expect(contrast(tokens["--pn-accent-text"], tokens["--pn-accent-soft"]), `${background} 배지`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens["--pn-on-accent"], tokens["--pn-accent"]), `${background} 강조색 위 글자`).toBeGreaterThanOrEqual(3);
    }
  });

  it("어두운 바탕이면 밝은 글자를 쓴다", () => {
    const tokens = noteTokens({ background: "#1f1d2b" });
    expect(isDark(tokens["--pn-text"])).toBe(false);
    expect(isDark(tokens["--pn-surface"])).toBe(true);
  });

  it("강조색을 지정하면 그 색을 바탕에 맞게만 고친다", () => {
    const tokens = noteTokens({ background: "#f5d5ce", accent: "#2266cc" });
    expect(tokens["--pn-accent"]).toBe("#2266cc");
  });

  it("내 색 칸은 만든 값을 쓰고, 비어 있으면 라벤더로 보인다", () => {
    expect(CUSTOM_COLORS).toHaveLength(6);
    const settings = { notes: { custom2: { background: "#224466", accent: "#ffcc00" } }, app: null };
    expect(noteColors(settings, "custom2").background).toBe("#224466");
    expect(noteColors(settings, "custom1").background).toBe(NOTE_PRESETS.lavender);
    expect(themeCss(settings)).toContain('[data-note-color="custom2"]{');
  });
});

describe("앱 색", () => {
  it("바꾸지 않으면 원래 디자인(CSS 기본값)을 쓰고 바꾸면 덮어쓴다", () => {
    expect(themeCss(EMPTY_THEME)).not.toContain(":root");
    const css = themeCss({ notes: {}, app: { background: "#1f1d2b", accent: "#ff8a65" } });
    expect(css.startsWith(":root{")).toBe(true);
    const tokens = appTokens({ background: "#1f1d2b", accent: "#ff8a65" });
    expect(contrast(tokens["--pn-text"], "#1f1d2b")).toBeGreaterThanOrEqual(4.5);
    expect(tokens["--pn-app-sidebar"]).not.toBe(tokens["--pn-bg"]);
  });

  it("모든 메모 색의 선택자를 만든다", () => {
    const css = themeCss(EMPTY_THEME);
    for (const color of NOTE_COLORS) {
      expect(css).toContain(`[data-note-color="${color}"]{`);
    }
  });
});

describe("저장된 테마 읽기", () => {
  it("올바른 색만 남기고 손상된 값은 무시한다", () => {
    const parsed = parseTheme(
      JSON.stringify({ rose: { background: "#FF0000", accent: "nope" }, sky: { background: "nope" }, unknown: { background: "#000000" } }),
      "{broken",
    );
    expect(parsed).toEqual({ notes: { rose: { background: "#ff0000" } }, app: null });
    expect(parseTheme(JSON.stringify({ custom6: { background: "#ABCDEF" } }), null).notes).toEqual({
      custom6: { background: "#abcdef" },
    });
    expect(parseTheme(null, "")).toEqual(EMPTY_THEME);
    expect(parseTheme("[]", JSON.stringify({ background: "#123456", accent: "#abcdef" })).app).toEqual({
      background: "#123456",
      accent: "#abcdef",
    });
  });
});
