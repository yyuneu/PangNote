<script lang="ts">
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Check from "@lucide/svelte/icons/check";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import PictureInPicture2 from "@lucide/svelte/icons/picture-in-picture-2";
  import Plus from "@lucide/svelte/icons/plus";
  import { onMount, tick, untrack } from "svelte";

  import { language, t } from "../i18n";
  import type { DateString } from "../editor/dday";
  import { createEvent, MAX_EVENT_TITLE_CHARS, type CalendarItem } from "../ipc/calendar";
  import { describeError } from "../ipc/notes";
  import { fadeIn, popIn, popOut, slideFrom } from "../motion/transitions";
  import {
    addDays,
    CALENDAR_WEEKS,
    dateAfterKey,
    DayClicks,
    DAY_MARK_LIMIT,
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
  import PopoverMenu from "../ui/PopoverMenu.svelte";
  import Segmented from "../ui/Segmented.svelte";
  import { CalendarData } from "./calendarData.svelte";
  import DayLegend from "./DayLegend.svelte";
  import DayList from "./DayList.svelte";
  import EventDialog from "./EventDialog.svelte";
  import { GRID_GAP, planBoard, type BoardLayout } from "./boardLayout";
  import { chipLayout, dayAriaLabel, dayItemsOf, itemKey, itemName, type DialogTarget } from "./items";
  import { timeLabel } from "./repeat";
  import { addTaskToRemembered } from "./taskTarget";

  type View = "month" | "week" | "day" | "list";

  let {
    view = $bindable("month"),
    modal = $bindable(false),
    onopennote,
    onpopout,
  }: {
    view?: View;
    /** 일정 창이 열려 있는지다. 열려 있는 동안 창의 단축키를 받지 않게 하는 데 쓴다. */
    modal?: boolean;
    /** 메모를 연다. 없으면 메모를 여는 버튼을 보이지 않는다. */
    onopennote?: (noteId: string) => void;
    /** 캘린더를 바탕화면의 위젯으로 띄운다. 없으면 띄우는 버튼과 메뉴 항목을 보이지 않는다. */
    onpopout?: () => void;
  } = $props();

  const VIEWS: { value: View; label: string }[] = [
    { value: "month", label: t("월|보기") },
    { value: "week", label: t("주|보기") },
    { value: "day", label: t("일|보기") },
    { value: "list", label: t("목록") },
  ];
  const QUICK_KINDS: { value: "task" | "event"; label: string }[] = [
    { value: "task", label: t("Todo") },
    { value: "event", label: t("일정") },
  ];
  /** 주는 월요일부터 놓는다. 시안의 순서다. */
  const WEEK_START = 1;
  /** 이 폭보다 좁으면 추가 버튼의 글자를 숨긴다. */
  // 영어는 달 이름과 버튼의 글이 길어 더 넓을 때부터 줄인다.
  const NARROW_WIDTH = language === "en" ? 900 : 740;
  /** 칸의 날짜 줄과 항목 한 줄의 높이다. 칸에 몇 줄이 들어가는지 계산한다. CSS와 같은 값이다. */
  const CELL_HEAD = 32;
  const CHIP_ROW = 23;
  /** 요일 줄을 아직 그리지 않았을 때 쓰는 높이다. */
  const WEEKDAYS_HEIGHT = 29;
  /** 칸이 이보다 좁으면 항목의 제목 대신 색 점만 보인다. */
  const MIN_CHIP_WIDTH = 66;

  const data = new CalendarData();

  /** 고른 날짜다. 보이는 달과 주도 이 날짜가 정한다. */
  let selected = $state<DateString>(data.today);
  let dialog = $state<DialogTarget | null>(null);
  let layout = $state<BoardLayout>("side");
  /** 옆에 둔 날짜 목록의 폭과 달력 영역의 가장 큰 높이다. 칸이 길어지거나 납작해지지 않게 한다(boardLayout.ts). */
  let panelWidth = $state<number | null>(null);
  let monthMaxHeight = $state<number | null>(null);
  let narrow = $state(false);
  /** 칸에 들어가는 항목의 줄 수다. */
  let slots = $state(2);
  /** 칸이 작아 항목을 색 점으로만 보이는 상태다. */
  let compact = $state(false);
  let quickKind = $state<"task" | "event">("task");
  let quickTitle = $state("");
  let quickBusy = $state(false);
  let menuOpen = $state(false);

  let root: HTMLElement;
  let grid = $state<HTMLElement | null>(null);
  let weekdays = $state<HTMLElement | null>(null);
  const clicks = new DayClicks();
  /** 달이나 주가 바뀔 때 밀려 들어오는 영역이다. */
  let pane = $state<HTMLElement | null>(null);

  // 날짜를 옮겨도 같은 달, 같은 주 안이면 칸을 다시 만들지 않도록 글자로 된 키에서 계산한다.
  const monthKey = $derived(selected.slice(0, 7));
  const weekKey = $derived(startOfWeek(selected, WEEK_START));
  const monthDays = $derived(monthGrid(yearMonthOf(`${monthKey}-01`), WEEK_START));
  const weekDays = $derived(weekGrid(weekKey, WEEK_START));
  const days = $derived(view === "week" ? weekDays : monthDays);
  const today = $derived(data.today);
  const byDate = $derived(data.byDate);
  const dayItems = $derived(dayItemsOf(byDate, selected));
  /** 목록 보기에 놓는 날이다. 보이는 달에서 항목이 있는 날만 고른다. */
  const agenda = $derived(monthDays.filter((cell) => cell.inMonth && byDate.has(cell.date)));
  // 제목은 어느 보기에서나 달이다. 보기에 따라 길이가 달라지면 옆의 버튼이 밀린다. 고른 날짜는 날짜별 목록의 머리글에 있다.
  const title = $derived(monthLabel(yearMonthOf(selected)));
  const stepName = $derived(view === "week" ? t("주|단위") : view === "day" ? t("날|단위") : t("달|단위"));

  $effect(() => {
    modal = dialog !== null;
  });

  // 보이는 달의 여섯 주를 조회한다. 한 주와 하루는 늘 그 안에 있으므로 보기를 바꿔도 다시 조회하지 않는다.
  $effect(() => {
    const range = monthDays;
    untrack(() => data.setRange(range[0].date, range[range.length - 1].date));
  });

  // 날짜가 바뀌었을 때 오늘을 보고 있었으면 새 오늘을 고른다.
  let seenToday = data.today;
  $effect(() => {
    const now = data.today;
    untrack(() => {
      if (selected === seenToday) selected = now;
      seenToday = now;
    });
  });

  function pageOf(date: DateString): string {
    return view === "week" ? startOfWeek(date, WEEK_START) : view === "day" ? date : date.slice(0, 7);
  }

  function select(date: DateString): void {
    if (!isWithinRange(date) || date === selected) return;
    const before = pageOf(selected);
    const after = pageOf(date);
    selected = date;
    // 새 달이나 주는 넘어온 방향에서 밀려 들어온다. 크기는 그대로다.
    if (before !== after) slideFrom(pane, after > before ? 18 : -18, 0, 260);
  }

  function onDayClick(event: MouseEvent, date: DateString): void {
    if (clicks.accept(event.detail, date, pageOf(date) !== pageOf(selected))) select(date);
  }

  function step(direction: number): void {
    if (view === "week") select(addDays(selected, direction * 7));
    else if (view === "day") select(addDays(selected, direction));
    else select(shiftMonths(selected, direction));
  }

  function openNew(date: DateString, kind: "task" | "event" = "task"): void {
    select(date);
    dialog = { type: "new", date, kind };
  }

  async function onGridKeydown(event: KeyboardEvent): Promise<void> {
    if (event.key === "Enter") {
      event.preventDefault();
      openNew(selected);
      return;
    }
    const next = dateAfterKey(event.key, event.shiftKey, selected, WEEK_START);
    if (next === null) return;
    event.preventDefault();
    select(next);
    await tick();
    grid?.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus();
  }

  async function quickAdd(): Promise<void> {
    const text = quickTitle.trim();
    if (text === "" || quickBusy) return;
    quickBusy = true;
    // 칸을 먼저 비운다. 더하는 동안 이어서 친 다음 글자를 응답이 온 뒤에 지우지 않는다.
    quickTitle = "";
    try {
      if (quickKind === "task") {
        await addTaskToRemembered(text, selected);
      } else {
        await createEvent({
          title: text,
          description: "",
          date: selected,
          startTime: null,
          endTime: null,
          color: "lavender",
          noteId: null,
          repeat: null,
        });
      }
      data.showActionError(null);
      data.scheduleReload();
    } catch (cause) {
      // 더하지 못했으면 글자를 되돌린다. 그 사이에 다른 글자를 쳤으면 그 글자를 둔다.
      if (quickTitle === "") quickTitle = text;
      data.showActionError(describeError(cause));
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

  function measure(): void {
    const width = root.clientWidth;
    const plan = planBoard({
      width,
      height: root.clientHeight,
      bodyWidth: pane?.clientWidth ?? width,
      bodyHeight: pane?.clientHeight ?? root.clientHeight,
      weekdays: weekdays?.offsetHeight || WEEKDAYS_HEIGHT,
      month: view === "month",
    });
    if (plan.layout !== layout) layout = plan.layout;
    if (plan.panelWidth !== panelWidth) panelWidth = plan.panelWidth;
    if (plan.monthMaxHeight !== monthMaxHeight) monthMaxHeight = plan.monthMaxHeight;
    if (narrow !== width < NARROW_WIDTH) narrow = width < NARROW_WIDTH;
    measureGrid();
  }

  /** 칸의 크기에서 항목을 몇 줄 보일지 정한다. 값이 바뀔 때만 다시 그린다. */
  function measureGrid(): void {
    if (!grid || grid.clientHeight === 0) return;
    const rows = view === "week" ? 1 : CALENDAR_WEEKS;
    const cellHeight = (grid.clientHeight - GRID_GAP * (rows - 1)) / rows;
    const nextSlots = Math.max(0, Math.floor((cellHeight - CELL_HEAD) / CHIP_ROW));
    const nextCompact = (grid.clientWidth - GRID_GAP * 6) / 7 < MIN_CHIP_WIDTH || nextSlots === 0;
    if (nextSlots !== slots) slots = nextSlots;
    if (nextCompact !== compact) compact = nextCompact;
  }

  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);

  // 달력의 칸은 월과 주 보기에만 있다. 생길 때마다 크기를 지켜본다.
  $effect(() => {
    const node = grid;
    if (!node) return;
    observer?.observe(node);
    measureGrid();
    return () => observer?.unobserve(node);
  });

  // 월과 주를 바꾸면 칸의 비율을 따지는지와 칸의 높이가 달라지므로 배치와 줄 수를 다시 정한다.
  $effect(() => {
    void view;
    void tick().then(measure);
  });

  // 달력과 목록이 놓이는 영역은 알림이 나타나거나 도구 줄이 두 줄이 되면 낮아진다.
  $effect(() => {
    const node = pane;
    if (!node) return;
    observer?.observe(node);
    return () => observer?.unobserve(node);
  });

  /** 색 점만 보이는 작은 칸에서는 올렸을 때 제목을 보인다. */
  function cellTitle(list: CalendarItem[]): string | undefined {
    if (!compact || list.length === 0) return undefined;
    const names = list.slice(0, 6).map(itemName);
    return list.length > names.length ? t("{0}\n외 {1}개", names.join("\n"), list.length - names.length) : names.join("\n");
  }

  onMount(() => {
    const stop = data.mount();
    observer?.observe(root);
    measure();
    return () => {
      stop();
      observer?.disconnect();
    };
  });
</script>

{#snippet dayCard()}
  <header class="panel-head">
    {#key selected}
      <h2 in:fadeIn={{ duration: 220 }}>{dayLabel(selected)}</h2>
    {/key}
    {#if selected === today}
      <span class="today-badge">{t("오늘")}</span>
    {/if}
    <span class="spacer"></span>
    <div class="menu-anchor">
      <button
        type="button"
        class="pn-icon-button small"
        aria-label={t("더보기")}
        title={t("더보기")}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onclick={() => (menuOpen = !menuOpen)}
      >
        <Ellipsis size={18} />
      </button>
      <PopoverMenu bind:open={menuOpen} label={t("더보기")}>
        <button type="button" class="menu-item" role="menuitem" onclick={() => openNew(selected)}>
          <Plus size={16} />
          <span class="menu-name">{t("이날에 일정 추가")}</span>
        </button>
        {#if onpopout}
          <button type="button" class="menu-item" role="menuitem" onclick={onpopout}>
            <PictureInPicture2 size={16} />
            <span class="menu-name">{t("위젯으로 띄우기")}</span>
          </button>
        {/if}
      </PopoverMenu>
    </div>
  </header>

  <!-- 날짜를 바꾸면 목록이 제자리에서 나타난다. 자리는 움직이지 않는다. -->
  {#key selected}
    <div class="panel-list" in:fadeIn={{ duration: 220 }}>
      <DayList
        items={dayItems}
        empty={t("이날은 비어 있어요.")}
        ontoggle={(item) => void data.toggleTask(item)}
        onopen={(item) => (dialog = { type: "edit", item })}
      />
    </div>
  {/key}

  <div class="panel-legend"><DayLegend /></div>

  <!-- 고른 날에 바로 더한다. 할 일은 메모에, 일정은 캘린더에 저장된다. -->
  <div class="quick" data-help="cal-quick">
    <Segmented
      options={QUICK_KINDS}
      value={quickKind}
      label={t("추가할 종류")}
      size="sm"
      onchange={(next) => (quickKind = next)}
    />
    <input
      class="quick-input"
      placeholder={quickKind === "task" ? t("Todo 추가") : t("일정 추가")}
      aria-label={quickKind === "task" ? t("추가할 Todo") : t("추가할 일정")}
      maxlength={MAX_EVENT_TITLE_CHARS}
      bind:value={quickTitle}
      onkeydown={onQuickKeydown}
    />
    <button
      type="button"
      class="pn-icon-button small"
      aria-label={t("추가")}
      disabled={quickBusy || quickTitle.trim() === ""}
      onclick={() => void quickAdd()}
    >
      <Plus size={17} />
    </button>
  </div>
{/snippet}

<section class="board" class:narrow data-layout={layout} bind:this={root}>
  <h1><CalendarDays size={18} /> {t("캘린더")}</h1>

  <div class="bar">
    <div class="nav" data-help="cal-nav">
      <button type="button" class="pn-icon-button small" aria-label={t("이전 {0}", stepName)} onclick={() => step(-1)}>
        <ChevronLeft size={19} />
      </button>
      <span class="month" aria-live="polite">
        {#key title}
          <span class="month-text" in:fadeIn={{ duration: 220 }}>{title}</span>
        {/key}
      </span>
      <button type="button" class="pn-icon-button small" aria-label={t("다음 {0}", stepName)} onclick={() => step(1)}>
        <ChevronRight size={19} />
      </button>
    </div>
    <button type="button" class="today-button" disabled={selected === today} onclick={() => select(today)}>{t("오늘")}</button>
    <!-- 사용법 안내가 보기 묶음을 가리키도록 감싼다. 묶음의 크기와 자리는 그대로다. -->
    <div class="views" data-help="cal-views">
      <Segmented options={VIEWS} value={view} label={t("보기")} onchange={(next) => (view = next)} />
    </div>
    <div class="ends">
      {#if onpopout}
        <!-- 위젯을 닫은 뒤에도 바로 다시 띄울 수 있게 도구 줄에 늘 보인다. -->
        <button
          type="button"
          class="widget-button"
          data-help="cal-widget"
          aria-label={t("위젯으로 띄우기")}
          title={t("캘린더를 바탕화면에 위젯으로 띄워요")}
          onclick={onpopout}
        >
          <PictureInPicture2 size={16} />
          <span class="add-label">{t("위젯")}</span>
        </button>
      {/if}
      <button type="button" class="add" data-help="cal-add" aria-label={t("일정 추가")} onclick={() => openNew(selected)}>
        <Plus size={17} />
        <span class="add-label">{t("일정 추가")}</span>
      </button>
    </div>
  </div>

  {#if data.error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{data.error}</p>
  {/if}

  <div class="body" bind:this={pane}>
    {#if view === "month" || view === "week"}
      <div class="month-pane" style:max-height={monthMaxHeight === null ? null : `${monthMaxHeight}px`} in:fadeIn>
        <div class="weekdays" aria-hidden="true" bind:this={weekdays}>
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
            {@const list = dayItemsOf(byDate, cell.date)}
            {@const fit = chipLayout(list.length, slots)}
            <button
              type="button"
              class="cell"
              class:outside={!cell.inMonth}
              class:sun={cell.weekday === 0}
              class:today={cell.date === today}
              data-date={cell.date}
              data-help={cell.date === selected ? "cal-day" : undefined}
              aria-pressed={cell.date === selected}
              aria-current={cell.date === today ? "date" : undefined}
              aria-label={dayAriaLabel(cell.date, today, list)}
              title={cellTitle(list)}
              tabindex={cell.date === selected ? 0 : -1}
              onclick={(event) => onDayClick(event, cell.date)}
              ondblclick={() => openNew(clicks.date ?? cell.date)}
            >
              <span class="cell-head">
                <span class="num">{cell.day}</span>
                {#if cell.date === today && !compact}
                  <span class="today-badge">{t("오늘")}</span>
                {/if}
              </span>
              {#if compact}
                {#if list.length > 0}
                  <span class="dots">
                    {#each list.slice(0, DAY_MARK_LIMIT) as item (itemKey(item))}
                      <span class="dot" class:done={item.done === true} data-note-color={item.color}></span>
                    {/each}
                  </span>
                {/if}
              {:else}
                {#each list.slice(0, fit.shown) as item (itemKey(item))}
                  <span class="chip" class:done={item.done === true} data-note-color={item.color}>
                    {#if item.kind === "task" && item.done !== null}
                      <span class="chip-box" class:checked={item.done}>
                        {#if item.done}<Check size={9} strokeWidth={4} />{/if}
                      </span>
                    {:else}
                      <span class="chip-dot"></span>
                    {/if}
                    {#if view === "week" && item.startTime}
                      <span class="chip-time">{timeLabel(item.startTime)}</span>
                    {/if}
                    <span class="chip-text">{itemName(item)}</span>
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
        <aside class="panel" style:width={panelWidth === null ? null : `${panelWidth}px`} aria-label={t("{0}의 Todo와 일정", dayLabel(selected))}>
          {@render dayCard()}
        </aside>
      {/if}
    {:else if view === "day"}
      <section class="panel day" aria-label={t("{0}의 Todo와 일정", dayLabel(selected))} in:fadeIn>
        {@render dayCard()}
      </section>
    {:else}
      <section class="panel agenda" aria-label={t("{0}의 Todo와 일정", monthLabel(yearMonthOf(selected)))} in:fadeIn>
        {#if agenda.length > 0}
          <div class="agenda-legend"><DayLegend /></div>
        {/if}
        {#each agenda as cell (cell.date)}
          <div class="agenda-day" class:picked={cell.date === selected}>
            <button type="button" class="agenda-date" class:sun={cell.weekday === 0} onclick={() => select(cell.date)}>
              <span class="agenda-num">{cell.day}</span>
              <span class="agenda-week">{t("{0}요일", WEEKDAY_LABELS[cell.weekday])}</span>
              {#if cell.date === today}
                <span class="today-badge">{t("오늘")}</span>
              {/if}
            </button>
            <div class="agenda-items">
              <DayList
                items={dayItemsOf(byDate, cell.date)}
                empty=""
                ontoggle={(item) => void data.toggleTask(item)}
                onopen={(item) => (dialog = { type: "edit", item })}
              />
            </div>
          </div>
        {:else}
          <p class="agenda-empty">{t("이 달에는 Todo와 일정이 없어요.")}</p>
        {/each}
      </section>
    {/if}
  </div>
</section>

<!-- 창은 대상을 처음에만 읽는다. 닫히는 동안 다른 대상을 열면 닫히던 창을 되살리지 않고 새로 만든다. -->
{#if dialog}
  {#key dialog}
    <EventDialog
      target={dialog}
      {today}
      onclose={() => (dialog = null)}
      onchanged={data.scheduleReload}
      onlateerror={(message) => data.showActionError(message)}
      {onopennote}
    />
  {/key}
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

  h1 {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }

  h1 > :global(svg) {
    color: var(--pn-accent-text);
  }

  /* 도구 줄이다. 좁으면 두 줄로 넘어간다. */
  .bar {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .nav {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .views {
    display: flex;
  }

  /* 위젯과 일정 추가 버튼이다. 다음 줄로 넘어가도 둘이 함께 오른쪽 끝에 붙는다. */
  .ends {
    display: flex;
    gap: 12px;
    margin-left: auto;
  }

  .small {
    width: 30px;
    height: 30px;
  }

  /* 달과 보기가 바뀌어도 옆의 버튼이 움직이지 않도록 폭을 정해 둔다. */
  .month {
    display: grid;
    width: 136px;
    font-size: 20px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    text-align: center;
    white-space: nowrap;
  }

  /* 영어의 가장 긴 제목(September 2026)이 들어가는 폭이다. */
  :global(html:lang(en)) .month {
    width: 166px;
  }

  /* 바뀐 제목은 같은 자리에서 나타난다. */
  .month-text {
    grid-area: 1 / 1;
  }

  .today-button {
    height: 32px;
    padding: 0 16px;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent-soft);
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      opacity 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .today-button:hover:not(:disabled) {
    background: var(--pn-app-selected);
    scale: 1.04;
  }

  .today-button:active:not(:disabled) {
    scale: 0.95;
  }

  .today-button:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .spacer {
    flex: 1;
  }

  /* 시안의 "+ 일정 추가"다. 강조색으로 채운 알약 모양이다. */
  .add {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 22px 0 18px;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent);
    box-shadow: var(--pn-shadow-sm);
    color: var(--pn-on-accent);
    font: inherit;
    font-size: 13.5px;
    font-weight: 700;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .add:hover {
    background: var(--pn-accent-strong);
    scale: 1.03;
  }

  .add:active {
    scale: 0.96;
  }

  /* 위젯을 띄우는 버튼이다. 주 버튼인 "일정 추가"보다 옅게 둔다. */
  .widget-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 16px 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font: inherit;
    font-size: 13.5px;
    font-weight: 700;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .widget-button:hover {
    background: var(--pn-app-selected);
    scale: 1.03;
  }

  .widget-button:active {
    scale: 0.96;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .today-button:active:not(:disabled)::after,
  .add:active::after,
  .widget-button:active::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .narrow .add,
  .narrow .widget-button {
    width: 36px;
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
    gap: 4px;
    padding: 2px 0 8px;
  }

  .weekdays span {
    color: var(--pn-text);
    font-size: 12.5px;
    font-weight: 700;
    text-align: center;
  }

  .weekdays .sun,
  .cell.sun .num,
  .agenda-date.sun .agenda-num {
    color: var(--pn-sunday);
  }

  /* 칸은 하나씩 떨어진 둥근 카드다. 틈의 크기는 스크립트의 GRID_GAP과 같다. */
  .grid {
    display: grid;
    flex: 1;
    grid-template-rows: repeat(6, minmax(0, 1fr));
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
    min-height: 0;
    /* 칸의 바탕과 고른 날짜의 바탕을 칸의 내용 아래에 두기 위해 쌓는 순서를 이 안에서만 따진다. */
    isolation: isolate;
  }

  .grid.week {
    grid-template-rows: minmax(0, 1fr);
  }

  /* 칸의 크기는 달력이 정한다. 고르거나 올려도 바탕과 테두리의 색만 바뀌고 크기와 자리는 그대로다. */
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 3px;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    padding: 5px 5px 0;
    overflow: hidden;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 160ms var(--pn-ease-soft);
  }

  /* 칸의 바탕이다. 고른 날짜의 바탕을 그 위에 얹도록 칸의 내용과 따로 그린다. */
  .cell::before {
    position: absolute;
    inset: 0;
    z-index: -2;
    background: var(--pn-surface);
    content: "";
    transition: background-color 180ms var(--pn-ease-soft);
  }

  .cell:hover::before {
    background: var(--pn-hover);
  }

  /*
   * 고른 날짜의 바탕이다. 칸마다 제 안에 있으므로 크기와 자리가 칸과 늘 같다. 칸의 바탕 위, 칸의 내용 아래에 놓인다.
   * 고르면 제자리에서 차오르고, 다른 날짜를 고르면 그 자리에서 옅어진다. 칸 사이를 옮겨 다니지 않는다.
   * 움직이는 것은 고른 칸과 직전에 고른 칸 둘뿐이고 opacity와 scale만 바뀐다.
   */
  .cell::after {
    position: absolute;
    inset: 0;
    z-index: -1;
    /* 칸의 테두리 안쪽 모서리와 같은 둥글기다. */
    border-radius: 9px;
    background: var(--pn-accent-soft);
    content: "";
    opacity: 0;
    scale: 0.8;
    pointer-events: none;
    /* 옅어진 뒤에 크기를 되돌린다. 사라지는 동안에는 줄어들지 않는다. */
    transition:
      opacity 200ms var(--pn-ease-soft),
      scale 0s 200ms;
  }

  .cell[aria-pressed="true"]::after {
    opacity: 1;
    scale: 1;
    transition:
      opacity 90ms linear,
      scale 300ms var(--pn-ease-out);
  }

  /* 주 보기의 칸은 길다. 같은 비율로 줄이면 위아래가 크게 비므로 덜 줄인 데서 시작한다. */
  .grid.week .cell:not([aria-pressed="true"])::after {
    scale: 0.94;
  }

  .cell[aria-pressed="true"] {
    border-color: var(--pn-accent-line);
  }

  /* 오늘은 강조색 테두리를 두른다. 테두리의 굵기를 바꾸지 않고 안쪽에 한 줄을 더 그린다. */
  .cell.today {
    border-color: var(--pn-accent);
    box-shadow: inset 0 0 0 1px var(--pn-accent);
  }

  .cell.outside::before {
    background: color-mix(in srgb, var(--pn-surface) 50%, transparent);
  }

  .cell.outside:hover::before {
    background: var(--pn-hover);
  }

  /* 쌓는 순서를 바꾸면 이 칸의 바탕이 고른 날짜의 바탕을 덮는다. 테두리를 칸의 안쪽에 그린다. */
  .cell:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: -2px;
  }

  /* 날짜 줄이다. 높이와 칸의 위 여백, 간격의 합이 스크립트의 CELL_HEAD와 같다. */
  .cell-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding-left: 4px;
  }

  .num {
    flex: none;
    font-size: 13.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .cell.outside .num {
    color: var(--pn-text-secondary);
    font-weight: 600;
    opacity: 0.7;
  }

  .cell.outside .chip,
  .cell.outside .dots,
  .cell.outside .more {
    opacity: 0.55;
  }

  .today-badge {
    flex: none;
    padding: 0 7px;
    border-radius: 999px;
    background: var(--pn-accent);
    color: var(--pn-on-accent);
    font-size: 10.5px;
    font-weight: 700;
    line-height: 17px;
  }

  /* 가장 좁은 날짜 칸에서도 "Today"가 잘리지 않는다. */
  :global(html:lang(en)) .cell .today-badge {
    margin-left: -2px;
    padding: 0 4px;
    font-size: 9px;
    letter-spacing: -0.01em;
  }

  /* 항목 한 줄이다. 시안의 알약 모양이다. 높이와 간격의 합이 스크립트의 CHIP_ROW와 같다. */
  .chip {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: 20px;
    padding: 0 8px 0 6px;
    border-radius: 999px;
    background: var(--note-body);
    color: var(--pn-text);
    font-size: 11.5px;
    font-weight: 600;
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
    color: var(--pn-accent-text);
  }

  .chip-box.checked {
    border: 0;
  }

  /* 끝낸 할 일은 색을 빼고 체크만 남긴다. */
  .chip.done {
    background: var(--pn-hover);
    color: var(--pn-text-done);
  }

  .more {
    flex: none;
    height: 18px;
    padding: 0 6px;
    color: var(--pn-text-subtle);
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
  }

  /* 작은 칸: 날짜는 가운데에 두고 항목은 색 점으로만 보인다. */
  .compact .cell {
    align-items: center;
    gap: 0;
    padding: 2px 0 0;
  }

  .compact .cell-head {
    height: 21px;
    padding-left: 0;
  }

  .compact .num {
    font-size: 12.5px;
  }

  .dots {
    display: flex;
    flex: none;
    gap: 2px;
  }

  .dot {
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--pn-accent);
  }

  .dot.done {
    opacity: 0.4;
  }

  /* 고른 날의 목록이다. 시안의 오른쪽 카드다. */
  .panel {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    border: 1px solid var(--pn-border);
    border-radius: 16px;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
  }

  /* 폭은 스크립트가 정한다(boardLayout.ts). 가장 좁을 때도 아래의 더하기 줄에서 "Todo 추가"가 잘리지 않는다. */
  [data-layout="side"] aside.panel {
    flex: none;
    width: clamp(256px, 30%, 300px);
  }

  .panel-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 12px 10px 8px 16px;
  }

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .panel.day h2 {
    font-size: 17px;
  }

  .menu-anchor {
    position: relative;
    flex: none;
  }

  .panel-list {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 8px 6px;
  }

  /* 범례는 목록과 입력 줄 사이의 오른쪽 끝에 작게 놓는다. */
  .panel-legend,
  .agenda-legend {
    display: flex;
    flex: none;
    justify-content: flex-end;
  }

  .panel-legend {
    padding: 0 16px 6px;
  }

  .agenda-legend {
    padding: 0 6px 4px;
  }

  .quick {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    margin: 0 8px 8px;
    padding: 4px 4px 4px 5px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-app-pane);
  }

  /* 더할 종류의 묶음이다. 줄의 바탕과 겹치지 않게 흰 바탕에 놓는다. */
  .quick > :global(.segmented) {
    background: var(--pn-surface);
  }

  .quick-input {
    flex: 1;
    box-sizing: border-box;
    min-width: 0;
    height: 30px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
  }

  .quick-input::placeholder {
    color: var(--pn-text-secondary);
  }

  .quick-input:focus-visible {
    box-shadow: inset 0 -1.5px 0 var(--pn-accent);
  }

  /* 목록 보기다. 항목이 있는 날을 위에서부터 놓는다. */
  .agenda {
    gap: 2px;
    padding: 10px 10px 10px 6px;
    overflow-y: auto;
  }

  .agenda-day {
    display: flex;
    flex: none;
    align-items: flex-start;
    gap: 6px;
    padding: 4px 0;
    border-radius: var(--pn-radius-md);
    transition: background-color 180ms var(--pn-ease-soft);
  }

  .agenda-day.picked {
    background: var(--pn-app-pane);
  }

  .agenda-date {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    width: 112px;
    min-height: 36px;
    padding: 6px 4px 0 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .agenda-num {
    font-size: 18px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .agenda-week {
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-weight: 600;
  }

  .agenda-date .today-badge {
    align-self: center;
  }

  .agenda-items {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .agenda-empty {
    margin: 0;
    padding: 12px 14px;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
  }
</style>
