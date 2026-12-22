import { getCurrentWindow } from "@tauri-apps/api/window";

import { defaultFontReady } from "../defaultFont";
import { motionReady } from "../motion/preference";
import { themeReady } from "../theme/store";

/** 준비를 기다리는 최대 시간이다. 넘으면 준비가 덜 되어도 보이게 한다. */
const READY_TIMEOUT = 1200;

/**
 * 창은 숨긴 채 만들어진다. 첫 내용과 글꼴이 준비되면 창을 보이게 한다.
 * 흰 화면이나 글꼴이 바뀌며 글자가 움직이는 모습이 보이지 않게 하기 위함이다.
 *
 * 숨긴 창에서는 화면 갱신이 멈출 수 있으므로 requestAnimationFrame을 기다리지 않는다.
 * 보이게 하지 못해도 Rust가 잠시 뒤 창을 보이게 한다.
 */
export async function revealWhenReady(ready: Promise<unknown>): Promise<void> {
  const timeout = new Promise((resolve) => setTimeout(resolve, READY_TIMEOUT));
  await Promise.race([Promise.allSettled([ready, document.fonts.ready, themeReady, defaultFontReady, motionReady]), timeout]);
  try {
    // 이미 보이는 창은 그대로 둔다. 다시 보이게 하면 다른 창에 있던 포커스를 가져온다.
    if (!(await getCurrentWindow().isVisible())) await getCurrentWindow().show();
  } catch {
    // 이미 보이거나 창이 닫힌 경우다. Rust의 대비 처리가 남아 있다.
  }
}
