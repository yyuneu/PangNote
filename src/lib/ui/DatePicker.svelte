<script lang="ts">
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { onMount, tick } from "svelte";

  import type { DateString } from "../editor/dday";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import {
    addDays,
    compareYearMonth,
    isWithinRange,
    monthGrid,
    monthLabel,
    shiftMonths,
    startOfWeek,
    yearMonthOf,
    weekdayOrder,
    WEEKDAY_LABELS,
    type WeekStart,
    type YearMonth,
  } from "./calendar";

  let {
    value,
    today,
    weekStart = 0,
    onpick,
    onclear,
    oncancel,
  }: {
    /** 지금 정해진 마감일이다. 없으면 null이다. */
    value: DateString | null;
    today: DateString;
    /** 주가 시작하는 요일이다. 캘린더는 월요일부터 놓는다. */
    weekStart?: WeekStart;
    onpick: (date: DateString) => void;
    /** 정해진 날짜를 지운다. 없으면 삭제 버튼을 보이지 않는다. */
    onclear?: () => void;
    oncancel: () => void;
  } = $props();

  // 처음 보여 줄 날짜만 props에서 가져온다. 이후에는 달력 안에서 옮긴다.
  // svelte-ignore state_referenced_locally
  const initial = value ?? today;
  let focused = $state<DateString>(initial);
  let view = $state<YearMonth>(yearMonthOf(initial));
  /** 달이 바뀐 방향이다. 새 달의 날짜가 그쪽에서 밀려 들어온다. */
  let direction = 0;

  let grid: HTMLElement;
  const days = $derived(monthGrid(view, weekStart));

  /** 키보드로 다른 달의 날짜로 옮기면 그 달을 보여 준다. */
  async function moveFocus(next: DateString): Promise<void> {
    if (!isWithinRange(next)) return;
    focused = next;
    const target = yearMonthOf(next);
    const change = compareYearMonth(target, view);
    if (change !== 0) showMonth(target, Math.sign(change));
    await tick();
    grid.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus();
  }

  function showMonth(target: YearMonth, from: number): void {
    direction = from;
    view = target;
    slide();
  }

  function changeMonth(step: number): void {
    const next = shiftMonths(focused, step);
    if (!isWithinRange(next)) return;
    focused = next;
    showMonth(yearMonthOf(next), step);
  }

  /** 새 달의 날짜가 바뀐 방향에서 밀려 들어온다. 높이는 늘 같으므로 아래가 흔들리지 않는다. */
  function slide(): void {
    if (prefersReducedMotion() || typeof grid?.animate !== "function") return;
    grid.animate(
      [
        { opacity: 0, transform: `translateX(${direction * 14}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }

  function onGridKeydown(event: KeyboardEvent): void {
    const moves: Record<string, () => DateString> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => startOfWeek(focused, weekStart),
      End: () => addDays(startOfWeek(focused, weekStart), 6),
      PageUp: () => shiftMonths(focused, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(focused, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      void moveFocus(move());
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    }
  }

  onMount(() => {
    // 열리면 바로 키보드로 고를 수 있도록 정해진 날짜(없으면 오늘)에 포커스를 둔다.
    grid.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  });
</script>

<!-- 키보드 조작은 달력 안의 날짜 버튼이 받는다. 여기서는 Esc만 처리한다. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="picker" onkeydown={onKeydown}>
  <header>
    <span class="month" aria-live="polite">{monthLabel(view)}</span>
    <div class="nav">
      <button type="button" class="pn-icon-button small" aria-label="이전 달" onclick={() => changeMonth(-1)}>
        <ChevronLeft size={17} />
      </button>
      <button type="button" class="pn-icon-button small" aria-label="다음 달" onclick={() => changeMonth(1)}>
        <ChevronRight size={17} />
      </button>
    </div>
  </header>

  <div class="weekdays" aria-hidden="true">
    {#each weekdayOrder(weekStart) as weekday (weekday)}
      <span class:sun={weekday === 0} class:sat={weekday === 6}>{WEEKDAY_LABELS[weekday]}</span>
    {/each}
  </div>

  <!-- 날짜 버튼의 묶음이다. 방향키로 날짜를 옮기기 위해 키 입력을 받는다. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="grid" role="group" aria-label={monthLabel(view)} bind:this={grid} onkeydown={onGridKeydown}>
    {#each days as cell (cell.date)}
      <button
        type="button"
        class="day"
        class:outside={!cell.inMonth}
        class:sun={cell.weekday === 0}
        class:sat={cell.weekday === 6}
        class:today={cell.date === today}
        data-date={cell.date}
        aria-pressed={cell.date === value}
        aria-current={cell.date === today ? "date" : undefined}
        aria-label={`${cell.date}${cell.date === today ? " 오늘" : ""}`}
        tabindex={cell.date === focused ? 0 : -1}
        onfocus={() => (focused = cell.date)}
        onclick={() => onpick(cell.date)}
      >
        <span class="num">{cell.day}</span>
      </button>
    {/each}
  </div>

  <footer>
    <button type="button" class="link" onclick={() => onpick(today)}>오늘</button>
    <div class="actions">
      {#if value !== null && onclear}
        <button type="button" class="link danger" onclick={onclear}>삭제</button>
      {/if}
      <button type="button" class="link" onclick={oncancel}>취소</button>
    </div>
  </footer>
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 2px 2px 4px;
  }

  .month {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .nav {
    display: flex;
    gap: 2px;
  }

  .small {
    width: 28px;
    height: 28px;
  }

  .weekdays,
  .grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(28px, 34px));
    gap: 2px;
  }

  .weekdays span {
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-weight: 600;
    line-height: 24px;
    text-align: center;
  }

  .weekdays .sun,
  .day.sun {
    color: var(--pn-sunday);
  }

  .weekdays .sat,
  .day.sat {
    color: var(--pn-saturday);
  }

  /* 칸의 크기는 고정이다. 고르거나 올려도 주변이 움직이지 않는다. 숫자만 커지고 줄어든다. */
  .day {
    display: grid;
    place-items: center;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .num {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .day:hover .num {
    scale: 1.08;
  }

  .day:active .num {
    scale: 0.88;
  }

  .day:hover {
    background: var(--pn-hover);
  }

  .day.outside {
    color: var(--pn-text-secondary);
    opacity: 0.55;
  }

  .day.today {
    box-shadow: inset 0 0 0 1.5px var(--pn-accent);
    font-weight: 700;
  }

  .day[aria-pressed="true"] {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
    font-weight: 700;
    opacity: 1;
  }

  .day:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 1px;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 2px 0;
    border-top: 1px solid var(--pn-border);
  }

  .actions {
    display: flex;
    gap: 2px;
  }

  .link {
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-accent-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .link:hover {
    background: var(--pn-hover);
  }

  .link.danger {
    color: var(--pn-danger);
  }
</style>
