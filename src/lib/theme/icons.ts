/**
 * 창의 아이콘과 알림 영역의 아이콘을 테마 색으로 다시 그린다.
 *
 * 창에는 아이콘이 둘 있다. 작은 아이콘은 창 자체를 나타내고, 큰 아이콘은 작업 표시줄과 창 전환 화면에 나온다.
 * 캔버스에 그린 픽셀을 넘기므로 SVG 해석기나 새 의존성이 필요 없다. 색, 화면 배율, 작업 표시줄 설정이 바뀔 때만 그리고
 * 이전과 같은 그림이면 다시 그리지 않는다. 넘긴 그림은 바로 해제한다.
 *
 * 작업 표시줄은 작은 아이콘이 바뀔 때 단추의 그림을 다시 읽는다. 큰 아이콘만 바꾸면 단추에 이전 그림이 남는다.
 * 그래서 큰 아이콘을 먼저 바꾸고, 큰 아이콘이 바뀌었으면 작은 아이콘을 같은 그림이어도 다시 넘긴다.
 *
 * 창마다 색의 기준이 다르다. 메모 관리 창은 앱 테마, 메모 창은 메모의 색, 위젯은 위젯에 정한 색(없으면 앱 테마)이다.
 * 같은 ID의 바로가기가 있는 단추(설치한 앱, 고정한 단추)는 바로가기의 아이콘을 쓰므로 바로가기도 같은 기준으로 바꾼다. 메모 관리 창은 닫혀 있을 수 있으므로
 * 창마다 자기 종류의 바로가기를 맡고, 메모 관리 창은 창이 없는 종류까지 맡는다.
 */
import { Image } from "@tauri-apps/api/image";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { t } from "../i18n";
import { parseAppearance, WIDGET_KEY } from "../calendar/widgetAppearance";
import {
  getSetting,
  isNotePinned,
  setAppShortcutIcon,
  setTaskbarIcon,
  type NoteColor,
  type ShortcutIcon,
  type ShortcutKind,
  type TaskbarPolicy,
} from "../ipc/notes";
import { parseSenecaAppearance, SENECA_WIDGET_KEY } from "../seneca/appearance";
import {
  ART_SIZE,
  artKey,
  calendarArt,
  calendarTaskbarArt,
  iconTheme,
  mainArt,
  noteOwnArt,
  noteShortcutArt,
  noteTaskbarArt,
  senecaArt,
  senecaTaskbarArt,
  trayArt,
  widgetIconTheme,
  type IconLayer,
  type WidgetColors,
} from "./iconArt";
import { APP_DEFAULT, appTokens, type ThemeColors, type ThemeSettings } from "./theme";

/** 배율 100%에서 작은 아이콘의 한 변이다. */
const SMALL_SIZE = 16;
/** 배율 100%에서 큰 아이콘의 한 변이다. 작업 표시줄이 줄여 쓰므로 두 배로 그려 넘긴다. */
const BIG_SIZE = 32;
const BIG_OVERSAMPLE = 2;
const MAX_SIZE = 256;
/** 이보다 작게 그리면 선이 흐려지므로 선을 굵게 한다. */
const THIN_BELOW = 32;
const THIN_BOOST = 1.5;

/** 아이콘 하나를 픽셀로 그린다. */
export function drawArt(layers: IconLayer[], size: number): ImageData {
  const element = document.createElement("canvas");
  element.width = size;
  element.height = size;
  const context = element.getContext("2d");
  if (!context) throw new Error(t("캔버스를 쓸 수 없어요"));
  context.scale(size / ART_SIZE, size / ART_SIZE);
  context.lineCap = "round";
  for (const layer of layers) {
    let paint: string | CanvasGradient;
    if (typeof layer.paint === "string") {
      paint = layer.paint;
    } else {
      paint = context.createLinearGradient(16, 16, 240, 240);
      paint.addColorStop(0, layer.paint.from);
      paint.addColorStop(1, layer.paint.to);
    }
    const path = new Path2D(layer.d);
    if (layer.stroke) {
      context.strokeStyle = paint;
      context.lineWidth = layer.stroke * (size < THIN_BELOW ? THIN_BOOST : 1);
      context.stroke(path);
    } else {
      context.fillStyle = paint;
      context.fill(path, layer.rule ?? "nonzero");
    }
  }
  return context.getImageData(0, 0, size, size);
}

