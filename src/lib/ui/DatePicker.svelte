<script lang="ts">
  import CalendarCheck from "@lucide/svelte/icons/calendar-check";
  import Check from "@lucide/svelte/icons/check";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import CircleDot from "@lucide/svelte/icons/circle-dot";
  import { onMount, tick } from "svelte";

  import { t } from "../i18n";
  import { formatDday, type DateString } from "../editor/dday";
  import type { CalendarItem } from "../ipc/calendar";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { EASE_SOFT } from "../motion/ease";
  import { popIn } from "../motion/transitions";
  import {
    compareYearMonth,
    dateAfterKey,
    DayClicks,
    dayLabel,
    dayMarks,
    fullDayLabel,
    isWithinRange,
    monthGrid,
    monthLabel,
    shiftMonths,
    yearMonthOf,
    weekdayOrder,
    WEEKDAY_LABELS,
    type DayMark,
    type WeekStart,
    type YearMonth,
  } from "./calendar";
  import DatePickerMascot from "./DatePickerMascot.svelte";

  let {
    value,
    today,
    weekStart = 0,
    onpick,
    onclear,
    oncancel,
    listItems,
  }: {
    /** 지금 정해진 날짜다. 없으면 null이다. */
    value: DateString | null;
    today: DateString;
    /** 주가 시작하는 요일이다. 캘린더는 월요일부터 놓는다. */
    weekStart?: WeekStart;
    /** "적용"을 누르면 고른 날짜를 넘긴다. */
    onpick: (date: DateString) => void;
    /** 정해진 날짜를 지운다. 없으면 삭제 버튼을 보이지 않는다. */
    onclear?: () => void;
    oncancel: () => void;
    /** 보이는 기간의 할 일과 일정을 읽는다. 주면 날짜 칸 아래에 점을 찍는다. */
    listItems?: (from: DateString, to: DateString) => Promise<CalendarItem[]>;
  } = $props();

  // 처음 보여 줄 날짜만 props에서 가져온다. 이후에는 달력 안에서 옮긴다.
  // svelte-ignore state_referenced_locally
  const initial = value ?? today;
  /** 고른 날짜다. "적용"을 눌러야 정해진다. */
  // svelte-ignore state_referenced_locally
  let selected = $state<DateString | null>(value);
  /** 키보드 포커스가 있는 날짜다. 방향키는 포커스만 옮기고 Enter로 고른다. */
  let focused = $state<DateString>(initial);
  let view = $state<YearMonth>(yearMonthOf(initial));
  /** 달이 바뀐 방향이다. 새 달의 날짜가 그쪽에서 밀려 들어온다. */
  let direction = 0;
  let marks = $state.raw<Map<DateString, DayMark[]>>(new Map());
  /** 기간을 옮기며 겹친 조회 가운데 마지막 결과만 반영한다. */
  let marksToken = 0;
  /**
   * 달력이 열리는 움직임이 끝나는 시각이다. 그 전에 온 조회 결과는 이때까지 기다렸다가 반영한다.
   * 움직이는 도중에 점을 그려 넣으면 달력 전체를 다시 그리느라 움직임이 끊긴다. 감싸는 쪽의 등장은 340 ms 이하다.
   */
  const settledAt = performance.now() + 360;

  let grid: HTMLElement;
  const clicks = new DayClicks();
  const days = $derived(monthGrid(view, weekStart));
  const viewKey = $derived(view.year * 12 + view.month);

  // 보이는 6주의 할 일과 일정을 읽어 점을 찍는다. 읽지 못하면 점 없이 둔다. 점은 고르는 데 필요하지 않다.
  $effect(() => {
    const load = listItems;
    const from = days[0].date;
    const to = days[days.length - 1].date;
    if (!load) return;
    const token = ++marksToken;
    const show = (next: Map<DateString, DayMark[]>): void => {
      // 점이 없던 달력에 점이 없는 결과가 오면 그대로 둔다. 날짜 칸을 다시 그리지 않는다.
      if (token === marksToken && (next.size > 0 || marks.size > 0)) marks = next;
    };
    const showWhenSettled = (next: Map<DateString, DayMark[]>): void => {
      const wait = settledAt - performance.now();
      if (wait > 0) setTimeout(() => show(next), wait);
      else show(next);
    };
    load(from, to)
      .then((items) => showWhenSettled(dayMarks(items)))
      .catch(() => showWhenSettled(new Map()));
  });

  function showMonth(target: YearMonth, from: number): void {
    if (compareYearMonth(target, view) === 0) return;
    direction = from;
    view = target;
    slide();
  }

  /** 다른 달의 날짜로 옮기면 그 달을 보여 준다. */
  async function moveFocus(next: DateString): Promise<void> {
    if (!isWithinRange(next)) return;
    focused = next;
    showMonth(yearMonthOf(next), Math.sign(compareYearMonth(yearMonthOf(next), view)));
    await tick();
    grid.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus();
  }

  function changeMonth(step: number): void {
    const next = shiftMonths(focused, step);
    if (!isWithinRange(next)) return;
    focused = next;
    showMonth(yearMonthOf(next), step);
  }

  /** 날짜를 고른다. 앞뒤 달의 날짜를 고르면 그 달로 옮긴다. */
  function select(date: DateString): void {
    selected = date;
    focused = date;
    showMonth(yearMonthOf(date), Math.sign(compareYearMonth(yearMonthOf(date), view)));
  }

  function apply(): void {
    if (selected !== null) onpick(selected);
  }

  /**
   * 날짜를 누르면 고르기만 한다. 고른 날짜를 키보드로 한 번 더 누르면(Enter) 바로 적용한다.
   * 키보드로 누른 단추는 클릭 횟수(`detail`)가 0이다.
   */
  function onDayClick(event: MouseEvent, date: DateString): void {
    if (event.detail === 0 && date === selected) {
      apply();
      return;
    }
    const moves = compareYearMonth(yearMonthOf(date), view) !== 0;
    if (clicks.accept(event.detail, date, moves)) select(date);
  }

  /** 새 달의 날짜가 바뀐 방향에서 밀려 들어온다. 높이는 늘 같으므로 아래가 흔들리지 않는다. */
  function slide(): void {
    if (prefersReducedMotion() || typeof grid?.animate !== "function") return;
    grid.animate(
      [
        { opacity: 0, transform: `translateX(${direction * 16}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: 260, easing: EASE_SOFT },
    );
  }

  function onGridKeydown(event: KeyboardEvent): void {
    const next = dateAfterKey(event.key, event.shiftKey, focused, weekStart);
    if (next === null) return;
    event.preventDefault();
    void moveFocus(next);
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
    grid.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus({ preventScroll: true });
  });
</script>

<!-- 키보드 조작은 달력 안의 날짜 버튼이 받는다. 여기서는 Esc만 처리한다.
     빈 곳을 눌러도 포커스가 선택기 밖으로 나가지 않게 포커스를 받을 수 있게 둔다. 그래야 이어서 Esc가 듣는다. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="picker pn-soft" tabindex="-1" onkeydown={onKeydown}>
  <div class="mascot" aria-hidden="true"><DatePickerMascot /></div>

  <!-- 고른 날짜와 오늘부터 남은 날이다. 날짜를 고를 때마다 바뀐다. -->
  <p class="chip" role="status" aria-live="polite">
    <CalendarCheck size={15} strokeWidth={2.2} />
    {#key selected}
      <span class="chip-text" in:popIn={{ y: 0, scale: 0.94, duration: 240 }}>
        {#if selected}
          {fullDayLabel(selected)}<span class="sep" aria-hidden="true">·</span><span class="dday">{formatDday(selected, today)}</span>
        {:else}
          {t("날짜를 골라 주세요")}
        {/if}
      </span>
    {/key}
  </p>

  <header>
    <div class="month-wrap">
      {#key viewKey}
        <h3 class="month" in:popIn={{ y: 0, scale: 0.96, duration: 220 }}>{monthLabel(view)}</h3>
      {/key}
    </div>
    <div class="nav">
      <button type="button" class="nav-button" aria-label={t("이전 달")} onclick={() => changeMonth(-1)}>
        <ChevronLeft size={17} strokeWidth={2.2} />
      </button>
      <button type="button" class="nav-button" aria-label={t("다음 달")} onclick={() => changeMonth(1)}>
        <ChevronRight size={17} strokeWidth={2.2} />
      </button>
    </div>
  </header>

  <div class="panel">
    <div class="weekdays" aria-hidden="true">
      {#each weekdayOrder(weekStart) as weekday (weekday)}
        <span class:sun={weekday === 0} class:sat={weekday === 6}>{WEEKDAY_LABELS[weekday]}</span>
      {/each}
    </div>

    <!-- 날짜 버튼의 묶음이다. 방향키로 날짜를 옮기기 위해 키 입력을 받는다. -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="grid" role="group" aria-label={monthLabel(view)} bind:this={grid} onkeydown={onGridKeydown}>
      {#each days as cell (cell.date)}
        {@const dots = marks.get(cell.date)}
        <button
          type="button"
          class="day"
          class:outside={!cell.inMonth}
          class:sun={cell.weekday === 0}
          class:sat={cell.weekday === 6}
          class:today={cell.date === today}
          class:selected={cell.date === selected}
          data-date={cell.date}
          aria-pressed={cell.date === selected}
          aria-current={cell.date === today ? "date" : undefined}
          aria-label={`${dayLabel(cell.date)}${cell.date === today ? t(" 오늘") : ""}${dots ? t(" 항목 {0}개", dots.length) : ""}`}
          tabindex={cell.date === focused ? 0 : -1}
          onfocus={() => (focused = cell.date)}
          onclick={(event) => onDayClick(event, cell.date)}
          ondblclick={() => {
            select(clicks.date ?? cell.date);
            apply();
          }}
        >
          <span class="num pn-digits">{cell.day}</span>
          {#if dots}
            <span class="dots" aria-hidden="true">
              {#each dots as dot, index (index)}
                <span class="dot" class:done={dot.done} data-note-color={dot.color}></span>
              {/each}
            </span>
          {/if}
          {#if cell.date === selected}
            <!-- 고른 날짜의 오른쪽 위에 반짝임이 난다. -->
            <svg class="spark" viewBox="0 0 16 16" aria-hidden="true" in:popIn={{ y: 0, scale: 0.3, duration: 380, origin: "0% 100%" }}>
              <path d="M3.1 7.5L5.1 1.9 M6.4 9.6L10.6 5.4 M8.5 12.9L14.1 10.9" />
            </svg>
          {/if}
        </button>
      {/each}
    </div>
  </div>

  <footer>
    <button type="button" class="pn-soft-button tint today-button" onclick={() => select(today)}>
      <CircleDot size={16} strokeWidth={2.2} />
      {t("오늘")}
    </button>
    <div class="actions">
      {#if value !== null && onclear}
        <button type="button" class="pn-soft-button danger" onclick={onclear}>{t("지우기|날짜")}</button>
      {/if}
      <button type="button" class="pn-soft-button neutral" onclick={oncancel}>{t("취소")}</button>
      <button type="button" class="pn-soft-button primary" disabled={selected === null} onclick={apply}>
        <Check size={17} strokeWidth={2.6} />
        {t("적용")}
      </button>
    </div>
  </footer>
</div>

<style>
  /* 시안(포근한 파스텔 메모 날짜 선택기)의 배치와 비율이다. 색은 모두 테마의 변수에서 만든다.
     공용 색(--pn-soft-*)은 app.css의 .pn-soft에 있고, 날짜 선택기에만 쓰는 색은 여기에 둔다.
     창이 좁으면 감싸는 쪽이 --picker-zoom으로 모양을 그대로 둔 채 줄인다. */
  .picker {
    --dp-nav: color-mix(in srgb, var(--pn-accent-soft) 56%, var(--pn-surface));
    --dp-panel: color-mix(in srgb, var(--pn-accent-soft) 40%, var(--pn-surface));
    --dp-halo: color-mix(in srgb, var(--pn-accent) 24%, var(--pn-surface));

    position: relative;
    box-sizing: border-box;
    width: 370px;
    padding: 13px 13px 18px;
    border: 1px solid var(--pn-soft-edge);
    border-radius: 24px;
    background: var(--pn-soft-card);
    box-shadow: var(--pn-soft-shadow);
    outline: none;
    color: var(--pn-text);
    font-family: var(--pn-font);
    zoom: var(--picker-zoom, 1);
  }

  /* 고양이 그림은 열린 뒤 잠깐 움직인다. SVG 안의 움직임은 매 프레임 다시 그려야 하므로 그림을 따로 그려
     큰 그림자가 있는 카드 전체를 다시 그리지 않게 한다. */
  .mascot {
    position: absolute;
    top: 20px;
    right: 6px;
    width: 118px;
    pointer-events: none;
    will-change: transform;
  }

  .chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin: 0 0 0 9px;
    padding: 0 4px 0 11px;
    border-radius: 999px;
    background: var(--pn-soft-tint);
    color: var(--pn-accent-text);
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }

  .chip > :global(svg) {
    flex: none;
    color: var(--pn-accent-strong);
  }

  .chip-text {
    display: inline-flex;
    align-items: center;
    padding-right: 7px;
    font-variant-numeric: tabular-nums;
  }

  .chip-text:has(.dday) {
    padding-right: 0;
  }

  .sep {
    margin: 0 5px;
    color: var(--pn-text-secondary);
  }

  .dday {
    display: inline-flex;
    align-items: center;
    height: 19px;
    padding: 0 7px;
    border-radius: 999px;
    background: var(--pn-soft-badge);
    color: var(--pn-soft-ink);
    font-size: 12px;
    font-weight: 700;
  }

  header {
    position: relative;
    display: flex;
    align-items: center;
    height: 28px;
    margin-top: 10px;
    padding-left: 11px;
  }

  .month-wrap {
    width: 140px;
    flex: none;
  }

  .month {
    margin: 0;
    color: var(--pn-soft-ink);
    font-size: 21px;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 28px;
    white-space: nowrap;
  }

  /* 영어의 가장 긴 제목(September 2026)이 들어가는 크기다. */
  :global(html:lang(en)) .month-wrap {
    width: 158px;
  }

  :global(html:lang(en)) .month {
    font-size: 19px;
  }

  .nav {
    display: flex;
    gap: 9px;
  }

  .nav-button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: var(--dp-nav);
    color: var(--pn-text-subtle);
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .nav-button > :global(svg) {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .nav-button:hover {
    background: var(--pn-soft-hover);
    color: var(--pn-accent-text);
  }

  .nav-button:hover > :global(svg) {
    scale: 1.12;
  }

  .nav-button:active > :global(svg) {
    scale: 0.86;
  }

  .panel {
    position: relative;
    margin-top: 9px;
    padding: 0 6px 6px;
    border-radius: 13px;
    background: var(--dp-panel);
  }

  .weekdays,
  .grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    column-gap: 4.4px;
  }

  .weekdays {
    height: 27px;
    margin: 0 -6px;
    padding: 0 6px;
    border-radius: 13px 13px 0 0;
    background: var(--pn-soft-tint);
  }

  .weekdays span {
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
    line-height: 27px;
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

  .grid {
    row-gap: 4.8px;
    margin-top: 4.5px;
  }

  /* 칸의 크기는 고정이다. 고르거나 올려도 주변이 움직이지 않는다. 숫자만 커지고 줄어든다. */
  .day {
    position: relative;
    display: grid;
    place-items: center;
    height: 30.5px;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: var(--pn-soft-card);
    color: var(--pn-text);
    font: inherit;
    font-size: 15px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
      background-color 180ms var(--pn-ease-soft),
      box-shadow 240ms var(--pn-ease-soft),
      color 180ms var(--pn-ease-soft);
  }

  .num {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .day:hover {
    background: var(--pn-soft-hover);
  }

  .day:hover .num {
    scale: 1.08;
  }

  .day:active .num {
    scale: 0.88;
  }

  .day.outside {
    background: color-mix(in srgb, var(--pn-soft-card) 55%, transparent);
    color: var(--pn-text-secondary);
  }

  .day.outside .num {
    opacity: 0.6;
  }

  .day.today {
    box-shadow: inset 0 0 0 1.5px var(--pn-accent-line);
    color: var(--pn-accent-text);
    font-weight: 700;
  }

  /* 고른 날짜: 강조색으로 채우고 둘레에 옅은 테두리를 두른다. 고르는 순간 스프링 곡선으로 커졌다가 돌아온다. */
  .day.selected {
    z-index: 1;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--pn-accent) 86%, var(--pn-surface)),
      var(--pn-accent)
    );
    box-shadow: 0 0 0 4px var(--dp-halo);
    color: var(--pn-on-accent);
    font-size: 15.5px;
    font-weight: 700;
    animation: picked 420ms var(--pn-ease-spring);
  }

  .day.selected .num {
    opacity: 1;
  }

  @keyframes picked {
    from {
      scale: 0.82;
    }
  }

  .day:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 2px;
  }

  .dots {
    position: absolute;
    bottom: 3.5px;
    left: 50%;
    display: flex;
    gap: 3px;
    translate: -50% 0;
    /* 점은 달력이 열린 뒤에 그려지므로 옅게 나타난다. */
    animation: dots-in 200ms var(--pn-ease-soft);
  }

  /* 점은 그 항목의 메모 색(또는 일정 색)이다. 메모지 색에 강조색을 반쯤 섞어 파스텔로 찍는다. */
  .dot {
    width: 4.5px;
    height: 4.5px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--pn-accent) 50%, var(--note-body, var(--pn-surface)));
  }

  @keyframes dots-in {
    from {
      opacity: 0;
    }
  }
  .dot.done {
    opacity: 0.4;
  }

  .day.outside .dots {
    opacity: 0.55;
  }

  .day.selected .dot {
    background: var(--pn-on-accent);
    opacity: 0.85;
  }

  .spark {
    position: absolute;
    top: -12px;
    right: -12px;
    width: 16px;
    height: 16px;
    overflow: visible;
    fill: none;
    stroke: var(--pn-accent-strong);
    stroke-width: 2.1;
    stroke-linecap: round;
    pointer-events: none;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 11px;
    padding-top: 11.5px;
    border-top: 1px solid var(--pn-soft-divider);
  }

  .actions {
    display: flex;
    gap: 6px;
  }

  :global(html:lang(en)) .actions .pn-soft-button {
    padding: 0 12px;
  }

  /* 단추의 모양은 app.css의 .pn-soft-button이다. 오늘 단추만 아이콘 쪽 여백을 줄인다. */
  .today-button {
    padding: 0 14px 0 11px;
  }
</style>
