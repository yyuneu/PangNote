import { describe, expect, it } from "vitest";

import { CUSTOM_COLORS, NOTE_COLORS, NOTE_PRESET_COLORS, PRESET_COLORS } from "../ipc/notes";
import { contrast, ensureContrast, isDark, mix, normalizeHex, typedHex } from "./color";
import {
  APP_SAVED_LIMIT,
  appTokens,
  autoText,
  defaultColors,
  EMPTY_THEME,
  NOTE_PRESETS,
  noteColors,
  noteTokens,
  parseTheme,
  READABLE_CONTRAST,
  sameColors,
  startColors,
  themeCss,
  WHITE_BLUE,
  widgetPresets,
  withSaved,
} from "./theme";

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

  it("입력 칸에 한글 상태로 친 글자는 같은 글쇠의 영문자로 읽는다", () => {
    expect(typedHex("#ㄹㄹㄹㄹㄹㄹ")).toBe("#ffffff");
    expect(typedHex("ㄹㄹㄹ")).toBe("#ffffff");
    expect(typedHex("#0068ㅠ7")).toBe("#0068b7");
    // a, b, f를 이어 치면 "뮬", e, b, f, a를 이어 치면 "듊"이 된다.
    expect(typedHex("뮬ㅊㅇㄷ")).toBe("#abfcde");
    expect(typedHex("12듊")).toBe("#12ebfa");
    expect(typedHex("#F5D5CE")).toBe("#f5d5ce");
  });

  it("HEX에 없는 글쇠의 한글은 받지 않는다", () => {
    for (const value of ["ㄱㄱㄱ", "가나다", "ㄹㄹㄹㄹㄹ", "#ㄹㄹㄹㄹㄹㄹㄹ", "닭ㄹㄹㄹㄹ", ""]) {
      expect(typedHex(value), value).toBeNull();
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

  it("화이트 블루는 일곱째 기본 색이고 정해 둔 파란 강조색을 쓴다", () => {
    expect(NOTE_PRESET_COLORS).toEqual([...PRESET_COLORS, "whiteblue"]);
    expect(defaultColors("whiteblue")).toEqual(WHITE_BLUE);
    expect(noteColors(EMPTY_THEME, "whiteblue")).toMatchObject({ background: "#f0f0f0", accent: "#0068b7" });
    const css = themeCss(EMPTY_THEME);
    expect(css).toContain(`[data-note-color="whiteblue"]{`);
    expect(css).toContain("--pn-accent:#0068b7");
    // 나머지 기본 색은 강조색을 바탕색에서 만든다.
    for (const color of PRESET_COLORS) expect(defaultColors(color)).toEqual({ background: NOTE_PRESETS[color] });
  });

  it("화이트 블루도 바꾼 값이 기본값보다 먼저이고 강조색을 비우면 바탕색에서 만든다", () => {
    const settings = { ...EMPTY_THEME, notes: { whiteblue: { background: "#ffffff" } } };
    const colors = noteColors(settings, "whiteblue");
    expect(colors.background).toBe("#ffffff");
    expect(colors.accent).not.toBe("#0068b7");
  });

  it("화이트 블루의 글자, 강조색, 단추는 읽힌다", () => {
    const tokens = noteTokens(WHITE_BLUE);
    expect(contrast(tokens["--pn-text"], "#f0f0f0")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--pn-accent"], "#f0f0f0")).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens["--pn-on-accent"], tokens["--pn-accent"])).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens["--pn-text"], tokens["--note-hover"])).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens["--pn-text"], tokens["--note-pressed"])).toBeGreaterThanOrEqual(3);
  });

  it("메모 색 위의 단추는 올리거나 켜면 메모 색보다 진해지고 아이콘이 보인다", () => {
    const backgrounds = [...Object.values(NOTE_PRESETS), "#ffffff", "#000000", "#1f1d2b", "#ffff00", "#ff0000", "#808080"];
    for (const background of backgrounds) {
      const tokens = noteTokens({ background });
      const hover = tokens["--note-hover"];
      const pressed = tokens["--note-pressed"];
      expect(hover, `${background} 올림`).not.toBe(tokens["--note-body"]);
      expect(hover, `${background} 머리띠`).not.toBe(tokens["--note-head"]);
      expect(pressed, `${background} 켬`).not.toBe(hover);
      // 아이콘은 그래픽이므로 3:1 이상이면 된다.
      expect(contrast(tokens["--pn-text"], hover), `${background} 올림 아이콘`).toBeGreaterThanOrEqual(3);
      expect(contrast(tokens["--pn-text"], pressed), `${background} 켬 아이콘`).toBeGreaterThanOrEqual(3);
    }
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
    const settings = { ...EMPTY_THEME, notes: { custom2: { background: "#224466", accent: "#ffcc00" } } };
    expect(noteColors(settings, "custom2").background).toBe("#224466");
    expect(noteColors(settings, "custom1").background).toBe(NOTE_PRESETS.lavender);
    expect(themeCss(settings)).toContain('[data-note-color="custom2"]{');
  });
});

describe("앱 색", () => {
  it("바꾸지 않으면 원래 디자인(CSS 기본값)을 쓰고 바꾸면 덮어쓴다", () => {
    expect(themeCss(EMPTY_THEME)).not.toContain(":root");
    const css = themeCss({ ...EMPTY_THEME, app: { background: "#1f1d2b", accent: "#ff8a65" } });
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

describe("앱 색으로 담아 둔 내 색", () => {
  it("칸의 자리를 지키며 읽고, 올바르지 않거나 겹치는 색은 빈칸으로 둔다", () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ background: `#10203${index}` }));
    expect(parseTheme(null, null, JSON.stringify(many)).saved).toHaveLength(APP_SAVED_LIMIT);
    const parsed = parseTheme(
      null,
      null,
      JSON.stringify([
        { background: "#ABCDEF", accent: "#123456" },
        { background: "nope" },
        { background: "#abcdef", accent: "#123456" },
        { background: "#abcdef" },
        "broken",
      ]),
    );
    expect(parsed.saved).toEqual([{ background: "#abcdef", accent: "#123456" }, null, null, { background: "#abcdef" }]);
    expect(parseTheme(null, null, "{broken").saved).toEqual([]);
    expect(parseTheme(null, null, JSON.stringify({ background: "#abcdef" })).saved).toEqual([]);
  });

  it("한 칸만 바꾸고 다른 칸의 자리는 그대로 둔다", () => {
    const first = { background: "#111111" };
    const second = { background: "#222222" };
    expect(withSaved([], 2, first)).toEqual([null, null, first]);
    expect(withSaved([first, second], 0, null)).toEqual([null, second]);
    expect(withSaved([first, null, second], 2, null)).toEqual([first]);
    expect(withSaved([first], APP_SAVED_LIMIT, second)).toEqual([first]);
  });

  it("담아 둔 색은 화면의 색에 쓰이지 않는다", () => {
    const kept = { ...EMPTY_THEME, saved: [{ background: "#1f1d2b" }] };
    expect(themeCss(kept)).toBe(themeCss(EMPTY_THEME));
  });

  it("비워 둔 강조색과 글자색까지 같아야 같은 색이다", () => {
    expect(sameColors({ background: "#abcdef" }, { background: "#abcdef" })).toBe(true);
    expect(sameColors({ background: "#abcdef" }, { background: "#abcdef", accent: "#123456" })).toBe(false);
    expect(sameColors({ background: "#abcdef", text: "#111111" }, { background: "#abcdef", text: "#222222" })).toBe(false);
  });
});

describe("위젯의 기본 색", () => {
  it("메모의 기본 색 일곱 가지와 같고 차례도 같다", () => {
    const presets = widgetPresets(EMPTY_THEME);
    expect(presets.map((preset) => preset.id)).toEqual([...NOTE_PRESET_COLORS]);
    for (const color of PRESET_COLORS) {
      expect(presets.find((preset) => preset.id === color)?.colors).toEqual({ background: NOTE_PRESETS[color] });
    }
    expect(presets[6].colors).toEqual(WHITE_BLUE);
    expect(new Set(presets.map((preset) => preset.label)).size).toBe(7);
  });

  it("사용자가 바꾼 메모 색은 바꾼 값으로 보인다", () => {
    const changed = { background: "#102030", accent: "#405060", text: "#ffffff" };
    const presets = widgetPresets({ ...EMPTY_THEME, notes: { rose: changed, custom1: { background: "#abcdef" } } });
    expect(presets).toHaveLength(7);
    expect(presets.find((preset) => preset.id === "rose")?.colors).toEqual(changed);
    expect(presets.find((preset) => preset.id === "sage")?.colors).toEqual({ background: NOTE_PRESETS.sage });
    // 메모의 화이트 블루를 바꾸면 위젯의 일곱째 색도 바꾼 값이다.
    const blue = { background: "#ffffff", accent: "#123456" };
    expect(widgetPresets({ ...EMPTY_THEME, notes: { whiteblue: blue } })[6].colors).toEqual(blue);
  });

  it("색을 따로 정하기 시작할 때는 앱의 색에서 출발한다", () => {
    expect(startColors(EMPTY_THEME)).toEqual({ background: "#f8f5fe", accent: "#9b7edb" });
    const app = { background: "#1f1d2b", text: "#ffffff" };
    const started = startColors({ ...EMPTY_THEME, app });
    expect(started).toEqual(app);
    expect(started).not.toBe(app);
  });

  it("기본 색으로 앱 화면의 색을 만들면 글자와 강조색이 읽힌다", () => {
    for (const { label, colors } of widgetPresets(EMPTY_THEME)) {
      const tokens = appTokens(colors);
      expect(contrast(tokens["--pn-text"], tokens["--pn-bg"]), label).toBeGreaterThanOrEqual(READABLE_CONTRAST);
      expect(contrast(tokens["--pn-text"], tokens["--pn-surface"]), label).toBeGreaterThanOrEqual(READABLE_CONTRAST);
      expect(contrast(tokens["--pn-accent"], tokens["--pn-bg"]), label).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("저장된 테마 읽기", () => {
  it("올바른 색만 남기고 손상된 값은 무시한다", () => {
    const parsed = parseTheme(
      JSON.stringify({ rose: { background: "#FF0000", accent: "nope" }, sky: { background: "nope" }, unknown: { background: "#000000" } }),
      "{broken",
    );
    expect(parsed).toEqual({ notes: { rose: { background: "#ff0000" } }, app: null, saved: [] });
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

describe("글자색", () => {
  it("자동이면 바탕색에 맞춰 읽히는 색을 쓴다", () => {
    for (const background of ["#f5d5ce", "#1f1d2b", "#808080", "#ffffff"]) {
      expect(noteTokens({ background })["--pn-text"], background).toBe(autoText(background));
      expect(contrast(autoText(background), background), background).toBeGreaterThanOrEqual(READABLE_CONTRAST);
    }
  });

  it("직접 정한 글자색은 읽기 어려워도 고치지 않고 그대로 쓴다", () => {
    const tokens = noteTokens({ background: "#f5d5ce", text: "#F0C8C0" });
    expect(tokens["--pn-text"]).toBe("#f0c8c0");
    expect(contrast(tokens["--pn-text"], "#f5d5ce")).toBeLessThan(READABLE_CONTRAST);
    expect(appTokens({ background: "#1f1d2b", text: "#ffd166" })["--pn-text"]).toBe("#ffd166");
  });

  it("보조 글자와 완료한 글자는 정한 글자색에서 만들고 본문보다 진해지지 않는다", () => {
    const background = "#f8f5fe";
    const text = "#1d4e89";
    const tokens = noteTokens({ background, text });
    const base = contrast(text, background);
    for (const name of ["--pn-text-subtle", "--pn-text-secondary", "--pn-text-done"]) {
      expect(tokens[name], name).not.toBe(noteTokens({ background })[name]);
      expect(contrast(tokens[name], background), name).toBeLessThan(base);
      expect(contrast(tokens[name], background), name).toBeGreaterThan(1.5);
    }
    expect(contrast(tokens["--pn-text-subtle"], background)).toBeGreaterThan(contrast(tokens["--pn-text-secondary"], background));
  });

  it("글자색은 바탕색, 강조색과 따로 바뀐다", () => {
    const plain = noteTokens({ background: "#bfd4e3", accent: "#2266cc" });
    const colored = noteTokens({ background: "#bfd4e3", accent: "#2266cc", text: "#402010" });
    expect(colored["--pn-accent"]).toBe(plain["--pn-accent"]);
    expect(colored["--note-body"]).toBe(plain["--note-body"]);
    expect(colored["--pn-text"]).not.toBe(plain["--pn-text"]);
  });

  it("저장하고 읽어도 남고, 잘못된 글자색만 버린다", () => {
    const parsed = parseTheme(
      JSON.stringify({ rose: { background: "#f5d5ce", text: "#102030" }, sky: { background: "#bfd4e3", text: "red" } }),
      JSON.stringify({ background: "#123456", text: "#FEDCBA" }),
    );
    expect(parsed.notes).toEqual({ rose: { background: "#f5d5ce", text: "#102030" }, sky: { background: "#bfd4e3" } });
    expect(parsed.app).toEqual({ background: "#123456", text: "#fedcba" });
    expect(noteColors(parsed, "rose").text).toBe("#102030");
    expect(noteColors(parsed, "sky").text).toBe(autoText("#bfd4e3"));
    expect(themeCss(parsed)).toContain("--pn-text:#102030");
  });
});
