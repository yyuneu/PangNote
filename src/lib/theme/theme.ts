/**
 * 테마다. 메모 색과 앱 화면의 색을 정하고, 바탕색·강조색·글자색에서 나머지 색을 만들어 CSS 변수로 입힌다.
 *
 * - 메모 색: 기본 색 일곱 가지와 사용자가 만든 "내 색" 여섯 칸이다. 각 색에 바탕색, 강조색, 글자색을 지정할 수 있다.
 *   메모에는 색 이름(`lavender`, `custom1` 등)만 저장하므로 DB 구조가 바뀌지 않고, 색을 바꾸면 그 색을 쓰는 모든 메모가 바뀐다.
 *   메모 색은 바탕화면의 메모 창, 색 점, 색 버튼에 쓴다. 메모 관리 창의 편집 영역은 앱 색을 따른다.
 * - 앱 색: 메모 관리 창의 사이드바, 목록, 편집 영역, 제목 표시줄, 버튼, 메뉴의 색이다. 지정하지 않으면 원래 디자인을 그대로 쓴다.
 *   직접 만든 앱 색은 "내 색" 여섯 칸에 담아 두고 다시 고를 수 있다. 담아 둔 색은 고르기 전에는 화면에 쓰이지 않는다.
 *
 * 개별 화면은 색을 직접 쓰지 않고 이 변수만 쓴다. 오류·위험 색(`--pn-danger`)은 테마와 관계없이 그대로다.
 */
import { contrast, ensureContrast, hexToHsl, hslToHex, isDark, mix, normalizeHex } from "./color";
import {
  isCustomColor,
  NOTE_COLOR_NAMES,
  NOTE_COLORS,
  NOTE_PRESET_COLORS,
  type NoteColor,
  type PresetColor,
} from "../ipc/notes";

export interface ThemeColors {
  /** 바탕색이다. */
  background: string;
  /** 강조색이다. 비우면 바탕색에서 만든다. */
  accent?: string;
  /** 글자색이다. 비우면 바탕색에 맞춰 자동으로 정한다. 지정하면 명암비가 낮아도 고치지 않고 그대로 쓴다. */
  text?: string;
}

/** 사용자가 준 기본 메모 색이다. 메모 글자는 #3e3a39, 완료한 글자는 #888888이다. */
export const NOTE_PRESETS: Record<PresetColor, string> = {
  rose: "#f5d5ce",
  sage: "#c1c9a1",
  sky: "#bfd4e3",
  lavender: "#d9c3d6",
  butter: "#f4d7b0",
  white: "#e6dbd1",
};

/**
 * 화이트 블루다. 밝은 회색 바탕에 파란 강조색을 쓴다. 메모의 일곱째 기본 색이다.
 * 위의 여섯 색과 달리 강조색을 바탕색에서 만들지 않고 정해 둔다.
 */
export const WHITE_BLUE: ThemeColors = { background: "#f0f0f0", accent: "#0068b7" };

/** 색의 기본값이다. 내 색 칸은 기본값이 없다. 지워진 칸을 쓰는 메모는 라벤더로 보인다. */
export function defaultColors(color: NoteColor): ThemeColors {
  if (color === "whiteblue") return { ...WHITE_BLUE };
  return { background: isCustomColor(color) ? NOTE_PRESETS.lavender : NOTE_PRESETS[color] };
}

/** 색의 기본 바탕색이다. */
export function defaultBackground(color: NoteColor): string {
  return defaultColors(color).background;
}

const NOTE_TEXT = "#3e3a39";
const NOTE_DONE = "#888888";
const DARK_TEXT = "#f3eff2";
const DARK_DONE = "#9b979c";
/** 강조색 위의 어두운 글자다. 밝은 강조색에서 흰 글자 대신 쓴다. */
const ON_LIGHT = "#2a2629";

/** 앱 화면의 원래 색이다. 사용자가 바꾸지 않으면 CSS의 기본값을 그대로 쓰고, 편집 화면의 시작 값으로만 쓴다. */
export const APP_DEFAULT: Required<ThemeColors> = { background: "#f8f5fe", accent: "#9b7edb", text: "#3b3347" };

/**
 * 바탕색에서 강조색을 만든다. 같은 색상(hue)으로 밝기를 낮춘다.
 * 채도는 0.44까지만 올린다. 그보다 높으면 붉은 계열 바탕에서 강조색이 위험 색처럼 보인다.
 */
export function deriveAccent(background: string): string {
  const hsl = hexToHsl(background);
  const saturation = hsl.s < 0.06 ? 0.08 : Math.min(0.44, Math.max(0.3, hsl.s * 1.25));
  return ensureContrast(hslToHex({ h: hsl.h, s: saturation, l: 0.52 }), "#ffffff", 3);
}

