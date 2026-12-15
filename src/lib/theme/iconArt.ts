/**
 * 아이콘의 모양과 색이다. 앱 아이콘, 메모 창 아이콘, 캘린더 위젯 아이콘, 세네카 계산기 아이콘, 알림 영역 아이콘을 층(layer)의 목록으로 만든다.
 *
 * 모양은 저장소 소유자가 준 SVG(`main.svg`, `sticky.svg`, `calendar.svg`, `tray.svg`)의 경로를 그대로 쓰고 색만 바꾼다.
 * 층마다 색을 따로 정하므로(배경, 본체, 접힌 모서리, 선) 색이나 크기별 그림 파일이 필요 없다.
 * 같은 목록을 화면의 SVG(`IconArt.svelte`)와 창 아이콘(`icons.ts`)이 함께 쓴다.
 */
import type { NoteColor, TaskbarPolicy } from "../ipc/notes";
import { mix } from "./color";
import { appTokens, noteColors, type ThemeColors, type ThemeSettings } from "./theme";

/** 아이콘 좌표계의 한 변이다. 모든 경로가 이 크기에 맞춰져 있다. */
export const ART_SIZE = 256;

/** 왼쪽 위에서 오른쪽 아래로 가는 그러데이션이다. */
export interface IconGradient {
  from: string;
  to: string;
}

export interface IconLayer {
  /** SVG 경로다. */
  d: string;
  paint: string | IconGradient;
  /** 선의 굵기다. 있으면 채우지 않고 끝이 둥근 선으로 그린다. */
  stroke?: number;
  /** 경로 안쪽을 비우는 모양이면 `evenodd`다. */
  rule?: "evenodd";
}

const MAIN = {
  background: "M79 16 H177 A63 63 0 0 1 240 79 V177 A63 63 0 0 1 177 240 H79 A63 63 0 0 1 16 177 V79 A63 63 0 0 1 79 16 Z",
  paper: "M82 69 H174 Q183 69 183 78 V155 L143 195 H82 Q74 195 74 187 V77 Q74 69 82 69 Z",
  fold: "M143 195 V165 Q143 155 153 155 H183 Z",
  lines: "M104 100 H154 M104 128 H145",
};

const NOTE = {
  paper: "M42 18 H214 Q238 18 238 42 V171 L171 238 H42 Q18 238 18 214 V42 Q18 18 42 18 Z",
  fold: "M171 238 V187 Q171 171 187 171 H238 Z",
  lines: "M60 79 H196 M60 116 H167",
};

/** 캘린더 위젯 아이콘이다. 원본의 둥근 사각형은 같은 모양의 경로로 옮겼다. */
const CALENDAR = {
  background: "M67 12 H189 A55 55 0 0 1 244 67 V189 A55 55 0 0 1 189 244 H67 A55 55 0 0 1 12 189 V67 A55 55 0 0 1 67 12 Z",
  page: "M63 92 H193 A14 14 0 0 1 207 106 V167 L171 202 H63 A14 14 0 0 1 49 188 V106 A14 14 0 0 1 63 92 Z",
  header: "M49 79 A16 16 0 0 1 65 63 H191 A16 16 0 0 1 207 79 V110 H49 Z",
  rings:
    "M88.5 49 A6.5 6.5 0 0 1 95 55.5 V81.5 A6.5 6.5 0 0 1 82 81.5 V55.5 A6.5 6.5 0 0 1 88.5 49 Z M167.5 49 A6.5 6.5 0 0 1 174 55.5 V81.5 A6.5 6.5 0 0 1 161 81.5 V55.5 A6.5 6.5 0 0 1 167.5 49 Z",
  fold: "M171 202 V179 A12 12 0 0 1 183 167 H207 Z",
  lines: "M81 136 H160 M81 160 H135",
};

/**
 * 세네카 계산기 아이콘이다. 둥근 사각형 위에 더하기, 빼기, 곱하기, 등호를 놓는다.
 * 바탕과 기호를 따로 칠하므로 색마다 그림을 따로 두지 않는다. 계산기 창의 제목 표시줄도 같은 경로를 쓴다.
 */
