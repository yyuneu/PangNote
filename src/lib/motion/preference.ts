/**
 * 움직임 설정이다. 고르지 않으면 Windows의 애니메이션 설정을 따른다.
 *
 * 설정 표(settings)에 "on"이나 "off"를 저장한다. 고른 값이 Windows와 같으면 비워 두어 계속 Windows를 따른다.
 * 정한 결과는 문서 뿌리의 `data-motion`에 둔다. CSS는 미디어 쿼리 대신 이 값을 보고, 스크립트는 `prefersReducedMotion`을 쓴다.
 * 저장하면 다른 창에 알려 같은 값으로 바꾼다.
 */
import { emit, listen } from "@tauri-apps/api/event";

import { getSetting, setSetting } from "../ipc/notes";
import { onSystemMotionChange, systemPrefersReducedMotion } from "./prefersReducedMotion";

const KEY = "ui.motion";
const CHANGED_EVENT = "motion-changed";

/** 앱에서 고른 값이다. `null`이면 Windows를 따른다. */
export type MotionChoice = "on" | "off" | null;

let choice: MotionChoice = null;
/** 저장된 값을 처음 읽을 때까지다. 창은 이것을 기다린 뒤 보인다. */
export let motionReady: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

export function parseMotion(value: string | null | undefined): MotionChoice {
  return value === "on" || value === "off" ? value : null;
}

/** 지금 움직임을 보이는지다. */
export function motionEnabled(): boolean {
  return choice === null ? !systemPrefersReducedMotion() : choice === "on";
}

/** 움직임 설정이나 Windows의 설정이 바뀌면 부른다. 해제 함수를 돌려준다. */
export function onMotionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function applyMotion(next: MotionChoice): void {
  choice = next;
  document.documentElement.dataset.motion = motionEnabled() ? "full" : "reduced";
  for (const listener of listeners) listener();
}

/** 저장된 값을 읽어 적용한다. 읽지 못하면 지금 적용한 값을 그대로 둔다. 처음에는 Windows를 따르는 상태다. */
async function loadMotion(): Promise<void> {
  try {
    applyMotion(parseMotion(await getSetting(KEY)));
  } catch {
    // 지금 값을 그대로 쓴다
  }
}

/** 움직임을 켜거나 끄고 모든 창에 알린다. */
export async function saveMotion(enabled: boolean): Promise<void> {
  const next: MotionChoice = enabled === !systemPrefersReducedMotion() ? null : enabled ? "on" : "off";
  await setSetting(KEY, next ?? "");
  applyMotion(next);
  await emit(CHANGED_EVENT);
}

/** 창이 시작할 때 부른다. 저장된 값을 읽기 전에는 Windows를 따른다. */
export function startMotion(): void {
  applyMotion(null);
  motionReady = loadMotion();
  onSystemMotionChange(() => applyMotion(choice));
  void listen(CHANGED_EVENT, () => void loadMotion()).catch(() => {
    // 이벤트를 받을 수 없는 환경(테스트)에서는 이 창에만 적용한다
  });
}
