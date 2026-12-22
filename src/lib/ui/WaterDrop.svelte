<script lang="ts" module>
  /** 물방울 안의 단추다. 아이콘이 있으면 아이콘만 보이고 이름은 화면 낭독기가 읽는다. */
  export interface DropAction {
    label: string;
    run: () => void;
    icon?: "trash" | "close";
    danger?: boolean;
    disabled?: boolean;
  }

  /** 물방울로 알리는 내용이다. */
  export interface DropNote {
    /** 같은 내용을 다시 알릴 때 출렁이게 하는 값이다. 값이 같으면 내용만 고치고 움직이지 않는다. */
    id: string | number;
    text: string;
    /** 글자 앞의 아이콘이다. 기본은 체크다. */
    icon?: "check" | "info" | "warn" | "new" | "none";
    actions?: DropAction[];
    /** 보이는 시간이다. 단위는 밀리초다. `null`이면 숨길 때까지 떠 있다. 마우스를 올리거나 포커스가 있는 동안에는 세지 않는다. */
    duration?: number | null;
    /** 시간이 다 되면 부른다. 없으면 스스로 흘러내린다. */
    onexpire?: () => void;
  }
</script>

<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Info from "@lucide/svelte/icons/info";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import X from "@lucide/svelte/icons/x";
  import { onDestroy, tick, untrack } from "svelte";

  import {
    advance,
    createFluid,
    createOutliner,
    DROP_BOTTOM,
    DROP_SIDE,
    DROP_TOP,
    fall,
    outline,
    reshape,
    ripple,
    rise,
    settle,
    spreadOf,
    trace,
    type Fluid,
    type Outliner,
  } from "../motion/fluidDrop";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { onThemeChange } from "../theme/store";
  import { enterDrop, leaveDrop } from "./dropTurn.svelte";

  let {
    place = "inside",
    anchor = null,
    yields = false,
    scale = 1,
    strong = false,
  }: {
    /** `inside`는 가장 가까운 위치 지정 부모의 아래에서, `window`는 창의 아래에서 솟는다. */
    place?: "inside" | "window";
    /** `window`일 때 이 요소의 아래 가운데에서 솟는다. 없으면 창의 가운데다. */
    anchor?: (() => HTMLElement | null) | null;
    /** 다른 물방울에 자리를 내주는 알림인지다. 이 값이 없으면 떠 있는 동안 자리를 쓰고 있다고 표시한다. */
    yields?: boolean;
    /** 물방울의 크기다. 1이 기본이다. 고르고 지우는 단추가 든 물방울처럼 눈에 띄어야 할 때 키운다. */
    scale?: number;
    /** 테두리를 강조색으로 굵게 그리고 그림자를 짙게 한다. */
    strong?: boolean;
  } = $props();

  const turn = Symbol("drop");

  /** 화면에 있는 문구들이다. 바뀌면 앞의 문구는 옅어지며 빠지고 새 문구가 같은 자리에 나타난다. */
  let items = $state<{ key: number; note: DropNote; leaving: boolean }[]>([]);
  let current: DropNote | null = null;
  let itemKey = 0;
  let stack = $state<HTMLElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);
  let falling = $state(false);
  /** 마우스가 올라와 있는지와 포커스가 안에 있는지다. 둘 중 하나라도 있으면 시간을 세지 않는다. */
  let hovered = false;
  let focused = false;
  /** 창 기준으로 놓일 때의 자리다. */
  let frameBox = $state<{ left: number; width: number; bottom: number } | null>(null);

  /** 떠 있는 동안의 물과 그림판이다. `ready`는 한 번 다 솟은 뒤인지다. */
  let water: {
    fluid: Fluid;
    outliner: Outliner;
    pen: CanvasRenderingContext2D;
    width: number;
    room: number;
    /** 그림판 비트맵을 만들 때 쓴 배율이다. 창이 다른 배율의 모니터로 가면 다시 만든다. */
    dpr: number;
    fill: string;
    line: string;
    shade: string;
    ready: boolean;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** 빠지는 문구를 치우는 타이머다. 부품이 사라질 때 함께 멈춘다. */
  const swapTimers = new Set<ReturnType<typeof setTimeout>>();
  let frame = 0;
  let last = 0;
  let towards: 1 | -1 = 1;

  /** 보이는 모양이 같은지다. 단추를 누를 수 있는지는 모양을 바꾸지 않으므로 그 자리에서 고친다. */
  const same = (a: DropNote, b: DropNote): boolean =>
    a.text === b.text &&
    (a.icon ?? "check") === (b.icon ?? "check") &&
    (a.actions ?? []).map((action) => action.label).join() === (b.actions ?? []).map((action) => action.label).join();

  /**
   * 물방울을 띄우거나 떠 있는 물방울의 문구를 바꾼다. 문구가 같고 `id`도 같으면 단추가 부를 일만 바꾸고 움직이지 않는다.
   * 문구가 같고 `id`가 다르면 같은 일을 다시 알린 것이므로 출렁인다. 문구가 다르면 알약이 새 폭으로 늘거나 준다.
   *
   * `$effect` 안에서 불러도 안전하도록 추적을 끊는다. 안 끊으면 여기서 읽는 안의 상태가 부른 쪽 이펙트의
   * 의존성으로 들어가고, 여기서 그 상태를 다시 쓰므로 이펙트가 자기 자신을 끝없이 깨운다.
   */
  export function show(note: DropNote): Promise<void> {
    return untrack(() => reveal(note));
  }

  /** 흘러내리며 사라진다. `show`와 같은 까닭으로 추적을 끊는다. */
  export function hide(): void {
    untrack(sink);
  }

  async function reveal(note: DropNote): Promise<void> {
    if (!yields) enterDrop(turn);
    const before = current;
    current = note;
    if (place === "window") measureFrame();
    if (water && before && !falling) {
      if (same(before, note)) {
        items = items.map((item) => (item.leaving ? item : { ...item, note }));
        // 같은 알림을 다시 고친 것이면 시간을 처음부터 세지 않는다.
        if (before.id === note.id) return;
        restartTimer();
        if (!prefersReducedMotion()) {
          ripple(water.fluid, (towards = towards === 1 ? -1 : 1));
          run();
        }
        return;
      }
      restartTimer();
      swap(note);
      await tick();
      if (current === note && water) fit();
      return;
    }
    restartTimer();
    if (water && falling) {
      // 흘러내리던 물을 다시 솟게 한다. 문구가 바뀌었으면 폭도 맞춘다.
      falling = false;
      swap(note);
      await tick();
      if (current !== note || !water) return;
      fit();
      rise(water.fluid);
      run();
      return;
    }
    stop();
    falling = false;
    itemKey += 1;
    items = [{ key: itemKey, note, leaving: false }];
    await tick();
    if (current === note && !water) start();
  }

  function sink(): void {
    clearTimeout(timer);
    current = null;
    hovered = false;
    focused = false;
    if (!water || prefersReducedMotion()) {
      stop();
      items = [];
      return;
    }
    falling = true;
    fall(water.fluid);
    run();
  }

  function swap(note: DropNote): void {
    itemKey += 1;
    items = [...items.filter((item) => !item.leaving).map((item) => ({ ...item, leaving: true })), { key: itemKey, note, leaving: false }];
    const leaving = itemKey;
    // 빠지는 문구는 옅어진 뒤에 치운다. 시간은 CSS의 전환 시간과 같다.
    const cleaner = setTimeout(() => {
      swapTimers.delete(cleaner);
      items = items.filter((item) => !item.leaving || item.key > leaving);
      // 포커스가 있던 단추가 문구와 함께 없어지면 focusout이 오지 않는다. 시간이 멈춘 채 남지 않게 직접 푼다.
      void tick().then(() => {
        if (focused && !stack?.contains(document.activeElement)) hold("focus", false);
      });
    }, 180);
    swapTimers.add(cleaner);
  }

  function restartTimer(): void {
    clearTimeout(timer);
    const note = current;
    if (!note || note.duration === null || hovered || focused) return;
    timer = setTimeout(() => {
      // 같은 알림이 단추 상태만 바뀌어 다시 들어와도 시간은 이어지므로, 객체가 아니라 id로 비교한다.
      const now = current;
      if (!now || now.id !== note.id) return;
      if (now.onexpire) now.onexpire();
      else hide();
    }, note.duration ?? 1500);
  }

  /** 마우스나 포커스가 안에 있는 동안에는 시간을 멈춘다. 읽거나 누르려는 동안 사라지지 않게 한다. */
  function hold(by: "pointer" | "focus", next: boolean): void {
    const before = hovered || focused;
    if (by === "pointer") hovered = next;
    else focused = next;
    const now = hovered || focused;
    if (now === before) return;
    if (now) clearTimeout(timer);
    else restartTimer();
  }

  /** 지금 문구의 폭이다. */
  function labelWidth(): number {
    const label = stack?.querySelector<HTMLElement>(`[data-drop-key="${itemKey}"]`);
    return label?.offsetWidth ?? 0;
  }

  /** 그림판의 색은 토큰으로 정한 글자색, 테두리색, 바깥선의 색에서 읽는다. */
  function colorsOf(node: HTMLCanvasElement): { fill: string; line: string; shade: string } {
    const { color, borderTopColor, outlineColor } = getComputedStyle(node);
    return { fill: color, line: borderTopColor, shade: outlineColor };
  }

  // 떠 있는 동안 테마가 바뀌면 물의 색도 바꾼다. 멈춘 물은 다시 그리지 않으므로 직접 그린다.
  const stopTheme = onThemeChange(() => {
    if (!water || !canvas) return;
    Object.assign(water, colorsOf(canvas));
    draw();
  });

  function start(): void {
    const pen = canvas?.getContext("2d");
    const width = labelWidth();
    if (!canvas || !pen || width === 0) return;
    water = {
      fluid: createFluid(width),
      outliner: createOutliner(width),
      pen,
      width,
      room: 0,
      dpr: 0,
      ...colorsOf(canvas),
      ready: false,
    };
    size(width);
    if (prefersReducedMotion()) {
      settle(water.fluid);
      water.ready = true;
      draw();
    } else run();
  }

  /** 그림판을 `width`의 알약을 담을 만큼 넓힌다. 줄일 때는 그대로 둔다. 넓혔다 줄였다 하며 다시 만들지 않는다. */
  function size(width: number): void {
    if (!water || !canvas || (width <= water.room && (window.devicePixelRatio || 1) === water.dpr)) return;
    water.room = Math.max(width, water.room);
    water.outliner = createOutliner(water.room);
    water.dpr = window.devicePixelRatio || 1;
    // 키운 물방울은 그만큼 촘촘하게 그려야 흐릿하지 않다.
    const pixels = water.dpr * scale;
    const wide = water.room + DROP_SIDE * 2;
    canvas.width = Math.round(wide * pixels);
    canvas.height = Math.round((DROP_BOTTOM - DROP_TOP) * pixels);
    canvas.style.width = `${wide}px`;
  }

  /** 문구가 바뀐 뒤 알약을 새 폭에 맞춘다. */
  function fit(): void {
    const width = labelWidth();
    if (!water || width === 0 || Math.abs(width - water.width) < 0.5) return;
    water.width = width;
    size(width);
    if (prefersReducedMotion()) {
      reshape(water.fluid, width);
      settle(water.fluid);
      draw();
      return;
    }
    reshape(water.fluid, width);
    run();
  }

  function run(): void {
    if (frame !== 0) return;
    last = performance.now();
    frame = requestAnimationFrame(move);
  }

  /** 움직이는 동안에만 화면마다 부른다. 멈추면 마지막 그림을 두고 더 계산하지 않는다. */
  function move(now: number): void {
    frame = 0;
    if (!water) return;
    advance(water.fluid, Math.max(0, now - last) / 1000);
    last = now;
    if (water.fluid.phase === "gone") {
      stop();
      items = [];
      falling = false;
      return;
    }
    if (water.fluid.phase === "resting") water.ready = true;
    draw();
    if (water.fluid.phase !== "resting") frame = requestAnimationFrame(move);
  }

  function draw(): void {
    if (!water || !canvas || !stack) return;
    // 다른 배율의 모니터로 옮겨 갔으면 그림판을 그 배율로 다시 만든다. 안 그러면 물이 흐릿하게 그려진다.
    if ((window.devicePixelRatio || 1) !== water.dpr) size(water.width);
    const { fluid, outliner, pen, room, fill, line, shade } = water;
    const ratio = canvas.height / (DROP_BOTTOM - DROP_TOP);
    const path = new Path2D();
    trace(path, outline(fluid, outliner));
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(ratio, 0, 0, ratio, (room / 2 + DROP_SIDE) * ratio, -DROP_TOP * ratio);
    pen.shadowColor = shade;
    pen.shadowBlur = (strong ? 22 : 16) * ratio;
    pen.shadowOffsetY = (strong ? 7 : 5) * ratio;
    pen.fillStyle = fill;
    pen.fill(path);
    pen.shadowColor = "transparent";
    pen.strokeStyle = line;
    pen.lineWidth = strong ? 1.5 : 1;
    pen.stroke(path);

    // 글자는 물이 글자를 담을 만큼 퍼졌을 때만 보이고 물을 따라 오르내린다. 한 번 다 솟은 뒤에 폭이 바뀔 때는 그대로 보인다.
    const shown =
      fluid.phase === "falling"
        ? Math.max(0, 1 - fluid.time / 0.12)
        : water.ready
          ? 1
          : Math.min(1, Math.max(0, (spreadOf(fluid) - 0.7) / 0.22));
    const middle = fluid.nodes[(fluid.nodes.length - 1) / 2];
    stack.style.opacity = shown.toFixed(3);
    stack.style.transform = `translateY(${middle.y.toFixed(2)}px) scale(${(0.84 + 0.16 * shown).toFixed(4)})`;
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    water = null;
    // 다 흘러내렸다. 새 알림을 띄우기 직전에 부른 것이면 자리를 그대로 둔다.
    if (current === null) leaveDrop(turn);
  }

  /** 창 기준으로 놓일 자리를 잰다. 기준 요소가 있으면 그 아래 가운데다. */
  function measureFrame(): void {
    const target = anchor?.() ?? null;
    if (!target) {
      frameBox = null;
      return;
    }
    const rect = target.getBoundingClientRect();
    const next = { left: rect.left, width: rect.width, bottom: Math.max(0, window.innerHeight - rect.bottom) };
    // 자리가 그대로면 바꾸지 않는다. 바꿀 때마다 새 객체가 되어 화면이 쓸데없이 다시 그려진다.
    if (frameBox && frameBox.left === next.left && frameBox.width === next.width && frameBox.bottom === next.bottom) return;
    frameBox = next;
  }

  function onResize(): void {
    if (place === "window" && items.length > 0) measureFrame();
    // 문구의 폭은 창의 폭에 맞춰 줄고 는다. 알약도 함께 맞춘다.
    if (!falling) fit();
  }

  onDestroy(() => {
    stopTheme();
    clearTimeout(timer);
    for (const cleaner of swapTimers) clearTimeout(cleaner);
    swapTimers.clear();
    current = null;
    stop();
  });
</script>

<svelte:window onresize={onResize} />

<!-- 앞에 있는 것보다 뒤에 놓여, 물이 그 뒤에서 솟아 그 뒤로 흘러내린다. -->
<div
  class="slot"
  class:window={place === "window"}
  class:strong
  class:yields
  style:scale={scale === 1 ? null : scale}
  style:left={frameBox ? `${frameBox.left}px` : null}
  style:width={frameBox ? `${frameBox.width}px` : null}
  style:--frame-bottom={frameBox ? `${frameBox.bottom}px` : null}
  role="status"
  aria-live="polite"
>
  {#if items.length > 0}
    <div class="drop">
      <canvas aria-hidden="true" bind:this={canvas} style:top="{DROP_TOP + 15}px" style:height="{DROP_BOTTOM - DROP_TOP}px"></canvas>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="stack"
        class:falling
        bind:this={stack}
        onpointerenter={() => hold("pointer", true)}
        onpointerleave={() => hold("pointer", false)}
        onfocusin={() => hold("focus", true)}
        onfocusout={() => hold("focus", false)}
      >
        {#each items as item (item.key)}
          {@const note = item.note}
          {@const icon = note.icon ?? "check"}
          <div
            class="label"
            class:interactive={(note.actions ?? []).length > 0}
            class:leaving={item.leaving} class:entering={items.length > 1 && !item.leaving} data-drop-key={item.key} aria-hidden={item.leaving}>
            {#if icon === "check"}
              <span class="icon"><Check size={14} strokeWidth={3} /></span>
            {:else if icon === "info"}
              <span class="icon"><Info size={14} strokeWidth={2.4} /></span>
            {:else if icon === "new"}
              <span class="icon new"><Sparkles size={14} strokeWidth={2.4} /></span>
            {:else if icon === "warn"}
              <span class="icon warn"><TriangleAlert size={14} strokeWidth={2.4} /></span>
            {/if}
            <span class="text">{note.text}</span>
            {#each note.actions ?? [] as action (action.label)}
              {#if action.icon}
                <button
                  type="button"
                  class="icon-button"
                  class:danger={action.danger}
                  aria-label={action.label}
                  title={action.label}
                  disabled={action.disabled || item.leaving}
                  onclick={action.run}
                >
                  {#if action.icon === "trash"}<Trash2 size={15} />{:else}<X size={15} />{/if}
                </button>
              {:else}
                <button type="button" class="action" class:danger={action.danger} disabled={action.disabled || item.leaving} onclick={action.run}>
                  {action.label}
                </button>
              {/if}
            {/each}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .slot {
    position: absolute;
    right: 0;
    bottom: var(--drop-bottom, 84px);
    left: 0;
    z-index: 0;
    display: flex;
    justify-content: center;
    height: 30px;
    pointer-events: none;
    /* 물이 솟는 면(도구 모음)이 내려가면 같은 시간과 곡선으로 함께 내려간다. */
    translate: 0 var(--drop-shift, 0px);
    transition: translate 380ms var(--pn-ease-soft);
    /* 키울 때는 솟는 자리(아래 가운데)를 기준으로 커진다. */
    transform-origin: 50% 100%;
  }

  /* 창의 아래에서 솟는다. 물이 창의 아래 가장자리 밖에서 올라온다. */
  .slot.window {
    position: fixed;
    bottom: calc(var(--frame-bottom, 0px) + var(--drop-bottom, 20px));
    z-index: 70;
  }

  /* 닫을 때까지 떠 있는 알림은 메뉴와 날짜 선택기의 단추를 가리지 않게 그 뒤에 둔다. 메모 창의 도구 모음(5)보다 낮아야 한다. */
  .slot.window.yields {
    z-index: 4;
  }

  .drop {
    position: relative;
    height: 30px;
  }

  /* 색은 그림판에 그릴 때 쓴다. 테두리는 그리지 않는다. */
  canvas {
    position: absolute;
    left: 50%;
    border: 0 solid var(--pn-accent-line);
    outline: 0 solid var(--pn-shadow-ink);
    color: var(--pn-surface);
    translate: -50% 0;
  }

  /* 강조한 물방울은 테두리가 강조색이고 그림자가 짙다. 흰 목록 위에서도 가장자리가 보인다. */
  .slot.strong canvas {
    border-color: color-mix(in srgb, var(--pn-accent) 70%, var(--pn-surface));
    outline-color: color-mix(in srgb, var(--pn-accent) 34%, var(--pn-shadow-ink));
  }

  .slot.strong .text {
    font-weight: 700;
  }

  /* 문구는 같은 자리에 겹쳐 놓여, 바뀔 때 앞의 문구가 빠지고 새 문구가 나타난다. 가운데가 맞는다. */
  .stack {
    position: relative;
    display: grid;
    justify-items: center;
    height: 100%;
    opacity: 0;
  }

  .label {
    display: flex;
    grid-area: 1 / 1;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    max-width: calc(100vw - 40px);
    height: 30px;
    padding: 0 15px 0 12px;
    color: var(--pn-text);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      opacity 160ms var(--pn-ease-soft),
      translate 220ms var(--pn-ease-soft);
  }

  /* 단추가 있으면 오른쪽 끝을 단추의 둥근 끝에 맞춘다. */
  /* 단추가 있을 때만 누름을 받는다. 알리기만 하는 물방울은 아래의 글을 가리지 않는다. */
  .label.interactive {
    pointer-events: auto;
  }

  .label:has(button:last-child) {
    padding-right: 4px;
  }

  .label.leaving {
    opacity: 0;
    translate: 0 -4px;
    pointer-events: none;
  }

  .label.entering {
    animation: drop-label-in 260ms var(--pn-ease-soft) 60ms backwards;
  }

  @keyframes drop-label-in {
    from {
      opacity: 0;
      translate: 0 5px;
    }
  }

  .stack.falling .label {
    pointer-events: none;
  }

  .icon {
    display: inline-flex;
    flex: none;
    color: var(--pn-accent);
  }

  /* 물이 다 퍼질 즈음 한 번 반짝인다. 계속 움직이지 않는다. */
  .icon.new {
    animation: drop-sparkle 900ms var(--pn-ease-spring) 620ms backwards;
  }

  @keyframes drop-sparkle {
    from {
      opacity: 0;
      scale: 0.3;
      rotate: -50deg;
    }
  }

  :global([data-motion="reduced"]) .icon.new {
    animation: none;
  }

  .icon.warn {
    color: var(--pn-danger);
  }

  /* 아주 좁은 창에서는 문구의 끝을 줄인다. 전체 문구는 화면 낭독기가 읽는다. */
  .text {
    min-width: 0;
    padding-right: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* 물방울 안의 단추다. 알약의 둥근 끝과 같은 둥글기다. */
  .action,
  .icon-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    height: 22px;
    border: 0;
    border-radius: 999px;
    font: inherit;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .action {
    padding: 0 10px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-size: 12px;
    font-weight: 700;
  }

  .action:hover:not(:disabled) {
    background: var(--pn-app-selected);
  }

  .icon-button {
    width: 22px;
    padding: 0;
    background: transparent;
    color: var(--pn-text-subtle);
  }

  .icon-button:hover:not(:disabled) {
    background: var(--pn-hover);
    color: var(--pn-text);
  }

  .icon-button.danger:not(:disabled) {
    color: var(--pn-danger);
  }

  .icon-button.danger:hover:not(:disabled) {
    background: var(--pn-danger-soft);
  }

  .action:hover:not(:disabled),
  .icon-button:hover:not(:disabled) {
    scale: 1.06;
  }

  .action:active:not(:disabled),
  .icon-button:active:not(:disabled) {
    scale: 0.92;
  }

  .action:disabled,
  .icon-button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
