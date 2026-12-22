/** 창을 다시 불러오는 일이다. 언어를 바꾸거나 백업으로 되돌리면 화면을 처음부터 다시 만든다. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { finishUpdateNotice, type Settled } from "../ipc/update";
import { language, type Language } from ".";

/** 저장을 마치지 못한 창이 다시 확인하는 간격이다. */
const RETRY = 1000;

/** 지금 주소에서 언어만 바꾼 주소다. */
export function withLanguage(href: string, next: Language): string {
  const url = new URL(href);
  url.searchParams.set("lang", next);
  return url.href;
}

/** 앱의 언어로 창을 다시 불러온다. 언어를 읽지 못하면 지금 언어 그대로 불러온다. */
export async function reloadWindow(): Promise<void> {
  const next = await invoke<Language>("language").catch(() => language);
  // 이 창이 새 버전을 알리고 있었으면 차례를 돌려놓는다. 그대로 두면 다시 불러온 뒤 어느 창도 알리지 않는다.
  await finishUpdateNotice(false).catch(() => {});
  const url = withLanguage(location.href, next);
  // 주소가 같으면 replace가 문서를 다시 불러오지 않을 수 있다.
  if (url === location.href) location.reload();
  else location.replace(url);
}

/**
 * 언어가 바뀌면 저장을 마친 뒤 창을 다시 불러온다. 저장하지 못한 내용이나 쓰던 일정이 있으면 그대로 두고 마칠 때까지 기다린다.
 * `leaving`은 다시 불러오기 바로 전에 부른다. 해제 함수를 돌려준다.
 */
export function followLanguage(settle: () => Promise<Settled>, leaving?: () => void): Promise<() => void> {
  let waiting = false;
  let stopped = false;
  const follow = async (): Promise<void> => {
    if (waiting || stopped) return;
    waiting = true;
    try {
      while ((await settle().catch(() => "unsaved")) !== "ready") {
        await new Promise((resolve) => setTimeout(resolve, RETRY));
        if (stopped) return;
      }
      leaving?.();
      await reloadWindow();
    } finally {
      waiting = false;
    }
  };
  const listening = listen("language-changed", follow);
  // 창이 뜨는 사이에 언어가 바뀌었으면 알림을 놓쳤을 수 있다. 알림을 받기 시작한 뒤에 한 번 맞춘다.
  void listening
    .then(() => invoke<Language>("language"))
    .then((now) => (now === language ? undefined : follow()))
    .catch(() => {});
  return listening.then((stop) => () => {
    stopped = true;
    stop();
  });
}
