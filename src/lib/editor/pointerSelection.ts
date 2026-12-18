/**
 * 마우스로 글을 선택할 때 포인터의 자리를 바로잡는다.
 *
 * ProseMirror는 마우스 선택을 직접 처리한다. 포인터가 가리키는 문서 위치를 `posAtCoords`로 구하는데,
 * 다음 세 경우에 선택이 포인터를 따라오지 않는다.
 *
 * 1. 체크박스나 마감일이 있는 문단은 본문 옆에 빈 자리가 있다. 그 자리는 문단의 처음이나 끝으로 읽힌다.
 *    여러 줄인 문단의 둘째 줄 앞에서 누르거나 끌면 선택이 문단의 처음으로 튄다.
 * 2. 포인터가 본문 상자 밖(좌우 여백, 제목, 도구 모음, 창 밖)에 있으면 위치가 없어 선택이 멈춘다.
 * 3. 포인터를 본문 위나 아래에 멈춰 두면 마우스 이벤트가 오지 않아 본문이 더 넘어가지 않는다.
 *
 * 좌표를 본문 안으로 옮겨 `posAtCoords`에 넘기고, 끄는 동안 포인터가 본문 위나 아래에 있으면 본문을 넘긴다.
 * 선택을 만드는 일은 ProseMirror에 그대로 둔다. 낱말 단위(두 번 눌러 끌기)와 Shift 선택도 그대로다.
 * 선택만 바꾸므로 저장과 IPC는 일어나지 않는다.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

import { META_BLOCK_CLASS, META_CONTENT_CLASS } from "./blockMeta";
import { sideAt } from "./caretGlide";

export interface Coords {
  left: number;
  top: number;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 상자의 가장자리에서 안쪽으로 들이는 폭이다. 가장자리의 점은 옆 요소로 읽힐 수 있다. */
const INSET = 1;
/** 본문의 끝에 닿자마자 넘어가는 속도다. 초당 픽셀이다. */
const SCROLL_BASE = 100;
/** 포인터가 본문의 끝에서 1픽셀 멀어질 때마다 더하는 속도다. */
const SCROLL_PER_PIXEL = 12;
/** 넘어가는 속도의 한도다. 초당 픽셀이다. */
const SCROLL_MAX = 1800;
/** 한 번에 계산하는 시간의 한도다. 화면이 잠깐 멈춘 뒤에 본문이 한꺼번에 넘어가지 않는다. */
const FRAME_LIMIT_MILLISECONDS = 50;
/** 줄의 높이를 읽지 못할 때 쓰는 값이다. */
const LINE_FALLBACK = 24;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

/** 점을 상자 안으로 옮긴다. 이미 안에 있으면 그대로다. */
export function clampInto(coords: Coords, box: Box): Coords {
  return {
    left: clamp(coords.left, box.left + INSET, box.right - INSET),
    top: clamp(coords.top, box.top + INSET, box.bottom - INSET),
  };
}

/** 본문의 보이는 부분이다. 위아래 끝에서 글이 잘려 더 넘길 수 있는지도 담는다. */
export interface VisibleBox extends Box {
  /** 위쪽 끝에서 글이 잘렸는지 여부다. 문서의 처음이 보이면 `false`다. */
  cutTop: boolean;
  /** 아래쪽 끝에서 글이 잘렸는지 여부다. 문서의 끝이 보이면 `false`다. */
  cutBottom: boolean;
}

/**
 * 끄는 동안의 점을 본문의 보이는 부분으로 옮긴다. 좌우로 벗어나면 가장자리로 옮긴다.
 * 위아래로 벗어나면 끝으로 옮긴다. 문서의 처음이나 끝이 보이면 첫 줄과 마지막 줄까지 고른다.
 * 글이 잘린 끝에서는 한 줄 안쪽으로 옮긴다. 끝에 걸쳐 잘린 줄을 고르면 ProseMirror가 그 줄을 보이게 하려고
 * 본문을 한 줄씩 더 넘겨, 넘어가는 속도를 정할 수 없다. 보이는 부분 안의 점은 높이를 바꾸지 않는다.
 */
export function clampToVisible(coords: Coords, box: VisibleBox, line: number): Coords {
  const half = (box.bottom - box.top) / 2;
  let top = coords.top;
  if (top < box.top) top = box.top + Math.min(box.cutTop ? line : INSET, half);
  else if (top > box.bottom) top = box.bottom - Math.min(box.cutBottom ? line : INSET, half);
  return { left: clamp(coords.left, box.left + INSET, box.right - INSET), top };
}

