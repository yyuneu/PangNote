<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { EXTRA_SHORTCUTS, HELP_ITEMS, type HelpItem } from "../help/items";
  import { fadeSoft } from "../motion/transitions";
  import {
    findFreeSpot,
    layoutCoachMarks,
    type CoachLayout,
    type CoachTarget,
  } from "../help/layout";

  let { onclose }: { onclose: () => void } = $props();

  /** 묶음과 큰 버튼을 두르는 테두리의 간격이다. 아이콘 버튼은 붙어 있으므로 버튼에 꼭 맞게 두른다. */
  const GROUP_PADDING = 4;
  /** 열린 뒤 매 프레임 위치를 확인하는 시간이다. 등장 애니메이션이 끝나기에 충분하다. */
  const SETTLE_MILLISECONDS = 1200;
  /** 이름과 단축키 사이의 간격이다. 스타일의 값과 같다. */
  const NAME_GAP = 8;
  /**
   * 설명 글을 줄이는 단계다. 창이 작아 설명 글이 서로 만나면 다음 단계로 넘어간다.
   * 0은 전부, 1은 이름과 단축키, 2는 이름만 표시한다.
   */
  const DENSITIES = [0, 1, 2] as const;
  type Density = (typeof DENSITIES)[number];
  /** 모서리가 둥글지 않은 요소를 두르는 테두리의 둥글기다. */
  const DEFAULT_RADIUS = 6;
  /** 단축키 목록과 닫기 버튼 사이의 간격이다. */
  const PANEL_GAP = 18;

  let shortcutsElement: HTMLElement;
  let closeButton: HTMLButtonElement;
  /** 설명 글의 크기를 재기 위한 요소다. 항목의 `target`으로 찾는다. */
  const labelElements: Record<string, HTMLElement | null> = {};

  let viewport = $state({ width: 0, height: 0 });
  /** 현재 창에 보이는 항목이다. */
  let visibleItems = $state<HelpItem[]>([]);
  let layout = $state<CoachLayout>({ marks: [], obstacles: [], overflow: false });
  let density = $state<Density>(0);
  /** 요소마다 테두리에 적용할 둥글기다. */
  let radii = $state<Record<string, number>>({});
  /** 단축키 목록과 닫기 버튼을 놓는 자리다. 계산하기 전에는 보이지 않게 둔다. */
  let panel = $state<{ left: number; top: number; width: number; compact: boolean } | null>(null);
  /** 위치 계산에 사용한 값이다. 달라졌을 때만 화면을 갱신한다. */
  let signature = "";

  /** 닫기 버튼으로 포커스를 옮겼는지 여부다. */
  let focused = false;

  // 닫기 버튼은 자리가 정해진 뒤에 보이므로 그때 포커스를 옮긴다. 보이지 않는 요소는 포커스를 받지 못한다.
  $effect(() => {
    if (panel !== null && !focused) {
      focused = true;
      closeButton.focus();
    }
  });

  const marksById = $derived(new Map(layout.marks.map((mark) => [mark.id, mark])));

  /**
   * 버튼의 현재 위치를 읽어 테두리, 연결선, 설명 글의 위치를 다시 계산한다.
   * 화면이 그려질 때마다 호출되므로 값이 달라졌을 때만 상태를 바꾼다.
   */
  function measure(): void {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const found: HelpItem[] = [];
    const measured: {
      id: string;
      rect: DOMRect;
      padding: number;
      beside: boolean;
      /** 한 줄 설명, 이름, 단축키의 크기다. 숨긴 단계에서도 크기는 잴 수 있다. */
      description: { width: number; height: number };
      nameWidth: number;
      keysWidth: number;
      rowHeight: number;
    }[] = [];
    const nextRadii: Record<string, number> = {};

    for (const item of HELP_ITEMS) {
      const element = document.querySelector<HTMLElement>(`[data-help="${item.target}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      found.push(item);
      const padding = item.group ? GROUP_PADDING : 0;
      const ownRadius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      nextRadii[item.target] = (ownRadius || DEFAULT_RADIUS) + padding;

      const label = labelElements[item.target];
      const description = label?.querySelector<HTMLElement>(".description");
      const name = label?.querySelector<HTMLElement>(".name");
      const nameText = label?.querySelector<HTMLElement>(".name-text");
      // 설명 글이 아직 그려지지 않은 항목은 다음 호출에서 계산한다.
      if (!description || !name || !nameText) continue;
      const keys = label?.querySelector<HTMLElement>("kbd");
      measured.push({
        id: item.target,
        rect,
        padding,
        beside: item.side === true,
        description: { width: description.offsetWidth, height: description.offsetHeight },
        nameWidth: nameText.offsetWidth,
        keysWidth: keys ? keys.offsetWidth + NAME_GAP : 0,
        rowHeight: name.offsetHeight,
      });
    }

    const shortcutsSize = { width: shortcutsElement.offsetWidth, height: shortcutsElement.offsetHeight };
    const closeSize = { width: closeButton.offsetWidth, height: closeButton.offsetHeight };

    const next = JSON.stringify([
      size,
      found.map((item) => item.target),
      measured,
      nextRadii,
      shortcutsSize,
      closeSize,
    ]);
    if (next === signature) return;
    signature = next;

    viewport = size;
    visibleItems = found;
    radii = nextRadii;
    // 설명 글의 크기를 모두 잰 뒤에 배치한다. 일부만 놓으면 나중에 자리가 바뀐다.
    if (measured.length !== found.length) return;

    // 설명 글이 서로 만나지 않는 가장 자세한 단계를 고른다.
    for (const step of DENSITIES) {
      const targets: CoachTarget[] = measured.map((item) => {
        const { left, top, width, height } = item.rect;
        const rowWidth = item.nameWidth + (step === 2 ? 0 : item.keysWidth);
        const descriptionHeight = step === 0 ? item.description.height : 0;
        return {
          id: item.id,
          rect: { left, top, width, height },
          padding: item.padding,
          beside: item.beside,
          labelWidth: step === 0 ? Math.max(item.description.width, rowWidth) : rowWidth,
          labelHeight: descriptionHeight + item.rowHeight,
          nameCenterY: descriptionHeight + item.rowHeight / 2,
        };
      });
      layout = layoutCoachMarks(targets, size);
      density = step;
      if (!layout.overflow) break;
    }
    panel = placePanel(layout, size, shortcutsSize, closeSize);
  }

  /**
   * 단축키 목록과 닫기 버튼을 설명 글과 겹치지 않는 자리에 놓는다.
   * 목록까지 놓을 자리가 없으면 닫기 버튼만 놓는다.
   */
  function placePanel(
    current: CoachLayout,
    size: { width: number; height: number },
    shortcutsSize: { width: number; height: number },
    closeSize: { width: number; height: number },
  ): { left: number; top: number; width: number; compact: boolean } {
    const full = {
      width: Math.max(shortcutsSize.width, closeSize.width),
      height: shortcutsSize.height + PANEL_GAP + closeSize.height,
    };
    const fullSpot = findFreeSpot(current.obstacles, full, size);
    if (fullSpot) return { ...fullSpot, width: full.width, compact: false };

    const closeSpot = findFreeSpot(current.obstacles, closeSize, size, 10);
    if (closeSpot) return { ...closeSpot, width: closeSize.width, compact: true };
    // 어디에도 자리가 없으면 가운데에 둔다. 닫기 버튼은 항상 보여야 한다.
    return {
      left: Math.max(0, (size.width - closeSize.width) / 2),
      top: Math.max(0, (size.height - closeSize.height) / 2),
      width: closeSize.width,
      compact: true,
    };
  }

  // 포커스가 어디에 있든 동작하도록 창에서 키 입력을 받는다.
  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    } else if (event.key === "Tab") {
      // 안내에서 포커스를 받을 수 있는 것은 닫기 버튼 하나다.
      event.preventDefault();
      closeButton.focus();
    }
  }

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.addEventListener("keydown", onKeydown, true);

    // 열린 직후에는 등장 애니메이션과 글꼴 적용으로 버튼이 움직이므로 매 프레임 위치를 확인한다.
    // 그 뒤에는 창 크기 변경, 요소 크기 변화, 애니메이션 끝, 글꼴 로드가 있을 때만 확인한다.
    // 저사양 PC에서 안내를 열어 둔 동안 계속 위치를 다시 재지 않기 위함이다.
    const openedAt = performance.now();
    let frame = 0;
    const track = () => {
      measure();
      frame = performance.now() - openedAt < SETTLE_MILLISECONDS ? requestAnimationFrame(track) : 0;
    };
    frame = requestAnimationFrame(track);

    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
      }
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    for (const target of document.querySelectorAll("[data-help]")) observer.observe(target);
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    void document.fonts.ready.then(schedule);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="사용법" out:fadeSoft={{ duration: 200 }}>
  <!-- 버튼이 있는 자리만 뚫어 둔 반투명 막과 테두리, 연결선이다. 막을 누르면 닫힌다. -->
  <svg class="canvas" width={viewport.width} height={viewport.height} aria-hidden="true" onclick={onclose}>
    <defs>
      <mask id="help-spotlight">
        <rect width="100%" height="100%" fill="#fff" />
        {#each layout.marks as mark (mark.id)}
          <rect
            x={mark.outline.left}
            y={mark.outline.top}
            width={mark.outline.width}
            height={mark.outline.height}
            rx={radii[mark.id] ?? DEFAULT_RADIUS}
            fill="#000"
          />
        {/each}
      </mask>
    </defs>
    <rect class="scrim" width="100%" height="100%" mask="url(#help-spotlight)" />

    {#each visibleItems as item, index (item.target)}
      {@const mark = marksById.get(item.target)}
      {#if mark}
        <g style:--delay="{index * 45}ms">
          <rect
            class="outline"
            class:dashed={item.group}
            x={mark.outline.left}
            y={mark.outline.top}
            width={mark.outline.width}
            height={mark.outline.height}
            rx={radii[item.target] ?? DEFAULT_RADIUS}
          />
          <path class="leader" d={mark.path} pathLength="1" />
          <circle class="dot" cx={mark.dotX} cy={mark.dotY} r="3.5" />
        </g>
      {/if}
    {/each}
  </svg>

  {#each visibleItems as item, index (item.target)}
    {@const mark = marksById.get(item.target)}
    <div
      class="label"
      class:placed={mark !== undefined}
      data-side={mark?.side ?? "right"}
      data-density={density}
      style:left="{mark?.labelLeft ?? 0}px"
      style:top="{mark?.labelTop ?? 0}px"
      style:--delay="{index * 45}ms"
      bind:this={labelElements[item.target]}
    >
      <span class="description">{item.description}</span>
      <span class="name">
        <span class="name-text">{item.name}</span>
        {#if item.keys}<kbd>{item.keys}</kbd>{/if}
      </span>
    </div>
  {/each}

  <div
    class="panel"
    class:placed={panel !== null}
    class:compact={panel?.compact ?? false}
    style:left="{panel?.left ?? 0}px"
    style:top="{panel?.top ?? 0}px"
    style:width={panel ? `${panel.width}px` : null}
  >
    <section class="shortcuts" bind:this={shortcutsElement}>
      <h2>그 밖의 단축키</h2>
      <dl>
        {#each EXTRA_SHORTCUTS as shortcut (shortcut.name)}
          <div>
            <dt>{shortcut.name}</dt>
            <dd><kbd>{shortcut.keys}</kbd></dd>
          </div>
        {/each}
      </dl>
    </section>
    <button type="button" class="close" bind:this={closeButton} onclick={onclose}>
      <X size={16} />
      닫기
    </button>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    overflow: hidden;
    color: #ffffff;
  }

  .canvas {
    position: absolute;
    inset: 0;
  }

  .scrim {
    fill: rgba(38, 30, 56, 0.84);
    animation: fade 200ms var(--pn-ease-out) both;
  }

  /* 테두리, 연결선, 점은 시안의 라벤더 색을 쓴다. */
  .outline {
    fill: none;
    stroke: var(--pn-lavender);
    stroke-width: 1.5;
    animation: fade 260ms var(--pn-ease-out) both;
    animation-delay: var(--delay);
  }

  .outline.dashed {
    stroke-dasharray: 5 4;
  }

  .leader {
    fill: none;
    stroke: var(--pn-lavender);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-dasharray: 1;
    animation: draw 420ms var(--pn-ease-out) both;
    animation-delay: calc(var(--delay) + 80ms);
  }

  .dot {
    fill: var(--pn-lavender);
    animation: fade 200ms var(--pn-ease-out) both;
    animation-delay: calc(var(--delay) + 380ms);
  }

  .label {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: max-content;
    /* 위치가 계산되기 전에는 크기만 재고 보이지 않게 둔다. */
    visibility: hidden;
    pointer-events: none;
  }

  .label[data-side="left"] {
    align-items: flex-end;
    text-align: right;
  }

  .label[data-side="center"] {
    align-items: center;
    text-align: center;
  }

  /* 창이 작으면 한 줄 설명을, 더 작으면 단축키도 숨긴다. 크기는 계속 잴 수 있게 흐름에서만 뺀다. */
  .label:not([data-density="0"]) .description,
  .label[data-density="2"] kbd {
    position: absolute;
    visibility: hidden;
  }

  .label.placed {
    visibility: visible;
    animation: label-in 320ms var(--pn-ease-out) both;
    animation-delay: calc(var(--delay) + 300ms);
  }

  .description {
    color: rgba(255, 255, 255, 0.84);
    font-size: 12.5px;
    line-height: 1.5;
    white-space: nowrap;
  }

  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.45;
    white-space: nowrap;
  }

  kbd {
    padding: 1px 7px;
    border: 1px solid rgba(255, 255, 255, 0.36);
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.1);
    color: rgba(255, 255, 255, 0.94);
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.5;
    white-space: nowrap;
  }

  /* 설명 글과 겹치지 않는 빈자리에 단축키 목록과 닫기 버튼을 둔다. */
  .panel {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    visibility: hidden;
    pointer-events: none;
  }

  .panel.placed {
    visibility: visible;
    animation: fade 320ms var(--pn-ease-out) 260ms both;
  }

  .shortcuts {
    width: 500px;
    max-width: calc(100vw - 28px);
  }

  /* 목록을 놓을 자리가 없으면 크기만 잴 수 있게 두고 닫기 버튼만 보여 준다. */
  .panel.compact .shortcuts {
    position: absolute;
    visibility: hidden;
  }

  h2 {
    margin: 0 0 10px;
    color: var(--pn-lavender);
    font-size: 13px;
    font-weight: 600;
  }

  /* 넓은 창에서는 두 열로 놓아 높이를 줄인다. */
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 7px 28px;
    margin: 0;
  }

  dl div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  dt {
    font-size: 13.5px;
  }

  dd {
    margin: 0;
  }

  .close {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 18px 0 14px;
    border: 1.5px solid rgba(255, 255, 255, 0.72);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    color: #ffffff;
    font: inherit;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    transition: background-color 140ms var(--pn-ease-out);
  }

  .close:hover {
    background: rgba(255, 255, 255, 0.2);
  }

  .close:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
  }

  /* 움직임을 줄이는 설정에서는 차례로 나타나는 지연도 없앤다. */
  @media (prefers-reduced-motion: reduce) {
    .outline,
    .leader,
    .dot,
    .label.placed,
    .panel.placed {
      animation-delay: 0s;
    }
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }

  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
  }

  @keyframes label-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
</style>