/** 자리마다 마지막으로 넘긴 그림이다. 같은 그림은 다시 넘기지 않는다. */
const applied = new Map<string, string>();

/** 그림을 넘긴다. 이전과 같은 그림이면 넘기지 않고 `false`를 돌려준다. */
async function apply(
  slot: "small" | "big" | "tray",
  layers: IconLayer[],
  size: number,
  set: (image: Image) => Promise<unknown>,
): Promise<boolean> {
  const key = artKey(layers, size);
  if (applied.get(slot) === key) return false;
  const data = drawArt(layers, size);
  const image = await Image.new(new Uint8Array(data.data.buffer), data.width, data.height);
  try {
    await set(image);
    applied.set(slot, key);
  } finally {
    // 받은 쪽이 픽셀을 복사해 가므로 넘긴 그림은 남겨 두지 않는다.
    await image.close().catch(() => {});
  }
  return true;
}

/** 창의 큰 아이콘과 작은 아이콘을 바꾼다. 큰 아이콘이 바뀌면 작업 표시줄이 다시 읽도록 작은 아이콘도 다시 넘긴다. */
async function applyWindow(
  smallArt: IconLayer[],
  smallSize: number,
  bigArt: IconLayer[],
  bigSize: number,
): Promise<void> {
  const window_ = getCurrentWindow();
  if (await apply("big", bigArt, bigSize, (image) => setTaskbarIcon(image.rid))) applied.delete("small");
  await apply("small", smallArt, smallSize, (image) => window_.setIcon(image));
}

/** 바로가기 아이콘 파일에 넣는 크기다. Windows가 배율과 보기 방식에 맞는 크기를 골라 쓴다. */
const SHORTCUT_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

/** 바로가기 한 종류에 쓸 그림이다. `layers`가 `null`이면 기본 아이콘을 쓴다. */
interface ShortcutArt {
  kind: ShortcutKind;
  /** 작업 표시줄에 고정한 메모의 식별자다. 없으면 시작 메뉴의 바로가기다. */
  note?: string;
  layers: IconLayer[] | null;
}

/**
 * 시작 메뉴와 바탕화면의 앱·위젯·새 메모 바로가기 아이콘을 바꾼다. 설치한 앱은 창 단추와 고정한 단추에 창의 아이콘이 아닌
 * 같은 앱 사용자 모델 ID를 가진 바로가기의 아이콘을 쓴다. 이 창이 마지막으로 넘긴 그림과 같은 종류는 넘기지 않는다.
 */
async function applyShortcut(art: ShortcutArt[]): Promise<void> {
  const changed = art
    .map((item) => ({ ...item, slot: item.note ? PINNED_SLOT : `shortcut:${item.kind}`, key: JSON.stringify(item.layers) }))
    .filter((item) => applied.get(item.slot) !== item.key);
  if (changed.length === 0) return;
  const images: Image[] = [];
  const draw = async (layers: IconLayer[] | null): Promise<number[] | null> => {
    if (!layers) return null;
    const rids: number[] = [];
    for (const size of SHORTCUT_SIZES) {
      const data = drawArt(layers, size);
      const image = await Image.new(new Uint8Array(data.data.buffer), data.width, data.height);
      images.push(image);
      rids.push(image.rid);
    }
    return rids;
  };
  try {
    const icons: ShortcutIcon[] = [];
    for (const item of changed) icons.push({ kind: item.kind, note: item.note, images: await draw(item.layers) });
    await setAppShortcutIcon(icons);
    for (const item of changed) applied.set(item.slot, item.key);
  } finally {
    // 받은 쪽이 픽셀을 복사해 가므로 넘긴 그림은 남겨 두지 않는다.
    await Promise.all(images.map((image) => image.close().catch(() => {})));
  }
}