/**
 * 포인터가 본문의 위나 아래로 벗어난 거리로 본문을 넘기는 속도를 정한다. 초당 픽셀이다.
 * 위로 벗어나면 음수, 아래로 벗어나면 양수다. 벗어나지 않았으면 0이다. 멀수록 빠르다.
 */
export function autoScrollSpeed(distance: number): number {
  if (distance === 0) return 0;
  const speed = Math.min(SCROLL_MAX, SCROLL_BASE + Math.abs(distance) * SCROLL_PER_PIXEL);
  return distance < 0 ? -speed : speed;
}

/** 본문을 세로로 넘기는 가장 가까운 조상이다. 없으면 `null`이다. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let current = element.parentElement; current; current = current.parentElement) {
    const overflow = getComputedStyle(current).overflowY;
    if (overflow === "auto" || overflow === "scroll") return current;
  }
  return null;
}

/**
 * 체크박스나 마감일이 있는 문단에서 본문 옆의 빈 자리를 가리키면 같은 높이의 본문 안으로 옮긴다.
 * 줄의 앞쪽이면 그 줄의 처음, 뒤쪽이면 그 줄의 끝이 된다.
 */
function intoContent(view: EditorView, coords: Coords): Coords {
  const hit = (view.root as Document | ShadowRoot).elementFromPoint(coords.left, coords.top);
  if (!hit || !view.dom.contains(hit)) return coords;
  const block = hit.closest(`.${META_BLOCK_CLASS}`);
  if (!block || !view.dom.contains(block)) return coords;
  const content = block.querySelector(`:scope > .${META_CONTENT_CLASS}`);
  if (!content || content.contains(hit)) return coords;
  return clampInto(coords, content.getBoundingClientRect());
}

/**
 * 본문 오른쪽의 여백을 누르면 그 줄의 끝에 입력 막대를 둔다. 줄이 넘어가는 문단에서는 앞줄의 끝과 뒷줄의 처음이 같은
 * 문서 위치라서, 브라우저에 맡기면 여백을 누를 때 막대가 다음 줄의 처음에 놓인다. 그때만 직접 옮긴다.
 * 옮겼으면 `true`다.
 */
function pressLineEnd(view: EditorView, event: MouseEvent): boolean {
  if (event.button !== 0 || event.shiftKey || event.detail > 1 || event.target !== view.dom) return false;
  const box = view.dom.getBoundingClientRect();
  const right = box.right - (Number.parseFloat(getComputedStyle(view.dom).paddingRight) || 0);
  if (event.clientX < right) return false;
  const found = view.posAtCoords({ left: right - INSET, top: event.clientY });
  if (!found) return false;
  const $pos = view.state.doc.resolve(found.pos);
  if (!$pos.parent.isTextblock || $pos.parentOffset === 0) return false;
  let before: DOMRect | { top: number; bottom: number; left: number };
  let after: typeof before;
  try {
    before = view.coordsAtPos(found.pos, -1);
    after = view.coordsAtPos(found.pos, 1);
  } catch {
    return false;
  }
  const side = sideAt(
    { left: before.left, top: before.top, height: before.bottom - before.top },
    { left: after.left, top: after.top, height: after.bottom - after.top },
    event.clientY,
  );
  if (side !== -1) return false;
  event.preventDefault();
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found.pos)));
  // 편집기가 둔 선택은 뒷줄의 처음으로 그려진다. 앞줄의 글자에서 줄 끝으로 옮겨 앞줄의 끝에 그리게 한다.
  const selection = (view.root as Document).getSelection();
  if (selection) {
    const { node, offset } = view.domAtPos(found.pos - 1, 1);
    selection.collapse(node, offset);
    selection.modify("move", "forward", "lineboundary");
  }
  return true;
}

/** 끄는 동안의 상태다. 마우스 단추를 누를 때 만들고 뗄 때 버린다. */
interface Drag {
  scroller: HTMLElement | null;
  /** 본문 한 줄의 높이다. */
  line: number;
  x: number;
  y: number;
  /** 예약한 화면 갱신이다. 본문을 넘기는 동안에만 0이 아니다. */
  frame: number;
  /** 앞선 화면 갱신의 시각이다. */
  time: number;
  /** 1픽셀이 안 되어 다음으로 넘긴 거리다. */
  carry: number;
}

const pointerSelectionKey = new PluginKey("pointerSelection");

