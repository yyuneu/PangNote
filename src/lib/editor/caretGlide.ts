/**
 * 마우스로 누른 자리로 입력 막대가 미끄러져 간다.
 *
 * 입력 막대는 브라우저가 그리는 것을 그대로 쓴다. 누른 직후의 짧은 동안에만 같은 모양의 그림을 이전 자리에서 새 자리로
 * 옮기고, 그동안 진짜 막대를 감춘다. 끝나면 그림을 치우고 진짜 막대를 다시 보인다. 글자를 치거나 한글 조합을 시작하거나
 * 본문을 넘기면 바로 치우므로 입력에는 끼어들지 않는다.
 *
 * 이전 자리가 화면에 없거나 멀면 날아가지 않고 새 자리에서 자라난다. 선택만 읽으므로 저장과 IPC는 일어나지 않는다.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

import { EASE_SOFT } from "../motion/ease";
import { prefersReducedMotion } from "../motion/prefersReducedMotion";

/** 막대가 옮겨 가는 시간이다. */
const GLIDE_MILLISECONDS = 150;
/** 이보다 멀면 날아가지 않고 새 자리에서 자라난다. */
const GLIDE_LIMIT = 480;
/** 누른 뒤에 선택이 바뀌기를 기다리는 시간이다. */
const PRESS_MILLISECONDS = 400;

/** 막대의 화면 위치다. */
export interface CaretBox {
  left: number;
  top: number;
  height: number;
}

/**
 * 이전 자리에서 새 자리로 미끄러질지 정한다. 이전 자리가 없거나 본문의 보이는 부분 밖이거나 멀면 `false`다.
 * 그때는 새 자리에서 자라난다.
 */
export function shouldGlide(from: CaretBox | null, to: CaretBox, frame: { top: number; bottom: number }): from is CaretBox {
  if (!from) return false;
  if (from.top + from.height < frame.top || from.top > frame.bottom) return false;
  return Math.hypot(to.left - from.left, to.top - from.top) <= GLIDE_LIMIT;
}

/** 커서만 있을 때의 막대 위치다. 글을 골랐거나 재지 못하면 `null`이다. */
function caretBox(view: EditorView): CaretBox | null {
  const { selection } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  try {
    const rect = view.coordsAtPos(selection.head, 1);
    const height = rect.bottom - rect.top;
    return height > 0 ? { left: rect.left, top: rect.top, height } : null;
  } catch {
    return null;
  }
}

const caretGlideKey = new PluginKey("caretGlide");

export const CaretGlide = Extension.create({
  name: "caretGlide",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: caretGlideKey,
        view(view) {
          const root = view.dom;
          /** 누르기 직전의 막대 위치다. 누른 동안에만 값이 있다. */
          let pressed: { from: CaretBox | null } | null = null;
          let pressTimer: ReturnType<typeof setTimeout> | undefined;
          let ghost: HTMLElement | null = null;
          let animation: Animation | null = null;

          const clear = (): void => {
            animation?.cancel();
            animation = null;
            ghost?.remove();
            ghost = null;
            root.style.removeProperty("caret-color");
          };

          const release = (): void => {
            clearTimeout(pressTimer);
            pressed = null;
          };

          const glide = (from: CaretBox | null, to: CaretBox): void => {
            clear();
            const host = root.parentElement;
            if (!host) return;
            const frame = host.getBoundingClientRect();
            const color = getComputedStyle(root).caretColor;
            ghost = document.createElement("div");
            ghost.setAttribute("aria-hidden", "true");
            ghost.style.cssText = `position:absolute;left:0;top:0;z-index:3;width:1.5px;height:${to.height}px;border-radius:1px;background:${color};pointer-events:none;transform-origin:50% 50%;`;
            host.append(ghost);
            // 붙인 곳의 기준 위치를 모르므로 붙인 뒤의 자리를 재어 옮긴다.
            const origin = ghost.getBoundingClientRect();
            const at = (box: CaretBox, scale = 1): string =>
              `translate(${(box.left - origin.left).toFixed(1)}px, ${(box.top - origin.top).toFixed(1)}px) scaleY(${scale.toFixed(3)})`;
            const frames = shouldGlide(from, to, frame)
              ? [{ transform: at({ ...from, top: from.top + (from.height - to.height) / 2 }, from.height / to.height) }, { transform: at(to) }]
              : [
                  { transform: at(to, 0.35), opacity: 0 },
                  { transform: at(to), opacity: 1 },
                ];
            // 그림이 움직이는 동안 진짜 막대는 감춘다. 두 개가 함께 보이지 않는다.
            root.style.setProperty("caret-color", "transparent");
            animation = ghost.animate(frames, { duration: GLIDE_MILLISECONDS, easing: EASE_SOFT });
            animation.finished.then(clear, () => {});
          };

          const onDown = (event: MouseEvent): void => {
            release();
            clear();
            if (event.button !== 0 || event.shiftKey || typeof root.animate !== "function" || prefersReducedMotion()) return;
            pressed = { from: view.hasFocus() ? caretBox(view) : null };
            pressTimer = setTimeout(release, PRESS_MILLISECONDS);
          };

          // 누른 채 끌면 글을 고르는 것이다. 막대가 없으므로 움직이지 않는다.
          const onMove = (event: MouseEvent): void => {
            if (pressed && event.buttons !== 0 && (event.movementX !== 0 || event.movementY !== 0)) release();
          };

          const scroller = root.parentElement;
          root.addEventListener("mousedown", onDown, true);
          root.addEventListener("mousemove", onMove);
          root.addEventListener("keydown", clear, true);
          root.addEventListener("compositionstart", clear);
          root.addEventListener("blur", clear);
          scroller?.addEventListener("scroll", clear, { passive: true });

          return {
            update(updated, prev) {
              if (!updated.state.doc.eq(prev.doc)) {
                release();
                clear();
                return;
              }
              if (!pressed || updated.state.selection.eq(prev.selection)) return;
              const { from } = pressed;
              release();
              const to = caretBox(updated);
              if (to) glide(from, to);
            },
            destroy() {
              release();
              clear();
              root.removeEventListener("mousedown", onDown, true);
              root.removeEventListener("mousemove", onMove);
              root.removeEventListener("keydown", clear, true);
              root.removeEventListener("compositionstart", clear);
              root.removeEventListener("blur", clear);
              scroller?.removeEventListener("scroll", clear);
            },
          };
        },
      }),
    ];
  },
});
