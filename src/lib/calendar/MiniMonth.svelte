<script lang="ts">
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { tick } from "svelte";

  import { t } from "../i18n";
  import type { DateString } from "../editor/dday";
  import type { CalendarItem } from "../ipc/calendar";
  import { slideFrom } from "../motion/transitions";
  import {
    dateAfterKey,
    DayClicks,
    DAY_MARK_LIMIT,
    isWithinRange,
    monthGrid,
    monthLabel,
    shiftMonths,
    shortMonthLabel,
    weekdayOrder,
    WEEKDAY_LABELS,
    yearMonthOf,
    type WeekStart,
  } from "../ui/calendar";
  import { dayAriaLabel, dayItemsOf, itemKey } from "./items";

  let {
    selected,
    today,
    byDate,
    weekStart = 1,
    heading = "full",
    onselect,
    onopen,
  }: {
    /** 고른 날짜다. 보이는 달도 이 날짜가 정한다. */
    selected: DateString;
    today: DateString;
    byDate: Map<DateString, CalendarItem[]>;
    weekStart?: WeekStart;
    /**
     * 머리글의 모양이다. `tab`은 연도까지 쓰고 카드 위로 솟은 탭에 놓는다. 기본형이 쓴다.
     * `month`는 달만 쓰고 화살표를 양 끝에 둔다. 미니형이 쓴다.
     */
    heading?: "full" | "tab" | "month";
    onselect: (date: DateString) => void;
    /** 날짜를 두 번 누르거나 Enter를 눌렀을 때다. 그 날에 일정을 더한다. */
    onopen: (date: DateString) => void;
  } = $props();


  let grid: HTMLElement;
  const clicks = new DayClicks();

  // 같은 달 안에서 날짜를 옮기면 칸을 다시 만들지 않는다.
  const monthKey = $derived(selected.slice(0, 7));
  const days = $derived(monthGrid(yearMonthOf(`${monthKey}-01`), weekStart));
  /**
   * 사용법 안내가 가리킬 날짜다. 보통은 고른 날짜다. 안내가 열리면 달력의 아래 끝이 가려지므로
   * 고른 날짜가 다섯째 줄부터면 같은 요일의 넷째 줄 날짜를 가리킨다.
   */
  const helpDate = $derived.by(() => {
    const index = days.findIndex((cell) => cell.date === selected);
    return index < 28 ? selected : days[21 + (index % 7)].date;
  });
  const title = $derived(heading === "month" ? shortMonthLabel(selected) : monthLabel(yearMonthOf(selected)));

  function select(date: DateString): void {
    if (!isWithinRange(date) || date === selected) return;
    const before = monthKey;
    onselect(date);
    const after = date.slice(0, 7);
    // 새 달은 넘어온 방향에서 밀려 들어온다. 크기는 그대로다.
    if (before !== after) slideFrom(grid, after > before ? 14 : -14, 0, 240);
  }

  function onDayClick(event: MouseEvent, date: DateString): void {
    if (clicks.accept(event.detail, date, date.slice(0, 7) !== monthKey)) select(date);
  }

  async function onKeydown(event: KeyboardEvent): Promise<void> {
    if (event.key === "Enter") {
      event.preventDefault();
      onopen(selected);
      return;
    }
    const next = dateAfterKey(event.key, event.shiftKey, selected, weekStart);
    if (next === null) return;
    event.preventDefault();
    select(next);
    await tick();
    grid.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus();
  }

</script>