/** 메모 창의 색이다. 메모 창이 정하고, 테마가 바뀌면 그 색으로 다시 그린다. */
let stickyColor: NoteColor | null = null;
/** 캘린더 위젯 창의 라벨이다. */
const CALENDAR_WINDOW = "calendar";
/** 세네카 계산기 창의 라벨이다. */
const SENECA_WINDOW = "seneca";
/** 작업 표시줄 설정이다. 창마다 읽어서 알려 준다. 모르면 테마와 메모 색에 맞춘 창 자신의 아이콘을 쓴다. */
let policy: TaskbarPolicy | null = null;
/** 위젯에 따로 정한 색이다. 위젯 창이 알린다. 아직 모르면 `undefined`이고 그동안에는 앱 테마로 그리며 바로가기를 건드리지 않는다. */
let widgetColors: ThemeColors | null | undefined;
/** 위젯의 색이 잇달아 바뀔 때 마지막 색으로 한 번만 그리기까지의 시간이다. 단위는 밀리초다. */
const WIDGET_COLOR_DELAY = 400;
let widgetTimer: ReturnType<typeof setTimeout> | undefined;
/** 메모 창이 하나라도 열려 있는지다. 메모 관리 창이 알린다. 아직 모르면 `null`이다. */
let noteWindowsOpen: boolean | null = null;
/** 이 메모 창이 새 메모 바로가기의 아이콘을 맡는지다. 열려 있는 메모 창 가운데 하나만 맡는다. */
let noteShortcutOwner = false;
/** 새 메모 바로가기의 아이콘을 넘긴 기록의 자리다. */
const NOTE_SHORTCUT_SLOT = "shortcut:note";
/** 작업 표시줄에 고정한 이 메모의 아이콘을 넘긴 기록의 자리다. */
const PINNED_SLOT = "shortcut:pinned";
/** 메모 창 라벨의 앞부분이다. 뒤에 메모 식별자가 온다. */
const NOTE_WINDOW_PREFIX = "note-";
let watchingPin = false;
/** 마지막으로 그린 테마다. 화면 배율이 바뀌면 이 테마로 다시 그린다. */
let lastSettings: ThemeSettings | null = null;
let watchingScale = false;
/** 아이콘을 바꾸는 작업의 줄이다. */
let queue: Promise<void> = Promise.resolve();
/** 작업 표시줄이 단추를 만든 뒤에 작은 아이콘을 한 번 더 넘기기까지의 시간이다. 단위는 밀리초다. */
const RESEND_DELAY = 600;
let resend: ReturnType<typeof setTimeout> | undefined;

/** 창이 배율이 다른 화면으로 옮겨 가면 그 배율에 맞는 크기로 다시 그린다. */
function watchScale(): void {
  if (watchingScale || typeof window.matchMedia !== "function") return;
  watchingScale = true;
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  query.addEventListener(
    "change",
    () => {
      watchingScale = false;
      if (lastSettings) void applyThemeIcons(lastSettings).catch(() => {});
    },
    { once: true },
  );
}

/**
 * 메모 창을 쓰는 동안 작업 표시줄에 고정할 수 있고, 고정했다는 알림은 없다. 창으로 돌아올 때마다 아직 맞추지 않은
 * 바로가기가 있는지 본다. 이미 맞췄으면 색이 바뀔 때까지 확인하지 않는다.
 */
function watchPin(): void {
  if (watchingPin) return;
  watchingPin = true;
  window.addEventListener("focus", () => {
    if (policy?.grouping !== "window" || !policy.note || applied.has(PINNED_SLOT)) return;
    if (lastSettings) void applyThemeIcons(lastSettings).catch(() => {});
  });
}

/** 메모 창이 자기 메모 색을 알린다. 색을 바꾸면 다시 부른다. */
export async function setStickyIconColor(color: NoteColor, settings: ThemeSettings): Promise<void> {
  stickyColor = color;
  await applyThemeIcons(settings);
}

/**
 * 위젯 창이 위젯에 정한 색을 알린다. 정하지 않았으면 `null`이다. 처음에는 바로 그린다.
 * 그 뒤에는 색을 고르는 동안 잇달아 바뀌므로 멈춘 뒤에 한 번 그린다. 그릴 때마다 바로가기 파일을 고치기 때문이다.
 */
export function setWidgetIconColors(colors: ThemeColors | null, settings: ThemeSettings): void {
  const first = widgetColors === undefined;
  widgetColors = colors;
  clearTimeout(widgetTimer);
  const draw = (): void => void applyThemeIcons(lastSettings ?? settings).catch(() => {});
  if (first) draw();
  else widgetTimer = setTimeout(draw, WIDGET_COLOR_DELAY);
}