/** 글자가 편하게 읽히는 명암비다. 사용자가 고른 글자색이 이보다 낮으면 알리기만 하고 고치지 않는다. */
export const READABLE_CONTRAST = 4.5;

/** 바탕색에 맞춰 자동으로 정한 글자색이다. 기본 글자색(#3e3a39)이 충분히 보이면 그대로 쓰고, 아니면 4.5:1이 될 때까지 진하게(어두운 바탕은 밝게) 한다. */
export function autoText(background: string): string {
  return ensureContrast(isDark(background) ? DARK_TEXT : NOTE_TEXT, background, READABLE_CONTRAST);
}

/**
 * 글자색에서 나오는 변수다.
 * 자동이면 바탕색에 맞춘 글자색을 쓰고 보조 글자의 명암비도 맞춘다.
 * 사용자가 글자색을 정했으면 그 색을 그대로 쓰고, 보조 글자·흐린 글자·완료한 글자는 같은 비율로 바탕색에 섞어 만든다.
 * 이때는 명암비를 고치지 않는다. 고치면 보조 글자가 본문보다 진해질 수 있다.
 */
function textTokens(background: string, textInput: string | undefined): Record<string, string> {
  const custom = normalizeHex(textInput ?? "");
  if (custom) {
    return {
      "--pn-text": custom,
      "--pn-text-subtle": mix(custom, background, 0.3),
      "--pn-text-secondary": mix(custom, background, 0.45),
      "--pn-text-done": mix(custom, background, 0.5),
    };
  }
  const text = autoText(background);
  return {
    "--pn-text": text,
    "--pn-text-subtle": ensureContrast(mix(text, background, 0.3), background, 4.5),
    "--pn-text-secondary": ensureContrast(mix(text, background, 0.45), background, 3),
    // 중간 밝기의 바탕에서 정해 둔 회색이 묻히지 않게 한다. 기본 색에서는 값이 그대로다.
    "--pn-text-done": ensureContrast(isDark(background) ? DARK_DONE : NOTE_DONE, background, 2),
  };
}

/** 바탕색, 강조색, 글자색에서 공통 변수를 만든다. 자동으로 정하는 글자와 강조색은 명암비를 맞춘다. */
function baseTokens(colors: ThemeColors, background: string): Record<string, string> {
  const dark = isDark(background);
  const accentInput = colors.accent;
  const texts = textTokens(background, colors.text);
  const text = texts["--pn-text"];
  const surface = dark ? mix(background, "#000000", 0.22) : "#ffffff";
  // 바탕 위의 체크박스 테두리, 구분선처럼 그래픽으로 보여야 하는 색은 3:1 이상이다.
  const accent = ensureContrast(normalizeHex(accentInput ?? "") ?? deriveAccent(background), background, 3);
  const onAccent = contrast("#ffffff", accent) >= contrast(ON_LIGHT, accent) ? "#ffffff" : ON_LIGHT;
  const accentSoft = mix(accent, surface, dark ? 0.72 : 0.84);
  return {
    "--pn-surface": surface,
    ...texts,
    "--pn-accent": accent,
    "--pn-accent-strong": ensureContrast(mix(accent, text, 0.18), background, 3.6),
    // 옅은 바탕 위의 작은 글자에 쓰므로 4.5:1 이상이다.
    "--pn-accent-text": ensureContrast(accent, accentSoft, 4.5),
    "--pn-accent-soft": accentSoft,
    "--pn-accent-line": mix(accent, background, 0.45),
    "--pn-on-accent": onAccent,
    "--pn-hover": mix(accentSoft, accent, 0.1),
    "--pn-border": mix(accentSoft, accent, 0.2),
  };
}

/** 단추의 바탕은 아이콘이 이 명암비 이상으로 보여야 한다. 아이콘은 그래픽이므로 3:1이다. */
const BUTTON_ICON_CONTRAST = 3;
const BUTTON_TINT_STEP = 0.04;
const BUTTON_TINT_MIN = 0.18;

/**
 * 메모 색 위에 놓인 단추의 바탕이다. 메모 색에 강조색을 섞어 만든다.
 * 강조색이 글자색과 가까우면 섞을수록 아이콘이 묻히므로, 아이콘이 보일 때까지 섞는 양을 줄인다.
 * 머리띠보다는 진해야 하므로 최솟값 아래로는 줄이지 않는다.
 */
