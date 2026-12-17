import { invoke } from "@tauri-apps/api/core";

/** 새 버전이 있음을 모든 창에 알리는 이벤트다. */
export const UPDATE_AVAILABLE = "update-available";
/** 새 버전을 알릴지 여부를 담는 설정 키다. 값이 "0"이면 확인하지 않는다. */
export const UPDATE_NOTIFY_KEY = "update.notify";

/** 받을 수 있는 새 버전이다. 스토어판은 버전 번호를 알 수 없어 `null`이다. */
export interface Update {
  version: string | null;
}

/** 이미 찾은 새 버전이다. 인터넷에 묻지 않는다. */
export function availableUpdate(): Promise<Update | null> {
  return invoke<Update | null>("available_update");
}

/** 지금 새 버전을 확인한다. */
export function checkUpdate(): Promise<Update | null> {
  return invoke<Update | null>("check_update");
}

/** 이 창이 새 버전을 알릴 차례를 얻는다. 다른 창이 이미 알렸거나 사용자가 미뤘으면 `null`이다. */
export function claimUpdateNotice(): Promise<Update | null> {
  return invoke<Update | null>("claim_update_notice");
}

/** 이 창의 알림이 끝났다. 다 보이기 전에 가려졌으면 `seen`을 거짓으로 넘겨 차례를 돌려놓는다. */
export function finishUpdateNotice(seen: boolean): Promise<void> {
  return invoke<void>("finish_update_notice", { seen });
}

export function snoozeUpdate(): Promise<void> {
  return invoke<void>("snooze_update");
}

/** 새 버전을 받는 곳을 연다. 열었으면 같은 버전을 며칠 동안 다시 알리지 않는다. */
export function openUpdate(): Promise<void> {
  return invoke<void>("open_update");
}

/** 알림과 설정에 쓰는 새 버전의 이름이다. */
export function updateLabel(update: Update): string {
  return update.version === null ? "새 버전이 있어요" : `새 버전 ${update.version}`;
}
