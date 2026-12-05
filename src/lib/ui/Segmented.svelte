<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";

  import { SlidingIndicator } from "../motion/slidingIndicator";

  interface Option {
    value: T;
    label: string;
    /** 올렸을 때 보이는 설명이다. */
    title?: string;
  }

  let {
    options,
    value,
    label,
    size = "md",
    stretch = false,
    disabled = false,
    onchange,
    content,
  }: {
    options: readonly Option[];
    value: T;
    /** 화면 읽기 프로그램에 읽히는 묶음의 이름이다. */
    label: string;
    size?: "sm" | "md" | "lg";
    /** 묶음이 놓인 자리의 폭을 채운다. 아니면 내용의 폭만큼만 차지한다. */
    stretch?: boolean;
    disabled?: boolean;
    onchange: (value: T) => void;
    /** 칸의 내용을 직접 그린다. 없으면 이름만 쓴다. 아이콘을 함께 놓을 때 쓴다. */
    content?: Snippet<[Option]>;
  } = $props();

  let group: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  /** 마지막으로 표시를 놓은 값이다. 처음 놓을 때는 움직이지 않는다. */
  let placed: T | undefined;

  $effect(() => {
    const created = new SlidingIndicator(group, indicator, "horizontal");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  // 고른 칸이 바뀌면 표시가 그 칸으로 미끄러진다.
  $effect(() => {
    const current = value;
    const changed = placed !== undefined && placed !== current;
    placed = current;
    slider?.place(`[data-value="${current}"]`, changed ? "select" : "instant");
  });
</script>

<!--
  여럿 가운데 하나를 고르는 알약 모양의 묶음이다. 칸의 폭이 모두 같아 고른 칸이 바뀌어도 묶음의 크기와 자리가 그대로다.
  고른 칸의 바탕은 칸마다 켜지 않고 표시 하나가 칸 사이를 미끄러진다.
-->
<div class="segmented" class:stretch data-size={size} role="group" aria-label={label} bind:this={group}>
  <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
  {#each options as option (option.value)}
    <button
      type="button"
      class="segment"
      data-value={option.value}
      aria-pressed={value === option.value}
      title={option.title}
      {disabled}
      onclick={() => {
        if (option.value !== value) onchange(option.value);
      }}
    >
      <span class="content">
        {#if content}{@render content(option)}{:else}{option.label}{/if}
      </span>
    </button>
  {/each}
</div>

<style>
  .segmented {
    position: relative;
    display: inline-grid;
    flex: none;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--pn-accent-soft);
  }

  .segmented.stretch {
    display: grid;
  }

  /* 위치와 폭은 스크립트가 정한다. 높이는 묶음의 안쪽 높이다. */
  .indicator {
    position: absolute;
    top: 3px;
    left: 0;
    height: calc(100% - 6px);
    border-radius: 999px;
    background: var(--pn-accent);
    box-shadow: var(--pn-shadow-sm);
    opacity: 0;
    pointer-events: none;
  }

  .segment {
    position: relative;
    z-index: 1;
    min-width: 44px;
    height: 26px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition:
      color 240ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft);
  }

  [data-size="sm"] .segment {
    min-width: 0;
    height: 24px;
    padding: 0 9px;
    font-size: 12px;
  }

  [data-size="lg"] {
    gap: 4px;
    padding: 4px;
  }

  [data-size="lg"] .indicator {
    top: 4px;
    height: calc(100% - 8px);
  }

  [data-size="lg"] .segment {
    height: 36px;
    font-size: 13.5px;
  }

  /* 버튼 전체를 줄이면 누르는 동안 가장자리가 마우스를 벗어난다. 내용만 커지고 줄어든다. */
  .content {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .segment:hover:not(:disabled):not([aria-pressed="true"]) {
    background: var(--pn-app-badge);
    color: var(--pn-text);
  }

  .segment:hover:not(:disabled) .content {
    scale: 1.06;
  }

  .segment:active:not(:disabled) .content {
    scale: 0.93;
  }

  .segment[aria-pressed="true"] {
    color: var(--pn-on-accent);
  }

  .segment:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .segment:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 1px;
  }
</style>
