/**
 * 창의 아이콘과 알림 영역의 아이콘을 테마 색으로 다시 그린다.
 *
 * 창에는 아이콘이 둘 있다. 작은 아이콘은 창 자체를 나타내고, 큰 아이콘은 작업 표시줄과 창 전환 화면에 나온다.
 * 캔버스에 그린 픽셀을 넘기므로 SVG 해석기나 새 의존성이 필요 없다. 색, 화면 배율, 작업 표시줄 설정이 바뀔 때만 그리고
 * 이전과 같은 그림이면 다시 그리지 않는다. 넘긴 그림은 바로 해제한다.
 *
 * 작업 표시줄은 작은 아이콘이 바뀔 때 단추의 그림을 다시 읽는다. 큰 아이콘만 바꾸면 단추에 이전 그림이 남는다.
 * 그래서 큰 아이콘을 먼저 바꾸고, 큰 아이콘이 바뀌었으면 작은 아이콘을 같은 그림이어도 다시 넘긴다.
 */
import { Image } from "@tauri-apps/api/image";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { setAppShortcutIcon, setTaskbarIcon, type NoteColor, type TaskbarPolicy } from "../ipc/notes";
import {
  ART_SIZE,
  artKey,
  calendarArt,
  calendarTaskbarArt,
  iconTheme,
  mainArt,
  noteKindArt,
  noteOwnArt,
  noteTaskbarArt,
  senecaArt,
  senecaTaskbarArt,
  trayArt,
  type IconLayer,
} from "./iconArt";
import { APP_DEFAULT, appTokens, type ThemeSettings } from "./theme";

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

/** 바로가기마다 쓸 그림이다. `null`이면 기본 아이콘을 쓴다. */
interface ShortcutArt {
  main: IconLayer[] | null;
  calendar: IconLayer[] | null;
  seneca: IconLayer[] | null;
  note: IconLayer[] | null;
}

/**
 * 시작 메뉴와 바탕화면의 앱·위젯·새 메모 바로가기 아이콘을 바꾼다. 설치한 앱은 창 단추와 고정한 단추에 창의 아이콘이 아닌
 * 같은 앱 사용자 모델 ID를 가진 바로가기의 아이콘을 쓴다.
 */
async function applyShortcut(art: ShortcutArt): Promise<void> {
  const key = JSON.stringify(art);
  if (applied.get("shortcut") === key) return;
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
    await setAppShortcutIcon({
      main: await draw(art.main),
      calendar: await draw(art.calendar),
      seneca: await draw(art.seneca),
      note: await draw(art.note),
    });
    applied.set("shortcut", key);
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

/** 메모 창이 자기 메모 색을 알린다. 색을 바꾸면 다시 부른다. */
export async function setStickyIconColor(color: NoteColor, settings: ThemeSettings): Promise<void> {
  stickyColor = color;
  await applyThemeIcons(settings);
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

  // 앱 테마와 아이콘을 연동하지 않으면 원래 색의 테마로 그린다.
  const theme = iconTheme(policy, settings);

  if (label === "main") {
    const art = mainArt(theme);
    await applyWindow(art, small, art, big);
    const tray = await TrayIcon.getById("main");
    const trayColor = theme.app ? appTokens(theme.app)["--pn-accent"] : APP_DEFAULT.accent;
    if (tray) await apply("tray", trayArt(trayColor), big, (image) => tray.setIcon(image));
    // 설정을 읽기 전에는 연동 여부를 모르므로 바로가기를 건드리지 않는다.
    if (policy) {
      await applyShortcut(
        theme.app
          ? { main: art, calendar: calendarArt(theme), seneca: senecaArt(theme), note: noteKindArt(theme) }
          : { main: null, calendar: null, seneca: null, note: null },
      ).catch(() => {});
    }
  } else if (label === CALENDAR_WINDOW) {
    await applyWindow(calendarArt(theme), small, calendarTaskbarArt(policy, settings), big);
  } else if (label === SENECA_WINDOW) {
    await applyWindow(senecaArt(theme), small, senecaTaskbarArt(policy, settings), big);
  } else if (stickyColor) {
    await applyWindow(
      noteOwnArt(policy, settings, stickyColor),
      small,
      noteTaskbarArt(policy, settings, stickyColor),
      big,
    );
  }
}
