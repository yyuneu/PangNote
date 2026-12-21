<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { imageUrl } from "../ipc/images";
  import { fadeSoft, popIn } from "../motion/transitions";

  interface Props {
    /** 볼 이미지의 식별자다. */
    id: string;
    /** 따로 뜬 창을 채우는지다. 그림 밖을 눌러도 닫지 않고 닫기 단추를 두지 않는다. 창의 닫기 단추와 Esc로 닫는다. */
    standalone?: boolean;
    /** 그림을 읽었거나 읽지 못했을 때 부른다. */
    onready?: () => void;
    onclose: () => void;
  }

  let { id, standalone = false, onready, onclose }: Props = $props();

  /** 가장 크게 볼 수 있는 배율이다. 1은 화면에 맞춘 크기다. */
  const MAX_SCALE = 8;
  /** 두 번 눌렀을 때의 배율이다. */
  const ZOOMED = 2.5;
  /** 이보다 적게 움직인 누름은 끌기가 아니라 누르기다. */
  const CLICK_SLOP = 4;

  let root: HTMLElement;
  let picture: HTMLImageElement;
  let scale = $state(1);
  let x = $state(0);
  let y = $state(0);
  let drag: { pointer: number; fromX: number; fromY: number; x: number; y: number; moved: boolean } | null = null;

  /**
   * 누른 자리가 그림 위인지다. 누르는 동안 포인터를 이 화면이 잡고 있어 이벤트의 대상은 그림이 아니다.
   * 그래서 자리로 판단한다.
   */
  function overPicture(event: MouseEvent): boolean {
    const box = picture.getBoundingClientRect();
    return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  }

  onMount(() => root.focus());

  /** 화면 밖으로 벗어나지 않게 옮긴 거리를 제한한다. 맞춘 크기에서는 가운데에 둔다. */
  function clamp(): void {
    const box = root.getBoundingClientRect();
    const reach = (size: number): number => (size * (scale - 1)) / 2;
    x = Math.min(reach(box.width), Math.max(-reach(box.width), x));
    y = Math.min(reach(box.height), Math.max(-reach(box.height), y));
  }

  /** 가리킨 점이 그 자리에 머물도록 배율을 바꾼다. */
  function zoomAt(next: number, clientX: number, clientY: number): void {
    const box = root.getBoundingClientRect();
    const target = Math.min(MAX_SCALE, Math.max(1, next));
    const fromX = clientX - box.left - box.width / 2;
    const fromY = clientY - box.top - box.height / 2;
    x = fromX - ((fromX - x) * target) / scale;
    y = fromY - ((fromY - y) * target) / scale;
    scale = target;
    clamp();
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    zoomAt(scale * Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    root.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, fromX: event.clientX, fromY: event.clientY, x, y, moved: false };
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.fromX;
    const dy = event.clientY - drag.fromY;
    if (Math.abs(dx) > CLICK_SLOP || Math.abs(dy) > CLICK_SLOP) drag.moved = true;
    if (scale === 1) return;
    x = drag.x + dx;
    y = drag.y + dy;
    clamp();
  }

  function onPointerUp(event: PointerEvent): void {
    if (!drag || drag.pointer !== event.pointerId) return;
    const moved = drag.moved;
    drag = null;
    // 그림 밖을 누르면 닫는다. 그림을 누른 것은 닫지 않는다.
    if (!standalone && !moved && !overPicture(event)) onclose();
  }

  function onDoubleClick(event: MouseEvent): void {
    if (!overPicture(event)) return;
    if (scale > 1) {
      scale = 1;
      x = 0;
      y = 0;
    } else {
      zoomAt(ZOOMED, event.clientX, event.clientY);
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    // 뒤의 편집기와 창의 단축키로 넘어가지 않게 한다.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onclose();
    } else if (event.key === "Tab" && !standalone) {
      // 메모를 덮은 화면에서는 포커스가 뒤로 나가지 않게 한다. 따로 뜬 창에서는 창의 단추로 갈 수 있어야 한다.
      event.preventDefault();
    }
  }
</script>

<div
  class="viewer"
  class:zoomed={scale > 1}
  class:standalone
  role="dialog"
  aria-modal="true"
  aria-label={t("이미지 크게 보기")}
  tabindex="-1"
  bind:this={root}
  transition:fadeSoft={{ duration: 160 }}
  onwheel={onWheel}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={() => (drag = null)}
  ondblclick={onDoubleClick}
  onkeydown={onKeydown}
>
  <img
    bind:this={picture}
    src={imageUrl(id)}
    alt=""
    draggable="false"
    style:translate="{x}px {y}px"
    style:scale={scale}
    onload={onready}
    onerror={onready}
    in:popIn={{ y: 0, scale: 0.94, duration: 260 }}
  />
  {#if !standalone}
    <button type="button" class="pn-icon-button close" aria-label={t("닫기")} title={t("닫기 (Esc)")} onclick={onclose}>
      <X size={18} />
    </button>
  {/if}
</div>

<style>
  .viewer {
    position: absolute;
    inset: 0;
    z-index: 60;
    display: grid;
    /* 칸의 크기를 화면에 고정한다. 내용에 맞추면 그림의 높이 한도가 기준을 잃어 큰 그림이 화면을 넘는다. */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    overflow: hidden;
    border-radius: inherit;
    background: color-mix(in srgb, #15131c 86%, transparent);
    outline: none;
    cursor: zoom-out;
    touch-action: none;
  }

  img {
    max-width: calc(100% - 24px);
    max-height: calc(100% - 24px);
    border-radius: var(--pn-radius-sm);
    object-fit: contain;
    cursor: zoom-in;
    user-select: none;
  }

  .viewer.standalone {
    border-radius: 0;
    background: #15131c;
    cursor: default;
  }

  .viewer.zoomed img {
    cursor: grab;
  }

  .close {
    position: absolute;
    top: 8px;
    right: 8px;
    color: #fff;
    background: color-mix(in srgb, #000 35%, transparent);
  }

  .close:hover {
    background: color-mix(in srgb, #000 55%, transparent);
  }
</style>
