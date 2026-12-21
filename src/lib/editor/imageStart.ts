import { t } from "../i18n";
import { getSetting, setSetting } from "../ipc/notes";

/** 마지막으로 정한 이미지 크기를 기억하는 설정 키다. 값은 본문 폭에 대한 비율이다. */
const KEY = "image.share";
/** 보이는 폭의 최솟값이다. 이보다 작게 줄이지 않는다. */
export const IMAGE_MIN_WIDTH = 40;
/** 처음 넣는 이미지가 차지하는 본문 폭의 비율이다. */
export const DEFAULT_SHARE = 0.5;
const MIN_SHARE = 0.1;
/** 이 비율부터는 본문 폭을 다 쓰는 것으로 본다. */
const FULL_SHARE = 0.98;

/** 막대와 크기 창에서 바로 고르는 크기다. `share`는 본문 폭에 대한 비율이다. */
export const IMAGE_SIZES = [
  { label: t("작게"), share: 0.25 },
  { label: t("중간"), share: 0.5 },
  { label: t("크게"), share: 1 },
] as const;

/** 이미지가 놓이는 자리의 크기다. `body`는 본문의 폭이고 `tallest`는 이미지 높이의 한도다. */
export interface ImageRoom {
  body: number;
  tallest: number;
}

let share = DEFAULT_SHARE;

export function parseShare(value: string | null): number {
  const number = value === null || value.trim() === "" ? NaN : Number(value);
  if (!Number.isFinite(number) || number <= 0) return DEFAULT_SHARE;
  return number >= FULL_SHARE ? 1 : Math.max(MIN_SHARE, number);
}

/** 기억한 크기를 저장소에서 다시 읽는다. 다른 창에서 바꾼 것도 따라간다. 읽지 못하면 지금 값을 그대로 쓴다. */
export async function refreshImageShare(): Promise<void> {
  try {
    share = parseShare(await getSetting(KEY));
  } catch {
    // 크기를 기억하지 못해도 이미지는 넣는다.
  }
}

export function imageShare(): number {
  return share;
}

/** 본문의 폭과 이미지 높이의 한도를 잰다. 화면에 그려지지 않았으면 `null`이다. */
export function imageRoom(root: HTMLElement): ImageRoom | null {
  const style = getComputedStyle(root);
  const body = Math.floor(root.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
  if (!(body > 0)) return null;
  return { body, tallest: parseFloat(style.getPropertyValue("--pn-image-max-height")) || 440 };
}

/** 이미지가 가장 크게 보일 수 있는 폭이다. 제 크기, 본문 폭, 높이 한도 가운데 가장 작은 것이다. */
export function widestImage(room: ImageRoom, size: { width: number; height: number }): number {
  return Math.floor(Math.min(size.width, room.body, (room.tallest * size.width) / size.height));
}

/** 본문 폭의 `part`만큼을 차지하는 폭이다. 최솟값과 가장 크게 보일 수 있는 폭 사이로 맞춘다. */
export function widthForShare(part: number, room: ImageRoom, size: { width: number; height: number }): number {
  const widest = widestImage(room, size);
  return Math.round(Math.min(widest, Math.max(Math.min(IMAGE_MIN_WIDTH, widest), room.body * part)));
}

/**
 * 새로 넣는 이미지가 보이는 폭이다. 마지막으로 정한 크기를 따른다.
 * 그 크기가 이미지가 보일 수 있는 폭보다 크거나 같으면 줄이지 않으므로 `null`이다.
 */
export function startWidth(room: ImageRoom | null, size: { width: number; height: number }, part = share): number | null {
  if (!room || part >= 1) return null;
  const width = widthForShare(part, room, size);
  return width >= widestImage(room, size) ? null : width;
}

/**
 * 사용자가 정한 폭을 기억한다. `width`가 `null`이면 그 이미지가 가장 크게 보이는 폭이다.
 * 본문 폭을 채울 수 없는 이미지(작거나 세로로 긴 것)는 기억하지 않는다. 그 폭은 다른 이미지의 크기를 말해 주지 않는다.
 */
export function rememberImageWidth(width: number | null, room: ImageRoom | null, size: { width: number; height: number }): void {
  if (!room) return;
  const widest = widestImage(room, size);
  if (widest < room.body) return;
  const next = parseShare(String(Math.min(width ?? widest, widest) / room.body));
  if (next === share) return;
  share = next;
  void setSetting(KEY, String(Math.round(next * 1000) / 1000)).catch(() => {});
}