function buttonTint(background: string, accent: string, text: string, amount: number): string {
  for (let current = amount; current > BUTTON_TINT_MIN; current -= BUTTON_TINT_STEP) {
    const tint = mix(background, accent, current);
    if (contrast(text, tint) >= BUTTON_ICON_CONTRAST) return tint;
  }
  return mix(background, accent, BUTTON_TINT_MIN);
}

/** 메모 색 하나의 변수다. 메모 창의 머리띠와 바탕, 목록의 색 점, 메모 안의 버튼·체크박스·달력·구분선에 쓴다. */
export function noteTokens(colors: ThemeColors): Record<string, string> {
  const background = normalizeHex(colors.background) ?? NOTE_PRESETS.lavender;
  const tokens = baseTokens(colors, background);
  return {
    ...tokens,
    "--note-body": background,
    "--note-dot": background,
    "--note-head": mix(background, tokens["--pn-accent"], 0.14),
    "--note-line": mix(background, tokens["--pn-accent"], 0.3),
    // 메모 색 바탕에 바로 놓인 단추를 올렸을 때와 켰을 때의 색이다. 머리띠(0.14) 위에서도 구별되게 그보다 진하다.
    "--note-hover": buttonTint(background, tokens["--pn-accent"], tokens["--pn-text"], 0.26),
    "--note-pressed": buttonTint(background, tokens["--pn-accent"], tokens["--pn-text"], 0.38),
  };
}

/** 앱 화면의 변수다. 사이드바, 목록, 편집 영역의 바탕, 선택 표시, 제목 표시줄, 배지에 쓴다. */
export function appTokens(colors: ThemeColors): Record<string, string> {
  const background = normalizeHex(colors.background) ?? APP_DEFAULT.background;
  const tokens = baseTokens(colors, background);
  const dark = isDark(background);
  const accent = tokens["--pn-accent"];
  return {
    ...tokens,
    "--pn-bg": background,
    "--pn-app-sidebar": dark ? mix(background, "#000000", 0.12) : mix(background, accent, 0.05),
    "--pn-app-list": background,
    "--pn-app-pane": mix(background, tokens["--pn-surface"], 0.4),
    "--pn-app-selected": mix(background, accent, 0.2),
    "--pn-app-selected-list": mix(background, accent, 0.16),
    "--pn-app-badge": mix(background, accent, 0.16),
    "--pn-app-badge-active": mix(background, accent, 0.28),
    "--pn-app-titlebar-hover": mix(background, accent, 0.12),
    "--pn-app-control": mix(background, accent, 0.25),
    "--pn-app-titlebar-from": mix(background, accent, 0.06),
    "--pn-app-titlebar-to": mix(background, accent, 0.1),
  };
}

function block(selector: string, tokens: Record<string, string>): string {
  return `${selector}{${Object.entries(tokens)
    .map(([name, value]) => `${name}:${value}`)
    .join(";")}}`;
}

export interface ThemeSettings {
  /** 사용자가 바꾼 기본 색과 만든 내 색이다. 없는 기본 색은 기본값을 쓰고, 없는 내 색 칸은 비어 있다. */
  notes: Partial<Record<NoteColor, ThemeColors>>;
  /** 사용자가 바꾼 앱 색이다. 없으면 원래 디자인이다. */
  app: ThemeColors | null;
  /** 앱 색으로 담아 둔 내 색이다. 칸의 차례대로이고 빈칸은 `null`이다. 끝의 빈칸은 두지 않는다. */
  saved: (ThemeColors | null)[];
}

/** 앱 색으로 담아 둘 수 있는 내 색 칸의 수다. 메모의 내 색 칸과 같다. */
export const APP_SAVED_LIMIT = 6;

/** 내 색의 한 칸을 바꾼 목록이다. `null`을 주면 칸을 비운다. 다른 칸의 자리는 그대로다. */
export function withSaved(
  saved: readonly (ThemeColors | null)[],
  index: number,
  colors: ThemeColors | null,
): (ThemeColors | null)[] {
  if (index < 0 || index >= APP_SAVED_LIMIT) return [...saved];
  const next = Array.from({ length: Math.max(saved.length, index + 1) }, (_, at) =>
    at === index ? colors : (saved[at] ?? null),
  );
  while (next.length > 0 && next[next.length - 1] === null) next.pop();
  return next;
}

export const EMPTY_THEME: ThemeSettings = { notes: {}, app: null, saved: [] };

/** 두 색이 같은 값인지 여부다. 비워 둔 강조색과 글자색은 비워 둔 것끼리만 같다. */
export function sameColors(first: ThemeColors, second: ThemeColors): boolean {
  return (
    first.background === second.background &&
    (first.accent ?? null) === (second.accent ?? null) &&
    (first.text ?? null) === (second.text ?? null)
  );
}

