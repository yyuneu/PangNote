/**
 * 기본 글꼴이다. 글꼴을 따로 정하지 않은 메모의 본문에 쓴다.
 *
 * 설정 표(settings)에 글꼴의 이름만 저장한다. 값이 없으면 앱에 실린 글꼴을 쓴다.
 * 화면에는 문서 뿌리의 CSS 변수 하나로 입힌다. 바꿀 때 변수만 바꾸므로 편집기를 다시 만들지 않는다.
 * 저장하면 다른 창에 알려 같은 글꼴로 바꾼다. 메모별 글꼴이 있으면 그 글꼴이 먼저다.
 */
import { emit, listen } from "@tauri-apps/api/event";

import { cssFontFamily } from "./fonts";
import { getSetting, setSetting } from "./ipc/notes";

const KEY = "editor.font";
const CHANGED_EVENT = "default-font-changed";
/** 본문의 글꼴 변수다. `app.css`가 앱의 글꼴로 정해 두고, 기본 글꼴을 고르면 문서 뿌리에서 덮는다. */
const VARIABLE = "--pn-body-font";
/** 글꼴 이름의 최대 글자 수다. 메모별 글꼴의 제한과 같다. */
export const MAX_FONT_CHARS = 128;

let current: string | null = null;
/** 저장된 기본 글꼴을 처음 읽어 입힐 때까지다. 창은 이것을 기다린 뒤 보인다. 글꼴이 바뀌며 글자가 움직이지 않는다. */
export let defaultFontReady: Promise<unknown> = Promise.resolve();
const listeners = new Set<(font: string | null) => void>();

/** 저장된 값을 글꼴 이름으로 읽는다. 비었거나 쓸 수 없는 값이면 `null`(앱의 글꼴)이다. */
export function parseDefaultFont(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (name === "" || [...name].length > MAX_FONT_CHARS || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

/** 기본 글꼴을 화면에 입힌다. 저장하지 않는다. 그 글꼴이 PC에 없으면 뒤에 둔 앱의 글꼴로 보인다. */
export function applyDefaultFont(font: string | null): void {
  const root = document.documentElement;
  if (font === null) root.style.removeProperty(VARIABLE);
  else root.style.setProperty(VARIABLE, `${cssFontFamily(font)}, var(--pn-font)`);
}

export function currentDefaultFont(): string | null {
  return current;
}

/** 저장된 기본 글꼴이 바뀌면 부른다. 해제 함수를 돌려준다. */
export function onDefaultFontChange(listener: (font: string | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(font: string | null): void {
  applyDefaultFont(font);
  if (font === current) return;
  current = font;
  for (const listener of listeners) listener(font);
}

/** 저장된 기본 글꼴을 읽어 입힌다. 읽지 못하면 앱의 글꼴을 쓴다. */
export async function loadDefaultFont(): Promise<string | null> {
  let next: string | null = null;
  try {
    next = parseDefaultFont(await getSetting(KEY));
  } catch {
    // 읽지 못하면 앱의 글꼴이다
  }
  commit(next);
  return current;
}

/** 기본 글꼴을 저장하고 모든 창에 알린다. `null`이면 앱의 글꼴로 되돌린다. */
export async function saveDefaultFont(font: string | null): Promise<void> {
  const next = parseDefaultFont(font);
  await setSetting(KEY, next ?? "");
  commit(next);
  await emit(CHANGED_EVENT);
}

/** 창이 시작할 때 부른다. 저장된 기본 글꼴을 읽어 입히고, 다른 창에서 바꾸면 다시 읽는다. */
export function startDefaultFont(): Promise<string | null> {
  const loaded = loadDefaultFont();
  defaultFontReady = loaded;
  void listen(CHANGED_EVENT, () => void loadDefaultFont()).catch(() => {
    // 이벤트를 받을 수 없는 환경(테스트)에서는 이 창의 글꼴만 쓴다
  });
  return loaded;
}