/**
 * 메모 관리 창이 메모 창이 열려 있는지를 알린다. 열려 있으면 그 가운데 한 창이 새 메모 바로가기를 메모 색으로 그리고,
 * 모두 닫히면 메모 관리 창이 메모 창이라는 종류의 아이콘으로 되돌린다.
 */
export async function setNoteWindowsOpen(open: boolean, settings: ThemeSettings): Promise<void> {
  if (noteWindowsOpen === open) return;
  noteWindowsOpen = open;
  // 그동안 메모 창이 바로가기를 바꿨을 수 있으므로 이 창이 전에 넘긴 그림과 같아도 다시 넘긴다.
  applied.delete(NOTE_SHORTCUT_SLOT);
  await applyThemeIcons(settings);
}

/** 메모 창이 새 메모 바로가기의 아이콘을 맡는지를 알린다. 맡는 창이 바뀔 때마다 다시 부른다. */
export async function setNoteShortcutOwner(owner: boolean, settings: ThemeSettings): Promise<void> {
  if (noteShortcutOwner === owner) return;
  noteShortcutOwner = owner;
  // 그동안 다른 창이 바로가기를 바꿨을 수 있으므로 이 창이 전에 넘긴 그림과 같아도 다시 넘긴다.
  applied.delete(NOTE_SHORTCUT_SLOT);
  await applyThemeIcons(settings);
}

/** 위젯마다 따로 정한 색을 설정에서 읽는다. 위젯 창이 열려 있지 않아도 그 위젯의 아이콘을 그릴 수 있다. */
export async function loadWidgetColors(): Promise<WidgetColors> {
  const [calendar, seneca] = await Promise.all([getSetting(WIDGET_KEY), getSetting(SENECA_WIDGET_KEY)]);
  return { calendar: parseAppearance(calendar).colors, seneca: parseSenecaAppearance(seneca).colors };
}

/** 메모 관리 창이 맡는 바로가기의 그림이다. 메인 앱과 두 위젯, 그리고 메모 창이 없을 때의 새 메모다. */
async function mainShortcuts(
  policy: TaskbarPolicy,
  settings: ThemeSettings,
  main: IconLayer[],
): Promise<ShortcutArt[]> {
  const art: ShortcutArt[] = [{ kind: "main", layers: iconTheme(policy, settings).app ? main : null }];
  if (noteWindowsOpen === false) art.push({ kind: "note", layers: noteShortcutArt(policy, settings, null) });
  // 위젯의 색을 읽지 못하면 위젯의 바로가기는 그대로 둔다.
  const widgets = await loadWidgetColors().catch(() => null);
  if (widgets) {
    const calendar = widgetIconTheme(policy, settings, widgets.calendar);
    const seneca = widgetIconTheme(policy, settings, widgets.seneca);
    art.push({ kind: "calendar", layers: calendar.app ? calendarArt(calendar) : null });
    art.push({ kind: "seneca", layers: seneca.app ? senecaArt(seneca) : null });
  }
  return art;
}

/** 창이 작업 표시줄 설정을 알린다. 설정이 바뀌면 다시 부른다. */
export async function setIconPolicy(next: TaskbarPolicy, settings: ThemeSettings): Promise<void> {
  const before = policy;
  policy = next;
  await applyThemeIcons(settings);
  // 창이 처음 보일 때와 표시 여부나 묶는 방식이 바뀔 때 작업 표시줄이 단추를 만든다. 단추를 만드는 사이에 넘긴 아이콘은
  // 놓칠 수 있고, 그러면 이전 그림이나 빈 그림이 남는다. 단추가 자리 잡은 뒤에 작은 아이콘을 한 번 더 넘겨 다시 읽게 한다.
  const created =
    before === null ||
    before.note !== next.note ||
    before.calendar !== next.calendar ||
    before.seneca !== next.seneca ||
    before.grouping !== next.grouping;
  if (!created) return;
  clearTimeout(resend);
  resend = setTimeout(() => {
    applied.delete("small");
    if (lastSettings) void applyThemeIcons(lastSettings).catch(() => {});
  }, RESEND_DELAY);
}