/** 메모 색의 실제 값(바탕색, 강조색, 글자색)이다. 바꾸지 않았으면 기본 색이다. */
export function noteColors(settings: ThemeSettings, color: NoteColor): Required<ThemeColors> {
  const colors = settings.notes[color] ?? defaultColors(color);
  const background = normalizeHex(colors.background) ?? defaultBackground(color);
  const tokens = noteTokens({ ...colors, background });
  return { background, accent: tokens["--pn-accent"], text: tokens["--pn-text"] };
}

/**
 * 위젯이 앱의 색을 따르다가 색을 따로 정하기 시작할 때의 값이다. 지금 보이는 앱의 색에서 출발해 그 순간에 색이 바뀌지 않게 한다.
 * 글자색은 앱에서 직접 정한 때에만 옮긴다. 옮기면 바탕색을 바꿔도 글자색이 따라 바뀌지 않는다.
 */
export function startColors(settings: ThemeSettings): ThemeColors {
  return settings.app ? { ...settings.app } : { background: APP_DEFAULT.background, accent: APP_DEFAULT.accent };
}

/** 위젯에서 바로 고를 수 있는 색 하나다. */
export interface WidgetPreset {
  id: string;
  label: string;
  colors: ThemeColors;
}

/**
 * 위젯의 기본 색 일곱 가지다. 메모의 기본 색과 같은 색이고 차례도 같다.
 * 사용자가 메모의 기본 색을 바꿨으면 바꾼 값을 쓴다. 메모의 색 메뉴에 보이는 색과 같다.
 */
export function widgetPresets(settings: ThemeSettings): WidgetPreset[] {
  return NOTE_PRESET_COLORS.map((color) => ({
    id: color,
    label: NOTE_COLOR_NAMES[color],
    colors: settings.notes[color] ?? defaultColors(color),
  }));
}

/**
 * 테마 전체의 CSS다. 메모 색은 늘 만들고, 앱 색은 바꿨을 때만 만든다.
 * `[data-note-color]`는 메모 창, 색 점, 색 버튼에 쓴다. 그 밖의 화면은 `:root`의 앱 색을 쓴다.
 */
export function themeCss(settings: ThemeSettings): string {
  const parts = NOTE_COLORS.map((color) => {
    return block(`[data-note-color="${color}"]`, noteTokens(settings.notes[color] ?? defaultColors(color)));
  });
  if (settings.app) parts.unshift(block(":root", appTokens(settings.app)));
  return parts.join("\n");
}

/** 설정 값을 읽어 올바른 색만 남긴다. 손상된 값은 무시하고 기본 색을 쓴다. */
export function parseTheme(
  notesJson: string | null,
  appJson: string | null,
  savedJson: string | null = null,
): ThemeSettings {
  const clean = (value: unknown): ThemeColors | null => {
    if (typeof value !== "object" || value === null) return null;
    const { background, accent, text } = value as Record<string, unknown>;
    const bg = typeof background === "string" ? normalizeHex(background) : null;
    if (!bg) return null;
    const colors: ThemeColors = { background: bg };
    const ac = typeof accent === "string" ? normalizeHex(accent) : null;
    if (ac) colors.accent = ac;
    const tx = typeof text === "string" ? normalizeHex(text) : null;
    if (tx) colors.text = tx;
    return colors;
  };
  const notes: ThemeSettings["notes"] = {};
  try {
    const parsed = notesJson ? (JSON.parse(notesJson) as Record<string, unknown>) : {};
    for (const color of NOTE_COLORS) {
      const value = clean(parsed[color]);
      if (value) notes[color] = value;
    }
  } catch {
    // 손상된 설정은 무시한다
  }
  let app: ThemeColors | null = null;
  try {
    app = appJson ? clean(JSON.parse(appJson)) : null;
  } catch {
    app = null;
  }
  // 담아 둔 색은 칸의 자리를 지키며 읽는다. 올바르지 않거나 앞 칸과 같은 색은 빈칸으로 둔다.
  const saved: (ThemeColors | null)[] = [];
  try {
    const parsed: unknown = savedJson ? JSON.parse(savedJson) : [];
    for (const item of (Array.isArray(parsed) ? parsed : []).slice(0, APP_SAVED_LIMIT)) {
      const value = clean(item);
      saved.push(value && !saved.some((kept) => kept !== null && sameColors(kept, value)) ? value : null);
    }
    while (saved.length > 0 && saved[saved.length - 1] === null) saved.pop();
  } catch {
    saved.length = 0;
  }
  return { notes, app, saved };
}