export const SENECA = {
  background: CALENDAR.background,
  signs: "M70 92 H114 M92 70 V114 M142 92 H186 M77 149 L107 179 M107 149 L77 179 M142 153 H186 M142 175 H186",
  /** 기호의 선 굵기다. */
  stroke: 17,
};

const TRAY =
  "M51 26 H205 Q230 26 230 51 V166 L166 230 H51 Q26 230 26 205 V51 Q26 26 51 26 Z M76 69 H180 A10 10 0 0 1 180 89 H76 A10 10 0 0 1 76 69 Z M76 106 H155 A10 10 0 0 1 155 126 H76 A10 10 0 0 1 76 106 Z M166 230 V180 Q166 166 180 166 H230 L218 178 H184 Q178 178 178 184 V218 Z";

/** 앱 아이콘의 원래 강조색이다. */
const MAIN_ACCENT = "#a58ccb";

/** 앱 아이콘이다. 앱 색을 바꾸지 않았으면 원래 색으로, 바꿨으면 그 강조색과 바탕색으로 만든다. */
export function mainArt(settings: ThemeSettings): IconLayer[] {
  if (!settings.app) {
    return [
      { d: MAIN.background, paint: { from: "#cdbbe6", to: MAIN_ACCENT } },
      { d: MAIN.paper, paint: "#fcf9ff" },
      { d: MAIN.fold, paint: "#dfd1f0" },
      { d: MAIN.lines, paint: "#a58bcb", stroke: 11 },
    ];
  }
  const accent = appTokens(settings.app)["--pn-accent"];
  return [
    { d: MAIN.background, paint: { from: mix(accent, "#ffffff", 0.45), to: accent } },
    { d: MAIN.paper, paint: mix(settings.app.background, "#ffffff", 0.7) },
    { d: MAIN.fold, paint: mix(accent, "#ffffff", 0.62) },
    { d: MAIN.lines, paint: accent, stroke: 11 },
  ];
}

/** 메모 창 아이콘이다. 메모의 바탕색과 강조색으로 만든다. */
export function noteArt(background: string, accent: string): IconLayer[] {
  return [
    { d: NOTE.paper, paint: background },
    { d: NOTE.fold, paint: mix(background, accent, 0.45) },
    { d: NOTE.lines, paint: mix(accent, "#3e3a39", 0.35), stroke: 14 },
  ];
}

/**
 * 메모 창이라는 종류를 나타내는 아이콘이다. 메모마다 다른 색 대신 앱 색으로 만든다.
 * 작업 표시줄에서 메모 창을 종류별로 묶을 때 어느 메모가 앞에 있어도 같은 아이콘이 보이게 한다.
 */
export function noteKindArt(settings: ThemeSettings): IconLayer[] {
  const accent = settings.app ? appTokens(settings.app)["--pn-accent"] : MAIN_ACCENT;
  return noteArt(mix(accent, "#ffffff", 0.55), accent);
}

/** 캘린더 위젯 아이콘이다. 앱 색 자리(`app`)가 비어 있으면 원래 색으로, 있으면 그 강조색으로 만든다. */
export function calendarArt(settings: ThemeSettings): IconLayer[] {
  if (!settings.app) {
    return [
      { d: CALENDAR.background, paint: "#dccff7" },
      { d: CALENDAR.page, paint: "#ffffff" },
      { d: CALENDAR.header, paint: "#855cc7" },
      { d: CALENDAR.rings, paint: "#ffffff" },
      { d: CALENDAR.fold, paint: "#e8dbfa" },
      { d: CALENDAR.lines, paint: "#ba9bea", stroke: 12 },
    ];
  }
  const accent = appTokens(settings.app)["--pn-accent"];
  return [
    { d: CALENDAR.background, paint: mix(accent, "#ffffff", 0.62) },
    { d: CALENDAR.page, paint: "#ffffff" },
    { d: CALENDAR.header, paint: accent },
    { d: CALENDAR.rings, paint: "#ffffff" },
    { d: CALENDAR.fold, paint: mix(accent, "#ffffff", 0.72) },
    { d: CALENDAR.lines, paint: mix(accent, "#ffffff", 0.4), stroke: 12 },
  ];
}

