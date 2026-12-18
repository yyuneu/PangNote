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

/** 막대가 문서 위치의 어느 쪽 글자에 붙어 있는지다. 줄이 넘어가는 자리에서 `-1`은 앞줄의 끝, `1`은 뒷줄의 처음이다. */
export type CaretSide = -1 | 1;

/**
 * 줄이 넘어가는 자리에서 막대가 놓인 줄을 고른다. 같은 문서 위치가 앞줄의 끝이기도 하고 뒷줄의 처음이기도 한데,
 * 브라우저는 누른 줄에 막대를 그린다. 누른 높이가 앞줄 안이면 앞줄, 아니면 뒷줄이다. 두 자리가 같은 줄이면 뒤쪽이다.
 */
export function sideAt(before: CaretBox, after: CaretBox, y: number | null): CaretSide {
  if (y === null || Math.abs(before.top - after.top) < 1) return 1;
  if (y >= after.top) return 1;
  return y < before.top + before.height ? -1 : 1;
}

function boxAt(view: EditorView, pos: number, side: CaretSide): CaretBox | null {
  try {
    const rect = view.coordsAtPos(pos, side);
    const height = rect.bottom - rect.top;
    return height > 0 ? { left: rect.left, top: rect.top, height } : null;
  } catch {
    return null;
  }
}

/** 커서만 있을 때의 문서 위치다. 글을 골랐으면 `null`이다. */
function caretPos(view: EditorView): number | null {
  const { selection } = view.state;
  return selection instanceof TextSelection && selection.empty ? selection.head : null;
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
          /** 누르기 직전의 막대 위치와 누른 높이다. 누른 동안에만 값이 있다. */
          let pressed: { from: CaretBox | null; y: number } | null = null;
          /** 마지막으로 눌러 옮긴 막대가 붙은 쪽이다. 그 뒤에 글이나 선택이 바뀌면 버린다. */
          let placed: { pos: number; side: CaretSide } | null = null;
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
            const pos = view.hasFocus() ? caretPos(view) : null;
            const from = pos === null ? null : boxAt(view, pos, placed?.pos === pos ? placed.side : 1);
            pressed = { from, y: event.clientY };
            pressTimer = setTimeout(release, PRESS_MILLISECONDS);
          };

          /** 누른 자리로 막대를 옮긴다. 줄이 넘어가는 자리에서는 누른 줄을 따른다. */
          const settle = (current: EditorView, from: CaretBox | null, y: number): void => {
            const pos = caretPos(current);
            if (pos === null) return;
            const before = boxAt(current, pos, -1);
            const after = boxAt(current, pos, 1);
            if (!after) return;
            const side = before ? sideAt(before, after, y) : 1;
            placed = { pos, side };
            const to = side === -1 && before ? before : after;
            // 같은 자리를 다시 눌렀으면 움직이지 않는다.
            if (from && Math.abs(from.left - to.left) < 1 && Math.abs(from.top - to.top) < 1) return;
            glide(from, to);
          };

          // 줄이 넘어가는 자리에서 앞줄의 끝과 뒷줄의 처음을 오가면 문서 위치가 같아 선택이 바뀌지 않는다.
          // 막대는 브라우저가 옮겼으므로, 뗀 뒤에도 누른 것이 남아 있으면 여기서 옮긴다.
          const onUp = (): void => {
            setTimeout(() => {
              if (!pressed) return;
              const { from, y } = pressed;
              release();
              settle(view, from, y);
            });
          };

          // 키로 옮긴 막대는 같은 문서 위치에서도 줄이 바뀔 수 있다. 눌러 둔 쪽을 믿지 않는다.
          const onKey = (): void => {
            placed = null;
            clear();
          };

          // 누른 채 끌면 글을 고르는 것이다. 막대가 없으므로 움직이지 않는다.
          const onMove = (event: MouseEvent): void => {
            if (pressed && event.buttons !== 0 && (event.movementX !== 0 || event.movementY !== 0)) release();
          };

          const scroller = root.parentElement;
          root.addEventListener("mousedown", onDown, true);
          root.addEventListener("mousemove", onMove);
          root.addEventListener("mouseup", onUp);
          root.addEventListener("keydown", onKey, true);
          root.addEventListener("compositionstart", clear);
          root.addEventListener("blur", clear);
          scroller?.addEventListener("scroll", clear, { passive: true });

          return {
            update(updated, prev) {
              if (!updated.state.doc.eq(prev.doc)) {
                placed = null;
                release();
                clear();
                return;
              }
              if (updated.state.selection.eq(prev.selection)) return;
              placed = null;
              if (!pressed) return;
              const { from, y } = pressed;
              release();
              settle(updated, from, y);
            },
            destroy() {
              release();
              clear();
              root.removeEventListener("mousedown", onDown, true);
              root.removeEventListener("mousemove", onMove);
              root.removeEventListener("mouseup", onUp);
              root.removeEventListener("keydown", onKey, true);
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
