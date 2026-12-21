/**
 * 테마를 불러오고, 화면에 입히고, 저장하고, 다른 창과 맞춘다.
 *
 * 테마는 `<style id="pn-theme">` 하나에 CSS 변수로 들어간다. 바꿀 때 이 요소의 글만 바꾸므로 화면 요소를 다시 만들지 않는다.
 * 설정 표(settings)에 저장하므로 앱을 다시 실행해도 유지된다. 저장하면 다른 창(메모 창)에 알려 같은 테마로 바꾼다.
 */
import { emit, listen } from "@tauri-apps/api/event";

import { t } from "../i18n";
import { getSetting, setSetting } from "../ipc/notes";
import { applyThemeIcons } from "./icons";
import { EMPTY_THEME, parseTheme, themeCss, withSaved, type ThemeColors, type ThemeSettings } from "./theme";

const NOTES_KEY = "theme.notes";
const APP_KEY = "theme.app";
const SAVED_KEY = "theme.app.saved";
const CHANGED_EVENT = "theme-changed";

let current: ThemeSettings = EMPTY_THEME;
/** 저장된 테마를 한 번이라도 읽어 입혔는지 여부다. 읽지 못한 동안에는 저장하지 않는다. */
let loaded = false;
/** 저장된 테마를 처음 읽어 입힐 때까지다. 창은 이것을 기다린 뒤 보인다. 다른 테마가 잠깐 비치지 않는다. */
export let themeReady: Promise<unknown> = Promise.resolve();
const listeners = new Set<(settings: ThemeSettings) => void>();

function styleElement(): HTMLStyleElement {
  let element = document.getElementById("pn-theme") as HTMLStyleElement | null;
  if (!element) {
    element = document.createElement("style");
    element.id = "pn-theme";
    document.head.append(element);
  }
  return element;
}

/** 테마를 화면에 입힌다. 저장하지 않는다. 미리보기에도 쓴다. */
export function applyTheme(settings: ThemeSettings): void {
  const css = themeCss(settings);
  const element = styleElement();
  if (element.textContent !== css) element.textContent = css;
}

export function currentTheme(): ThemeSettings {
  return current;
}

/** 저장된 테마가 바뀌면 부른다. 해제 함수를 돌려준다. */
export function onThemeChange(listener: (settings: ThemeSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(settings: ThemeSettings): void {
  current = settings;
  applyTheme(settings);
  for (const listener of listeners) listener(settings);
  void applyThemeIcons(settings).catch(() => {
    // 아이콘을 바꾸지 못해도 앱의 색은 바뀐다
  });
}

/**
 * 저장된 테마를 읽어 입힌다. 읽지 못하면 입혀 둔 테마(처음에는 기본 테마)를 그대로 둔다.
 * 이미 입힌 것과 같으면 아무것도 하지 않는다. 저장한 창도 변경 알림을 받으므로 같은 테마를 두 번 입히고 아이콘을 두 번 그리지 않게 한다.
 */
export async function loadTheme(): Promise<ThemeSettings> {
  let next: ThemeSettings;
  try {
    const [notes, app, saved] = await Promise.all([getSetting(NOTES_KEY), getSetting(APP_KEY), getSetting(SAVED_KEY)]);
    next = parseTheme(notes, app, saved);
  } catch {
    return current;
  }
  if (!loaded || JSON.stringify(next) !== JSON.stringify(current)) commit(next);
  loaded = true;
  return current;
}

/**
 * 테마를 저장하고 모든 창에 알린다.
 * 저장된 테마를 읽지 못한 상태에서는 저장하지 않는다. 화면의 값이 기본 테마에서 만든 것이라 저장하면 정해 둔 색이 지워진다.
 */
export async function saveTheme(settings: ThemeSettings): Promise<void> {
  if (!loaded) {
    // 다시 읽어 둔다. 읽히면 다음 저장부터는 저장된 테마에서 만든 값이 온다.
    await loadTheme();
    throw new Error(t("저장된 테마를 읽지 못했어요. 다시 시도해 주세요."));
  }
  const notes = JSON.stringify(settings.notes);
  const app = settings.app ? JSON.stringify(settings.app) : "";
  const saved = settings.saved.length > 0 ? JSON.stringify(settings.saved) : "";
  await setSetting(NOTES_KEY, notes);
  await setSetting(APP_KEY, app);
  // 담아 둔 색은 바뀌었을 때만 쓴다. 메모 색이나 앱 색만 바꿀 때 쓰기가 늘지 않는다.
  if (JSON.stringify(current.saved) !== JSON.stringify(settings.saved)) await setSetting(SAVED_KEY, saved);
  // 저장한 글을 다시 읽은 모양으로 둔다. 변경 알림을 받아 다시 읽었을 때 같은 테마로 알아본다.
  commit(parseTheme(notes, app, saved));
  await emit(CHANGED_EVENT);
}

/** 내 색의 한 칸만 바꿔 저장한다. 앱 색과 메모 색은 건드리지 않는다. 테마와 위젯의 색 편집기가 함께 쓴다. */
export async function saveSavedSlot(index: number, value: ThemeColors | null): Promise<void> {
  const base = currentTheme();
  await saveTheme({ ...base, saved: withSaved(base.saved, index, value) });
}

/**
 * 창이 시작할 때 부른다. 기본 테마를 바로 입힌 뒤 저장된 테마를 읽고, 다른 창에서 바꾸면 다시 읽는다.
 * 창은 숨긴 채 만들어지고 준비된 뒤 보이므로 기본 테마가 잠깐 비치지 않는다.
 */
export function startTheme(): Promise<ThemeSettings> {
  applyTheme(EMPTY_THEME);
  const loaded = loadTheme();
  themeReady = loaded;
  void listen(CHANGED_EVENT, () => void loadTheme()).catch(() => {
    // 이벤트를 받을 수 없는 환경(테스트)에서는 이 창의 테마만 쓴다
  });
  return loaded;
}
