<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import { onDestroy, tick } from "svelte";

  import { COPIED_MILLISECONDS } from "../editor/copyChip";
  import {
    advance,
    createFluid,
    createOutliner,
    DROP_BOTTOM,
    DROP_SIDE,
    DROP_TOP,
    fall,
    outline,
    ripple,
    rise,
    settle,
    spreadOf,
    trace,
    type Fluid,
    type Outliner,
  } from "../motion/fluidDrop";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";

  /** 지금 알리는 문구다. 화면에 없을 때는 `null`이며 그림판도 남기지 않는다. */
  let text = $state<string | null>(null);
  let label = $state<HTMLElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);

  /** 떠 있는 동안의 물과 그림판이다. */
  let water: { fluid: Fluid; outliner: Outliner; pen: CanvasRenderingContext2D; width: number; fill: string; line: string; shade: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let last = 0;
  let towards: 1 | -1 = 1;

  /** 메모 아래 가운데에 물방울을 띄운다. 이미 떠 있으면 새로 만들지 않고 출렁이게 하고, 흘러내리던 중이면 다시 솟는다. */
  export async function show(next = "복사됨"): Promise<void> {
    clearTimeout(timer);
    timer = setTimeout(hide, COPIED_MILLISECONDS);
    if (water && text === next) {
      if (prefersReducedMotion()) return;
      if (water.fluid.phase === "falling") rise(water.fluid);
      else ripple(water.fluid, (towards = towards === 1 ? -1 : 1));
      run();
      return;
    }
    stop();
    text = next;
    await tick();
    if (text === next && !water) start();
  }

  export function hide(): void {
    clearTimeout(timer);
    if (!water || prefersReducedMotion()) {
      stop();
      text = null;
      return;
    }
    fall(water.fluid);
    run();
  }

  function start(): void {
    const pen = canvas?.getContext("2d");
    if (!canvas || !label || !pen) return;
    const width = label.offsetWidth;
    const scale = window.devicePixelRatio || 1;
    const wide = width + DROP_SIDE * 2;
    canvas.width = Math.round(wide * scale);
    canvas.height = Math.round((DROP_BOTTOM - DROP_TOP) * scale);
    canvas.style.width = `${wide}px`;
    // 그림판의 색은 토큰으로 정한 글자색, 테두리색, 바깥선의 색에서 읽는다.
    const { color, borderTopColor, outlineColor } = getComputedStyle(canvas);
    water = { fluid: createFluid(width), outliner: createOutliner(width), pen, width, fill: color, line: borderTopColor, shade: outlineColor };
    if (prefersReducedMotion()) {
      settle(water.fluid);
      draw();
    } else run();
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
      text = null;
      return;
    }
    draw();
    if (water.fluid.phase !== "resting") frame = requestAnimationFrame(move);
  }

  function draw(): void {
    if (!water || !canvas || !label) return;
    const { fluid, outliner, pen, width, fill, line, shade } = water;
    const scale = canvas.height / (DROP_BOTTOM - DROP_TOP);
    const path = new Path2D();
    trace(path, outline(fluid, outliner));
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(scale, 0, 0, scale, (width / 2 + DROP_SIDE) * scale, -DROP_TOP * scale);
    pen.shadowColor = shade;
    pen.shadowBlur = 16 * scale;
    pen.shadowOffsetY = 5 * scale;
    pen.fillStyle = fill;
    pen.fill(path);
    pen.shadowColor = "transparent";
    pen.strokeStyle = line;
    pen.lineWidth = 1;
    pen.stroke(path);

    // 글자는 물이 글자를 담을 만큼 퍼졌을 때만 보이고 물을 따라 오르내린다.
    const spread = spreadOf(fluid);
    const shown = fluid.phase === "falling" ? Math.max(0, 1 - fluid.time / 0.12) : Math.min(1, Math.max(0, (spread - 0.7) / 0.22));
    const middle = fluid.nodes[(fluid.nodes.length - 1) / 2];
    label.style.opacity = shown.toFixed(3);
    label.style.transform = `translateY(${middle.y.toFixed(2)}px) scale(${(0.84 + 0.16 * shown).toFixed(4)})`;
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    water = null;
  }

  onDestroy(() => {
    clearTimeout(timer);
    stop();
  });
</script>

<!-- 도구 모음보다 뒤에 있어, 물이 도구 모음 뒤에서 솟아 그 뒤로 흘러내린다. -->
<div class="slot" role="status">
  {#if text !== null}
    {#key text}
      <div class="drop">
        <canvas bind:this={canvas} aria-hidden="true" style:top="{DROP_TOP + 15}px" style:height="{DROP_BOTTOM - DROP_TOP}px"></canvas>
        <span class="label" bind:this={label}>
          <Check size={14} strokeWidth={3} />
          {text}
        </span>
      </div>
    {/key}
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

  .label {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    padding: 0 15px 0 12px;
    color: var(--pn-text);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    opacity: 0;
  }

  .label > :global(svg) {
    color: var(--pn-accent);
  }
</style>