/** 세네카 계산기 아이콘이다. 앱 색 자리(`app`)가 비어 있으면 원래 색으로, 있으면 그 강조색으로 만든다. */
export function senecaArt(settings: ThemeSettings): IconLayer[] {
  if (!settings.app) {
    return [
      { d: SENECA.background, paint: { from: "#a98be0", to: "#855cc7" } },
      { d: SENECA.signs, paint: "#ffffff", stroke: SENECA.stroke },
    ];
  }
  const tokens = appTokens(settings.app);
  const accent = tokens["--pn-accent"];
  return [
    { d: SENECA.background, paint: { from: mix(accent, "#ffffff", 0.22), to: accent } },
    { d: SENECA.signs, paint: tokens["--pn-on-accent"], stroke: SENECA.stroke },
  ];
}

/**
 * 아이콘을 그릴 때 쓰는 테마다. 앱 테마와 아이콘을 연동하지 않으면 앱 색을 바꾸지 않은 것으로 보고 원래 색으로 그린다.
 * 설정을 아직 모르면 연동하는 것으로 본다.
 */
export function iconTheme(policy: TaskbarPolicy | null, settings: ThemeSettings): ThemeSettings {
  return policy?.themeIcon === false ? { ...settings, app: null } : settings;
}

/**
 * 위젯 아이콘을 그릴 때 쓰는 테마다. 위젯에 색을 따로 정했으면(`own`) 앱 색 자리에 그 색을 넣는다.
 * 정하지 않았으면 위젯이 앱 테마를 따르므로 아이콘도 앱 색이다. 앱 테마와 아이콘을 연동하지 않으면 원래 색이다.
 */
export function widgetIconTheme(
  policy: TaskbarPolicy | null,
  settings: ThemeSettings,
  own: ThemeColors | null,
): ThemeSettings {
  return iconTheme(policy, own ? { ...settings, app: own } : settings);
}

/**
 * 메모 창 자신의 아이콘이다. 메모 색과 연동하면 그 메모의 색으로 만든다.
 * 연동하지 않으면 모든 메모 창이 메모 창이라는 종류의 아이콘을 쓴다.
 */
export function noteOwnArt(policy: TaskbarPolicy | null, settings: ThemeSettings, color: NoteColor): IconLayer[] {
  if (policy?.noteIcon === false) return noteKindArt(iconTheme(policy, settings));
  const { background, accent } = noteColors(settings, color);
  return noteArt(background, accent);
}

/**
 * 메모 창의 큰 아이콘이다. 작업표시줄과 창 전환 화면에 나온다.
 * 메모 관리 창과 하나로 묶여 작업표시줄에 나오면 묶음의 아이콘이 바뀌지 않도록 앱 아이콘을 쓴다. 그 밖에는 메모 창 자신의 아이콘이다.
 * 메모 창끼리 묶을 때도 창마다 자기 색의 아이콘을 쓰므로, 묶음의 단추에는 그 가운데 한 메모의 색이 나온다.
 * 설치한 앱에서는 종류별로 묶은 메모 단추가 같은 ID를 가진 시작 메뉴의 새 메모 바로가기 아이콘(`noteShortcutArt`)을 쓴다.
 */
export function noteTaskbarArt(policy: TaskbarPolicy | null, settings: ThemeSettings, color: NoteColor): IconLayer[] {
  if (policy?.note && policy.grouping === "app") return mainArt(iconTheme(policy, settings));
  return noteOwnArt(policy, settings, color);
}

/**
 * 새 메모 바로가기의 아이콘이다. `null`이면 설치 폴더의 기본 아이콘을 쓴다.
 * 설치한 앱에서 종류별로 묶은 메모 단추가 이 아이콘을 쓴다. 메모 색과 연동하고 메모 창이 열려 있으면 그 가운데
 * 한 메모의 색(`color`)으로 만든다. 그 밖에는 메모 창이라는 종류의 아이콘이다.
 */
export function noteShortcutArt(
  policy: TaskbarPolicy,
  settings: ThemeSettings,
  color: NoteColor | null,
): IconLayer[] | null {
  if (color !== null && policy.note && policy.grouping === "kind" && policy.noteIcon) {
    return noteOwnArt(policy, settings, color);
  }
  const theme = iconTheme(policy, settings);
  return theme.app ? noteKindArt(theme) : null;
}

