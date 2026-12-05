<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Repeat from "@lucide/svelte/icons/repeat";

  import type { CalendarItem } from "../ipc/calendar";
  import { springPop } from "../motion/transitions";
  import { itemKey, itemName, timeRange } from "./items";

  let {
    items,
    empty,
    ontoggle,
    onopen,
  }: {
    /** 하루의 항목이다. 보이는 순서대로 받는다. */
    items: CalendarItem[];
    /** 항목이 없을 때 보이는 말이다. */
    empty: string;
    /** 할 일의 완료 여부를 바꾼다. */
    ontoggle: (item: CalendarItem) => void;
    /** 항목을 눌러 연다. */
    onopen: (item: CalendarItem) => void;
  } = $props();

  function toggle(item: CalendarItem, button: HTMLElement): void {
    if (item.done === false) springPop(button.querySelector(".box"), 0.5);
    ontoggle(item);
  }
</script>

<!-- 시안의 목록이다. 할 일은 네모 칸, 일정은 색 동그라미로 시작한다. 끝낸 할 일은 줄 전체에 옅은 바탕을 깐다. -->
<div class="list">
  {#each items as item (itemKey(item))}
    {@const name = itemName(item)}
    {@const time = item.kind === "event" ? timeRange(item) : null}
    <div class="entry" class:done={item.done === true}>
      {#if item.kind === "task" && item.done !== null}
        <button
          type="button"
          class="check"
          role="checkbox"
          aria-checked={item.done}
          aria-label={`${name} 완료`}
          onclick={(event) => toggle(item, event.currentTarget)}
        >
          <span class="box">
            {#if item.done}<Check size={12} strokeWidth={3.5} />{/if}
          </span>
        </button>
      {:else}
        <span class="marker"><span class="dot" data-note-color={item.color}></span></span>
      {/if}
      <button type="button" class="entry-main" title={time ? `${name} · ${time}` : name} onclick={() => onopen(item)}>
        <span class="entry-title">{name}</span>
        {#if time || item.repeats}
          <span class="entry-meta">
            {#if item.repeats}<Repeat size={12} aria-label="반복" />{/if}
            {#if time}<span>{time}</span>{/if}
          </span>
        {/if}
      </button>
    </div>
  {:else}
    <p class="empty">{empty}</p>
  {/each}
</div>

<style>
  .list {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    overflow-y: auto;
    container-type: inline-size;
  }

  .empty {
    margin: 0;
    padding: 8px 10px;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  /* 줄의 높이는 늘 같다. 끝내거나 올려도 바탕만 바뀐다. */
  .entry {
    display: flex;
    flex: none;
    align-items: center;
    min-height: 36px;
    border-radius: 10px;
    transition: background-color 180ms var(--pn-ease-soft);
  }

  .entry:hover {
    background: var(--pn-hover);
  }

  .entry.done {
    background: var(--pn-accent-soft);
  }

  .check,
  .marker {
    display: grid;
    flex: none;
    place-items: center;
    width: 38px;
    height: 36px;
  }

  .check {
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    cursor: pointer;
  }

  .box {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 18px;
    height: 18px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 5px;
    background: var(--pn-surface);
    color: var(--pn-on-accent);
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .check:hover .box {
    border-color: var(--pn-accent);
    scale: 1.1;
  }

  .check:active .box {
    scale: 0.9;
  }

  .check[aria-checked="true"] .box {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  /* 일정의 색 동그라미다. 네모 칸과 같은 크기로 놓아 글자가 한 줄로 맞는다. */
  .dot {
    box-sizing: border-box;
    width: 18px;
    height: 18px;
    border: 1px solid var(--note-line, var(--pn-accent-line));
    border-radius: 999px;
    background: var(--note-dot, var(--pn-accent-soft));
  }

  .entry-main {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 36px;
    padding: 0 10px 0 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .entry-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color 200ms var(--pn-ease-soft);
  }

  .entry.done .entry-title {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  .entry-meta {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  /* 좁은 목록에서는 제목이 먼저다. 시간은 줄이고 반복 표시만 남긴다. 시간은 올렸을 때의 설명에 있다. */
  @container (max-width: 260px) {
    .entry-meta span {
      display: none;
    }
  }
</style>
