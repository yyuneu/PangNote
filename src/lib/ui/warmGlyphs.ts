import glyphs from "virtual:ui-glyphs";

import { language } from "../i18n";

export type GlyphWindow = keyof typeof glyphs;

/**
 * 창이 한가할 때 이 창의 화면에 나올 글자의 글꼴 조각을 한 번 미리 불러 둔다.
 *
 * 글꼴은 글자 범위별 조각으로 나뉘어 있어서(app.css) 화면에 처음 나온 글자의 조각을 그때 불러온다. 그동안 글자는 다른
 * 글꼴로 그려졌다가 바뀐다. 그래서 스위치를 처음 켜거나 창을 처음 열 때 펼쳐지는 내용이 움직이는 도중에 글자가 바뀌며
 * 끊겨 보인다. 창마다 쓰는 글자만 모았으므로 다른 창의 조각은 불러오지 않는다. 실패해도 쓸 때 다시 불러오므로 무시한다.
 */
let warmed = false;

export function warmGlyphs(kind: GlyphWindow): void {
  // 모아 둔 글자는 한국어 문구의 것이다. 영어 화면의 글자는 첫 화면에서 이미 불러온다.
  if (language !== "ko") return;
  if (warmed || typeof document === "undefined" || !document.fonts?.load) return;
  warmed = true;
  const run = (): void => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--pn-font").trim();
    if (!family) return;
    // 가변 글꼴이라 굵기마다 따로 받지 않는다. 조각 하나가 모든 굵기를 담는다.
    document.fonts.load(`600 16px ${family}`, glyphs[kind]).catch(() => {});
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 500);
}

/** 이 창에 나올 글자다. 시험에서 쓴다. */
export function glyphsOf(kind: GlyphWindow): string {
  return glyphs[kind];
}