/**
 * 캘린더 위젯의 큰 아이콘이다. 메모 관리 창과 하나로 묶이면 앱 아이콘을, 아니면 캘린더 아이콘을 쓴다.
 * `own`은 위젯에 따로 정한 색이다.
 */
export function calendarTaskbarArt(
  policy: TaskbarPolicy | null,
  settings: ThemeSettings,
  own: ThemeColors | null = null,
): IconLayer[] {
  if (policy?.calendar && policy.grouping === "app") return mainArt(iconTheme(policy, settings));
  return calendarArt(widgetIconTheme(policy, settings, own));
}

/**
 * 세네카 계산기의 큰 아이콘이다. 메모 관리 창과 하나로 묶이면 앱 아이콘을, 아니면 계산기 아이콘을 쓴다.
 * `own`은 계산기에 따로 정한 색이다.
 */
export function senecaTaskbarArt(
  policy: TaskbarPolicy | null,
  settings: ThemeSettings,
  own: ThemeColors | null = null,
): IconLayer[] {
  if (policy?.seneca && policy.grouping === "app") return mainArt(iconTheme(policy, settings));
  return senecaArt(widgetIconTheme(policy, settings, own));
}

/** 위젯마다 따로 정한 색이다. 정하지 않은 위젯은 `null`이며 앱 테마를 따른다. */
export interface WidgetColors {
  calendar: ThemeColors | null;
  seneca: ThemeColors | null;
}

export const NO_WIDGET_COLORS: WidgetColors = { calendar: null, seneca: null };

/** 작업표시줄에 나오는 단추 하나다. 설정 화면의 미리보기가 쓴다. */
export interface TaskbarButton {
  id: string;
  layers: IconLayer[];
  /** 메모 관리 창의 단추인지다. 미리보기에서 지금 쓰는 창으로 표시한다. */
  main: boolean;
}

/** 미리보기에서 메모 창을 나타내는 색이다. 창마다 표시할 때는 셋을 모두 보여 주고, 종류별로 묶을 때는 첫 색을 보여 준다. */
const SAMPLE_NOTES: NoteColor[] = ["butter", "rose", "sky"];

/**
 * 설정대로 창을 띄웠을 때 작업표시줄에 나오는 단추의 목록이다.
 * 메모 관리 창, 메모 창 셋, 캘린더 위젯, 세네카 계산기를 띄운 것으로 본다. 아이콘은 실제 창이 쓰는 것과 같은 함수로 고른다.
 * 메모 창을 종류별로 묶으면 설치한 앱의 단추처럼 새 메모 바로가기의 아이콘을 보여 준다.
 * 위젯은 위젯에 따로 정한 색(`widgets`)이 있으면 그 색으로 보여 준다.
 */
export function taskbarButtons(
  policy: TaskbarPolicy,
  settings: ThemeSettings,
  widgets: WidgetColors = NO_WIDGET_COLORS,
): TaskbarButton[] {
  const buttons: TaskbarButton[] = [
    { id: "main", layers: mainArt(iconTheme(policy, settings)), main: true },
  ];
  if (policy.note && policy.grouping === "kind") {
    const layers = noteShortcutArt(policy, settings, SAMPLE_NOTES[0]) ?? noteKindArt(iconTheme(policy, settings));
    buttons.push({ id: "note", layers, main: false });
  } else if (policy.note && policy.grouping === "window") {
    for (const color of SAMPLE_NOTES) {
      buttons.push({ id: `note-${color}`, layers: noteTaskbarArt(policy, settings, color), main: false });
    }
  }
  if (policy.calendar && policy.grouping !== "app") {
    buttons.push({ id: "calendar", layers: calendarTaskbarArt(policy, settings, widgets.calendar), main: false });
  }
  if (policy.seneca && policy.grouping !== "app") {
    buttons.push({ id: "seneca", layers: senecaTaskbarArt(policy, settings, widgets.seneca), main: false });
  }
  return buttons;
}

/** 알림 영역 아이콘이다. 한 가지 색으로 그린다. */
export function trayArt(color: string): IconLayer[] {
  return [{ d: TRAY, paint: color, rule: "evenodd" }];
}

/** 아이콘이 같은지 비교하는 값이다. 같으면 다시 그리지 않는다. */
export function artKey(layers: IconLayer[], size: number): string {
  return `${size}:${JSON.stringify(layers)}`;
}
