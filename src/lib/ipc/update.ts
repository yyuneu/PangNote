import { invoke } from "@tauri-apps/api/core";
import { t } from "../i18n";

/** 새 버전이 있음을 모든 창에 알리는 이벤트다. */
export const UPDATE_AVAILABLE = "update-available";
/** 업데이트가 얼마나 진행되었는지 알리는 이벤트다. 값은 0에서 100이고, 멈췄으면 `null`이다. */
export const UPDATE_PROGRESS = "update-progress";
/** 업데이트를 시작하라는 이벤트다. 값은 시작할 창의 라벨이다. */
export const UPDATE_START = "update-start";
/** 곧 앱이 끝나니 미뤄 둔 저장을 바로 하고 `updateSettled`로 답하라는 이벤트다. */
export const UPDATE_SAVE_NOW = "update-save-now";
/** 다 받아 설치하는 중을 뜻하는 진행률이다. */
export const INSTALLING = 100;
/** 새 버전을 알릴지 여부를 담는 설정 키다. 값이 "0"이면 확인하지 않는다. */
export const UPDATE_NOTIFY_KEY = "update.notify";

/** 받을 수 있는 새 버전이다. 스토어판은 버전 번호를 알 수 없어 `null`이다. */
export interface Update {
  version: string | null;
  /** 앱 안에서 받아 설치할 수 있는지다. 아니면 받는 곳을 연다. */
  installable: boolean;
}

/** 창에 보일 알림이다. 새 버전이 있다. */
export type UpdateNotice = { kind: "available" } & Update;

/** 버전 하나의 패치노트다. `text`는 릴리스에 적은 마크다운이다. */
export interface ReleaseNotes {
  version: string;
  text: string;
}

/** 방금 업데이트했고 이 창이 아직 알리지 않았으면 지금 버전이다. 창마다 한 번만 값을 준다. */
export function claimUpdatedNotice(): Promise<string | null> {
  return invoke<string | null>("claim_updated_notice");
}

/** 버전의 패치노트를 GitHub에서 읽는다. `version`이 없으면 지금 쓰는 버전이다. */
export function getReleaseNotes(version: string | null = null): Promise<ReleaseNotes> {
  return invoke<ReleaseNotes>("release_notes", { version });
}

/** 패치노트에 넣은 이미지의 내용을 GitHub에서 받는다. 정해 둔 주소가 아니거나 이미지가 아니면 실패한다. */
export function getReleaseImage(url: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("release_image", { url });
}

/** 버전의 릴리스 페이지를 브라우저로 연다. */
export function openReleasePage(version: string | null = null): Promise<void> {
  return invoke("open_release_page", { version });
}

/** 앱을 닫아도 되는지 창이 답하는 값이다. `draft`는 아직 저장하지 않은 일정을 쓰고 있는 때다. */
export type Settled = "ready" | "unsaved" | "draft";

/** 이미 찾은 새 버전이다. 인터넷에 묻지 않는다. */
export function availableUpdate(): Promise<Update | null> {
  return invoke<Update | null>("available_update");
}

/** 지금 새 버전을 확인한다. */
export function checkUpdate(): Promise<Update | null> {
  return invoke<Update | null>("check_update");
}

/** 이 창이 새 버전을 알릴 차례를 얻는다. 다른 창이 이미 알렸거나 사용자가 닫았으면 `null`이다. */
export function claimUpdateNotice(): Promise<UpdateNotice | null> {
  return invoke<UpdateNotice | null>("claim_update_notice");
}

/** 이 창의 알림이 끝났다. 다 보이기 전에 가려졌으면 `seen`을 거짓으로 넘겨 차례를 돌려놓는다. */
export function finishUpdateNotice(seen: boolean): Promise<void> {
  return invoke<void>("finish_update_notice", { seen });
}

/** 사용자가 알림을 닫았다. 앱을 다시 실행할 때까지 같은 버전을 알리지 않는다. */
export function dismissUpdate(): Promise<void> {
  return invoke<void>("dismiss_update");
}

/** 받거나 설치하는 중이면 진행률이다. */
export function updateProgress(): Promise<number | null> {
  return invoke<number | null>("update_progress");
}

/** 이 창을 닫아도 되는지 답한다. 모든 창이 `ready`라고 답해야 업데이트가 이어진다. */
export function updateSettled(reply: Settled): Promise<void> {
  return invoke<void>("update_settled", { reply });
}

/**
 * 새 버전을 받아 설치하고 앱을 다시 연다. 설치를 시작하면 앱이 닫히므로 끝나지 않는다.
 * 사용자가 스토어의 확인 창에서 취소했거나 다른 창에서 이미 진행 중이면 그대로 끝난다.
 */
export function installUpdate(): Promise<void> {
  return invoke<void>("install_update");
}

/** 새 버전을 받는 곳을 연다. 열었으면 앱을 다시 실행할 때까지 같은 버전을 알리지 않는다. */
export function openUpdate(): Promise<void> {
  return invoke<void>("open_update");
}

/** 알림에 쓰는 새 버전의 이름이다. */
export function updateLabel(update: Update): string {
  return update.version === null ? t("새 버전이 있어요") : t("새 버전 {0}", update.version);
}
