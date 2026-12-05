import { getCurrentWindow } from "@tauri-apps/api/window";

/** 누른 채로 이만큼 움직이면 창을 끌기 시작한다. 단위는 화면 픽셀이다. */
const DRAG_THRESHOLD = 3;

export interface DragRegionOptions {
  /** 두 번 누르면 창을 최대화하거나 이전 크기로 되돌린다. */
  maximizeOnDoubleClick?: boolean;
}

/**
 * 요소의 빈 곳을 끌어 창을 옮길 수 있게 한다. 요소 안의 버튼은 끌기에서 제외한다.
 * 요소 안에 뜨는 판처럼 끌어서 쓰는 것이 있는 곳은 `data-no-drag`를 붙여 제외한다.
 *
 * Tauri의 `data-tauri-drag-region`은 누르는 즉시 창 끌기를 시작한다. 이 방식에서는 두 번 눌러
 * 최대화했다가 되돌린 뒤부터 끌기가 동작하지 않는 것을 확인했다. 여기에서는 누른 채로 실제로
 * 움직였을 때만 끌기를 시작하고, 두 번 누르기는 따로 처리한다.
 */
export function dragRegion(node: HTMLElement, options: DragRegionOptions = {}) {
  const appWindow = getCurrentWindow();
  let start: { x: number; y: number } | null = null;

  function isHandle(event: MouseEvent): boolean {
    return event.target instanceof Element && event.target.closest("button, input, a, [data-no-drag]") === null;
  }

  function onMouseDown(event: MouseEvent): void {
    start = event.button === 0 && isHandle(event) ? { x: event.screenX, y: event.screenY } : null;
  }

  function onMouseMove(event: MouseEvent): void {
    if (start === null) return;
    // 창 밖에서 버튼을 뗀 경우처럼 버튼이 눌려 있지 않으면 끌기를 시작하지 않는다.
    if ((event.buttons & 1) === 0) {
      start = null;
      return;
    }
    const moved = Math.abs(event.screenX - start.x) + Math.abs(event.screenY - start.y);
    if (moved < DRAG_THRESHOLD) return;
    start = null;
    void appWindow.startDragging();
  }

  function onMouseUp(): void {
    start = null;
  }

  function onDoubleClick(event: MouseEvent): void {
    if (options.maximizeOnDoubleClick && event.button === 0 && isHandle(event)) {
      void appWindow.toggleMaximize();
    }
  }

  node.addEventListener("mousedown", onMouseDown);
  node.addEventListener("mousemove", onMouseMove);
  node.addEventListener("mouseup", onMouseUp);
  node.addEventListener("mouseleave", onMouseUp);
  node.addEventListener("dblclick", onDoubleClick);

  return {
    destroy(): void {
      node.removeEventListener("mousedown", onMouseDown);
      node.removeEventListener("mousemove", onMouseMove);
      node.removeEventListener("mouseup", onMouseUp);
      node.removeEventListener("mouseleave", onMouseUp);
      node.removeEventListener("dblclick", onDoubleClick);
    },
  };
}