<div class="mini" class:spread={heading === "month"} class:tabbed={heading === "tab"}>
  <header class="head" data-help="cal-nav">
    <button type="button" class="step" aria-label={t("이전 달")} onclick={() => select(shiftMonths(selected, -1))}>
      <ChevronLeft size={16} />
    </button>
    <span class="title" aria-live="polite">{title}</span>
    <button type="button" class="step" aria-label={t("다음 달")} onclick={() => select(shiftMonths(selected, 1))}>
      <ChevronRight size={16} />
    </button>
  </header>

  <div class="weekdays" aria-hidden="true">
    {#each weekdayOrder(weekStart) as weekday (weekday)}
      <span class:sun={weekday === 0}>{WEEKDAY_LABELS[weekday]}</span>
    {/each}
  </div>

  <!-- 날짜 버튼의 묶음이다. 방향키로 날짜를 옮기기 위해 키 입력을 받는다. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="grid" role="group" aria-label={monthLabel(yearMonthOf(selected))} bind:this={grid} onkeydown={onKeydown}>
    {#each days as cell (cell.date)}
      {@const list = dayItemsOf(byDate, cell.date)}
      <button
        type="button"
        class="day"
        class:outside={!cell.inMonth}
        class:sun={cell.weekday === 0}
        class:today={cell.date === today}
        data-date={cell.date}
        aria-pressed={cell.date === selected}
        aria-current={cell.date === today ? "date" : undefined}
        aria-label={dayAriaLabel(cell.date, today, list)}
        tabindex={cell.date === selected ? 0 : -1}
        onclick={(event) => onDayClick(event, cell.date)}
        ondblclick={() => onopen(clicks.date ?? cell.date)}
      >
        <span class="num" data-help={cell.date === helpDate ? "cal-day" : undefined}><span class="pn-digits">{cell.day}</span></span>
        <span class="dots">
          {#each list.slice(0, DAY_MARK_LIMIT) as item (itemKey(item))}
            <span class="dot" class:done={item.done === true} data-note-color={item.color}></span>
          {/each}
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  .mini {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  /* 기본형은 화살표를 달 이름 곁에 모으고, 미니형은 양 끝에 둔다. */
  .head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 30px;
  }

  .spread .head {
    justify-content: space-between;
    height: 34px;
  }

  /*
   * 시안의 기본형이다. 달 이름이 카드 위로 솟은 탭에 놓인다. 탭은 카드와 같은 색이고 위쪽 모서리만 둥글다.
   * 탭이 솟는 높이(28px)는 카드가 위에 둔 여백과 같다. 카드의 안쪽 여백은 위가 0이어야 한다.
   */
  .tabbed .head {
    position: relative;
    align-self: center;
    gap: 2px;
    height: 46px;
    margin-top: -28px;
    padding: 0 12px;
    border-radius: 18px 18px 0 0;
    background: var(--pn-surface);
  }

  /* 탭과 카드가 만나는 안쪽 모서리를 둥글게 메운다. 솟은 높이에서 반지름(12px)을 뺀 자리에 놓인다. */
  .tabbed .head::before,
  .tabbed .head::after {
    position: absolute;
    top: 16px;
    width: 12px;
    height: 12px;
    content: "";
  }

  .tabbed .head::before {
    right: 100%;
    background: radial-gradient(circle at 0 0, transparent 11.5px, var(--pn-surface) 12px);
  }

  .tabbed .head::after {
    left: 100%;
    background: radial-gradient(circle at 100% 0, transparent 11.5px, var(--pn-surface) 12px);
  }

  /* 달이 바뀌어도 화살표가 움직이지 않도록 폭을 정해 둔다. */
  .title {
    min-width: 96px;
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    text-align: center;
  }

  .spread .title {
    min-width: 0;
    font-size: 17px;
    font-weight: 800;
  }

  .tabbed .title {
    min-width: 104px;
    font-size: 15.5px;
    font-weight: 800;
  }

  /* 영어의 가장 긴 제목(September 2026)이 들어가는 폭이다. */
  :global(html:lang(en)) .tabbed .title {
    min-width: 128px;
  }

  .step {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-text-subtle);
    cursor: pointer;
    transition:
      background-color 180ms var(--pn-ease-soft),
      color 180ms var(--pn-ease-soft);
  }

  .step > :global(svg) {
    transition: translate 260ms var(--pn-ease-spring);
  }

  .step:hover {
    background: var(--pn-hover);
    color: var(--pn-text);
  }

  /* 올리면 화살표가 가리키는 쪽으로 조금 움직인다. 버튼의 자리는 그대로다. */
  .step:first-child:hover > :global(svg) {
    translate: -1.5px 0;
  }

  .step:last-child:hover > :global(svg) {
    translate: 1.5px 0;
  }

  .weekdays {
    display: grid;
    flex: none;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    padding: 4px 0 2px;
  }

  .weekdays span {
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    font-weight: 600;
    text-align: center;
  }

  .weekdays .sun,
  .day.sun .num {
    color: var(--pn-sunday);
  }

  .grid {
    display: grid;
    flex: 1;
    grid-template-rows: repeat(6, minmax(28px, 1fr));
    grid-template-columns: repeat(7, minmax(0, 1fr));
    min-height: 0;
  }

  /* 칸에는 테두리가 없다. 날짜의 동그라미만 바탕이 바뀌고 크기와 자리는 그대로다. */
  .day {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    cursor: pointer;
  }

  .num {
    /* 고른 날짜의 바탕을 글자 아래에 두기 위해 쌓는 순서를 이 안에서만 따진다. */
    position: relative;
    z-index: 0;
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    transition:
      background-color 180ms var(--pn-ease-soft),
      color 180ms var(--pn-ease-soft);
  }

  /*
   * 고른 날짜의 동그란 바탕이다. 날짜 글자마다 제 안에 있으므로 크기와 자리가 글자의 동그라미와 늘 같다.
   * 고르면 제자리에서 튀어 오르듯 커지고, 다른 날짜를 고르면 그 자리에서 옅어진다. 날짜 사이를 옮겨 다니지 않는다.
   */
  .num::before {
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--pn-accent-soft);
    content: "";
    opacity: 0;
    scale: 0.4;
    /* 옅어진 뒤에 크기를 되돌린다. 사라지는 동안에는 줄어들지 않는다. */
    transition:
      opacity 180ms var(--pn-ease-soft),
      scale 0s 180ms;
  }

  .day[aria-pressed="true"] .num::before {
    opacity: 1;
    scale: 1;
    transition:
      opacity 80ms linear,
      scale 360ms var(--pn-ease-spring);
  }

  /* 오늘은 강조색 동그라미가 이미 있다. 고른 날짜의 바탕을 겹치지 않는다. */
  .day.today .num::before {
    content: none;
  }

  .day:hover .num {
    background: var(--pn-hover);
  }

  .day[aria-pressed="true"] .num {
    background: transparent;
    color: var(--pn-accent-text);
  }

  .day.today .num,
  .day.today:hover .num {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
    font-weight: 700;
  }

  .day.outside .num,
  .day.outside .dots {
    opacity: 0.4;
  }

  .day:focus-visible {
    outline: 0;
  }

  .day:focus-visible .num {
    outline: 2px solid var(--pn-accent);
    outline-offset: 1px;
  }

  /* 항목이 없어도 자리를 남겨 날짜의 높이가 칸마다 같다. */
  .dots {
    display: flex;
    flex: none;
    gap: 2px;
    height: 4px;
  }

  .dot {
    flex: none;
    width: 4px;
    height: 4px;
    border-radius: 999px;
    background: var(--note-line, var(--pn-accent));
  }

  .dot.done {
    opacity: 0.4;
  }
</style>