export const PointerSelection = Extension.create({
  name: "pointerSelection",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pointerSelectionKey,
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => pressLineEnd(view, event),
          },
        },
        view(view) {
          const root = view.root;
          let drag: Drag | null = null;
          /** 본문을 넘긴 뒤 같은 자리의 마우스 이동을 다시 알리는 중인지 여부다. */
          let replaying = false;

          /** 끄는 동안 포인터가 닿을 수 있는 본문의 보이는 부분이다. */
          const visibleBox = (scroller: HTMLElement | null): VisibleBox => {
            const box = view.dom.getBoundingClientRect();
            const frame = scroller?.getBoundingClientRect() ?? box;
            const cutTop = box.top < frame.top;
            const cutBottom = box.bottom > frame.bottom;
            return {
              left: box.left,
              right: box.right,
              top: cutTop ? frame.top : box.top,
              bottom: cutBottom ? frame.bottom : box.bottom,
              cutTop,
              cutBottom,
            };
          };

          // ProseMirror는 마우스를 누를 때와 끄는 동안 이 메서드로 위치를 구한다. 좌표만 바로잡아 넘긴다.
          const original = view.posAtCoords;
          view.posAtCoords = (coords) =>
            original.call(
              view,
              intoContent(view, drag ? clampToVisible(coords, visibleBox(drag.scroller), drag.line) : coords),
            );

          /** 포인터가 본문의 보이는 부분에서 위나 아래로 벗어난 거리다. */
          const overflow = (current: Drag): number => {
            if (!current.scroller) return 0;
            const frame = current.scroller.getBoundingClientRect();
            if (current.y < frame.top) return current.y - frame.top;
            if (current.y > frame.bottom) return current.y - frame.bottom;
            return 0;
          };

          const step = (now: number) => {
            if (!drag?.scroller) return;
            drag.frame = 0;
            const speed = autoScrollSpeed(overflow(drag));
            if (speed === 0) return;
            const elapsed = Math.max(0, Math.min(now - drag.time, FRAME_LIMIT_MILLISECONDS));
            drag.time = now;
            const distance = drag.carry + (speed * elapsed) / 1000;
            const whole = Math.trunc(distance);
            drag.carry = distance - whole;
            if (whole !== 0) {
              const before = drag.scroller.scrollTop;
              drag.scroller.scrollTop = before + whole;
              // 본문의 끝에 닿았으면 멈춘다. 마우스가 다시 움직이면 이어진다.
              if (drag.scroller.scrollTop === before) return;
              // 포인터 아래의 글이 바뀌었다. 같은 자리의 마우스 이동을 다시 알려 선택을 그 글까지 늘린다.
              replaying = true;
              try {
                root.dispatchEvent(
                  new MouseEvent("mousemove", {
                    bubbles: true,
                    cancelable: true,
                    clientX: drag.x,
                    clientY: drag.y,
                    buttons: 1,
                  }),
                );
              } finally {
                replaying = false;
              }
            }
            if (drag) drag.frame = requestAnimationFrame(step);
          };

          const end = () => {
            if (!drag) return;
            if (drag.frame) cancelAnimationFrame(drag.frame);
            drag = null;
            root.removeEventListener("mousemove", onMove);
            root.removeEventListener("mouseup", end);
            root.removeEventListener("dragstart", end);
            window.removeEventListener("blur", end);
          };

          const onMove = (event: Event) => {
            if (replaying || !drag || !(event instanceof MouseEvent)) return;
            if (event.buttons === 0) {
              end();
              return;
            }
            drag.x = event.clientX;
            drag.y = event.clientY;
            if (drag.frame === 0 && overflow(drag) !== 0) {
              drag.time = performance.now();
              drag.carry = 0;
              drag.frame = requestAnimationFrame(step);
            }
          };

          const onDown = (event: MouseEvent) => {
            end();
            // 선택을 시작한 누름만 따라간다. 선택한 글을 옮기려는 누름은 ProseMirror가 기본 동작을 막지 않는다.
            if (event.button !== 0 || !event.defaultPrevented) return;
            // 체크박스와 마감일 단추는 선택을 시작하지 않는다.
            const target = event.target instanceof Element ? event.target : null;
            const fixed = target?.closest('[contenteditable="false"]');
            if (fixed && view.dom.contains(fixed)) return;
            drag = {
              scroller: scrollerOf(view.dom),
              line: Number.parseFloat(getComputedStyle(view.dom).lineHeight) || LINE_FALLBACK,
              x: event.clientX,
              y: event.clientY,
              frame: 0,
              time: 0,
              carry: 0,
            };
            root.addEventListener("mousemove", onMove);
            root.addEventListener("mouseup", end);
            root.addEventListener("dragstart", end);
            window.addEventListener("blur", end);
          };

          view.dom.addEventListener("mousedown", onDown);

          return {
            destroy() {
              end();
              view.dom.removeEventListener("mousedown", onDown);
              view.posAtCoords = original;
            },
          };
        },
      }),
    ];
  },
});
