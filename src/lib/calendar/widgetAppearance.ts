/**
 * 캘린더 위젯의 모양이다. 종류(기본형·오늘 중심형·미니형), 창의 투명도, 사용자가 정한 색을 설정 표의 값 하나에 JSON으로 보관한다.
 * 색을 정하지 않으면 앱의 테마를 그대로 따른다.
 */
import { t } from "../i18n";
import { normalizeHex } from "../theme/color";
import { appTokens, type ThemeColors } from "../theme/theme";

/** 설정 표에서 위젯의 모양을 저장하는 키다. */
export const WIDGET_KEY = "calendar.widget";
/** 창이 가장 많이 비칠 때의 불투명도다. 이보다 낮으면 글자를 읽기 어렵다. 단위는 퍼센트다. */
export const MIN_OPACITY = 40;
export const MAX_OPACITY = 100;
export const OPACITY_STEP = 5;

/** 위젯의 종류다. 시안의 세 가지다. */
export type WidgetType = "basic" | "today" | "mini";

/** 종류의 이름과, 그 종류로 바꿀 때 맞추는 창의 크기다. 크기는 논리 픽셀이다. */
export const WIDGET_TYPES: { value: WidgetType; label: string; hint: string; width: number; height: number }[] = [
  { value: "basic", label: t("기본형"), hint: t("달력과 고른 날의 일정을 함께 봐요"), width: 540, height: 300 },
  { value: "today", label: t("오늘 중심형"), hint: t("오늘 Todo에 집중해요"), width: 300, height: 300 },
  { value: "mini", label: t("미니형"), hint: t("작은 공간에 월간 달력만 둬요"), width: 270, height: 290 },
];

export interface WidgetAppearance {
  type: WidgetType;
  /** 창의 불투명도다. 100이면 비치지 않는다. */
  opacity: number;
  /** 사용자가 정한 바탕색·강조색·글자색이다. `null`이면 앱의 테마를 따른다. */
  colors: ThemeColors | null;
}

export const DEFAULT_APPEARANCE: WidgetAppearance = { type: "basic", opacity: MAX_OPACITY, colors: null };

/** 불투명도를 허용하는 범위와 단계에 맞춘다. 숫자가 아니면 비치지 않는 값이다. */
export function clampOpacity(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return MAX_OPACITY;
  const stepped = Math.round(value / OPACITY_STEP) * OPACITY_STEP;
  return Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, stepped));
}

/** 저장된 색을 읽는다. 바탕색이 올바르지 않으면 색을 정하지 않은 것으로 본다. */
export function parseColors(raw: unknown): ThemeColors | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { background, accent, text } = raw as Record<string, unknown>;
  const base = typeof background === "string" ? normalizeHex(background) : null;
  if (base === null) return null;
  const colors: ThemeColors = { background: base };
  const accentHex = typeof accent === "string" ? normalizeHex(accent) : null;
  const textHex = typeof text === "string" ? normalizeHex(text) : null;
  if (accentHex) colors.accent = accentHex;
  if (textHex) colors.text = textHex;
  return colors;
}

/** 저장된 값을 읽는다. 없거나 깨진 항목은 기본값을 쓴다. */
export function parseAppearance(json: string | null): WidgetAppearance {
  if (!json) return DEFAULT_APPEARANCE;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return DEFAULT_APPEARANCE;
  }
  if (typeof raw !== "object" || raw === null) return DEFAULT_APPEARANCE;
  const { type, opacity, colors } = raw as Record<string, unknown>;
  return {
    type: WIDGET_TYPES.find((option) => option.value === type)?.value ?? DEFAULT_APPEARANCE.type,
    opacity: clampOpacity(opacity),
    colors: parseColors(colors),
  };
}

export function serializeAppearance(appearance: WidgetAppearance): string {
  return JSON.stringify({
    type: appearance.type,
    opacity: clampOpacity(appearance.opacity),
    colors: appearance.colors,
  });
}

/**
 * 위젯의 가장 바깥 요소에 줄 CSS 변수다. 색을 정했으면 앱 화면과 같은 방식으로 파생 색까지 만든다.
 * 색을 정하지 않았으면 빈 문자열이며 `:root`의 테마 변수가 그대로 쓰인다.
 */
export function appearanceStyle(appearance: WidgetAppearance): string {
  if (appearance.colors === null) return "";
  return Object.entries(appTokens(appearance.colors))
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}
