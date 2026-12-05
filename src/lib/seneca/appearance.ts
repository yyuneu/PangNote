/**
 * 세네카 계산기 창의 모양이다. 바탕색, 강조색, 창의 투명도를 설정 표의 값 하나에 JSON으로 보관한다.
 * 색을 정하지 않으면 앱의 테마를 그대로 따른다. 색을 정하면 앱 화면과 같은 방식으로 나머지 색을 만든다.
 */
import { clampOpacity, MAX_OPACITY, parseColors } from "../calendar/widgetAppearance";
import { contrast, ensureContrast, mix, normalizeHex } from "../theme/color";
import { appTokens, type ThemeColors } from "../theme/theme";

/** 설정 표에서 계산기의 모양을 저장하는 키다. */
export const SENECA_WIDGET_KEY = "seneca.widget";

export interface SenecaAppearance {
  /** 창의 불투명도다. 100이면 비치지 않는다. */
  opacity: number;
  /** 사용자가 정한 바탕색과 강조색이다. `null`이면 앱의 테마를 따른다. 글자색은 바탕색에 맞춰 자동으로 정한다. */
  colors: ThemeColors | null;
}

export const DEFAULT_SENECA_APPEARANCE: SenecaAppearance = { opacity: MAX_OPACITY, colors: null };

/** 미리 정해 둔 색이다. 누르면 바탕색과 강조색이 함께 바뀐다. */
export const SENECA_COLOR_PRESETS: { id: string; label: string; colors: Required<Omit<ThemeColors, "text">> }[] = [
  { id: "lavender", label: "라벤더", colors: { background: "#f8f5fe", accent: "#9b7edb" } },
  { id: "blue", label: "블루", colors: { background: "#f0f0f0", accent: "#0068b7" } },
  { id: "sage", label: "세이지", colors: { background: "#e6ebe4", accent: "#6b8c76" } },
  { id: "graphite", label: "그래파이트", colors: { background: "#2c2e33", accent: "#8fb4e8" } },
];

/** 오류 색과 주의 색의 원래 값이다. app.css의 `--pn-danger`, `--pn-warning`과 같다. */
const DANGER = "#a8443d";
const WARNING = "#8a5414";
/** 오류와 주의의 글자가 바탕 위에서 읽히는 명암비다. */
const SIGNAL_CONTRAST = 4.5;

/** 저장된 값을 읽는다. 없거나 깨진 항목은 기본값을 쓴다. 글자색은 받지 않는다. */
export function parseSenecaAppearance(json: string | null): SenecaAppearance {
  if (!json) return DEFAULT_SENECA_APPEARANCE;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return DEFAULT_SENECA_APPEARANCE;
  }
  if (typeof raw !== "object" || raw === null) return DEFAULT_SENECA_APPEARANCE;
  const { opacity, colors } = raw as Record<string, unknown>;
  const parsed = parseColors(colors);
  return {
    opacity: clampOpacity(opacity),
    colors: parsed ? withoutText(parsed) : null,
  };
}

function withoutText(colors: ThemeColors): ThemeColors {
  return colors.accent ? { background: colors.background, accent: colors.accent } : { background: colors.background };
}

export function serializeSenecaAppearance(appearance: SenecaAppearance): string {
  return JSON.stringify({
    opacity: clampOpacity(appearance.opacity),
    colors: appearance.colors ? withoutText(appearance.colors) : null,
  });
}

/**
 * 강조색 위의 글자색이다. 버튼의 글자는 작으므로 4.5:1 이상이어야 한다.
 * 앱이 고른 색으로 모자라면 흰색과 검은색 가운데 더 잘 보이는 쪽을 쓴다. 어떤 색 위에서도 둘 중 하나는 4.5:1을 넘는다.
 */
function readableOnAccent(picked: string, accent: string): string {
  if (contrast(picked, accent) >= SIGNAL_CONTRAST) return picked;
  return contrast("#ffffff", accent) >= contrast("#000000", accent) ? "#ffffff" : "#000000";
}

/**
 * 계산기의 가장 바깥 요소에 줄 CSS 변수다. 색을 정하지 않았으면 빈 문자열이며 `:root`의 테마 변수가 그대로 쓰인다.
 * 색을 정했으면 오류 색과 주의 색도 그 바탕에서 읽히게 맞춘다. 어두운 바탕에서는 원래의 색이 묻힌다.
 * 두 색은 색상(hue)을 그대로 두므로 강조색을 무엇으로 정해도 오류와 주의로 구별된다.
 */
export function senecaTokens(colors: ThemeColors): Record<string, string> {
  const tokens = appTokens(colors);
  const surface = tokens["--pn-surface"];
  // 오류와 주의의 글은 카드(surface)와 창의 바탕(bg) 어디에나 놓인다. 두 곳 모두에서 읽히게 맞춘다.
  const readable = (color: string): string =>
    ensureContrast(ensureContrast(color, surface, SIGNAL_CONTRAST), tokens["--pn-bg"], SIGNAL_CONTRAST);
  const warning = readable(WARNING);
  return {
    ...tokens,
    "--pn-on-accent": readableOnAccent(tokens["--pn-on-accent"], tokens["--pn-accent"]),
    "--pn-danger": readable(DANGER),
    "--pn-warning": warning,
    "--pn-warning-soft": mix(surface, warning, 0.16),
  };
}

export function senecaStyle(appearance: SenecaAppearance): string {
  if (appearance.colors === null) return "";
  return Object.entries(senecaTokens(appearance.colors))
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

/**
 * 고른 색을 그대로 쓰지 못한 까닭을 알린다. 그대로 썼으면 `null`이다.
 * 강조색이 바탕색과 비슷하면 버튼과 테두리가 보이도록 자동으로 진하게(어두운 바탕에서는 밝게) 한다.
 */
export function colorNotice(colors: ThemeColors | null): string | null {
  if (colors === null) return null;
  const picked = normalizeHex(colors.accent ?? "");
  if (picked === null) return null;
  const used = appTokens(colors)["--pn-accent"];
  if (used === picked) return null;
  const ratio = contrast(picked, normalizeHex(colors.background) ?? "#ffffff");
  return `강조색이 바탕색과 비슷해요(명암비 ${ratio.toFixed(1)}:1). 버튼이 보이도록 ${used.toUpperCase()}로 맞춰 보여요.`;
}
