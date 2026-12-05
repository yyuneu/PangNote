<script lang="ts">
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Check from "@lucide/svelte/icons/check";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import NotepadText from "@lucide/svelte/icons/notepad-text";
  import PictureInPicture2 from "@lucide/svelte/icons/picture-in-picture-2";
  import Plus from "@lucide/svelte/icons/plus";
  import Repeat from "@lucide/svelte/icons/repeat";
  import { listen } from "@tauri-apps/api/event";
  import { onMount, tick, untrack } from "svelte";

  import { msUntilNextLocalMidnight, todayLocal, type DateString } from "../editor/dday";
  import {
    CALENDAR_CHANGED,
    createEvent,
    listCalendar,
    MAX_EVENT_TITLE_CHARS,
    setTaskDone,
    type CalendarItem,
  } from "../ipc/calendar";
  import { describeError } from "../ipc/notes";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { popIn, popOut, springPop } from "../motion/transitions";
  import {
    addDays,
    CALENDAR_WEEKS,
    dayLabel,
    isWithinRange,
    monthGrid,
    monthLabel,
    shiftMonths,
    startOfWeek,
    weekdayOrder,
    weekGrid,
    WEEKDAY_LABELS,
    yearMonthOf,
  } from "../ui/calendar";
  import EventDialog from "./EventDialog.svelte";
  import { chipLayout, daySummary, groupByDate, itemKey, timeRange, withTaskDone, type DialogTarget } from "./items";
  import { timeLabel } from "./repeat";
  import { addTaskToRemembered } from "./taskTarget";

  let {
    variant = "app",
    view = $bindable("month"),
    modal = $bindable(false),
    onopennote,
    onpopout,
  }: {
    /** 메모 관리 창 안의 화면인지 바탕화면의 위젯인지다. 위젯은 제목이 없고 여백이 좁다. */
    variant?: "app" | "widget";
    view?: "month" | "week";
    /** 일정 창이 열려 있는지다. 열려 있는 동안 창의 단축키를 받지 않게 하는 데 쓴다. */
    modal?: boolean;
    /** 메모를 연다. 없으면 메모를 여는 버튼을 보이지 않는다. */
    onopennote?: (noteId: string) => void;
    /** 캘린더를 바탕화면의 위젯으로 띄운다. 없으면 버튼을 보이지 않는다. */
    onpopout?: () => void;
  } = $props();

  /** 주는 월요일부터 놓는다. 시안의 순서다. */
  const WEEK_START = 1;
  /** 연달아 온 변경 알림을 한 번의 조회로 모으는 시간이다. */
  const RELOAD_DELAY = 120;
  /** 이 폭부터 날짜별 목록을 달력 옆에 둔다. 좁으면 아래에 둔다. */
  const SIDE_MIN_WIDTH = 600;
  /** 목록을 달력 아래에 둘 수 있는 가장 낮은 높이다. 더 낮으면 달력만 보인다. */
  const STACK_MIN_HEIGHT = 420;
  /** 이 폭보다 좁으면 추가 버튼의 글자를 숨긴다. */
  const NARROW_WIDTH = 520;
  /** 칸의 날짜 줄과 항목 한 줄의 높이다. 칸에 몇 줄이 들어가는지 계산한다. CSS와 같은 값이다. */
  const CELL_HEAD = 30;
  const CHIP_ROW = 21;
  /** 칸이 이보다 좁으면 항목의 제목 대신 색 점만 보인다. */
  const MIN_CHIP_WIDTH = 62;
  const MAX_DOTS = 3;
  const NO_ITEMS: CalendarItem[] = [];

  let today = $state<DateString>(todayLocal());
  /** 고른 날짜다. 보이는 달과 주도 이 날짜가 정한다. */
  let selected = $state<DateString>(todayLocal());
  let items = $state<CalendarItem[]>([]);
  /** 조회하지 못한 사유다. 다음 조회가 되면 지운다. */
  let loadError = $state<string | null>(null);
  /** 바꾸거나 더하지 못한 사유다. 뒤따르는 조회가 지우지 않도록 따로 둔다. 다음 동작이 되면 지운다. */
  let actionError = $state<string | null>(null);
  let dialog = $state<DialogTarget | null>(null);
  let layout = $state<"side" | "stack" | "mini">("side");
  let narrow = $state(false);
  /** 칸에 들어가는 항목의 줄 수다. */
  let slots = $state(2);
  /** 칸이 작아 항목을 색 점으로만 보이는 상태다. */
  let compact = $state(false);
  let quickKind = $state<"task" | "event">("task");
  let quickTitle = $state("");
  let quickBusy = $state(false);

  let root: HTMLElement;
  let grid: HTMLElement;
  /** 조회가 겹쳤을 때 가장 마지막 요청의 결과만 반영하기 위한 번호다. */
  let loadToken = 0;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;

  // 날짜를 옮겨도 같은 달, 같은 주 안이면 칸을 다시 만들지 않도록 글자로 된 키에서 계산한다.
  const monthKey = $derived(selected.slice(0, 7));
  const weekKey = $derived(startOfWeek(selected, WEEK_START));
  const monthDays = $derived(monthGrid(yearMonthOf(`${monthKey}-01`), WEEK_START));
  const weekDays = $derived(weekGrid(weekKey, WEEK_START));
  const days = $derived(view === "month" ? monthDays : weekDays);
  const byDate = $derived(groupByDate(items));
  const error = $derived(actionError ?? loadError);
  /** 고른 날의 항목이다. 할 일을 먼저, 일정을 다음에 놓는다. */
  const dayItems = $derived.by(() => {
    const list = byDate.get(selected) ?? NO_ITEMS;
    return [...list.filter((item) => item.kind === "task"), ...list.filter((item) => item.kind === "event")];
  });

  $effect(() => {
    modal = dialog !== null;
  });

  /**
   * 보이는 달의 여섯 주를 조회한다. 주 보기의 한 주는 늘 그 안에 있으므로 월과 주를 오가도 다시 조회하지 않는다.
   * 새 결과가 올 때까지 이전 항목을 그대로 둔다.
   */
  async function load(): Promise<void> {
    const token = ++loadToken;
    const range = monthDays;
    try {
      const list = await listCalendar(range[0].date, range[range.length - 1].date);
      if (token !== loadToken) return;
      items = list;
      loadError = null;
    } catch (cause) {
      if (token === loadToken) loadError = describeError(cause);
    }
  }

  function scheduleReload(): void {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => void load(), RELOAD_DELAY);
  }

  // 처음과 보이는 달이 바뀔 때만 조회한다.
  $effect(() => {
    void monthKey;
    untrack(() => void load());
  });

  /** 새 달이나 주가 넘어온 방향에서 밀려 들어온다. 크기는 그대로다. */
  function slide(direction: number): void {
    if (prefersReducedMotion() || typeof grid?.animate !== "function") return;
    grid.animate(
      [
        { opacity: 0, transform: `translateX(${direction * 18}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }

  function pageOf(date: DateString): string {
    return view === "month" ? date.slice(0, 7) : startOfWeek(date, WEEK_START);
  }

  function select(date: DateString): void {
    if (!isWithinRange(date) || date === selected) return;
    const before = pageOf(selected);
    const after = pageOf(date);
    selected = date;
    if (before !== after) slide(after > before ? 1 : -1);
  }

  function step(direction: number): void {
    select(view === "month" ? shiftMonths(selected, direction) : addDays(selected, direction * 7));
  }

  function openNew(date: DateString, kind: "task" | "event" = "task"): void {
    select(date);
    dialog = { type: "new", date, kind };
  }

  async function moveFocus(date: DateString): Promise<void> {
    select(date);
    await tick();
    grid.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus();
  }

  function onGridKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      openNew(selected);
      return;
    }
    const moves: Record<string, () => DateString> = {
      ArrowLeft: () => addDays(selected, -1),
      ArrowRight: () => addDays(selected, 1),
      ArrowUp: () => addDays(selected, -7),
      ArrowDown: () => addDays(selected, 7),
      Home: () => startOfWeek(selected, WEEK_START),
      End: () => addDays(startOfWeek(selected, WEEK_START), 6),
      PageUp: () => shiftMonths(selected, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(selected, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      void moveFocus(move());
    }
  }

  /** 할 일을 끝냈는지 바꾼다. 화면에 먼저 보이고, 저장하지 못하면 되돌린다. */
  async function toggleTask(item: CalendarItem, button: HTMLElement): Promise<void> {
    if (item.noteId === null || item.blockId === null || item.done === null) return;
    const { noteId, blockId } = item;
    const done = !item.done;
    // 진행 중이던 조회의 옛 결과가 이 변경을 덮지 않게 버린다.
    loadToken += 1;
    items = withTaskDone(items, noteId, blockId, done);
    if (done) springPop(button.querySelector(".box"), 0.5);
    try {
      await setTaskDone(noteId, blockId, done);
      actionError = null;
    } catch (cause) {
      items = withTaskDone(items, noteId, blockId, !done);
      actionError = describeError(cause);
    }
    scheduleReload();
  }

  async function quickAdd(): Promise<void> {
    const title = quickTitle.trim();
    if (title === "" || quickBusy) return;
    quickBusy = true;
    // 칸을 먼저 비운다. 더하는 동안 이어서 친 다음 글자를 응답이 온 뒤에 지우지 않는다.
    quickTitle = "";
    try {
      if (quickKind === "task") {
        await addTaskToRemembered(title, selected);
      } else {
        await createEvent({
          title,
          description: "",
          date: selected,
          startTime: null,
          endTime: null,
          color: "lavender",
          noteId: null,
          repeat: null,
        });
      }
      actionError = null;
      scheduleReload();
    } catch (cause) {
      // 더하지 못했으면 글자를 되돌린다. 그 사이에 다른 글자를 쳤으면 그 글자를 둔다.
      if (quickTitle === "") quickTitle = title;
      actionError = describeError(cause);
    } finally {
      quickBusy = false;
    }
  }

  function onQuickKeydown(event: KeyboardEvent): void {
    // IME 조합 중의 Enter는 조합을 끝내는 키이므로 더하지 않는다.
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    void quickAdd();
  }

  /** 날짜가 바뀌었으면 오늘 표시를 옮긴다. 오늘을 보고 있었으면 새 오늘을 고른다. */
  function refreshToday(): void {
    const now = todayLocal();
    if (now === today) return;
    if (selected === today) selected = now;
    today = now;
  }

  function measure(): void {
    const width = root.clientWidth;
    const nextLayout = width >= SIDE_MIN_WIDTH ? "side" : root.clientHeight >= STACK_MIN_HEIGHT ? "stack" : "mini";
    if (nextLayout !== layout) layout = nextLayout;
    if (narrow !== width < NARROW_WIDTH) narrow = width < NARROW_WIDTH;
    measureGrid();
  }

  /** 칸의 크기에서 항목을 몇 줄 보일지 정한다. 값이 바뀔 때만 다시 그린다. */
  function measureGrid(): void {
    if (!grid || grid.clientHeight === 0) return;
    const cellHeight = grid.clientHeight / (view === "month" ? CALENDAR_WEEKS : 1);
    const nextSlots = Math.max(0, Math.floor((cellHeight - CELL_HEAD) / CHIP_ROW));
    const nextCompact = grid.clientWidth / 7 < MIN_CHIP_WIDTH || nextSlots === 0;
    if (nextSlots !== slots) slots = nextSlots;
    if (nextCompact !== compact) compact = nextCompact;
  }

  // 월과 주를 바꾸면 칸의 높이가 달라지므로 줄 수를 다시 잰다.
  $effect(() => {
    void view;
    void tick().then(measureGrid);
  });

  function cellLabel(date: DateString, list: CalendarItem[]): string {
    const summary = daySummary(list);
    return [dayLabel(date), date === today ? "오늘" : null, summary === "" ? null : summary]
      .filter((part) => part !== null)
      .join(", ");
  }

  /** 색 점만 보이는 작은 칸에서는 올렸을 때 제목을 보인다. */
  function cellTitle(list: CalendarItem[]): string | undefined {
    if (!compact || list.length === 0) return undefined;
    const names = list.slice(0, 6).map((item) => item.title.trim() || "제목 없음");
    return list.length > names.length ? `${names.join("\n")}\n외 ${list.length - names.length}개` : names.join("\n");
  }

  onMount(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    let midnightTimer: ReturnType<typeof setTimeout>;

    void listen(CALENDAR_CHANGED, scheduleReload)
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch(() => {
        // 알림을 받을 수 없는 환경에서는 이 화면에서 바꾼 것만 다시 읽는다
      });

    function scheduleMidnight(): void {
      midnightTimer = setTimeout(() => {
        refreshToday();
        scheduleMidnight();
      }, msUntilNextLocalMidnight() + 500);
    }
    scheduleMidnight();
    // 절전에서 돌아오면 타이머가 늦을 수 있으므로 창을 다시 볼 때도 확인한다.
    window.addEventListener("focus", refreshToday);

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(root);
    observer?.observe(grid);
    measure();

    return () => {
      disposed = true;
      stopListening?.();
      clearTimeout(midnightTimer);
      clearTimeout(reloadTimer);
      window.removeEventListener("focus", refreshToday);
      observer?.disconnect();
    };
  });
</script>

<section class="board" class:widget={variant === "widget"} class:narrow data-layout={layout} bind:this={root}>
  {#if variant === "app"}
    <h1><CalendarDays size={18} /> 캘린더</h1>
  {/if}

  <div class="bar">
    <div class="nav">
      <button
        type="button"
        class="pn-icon-button small"
        aria-label={view === "month" ? "이전 달" : "이전 주"}
        onclick={() => step(-1)}
      >
        <ChevronLeft size={18} />
      </button>
      <span class="month" aria-live="polite">{monthLabel(yearMonthOf(selected))}</span>
      <button
        type="button"
        class="pn-icon-button small"
        aria-label={view === "month" ? "다음 달" : "다음 주"}
        onclick={() => step(1)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
    <button type="button" class="today-button" disabled={selected === today} onclick={() => select(today)}>오늘</button>
    <div class="segments" role="group" aria-label="보기">
      <button type="button" class="segment" aria-pressed={view === "month"} onclick={() => (view = "month")}>월</button>
      <button type="button" class="segment" aria-pressed={view === "week"} onclick={() => (view = "week")}>주</button>
    </div>
    <span class="spacer"></span>
    {#if onpopout}
      <button
        type="button"
        class="pn-icon-button small"
        aria-label="위젯으로 띄우기"
        title="바탕화면에 위젯으로 띄우기"
        onclick={onpopout}
      >
        <PictureInPicture2 size={17} />
      </button>
    {/if}
    <button type="button" class="pn-button-primary add" aria-label="일정 추가" onclick={() => openNew(selected)}>
      <Plus size={17} />
      <span class="add-label">일정 추가</span>
    </button>
  </div>

  {#if error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
  {/if}

  <div class="body">
    <div class="month-pane">
      <div class="weekdays" aria-hidden="true">
        {#each weekdayOrder(WEEK_START) as weekday (weekday)}
          <span class:sun={weekday === 0}>{WEEKDAY_LABELS[weekday]}</span>
        {/each}
      </div>

      <!-- 날짜 버튼의 묶음이다. 방향키로 날짜를 옮기기 위해 키 입력을 받는다. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="grid"
        class:week={view === "week"}
        class:compact
        role="group"
        aria-label={monthLabel(yearMonthOf(selected))}
        bind:this={grid}
        onkeydown={onGridKeydown}
      >
        {#each days as cell (cell.date)}
          {@const list = byDate.get(cell.date) ?? NO_ITEMS}
          {@const fit = chipLayout(list.length, slots)}
          <button
            type="button"
            class="cell"
            class:outside={!cell.inMonth}
            class:sun={cell.weekday === 0}
            class:today={cell.date === today}
            data-date={cell.date}
            aria-pressed={cell.date === selected}
            aria-current={cell.date === today ? "date" : undefined}
            aria-label={cellLabel(cell.date, list)}
            title={cellTitle(list)}
            tabindex={cell.date === selected ? 0 : -1}
            onclick={() => select(cell.date)}
            ondblclick={() => openNew(cell.date)}
          >
            <span class="cell-head">
              <span class="num">{cell.day}</span>
              {#if cell.date === today && !compact}
                <span class="today-badge">오늘</span>
              {/if}
            </span>
            {#if compact}
              {#if list.length > 0}
                <span class="dots">
                  {#each list.slice(0, MAX_DOTS) as item (itemKey(item))}
                    <span class="dot" class:done={item.done === true} data-note-color={item.color}></span>
                  {/each}
                </span>
              {/if}
            {:else}
              {#each list.slice(0, fit.shown) as item (itemKey(item))}
                <span class="chip" class:done={item.done === true} data-note-color={item.color}>
                  {#if item.kind === "task" && item.done !== null}
                    <span class="chip-box" class:checked={item.done}>
                      {#if item.done}<Check size={8} strokeWidth={4} />{/if}
                    </span>
                  {:else}
                    <span class="chip-dot"></span>
                  {/if}
                  {#if view === "week" && item.startTime}
                    <span class="chip-time">{timeLabel(item.startTime)}</span>
                  {/if}
                  <span class="chip-text">{item.title.trim() || "제목 없음"}</span>
                </span>
              {/each}
              {#if fit.more > 0}
                <span class="more">+{fit.more}</span>
              {/if}
            {/if}
          </button>
        {/each}
      </div>
    </div>

    {#if layout !== "mini"}
      <aside class="panel" aria-label={`${dayLabel(selected)}의 할 일과 일정`}>
        <header class="panel-head">
          <h2>{dayLabel(selected)}</h2>
          {#if selected === today}
            <span class="today-badge">오늘</span>
          {/if}
        </header>

        <div class="list">
          {#each dayItems as item (itemKey(item))}
            {@const name = item.title.trim() || (item.kind === "task" ? "내용 없는 할 일" : "제목 없음")}
            {#if item.kind === "task"}
              <div class="entry" class:done={item.done === true}>
                {#if item.done !== null}
                  <button
                    type="button"
                    class="check"
                    role="checkbox"
                    aria-checked={item.done}
                    aria-label={`${name} 완료`}
                    onclick={(event) => void toggleTask(item, event.currentTarget)}
                  >
                    <span class="box">
                      {#if item.done}<Check size={12} strokeWidth={3.5} />{/if}
                    </span>
                  </button>
                {:else}
                  <span class="marker"><span class="dot" data-note-color={item.color}></span></span>
                {/if}
                <button type="button" class="entry-main" onclick={() => (dialog = { type: "edit", item })}>
                  <span class="entry-title">{name}</span>
                  <span class="entry-sub">
                    <NotepadText size={12} />
                    <span class="sub-text">{item.noteTitle?.trim() || "제목 없음"}</span>
                  </span>
                </button>
              </div>
            {:else}
              <div class="entry">
                <span class="marker"><span class="dot" data-note-color={item.color}></span></span>
                <button type="button" class="entry-main" onclick={() => (dialog = { type: "edit", item })}>
                  <span class="entry-title">{name}</span>
                  <span class="entry-sub">
                    <span class="sub-text">{timeRange(item) ?? "종일"}</span>
                    {#if item.repeats}
                      <Repeat size={12} />
                      <span>반복</span>
                    {/if}
                  </span>
                </button>
              </div>
            {/if}
          {:else}
            <p class="empty">이 날은 비어 있어요.</p>
          {/each}
        </div>

        <!-- 고른 날에 바로 더한다. 할 일은 메모에, 일정은 캘린더에 저장된다. -->
        <div class="quick">
          <div class="kinds" role="group" aria-label="더할 종류">
            <button type="button" class="kind" aria-pressed={quickKind === "task"} onclick={() => (quickKind = "task")}>
              할 일
            </button>
            <button type="button" class="kind" aria-pressed={quickKind === "event"} onclick={() => (quickKind = "event")}>
              일정
            </button>
          </div>
          <input
            class="quick-input"
            placeholder={quickKind === "task" ? "할 일 더하기" : "일정 더하기"}
            aria-label={quickKind === "task" ? "더할 할 일" : "더할 일정"}
            maxlength={MAX_EVENT_TITLE_CHARS}
            bind:value={quickTitle}
            onkeydown={onQuickKeydown}
          />
          <button
            type="button"
            class="pn-icon-button small"
            aria-label="더하기"
            disabled={quickBusy || quickTitle.trim() === ""}
            onclick={() => void quickAdd()}
          >
            <Plus size={17} />
          </button>
        </div>
      </aside>
    {/if}
  </div>
</section>

{#if dialog}
  <EventDialog
    target={dialog}
    {today}
    onclose={() => (dialog = null)}
    onchanged={scheduleReload}
    {onopennote}
  />
{/if}

<style>
  .board {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    padding: 16px 20px 20px;
    background: var(--pn-app-pane);
    color: var(--pn-text);
    animation: rise-soft 0.5s var(--pn-ease-soft) backwards;
  }

  .board.widget {
    gap: 8px;
    padding: 4px 10px 10px;
    background: transparent;
    animation: none;
  }

  h1 {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  h1 > :global(svg) {
    color: var(--pn-accent-text);
  }

  /* 도구 줄이다. 좁은 위젯에서는 두 줄로 넘어간다. */
  .bar {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }

  .nav {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .small {
    width: 30px;
    height: 30px;
  }

  /* 달이 바뀌어도 옆의 버튼이 움직이지 않도록 폭을 정해 둔다. */
  .month {
    min-width: 112px;
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    text-align: center;
  }

  .widget .month {
    min-width: 92px;
    font-size: 15px;
  }

  .today-button {
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 999px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      opacity 200ms var(--pn-ease-soft);
  }

  .today-button:hover:not(:disabled) {
    background: var(--pn-hover);
  }

  .today-button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .segments,
  .kinds {
    display: flex;
    flex: none;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--pn-accent-soft);
  }

  .segment,
  .kind {
    height: 24px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 220ms var(--pn-ease-soft),
      color 220ms var(--pn-ease-soft);
  }

  .segment:hover:not([aria-pressed="true"]),
  .kind:hover:not([aria-pressed="true"]) {
    color: var(--pn-text);
  }

  .segment[aria-pressed="true"],
  .kind[aria-pressed="true"] {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .spacer {
    flex: 1;
  }

  .add {
    height: 34px;
    padding: 0 16px 0 12px;
    border-radius: 999px;
    font-size: 13.5px;
  }

  .narrow .add {
    width: 34px;
    padding: 0;
  }

  .narrow .add-label {
    display: none;
  }

  .error {
    flex: none;
    margin: 0;
    padding: 9px 12px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }

  .body {
    display: flex;
    flex: 1;
    gap: 14px;
    min-height: 0;
  }

  [data-layout="stack"] .body {
    flex-direction: column;
    gap: 10px;
  }

  .widget .body {
    gap: 8px;
  }

  .month-pane {
    display: flex;
    flex: 1.35 1 0;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .weekdays {
    display: grid;
    flex: none;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    padding: 0 1px 4px;
  }

  .weekdays span {
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-weight: 600;
    text-align: center;
  }

  .weekdays .sun,
  .cell.sun .num {
    color: var(--pn-sunday);
  }

  /* 칸 사이의 선은 바탕색이 틈으로 비쳐 보이는 것이다. 칸마다 테두리를 그리지 않는다. */
  .grid {
    display: grid;
    flex: 1;
    grid-template-rows: repeat(6, minmax(0, 1fr));
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 1px;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--pn-border);
    border-radius: 14px;
    background: var(--pn-border);
  }

  .grid.week {
    grid-template-rows: minmax(0, 1fr);
  }

  /* 칸의 크기는 달력이 정한다. 고르거나 올려도 바탕만 바뀌고 크기와 자리는 그대로다. */
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    min-height: 0;
    padding: 4px 4px 0;
    overflow: hidden;
    border: 0;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .cell:hover {
    background: var(--pn-hover);
  }

  .cell[aria-pressed="true"] {
    background: var(--pn-accent-soft);
  }

  /* 오늘은 칸에 테두리를 두른다. 고른 날은 바탕으로 구분하므로 둘이 겹쳐도 알아볼 수 있다. */
  .cell.today::after {
    position: absolute;
    inset: 2px;
    border: 1.5px solid var(--pn-accent);
    border-radius: 10px;
    content: "";
    pointer-events: none;
  }

  .cell:focus-visible {
    z-index: 1;
    outline: 2px solid var(--pn-accent);
    outline-offset: -2px;
  }

  .cell-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: 23px;
  }

  .num {
    display: grid;
    flex: none;
    place-items: center;
    min-width: 22px;
    height: 22px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .cell.today .num {
    color: var(--pn-accent-text);
    font-weight: 800;
  }

  .cell.outside .num {
    color: var(--pn-text-secondary);
    opacity: 0.6;
  }

  .cell.outside .chip,
  .cell.outside .dots,
  .cell.outside .more {
    opacity: 0.55;
  }

  .today-badge {
    flex: none;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--pn-accent);
    color: var(--pn-on-accent);
    font-size: 10.5px;
    font-weight: 700;
    line-height: 16px;
  }

  /* 항목 한 줄이다. 높이와 간격의 합이 스크립트의 CHIP_ROW와 같다. */
  .chip {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: 18px;
    padding: 0 5px;
    border: 1px solid var(--note-line);
    border-radius: 6px;
    background: var(--note-body);
    color: var(--pn-text);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1;
  }

  .chip-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip-time {
    flex: none;
    color: var(--pn-text-subtle);
    font-variant-numeric: tabular-nums;
  }

  .chip-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--pn-accent);
  }

  .chip-box {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: 10px;
    height: 10px;
    border: 1.5px solid var(--pn-accent);
    border-radius: 3px;
    color: var(--pn-on-accent);
  }

  .chip-box.checked {
    background: var(--pn-accent);
  }

  /* 끝낸 할 일은 줄을 긋고 흐리게 한다. */
  .chip.done {
    opacity: 0.62;
  }

  .chip.done .chip-text {
    text-decoration: line-through;
  }

  .more {
    flex: none;
    height: 18px;
    padding: 0 5px;
    color: var(--pn-text-subtle);
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
  }

  /* 작은 칸: 날짜는 가운데에 두고 항목은 색 점으로만 보인다. 오늘은 날짜를 강조색으로 채운다. */
  .compact .cell {
    align-items: center;
    gap: 0;
    padding: 1px 0 0;
  }

  /* 가장 작은 위젯의 낮은 칸에서도 날짜 아래의 색 점이 잘리지 않게 줄인다. */
  .compact .cell-head {
    height: 21px;
  }

  .compact .num {
    min-width: 20px;
    height: 20px;
  }

  .compact .cell.today::after {
    display: none;
  }

  .compact .cell.today .num {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .dots {
    display: flex;
    flex: none;
    gap: 2px;
  }

  .dot {
    flex: none;
    box-sizing: border-box;
    width: 6px;
    height: 6px;
    border: 1px solid var(--pn-accent);
    border-radius: 999px;
    background: var(--note-dot);
  }

  .dots .dot {
    width: 5px;
    height: 5px;
    border: 0;
    background: var(--pn-accent);
  }

  .dots .dot.done {
    opacity: 0.4;
  }

  /* 고른 날의 목록이다. */
  .panel {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    border: 1px solid var(--pn-border);
    border-radius: 14px;
    background: var(--pn-surface);
  }

  [data-layout="side"] .panel {
    flex: none;
    width: clamp(232px, 31%, 300px);
  }

  .panel-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 12px 14px 6px;
  }

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .list {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    padding: 2px 6px 6px;
    overflow-y: auto;
  }

  .empty {
    margin: 0;
    padding: 10px 8px;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  .entry {
    display: flex;
    flex: none;
    align-items: flex-start;
    border-radius: 10px;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .entry:hover {
    background: var(--pn-hover);
  }

  .check,
  .marker {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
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
    border: 1.5px solid var(--pn-accent);
    border-radius: 6px;
    background: var(--pn-surface);
    color: var(--pn-on-accent);
    transition:
      background-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .check:hover .box {
    scale: 1.1;
  }

  .check:active .box {
    scale: 0.9;
  }

  .check[aria-checked="true"] .box {
    background: var(--pn-accent);
  }

  .marker .dot {
    width: 10px;
    height: 10px;
  }

  .entry-main {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    padding: 7px 8px 7px 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .entry-title {
    overflow: hidden;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1.45;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color 200ms var(--pn-ease-soft);
  }

  .entry.done .entry-title {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  .entry-sub {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  .entry-sub > :global(svg) {
    flex: none;
  }

  .sub-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .quick {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 8px 8px 8px 10px;
    border-top: 1px solid var(--pn-border);
  }

  .kind {
    padding: 0 9px;
    font-size: 12px;
  }

  .quick-input {
    flex: 1;
    box-sizing: border-box;
    min-width: 0;
    height: 30px;
    padding: 0 6px;
    border: 0;
    border-radius: 8px;
    outline: 0;
    background: transparent;
    font-size: 13px;
  }

  .quick-input::placeholder {
    color: var(--pn-text-secondary);
  }

  .quick-input:focus-visible {
    box-shadow: inset 0 -1.5px 0 var(--pn-accent);
  }
</style>
