/**
 * 작업 표시줄과 알림 영역의 아이콘을 테마 색으로 다시 그린다.
 *
 * 모양은 저장소 소유자가 준 SVG(`main.svg`, `sticky.svg`, `tray.svg`)의 경로를 그대로 쓰고 색만 바꾼다.
 * 캔버스에 그린 픽셀을 Tauri에 넘기므로 SVG 해석기나 새 의존성이 필요 없다. 테마가 바뀔 때만 그린다.
 */
import { Image } from "@tauri-apps/api/image";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";

import type { NoteColor } from "../ipc/notes";
import { mix } from "./color";
import { APP_DEFAULT, appTokens, noteColors, type ThemeSettings } from "./theme";

/** 그리는 크기다. Windows가 작업 표시줄과 창 전환 화면에 맞게 줄여 쓴다. */
const SIZE = 64;
const SCALE = SIZE / 256;

const MAIN = {
  background: "M79 16 H177 A63 63 0 0 1 240 79 V177 A63 63 0 0 1 177 240 H79 A63 63 0 0 1 16 177 V79 A63 63 0 0 1 79 16 Z",
  paper: "M82 69 H174 Q183 69 183 78 V155 L143 195 H82 Q74 195 74 187 V77 Q74 69 82 69 Z",
  fold: "M143 195 V165 Q143 155 153 155 H183 Z",
  lines: "M104 100 H154 M104 128 H145",
};

const STICKY = {
  paper: "M42 18 H214 Q238 18 238 42 V171 L171 238 H42 Q18 238 18 214 V42 Q18 18 42 18 Z",
  fold: "M171 238 V187 Q171 171 187 171 H238 Z",
  lines: "M60 79 H196 M60 116 H167",
};

const TRAY =
  "M51 26 H205 Q230 26 230 51 V166 L166 230 H51 Q26 230 26 205 V51 Q26 26 51 26 Z M76 69 H180 A10 10 0 0 1 180 89 H76 A10 10 0 0 1 76 69 Z M76 106 H155 A10 10 0 0 1 155 126 H76 A10 10 0 0 1 76 106 Z M166 230 V180 Q166 166 180 166 H230 L218 178 H184 Q178 178 178 184 V218 Z";

interface MainColors {
  gradientFrom: string;
  gradientTo: string;
  paper: string;
  fold: string;
  lines: string;
}

/** 앱 아이콘의 원래 색이다. 앱 색을 바꾸지 않았으면 이 색으로 그린다. */
const MAIN_DEFAULT: MainColors = {
  gradientFrom: "#cdbbe6",
  gradientTo: "#a58ccb",
  paper: "#fcf9ff",
  fold: "#dfd1f0",
  lines: "#a58bcb",
};

function mainColors(settings: ThemeSettings): MainColors {
  if (!settings.app) return MAIN_DEFAULT;
  const accent = appTokens(settings.app)["--pn-accent"];
  return {
    gradientFrom: mix(accent, "#ffffff", 0.45),
    gradientTo: accent,
    paper: mix(settings.app.background, "#ffffff", 0.7),
    fold: mix(accent, "#ffffff", 0.62),
    lines: accent,
  };
}

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement("canvas");
  element.width = SIZE;
  element.height = SIZE;
  const context = element.getContext("2d");
  if (!context) throw new Error("캔버스를 쓸 수 없어요");
  context.scale(SCALE, SCALE);
  return [element, context];
}

function strokeLines(context: CanvasRenderingContext2D, path: string, color: string, width: number): void {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = "round";
  context.stroke(new Path2D(path));
}

export function drawMain(colors: MainColors): ImageData {
  const [, context] = canvas();
  const gradient = context.createLinearGradient(16, 16, 240, 240);
  gradient.addColorStop(0, colors.gradientFrom);
  gradient.addColorStop(1, colors.gradientTo);
  context.fillStyle = gradient;
  context.fill(new Path2D(MAIN.background));
  context.fillStyle = colors.paper;
  context.fill(new Path2D(MAIN.paper));
  context.fillStyle = colors.fold;
  context.fill(new Path2D(MAIN.fold));
  strokeLines(context, MAIN.lines, colors.lines, 11);
  return context.getImageData(0, 0, SIZE, SIZE);
}

export function drawSticky(background: string, accent: string): ImageData {
  const [, context] = canvas();
  context.fillStyle = background;
  context.fill(new Path2D(STICKY.paper));
  context.fillStyle = mix(background, accent, 0.45);
  context.fill(new Path2D(STICKY.fold));
  strokeLines(context, STICKY.lines, mix(accent, "#3e3a39", 0.35), 14);
  return context.getImageData(0, 0, SIZE, SIZE);
}

export function drawTray(color: string): ImageData {
  const [, context] = canvas();
  context.fillStyle = color;
  context.fill(new Path2D(TRAY), "evenodd");
  return context.getImageData(0, 0, SIZE, SIZE);
}

async function toImage(data: ImageData): Promise<Image> {
  return Image.new(new Uint8Array(data.data.buffer), data.width, data.height);
}

/** 메모 창의 색이다. 메모 창이 정하고, 테마가 바뀌면 그 색으로 다시 그린다. */
let stickyColor: NoteColor | null = null;

/** 메모 창이 자기 메모 색을 알린다. 색을 바꾸면 다시 부른다. */
export async function setStickyIconColor(color: NoteColor, settings: ThemeSettings): Promise<void> {
  stickyColor = color;
  await applyThemeIcons(settings);
}

/**
 * 이 창의 아이콘을 테마에 맞게 바꾼다. 메모 관리 창은 앱 아이콘과 알림 영역 아이콘을, 메모 창은 메모 색의 아이콘을 바꾼다.
 * Tauri 밖(테스트, 브라우저)에서는 아무것도 하지 않는다.
 */
export async function applyThemeIcons(settings: ThemeSettings): Promise<void> {
  if (!("__TAURI_INTERNALS__" in window) || typeof document.createElement("canvas").getContext !== "function") return;
  const window_ = getCurrentWindow();
  if (window_.label === "main") {
    await window_.setIcon(await toImage(drawMain(mainColors(settings))));
    const tray = await TrayIcon.getById("main");
    const trayColor = settings.app ? appTokens(settings.app)["--pn-accent"] : APP_DEFAULT.accent;
    await tray?.setIcon(await toImage(drawTray(trayColor)));
  } else if (stickyColor) {
    const { background, accent } = noteColors(settings, stickyColor);
    await window_.setIcon(await toImage(drawSticky(background, accent)));
  }
}
