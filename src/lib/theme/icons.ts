/**
 * 창의 아이콘과 알림 영역의 아이콘을 테마 색으로 다시 그린다.
 *
 * 창에는 아이콘이 둘 있다. 작은 아이콘은 창 자체를 나타내고, 큰 아이콘은 작업 표시줄과 창 전환 화면에 나온다.
 * 캔버스에 그린 픽셀을 넘기므로 SVG 해석기나 새 의존성이 필요 없다. 색, 화면 배율, 작업 표시줄 설정이 바뀔 때만 그리고
 * 이전과 같은 그림이면 다시 그리지 않는다. 넘긴 그림은 바로 해제한다.
 */
import { Image } from "@tauri-apps/api/image";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { setTaskbarIcon, type NoteColor, type TaskbarPolicy } from "../ipc/notes";
import { ART_SIZE, artKey, calendarArt, mainArt, noteArt, noteKindArt, trayArt, type IconLayer } from "./iconArt";
import { APP_DEFAULT, appTokens, noteColors, type ThemeSettings } from "./theme";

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
  if (!context) throw new Error("캔버스를 쓸 수 없어요");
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

async function apply(
  slot: "small" | "big" | "tray",
  layers: IconLayer[],
  size: number,
  set: (image: Image) => Promise<unknown>,
): Promise<void> {
  const key = artKey(layers, size);
  if (applied.get(slot) === key) return;
  const data = drawArt(layers, size);
  const image = await Image.new(new Uint8Array(data.data.buffer), data.width, data.height);
  try {
    await set(image);
    applied.set(slot, key);
  } finally {
    // 받은 쪽이 픽셀을 복사해 가므로 넘긴 그림은 남겨 두지 않는다.
    await image.close().catch(() => {});
  }
}

/** 메모 창의 색이다. 메모 창이 정하고, 테마가 바뀌면 그 색으로 다시 그린다. */
let stickyColor: NoteColor | null = null;
/** 캘린더 위젯 창의 라벨이다. */
const CALENDAR_WINDOW = "calendar";
/** 작업 표시줄 설정이다. 메모 창과 캘린더 위젯이 알려 준다. 모르면 창 자신의 아이콘을 쓴다. */
let policy: TaskbarPolicy | null = null;
/** 마지막으로 그린 테마다. 화면 배율이 바뀌면 이 테마로 다시 그린다. */
let lastSettings: ThemeSettings | null = null;
let watchingScale = false;
/** 아이콘을 바꾸는 작업의 줄이다. */
let queue: Promise<void> = Promise.resolve();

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

/** 메모 창이 자기 메모 색을 알린다. 색을 바꾸면 다시 부른다. */
export async function setStickyIconColor(color: NoteColor, settings: ThemeSettings): Promise<void> {
  stickyColor = color;
  await applyThemeIcons(settings);
}

/** 메모 창과 캘린더 위젯이 작업 표시줄 설정을 알린다. 설정이 바뀌면 다시 부른다. */
export async function setIconPolicy(next: TaskbarPolicy, settings: ThemeSettings): Promise<void> {
  policy = next;
  await applyThemeIcons(settings);
}

/**
 * 메모 창의 큰 아이콘이다. 작업 표시줄에 나오지 않으면 메모 색으로 그린다.
 * 작업 표시줄에 나오면 묶는 방식에 맞춘다. 하나로 묶으면 앱 아이콘, 종류별로 묶으면 메모 창 아이콘, 창마다 표시하면 메모 색이다.
 * 한 묶음의 창이 모두 같은 아이콘을 쓰므로 어느 창이 앞에 있어도 묶음의 아이콘이 바뀌지 않는다.
 */
function noteBigArt(settings: ThemeSettings, own: IconLayer[]): IconLayer[] {
  if (!policy?.note || policy.grouping === "window") return own;
  return policy.grouping === "kind" ? noteKindArt(settings) : mainArt(settings);
}

/**
 * 이 창의 아이콘을 테마에 맞게 바꾼다. 메모 관리 창은 앱 아이콘과 알림 영역 아이콘을, 메모 창은 메모 색의 아이콘을,
 * 캘린더 위젯은 캘린더 아이콘을 바꾼다.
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
  const window_ = getCurrentWindow();
  const setBig = (image: Image): Promise<void> => setTaskbarIcon(image.rid);

  if (window_.label === "main") {
    const art = mainArt(settings);
    await apply("small", art, small, (image) => window_.setIcon(image));
    await apply("big", art, big, setBig);
    const tray = await TrayIcon.getById("main");
    const trayColor = settings.app ? appTokens(settings.app)["--pn-accent"] : APP_DEFAULT.accent;
    if (tray) await apply("tray", trayArt(trayColor), big, (image) => tray.setIcon(image));
  } else if (window_.label === CALENDAR_WINDOW) {
    const own = calendarArt(settings);
    await apply("small", own, small, (image) => window_.setIcon(image));
    // 작업 표시줄에서 앱 하나로 묶이면 묶음의 아이콘이 바뀌지 않도록 앱 아이콘을 쓴다.
    const grouped = policy?.calendar && policy.grouping === "app";
    await apply("big", grouped ? mainArt(settings) : own, big, setBig);
  } else if (stickyColor) {
    const { background, accent } = noteColors(settings, stickyColor);
    const own = noteArt(background, accent);
    await apply("small", own, small, (image) => window_.setIcon(image));
    await apply("big", noteBigArt(settings, own), big, setBig);
  }
}