/**
 * 이 창의 아이콘을 테마와 작업 표시줄 설정에 맞게 바꾼다. 메모 관리 창은 앱 아이콘과 알림 영역 아이콘을,
 * 메모 창은 메모 창 아이콘을, 캘린더 위젯은 캘린더 아이콘을, 세네카 계산기는 계산기 아이콘을 바꾼다. 어떤 그림을 쓰는지는 `iconArt.ts`가 정한다.
 * Tauri 밖(테스트, 브라우저)에서는 아무것도 하지 않는다.
 */
export function applyThemeIcons(settings: ThemeSettings): Promise<void> {
  // 색과 설정이 잇달아 바뀌어도 차례로 그린다. 먼저 시작한 그림이 나중에 끝나 새 그림을 덮지 않는다.
  const run = queue.then(() => applyNow(settings));
  queue = run.catch(() => {});
  return run;
}

async function applyNow(settings: ThemeSettings): Promise<void> {
  if (!("__TAURI_INTERNALS__" in window) || typeof document.createElement("canvas").getContext !== "function") return;
  lastSettings = settings;
  watchScale();
  const scale = window.devicePixelRatio || 1;
  const small = Math.min(MAX_SIZE, Math.max(SMALL_SIZE, Math.round(SMALL_SIZE * scale)));
  const big = Math.min(MAX_SIZE, Math.round(BIG_SIZE * scale) * BIG_OVERSAMPLE);
  const label = getCurrentWindow().label;
  // 그리는 동안 다른 창의 알림으로 값이 바뀔 수 있다. 처음에 읽은 값으로 창과 바로가기를 같은 그림으로 맞춘다.
  const known = policy;
  const own = widgetColors;
  const color = stickyColor;
  const owner = noteShortcutOwner;

  if (label === "main") {
    // 앱 테마와 아이콘을 연동하지 않으면 원래 색의 테마로 그린다.
    const theme = iconTheme(known, settings);
    const art = mainArt(theme);
    await applyWindow(art, small, art, big);
    const tray = await TrayIcon.getById("main");
    const trayColor = theme.app ? appTokens(theme.app)["--pn-accent"] : APP_DEFAULT.accent;
    if (tray) await apply("tray", trayArt(trayColor), big, (image) => tray.setIcon(image));
    // 설정을 읽기 전에는 연동 여부를 모르므로 바로가기를 건드리지 않는다.
    if (known) await applyShortcut(await mainShortcuts(known, settings, art)).catch(() => {});
  } else if (label === CALENDAR_WINDOW || label === SENECA_WINDOW) {
    const calendar = label === CALENDAR_WINDOW;
    const colors = own ?? null;
    const theme = widgetIconTheme(known, settings, colors);
    const art = calendar ? calendarArt(theme) : senecaArt(theme);
    const taskbar = calendar ? calendarTaskbarArt(known, settings, colors) : senecaTaskbarArt(known, settings, colors);
    await applyWindow(art, small, taskbar, big);
    // 위젯의 색을 읽기 전에 그린 그림은 앱 테마의 것이므로 바로가기에는 쓰지 않는다.
    if (known && own !== undefined) {
      const kind: ShortcutKind = calendar ? "calendar" : "seneca";
      await applyShortcut([{ kind, layers: theme.app ? art : null }]).catch(() => {});
    }
  } else if (color) {
    await applyWindow(noteOwnArt(known, settings, color), small, noteTaskbarArt(known, settings, color), big);
    if (known && owner) {
      await applyShortcut([{ kind: "note", layers: noteShortcutArt(known, settings, color) }]).catch(() => {});
    }
    // 창마다 따로 표시할 때 고정한 단추는 그 메모의 것이다. 고정한 단추는 바로가기의 아이콘을 쓰므로 메모 색에 맞춘다.
    if (known?.note && known.grouping === "window") {
      watchPin();
      const note = label.slice(NOTE_WINDOW_PREFIX.length);
      if (await isNotePinned(note).catch(() => false)) {
        await applyShortcut([{ kind: "note", note, layers: noteOwnArt(known, settings, color) }]).catch(() => {});
      }
    }
  }
}
