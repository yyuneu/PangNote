<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Repeat from "@lucide/svelte/icons/repeat";

  import { t } from "../i18n";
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

<!--
  시안의 목록이다. Todo는 네모 칸, 일정은 색 동그라미로 시작한다. 끝낸 Todo는 줄 전체에 옅은 바탕을 깐다.
  줄과 글자의 크기는 놓이는 곳이 `--day-*` 변수로 바꿀 수 있다. 위젯은 더 크게 쓴다.
  창을 끄는 영역 안에 놓여도 스크롤 막대를 끌 수 있도록 끌기에서 제외한다.
-->
<div class="list" data-no-drag>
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
          aria-label={t("{0} 완료", name)}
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
            {#if item.repeats}<Repeat size={12} aria-label={t("반복")} />{/if}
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
    min-height: var(--day-row, 36px);
    border-radius: var(--pn-radius-md);
    transition: background-color 180ms var(--pn-ease-soft);
  }

  .entry:hover {
    background: var(--pn-hover);
  }

  /* 시안의 끝낸 줄은 흰 카드 위에서 겨우 구분되는 정도로 옅다. */
  .entry.done {
    background: color-mix(in srgb, var(--pn-accent-soft) 55%, transparent);
  }

  .check,
  .marker {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--day-lead, 38px);
    height: var(--day-row, 36px);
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
    width: var(--day-box, 18px);
    height: var(--day-box, 18px);
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 6px;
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
    width: var(--day-box, 18px);
    height: var(--day-box, 18px);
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
    min-height: var(--day-row, 36px);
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
    font-size: var(--day-font, 13.5px);
    font-weight: var(--day-weight, 600);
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
