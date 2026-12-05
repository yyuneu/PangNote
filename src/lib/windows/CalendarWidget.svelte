<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import Move from "@lucide/svelte/icons/move";
  import Pin from "@lucide/svelte/icons/pin";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import { onMount, untrack } from "svelte";

  import { CalendarData } from "../calendar/calendarData.svelte";
  import DayList from "../calendar/DayList.svelte";
  import EventDialog from "../calendar/EventDialog.svelte";
  import { dayItemsOf, type DialogTarget } from "../calendar/items";
  import MiniMonth from "../calendar/MiniMonth.svelte";
  import WidgetAppearancePanel from "../calendar/WidgetAppearancePanel.svelte";
  import {
    appearanceStyle,
    DEFAULT_APPEARANCE,
    parseAppearance,
    serializeAppearance,
    WIDGET_KEY,
    WIDGET_TYPES,
    type WidgetAppearance,
  } from "../calendar/widgetAppearance";
  import type { DateString } from "../editor/dday";
  import {
    expandWidgetWindow,
    markWidgetWindowClosed,
    resizeWidgetWindow,
    restoreWidgetWindow,
    saveWidgetWindowGeometry,
    setWidgetWindowPinned,
    widgetWindowState,
  } from "../ipc/calendar";
  import {
    describeError,
    getSetting,
    getTaskbarPolicy,
    openMainWindow,
    openNoteWindow,
    setSetting,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import { fadeIn, popIn, popOut, springPop } from "../motion/transitions";
  import { resolveAppShortcut } from "../shortcuts";
  import { setIconPolicy } from "../theme/icons";
  import { currentTheme } from "../theme/store";
  import { dayLabel, monthGrid, shortDayLabel, yearMonthOf } from "../ui/calendar";
  import { dragRegion } from "../ui/dragRegion";
  import { revealWhenReady } from "./reveal";

  /** 창을 옮기거나 크기를 바꾼 뒤 위치를 저장하기까지 기다리는 시간이다. 메모 창과 같다. */
  const GEOMETRY_SAVE_DELAY = 600;
  /** 모양을 바꾼 뒤 저장하기까지 기다리는 시간이다. 색을 끄는 동안의 값은 저장하지 않는다. */
  const APPEARANCE_SAVE_DELAY = 400;
  /** 일정 창이 사라지는 시간이다. 그 뒤에 창을 원래 크기로 되돌린다. */
  const DIALOG_OUT_DELAY = 180;
  /** 주는 월요일부터 놓는다. 캘린더 화면과 같다. */
  const WEEK_START = 1;

  const appWindow = getCurrentWindow();
  // 창이 투명하므로 문서의 바탕을 칠하지 않는다. 바탕은 위젯이 불투명도와 함께 칠한다.
  document.documentElement.dataset.window = "widget";

  let appearance = $state<WidgetAppearance>({ ...DEFAULT_APPEARANCE });
  /** 다른 창 위에 항상 표시하는지 여부다. */
  let pinned = $state(false);
  let panelOpen = $state(false);
  const data = new CalendarData();
  /** 달력에서 고른 날짜다. 보이는 달도 이 날짜가 정한다. */
  let selected = $state<DateString>(data.today);
  let dialog = $state<DialogTarget | null>(null);
  /** 일정 창을 띄우느라 창을 키워 둔 동안이다. 커진 창에 맞춰 늘어난 위젯이 보이지 않게 숨긴다. */
  let roomy = $state(false);
  /** 창을 키우고 되돌리는 일을 차례로 처리한다. 빠르게 열고 닫아도 마지막 상태로 끝난다. */
  let roomQueue: Promise<void> = Promise.resolve();
  let error = $state<string | null>(null);
  let pinButton = $state<HTMLButtonElement | null>(null);

  /** 저장된 모양을 읽었는지 여부다. 읽기 전에는 저장하지 않는다. */
  let ready = false;
  /** 마지막으로 저장한 값이다. 같은 값은 다시 저장하지 않는다. */
  let saved = serializeAppearance(DEFAULT_APPEARANCE);
  let appearanceTimer: ReturnType<typeof setTimeout> | undefined;
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  const tokens = $derived(appearanceStyle(appearance));
  const type = $derived(appearance.type);
  const today = $derived(data.today);
  /** 일정 창이 열려 있는지다. 열려 있는 동안에는 창이 비치지 않게 해 글자를 읽기 쉽게 한다. */
  const modal = $derived(dialog !== null);
  /** 목록에 보이는 날이다. 오늘 중심형은 늘 오늘이고, 기본형은 달력에서 고른 날이다. */
  const listDate = $derived(type === "today" ? today : selected);
  const listItems = $derived(dayItemsOf(data.byDate, listDate));
  /** 기본형의 목록 머리글이다. 시안처럼 오늘은 "오늘 (12월 18일)"로 쓴다. */
  const listTitle = $derived.by(() => {
    if (selected !== today) return dayLabel(selected);
    const [, month, day] = today.split("-").map(Number);
    return `오늘 (${month}월 ${day}일)`;
  });

  // 보이는 달의 여섯 주를 조회한다. 오늘 중심형은 오늘이 든 달을 조회한다.
  $effect(() => {
    const range = monthGrid(yearMonthOf(`${listDate.slice(0, 7)}-01`), WEEK_START);
    untrack(() => data.setRange(range[0].date, range[range.length - 1].date));
  });

  // 위젯 창은 작아서 일정 창이 들어가지 않는다. 일정 창이 떠 있는 동안만 창을 키우고 닫으면 되돌린다.
  // 키우지 못해도 일정 창은 창 전체를 채워 스크롤로 쓸 수 있다.
  $effect(() => {
    const open = modal;
    untrack(() => {
      roomQueue = roomQueue
        .then(async () => {
          if (open) {
            roomy = true;
            await expandWidgetWindow();
            return;
          }
          if (roomy) await new Promise((resolve) => setTimeout(resolve, DIALOG_OUT_DELAY));
          await restoreWidgetWindow();
        })
        .catch(() => {
          // 창의 크기를 바꾸지 못해도 화면은 그대로 쓸 수 있다
        })
        .then(() => {
          if (!open) roomy = false;
        });
    });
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

  // 보기, 투명도, 색이 바뀌면 잠시 뒤에 저장한다.
  $effect(() => {
    const json = serializeAppearance(appearance);
    // 저장된 값으로 돌아왔으면 기다리던 저장도 취소한다. 지나간 값이 저장되지 않게 한다.
    clearTimeout(appearanceTimer);
    if (!ready || json === saved) return;
    appearanceTimer = setTimeout(() => void persist(json), APPEARANCE_SAVE_DELAY);
  });

  async function persist(json: string): Promise<void> {
    try {
      await setSetting(WIDGET_KEY, json);
      saved = json;
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  /** 기다리는 중인 모양 저장을 바로 마친다. */
  async function flushAppearance(): Promise<void> {
    clearTimeout(appearanceTimer);
    const json = serializeAppearance(appearance);
    if (ready && json !== saved) await persist(json);
  }

  /**
   * 모양을 바꾼다. 종류를 바꾸면 창을 그 종류의 크기로 맞추고 오늘로 돌아온다.
   * 크기를 맞추지 못해도 종류는 바뀌며, 사용자가 창의 크기를 직접 조절할 수 있다.
   */
  function changeAppearance(next: WidgetAppearance): void {
    const changed = next.type !== appearance.type;
    appearance = next;
    if (!changed) return;
    selected = data.today;
    const size = WIDGET_TYPES.find((option) => option.value === next.type);
    if (size) void resizeWidgetWindow(size.width, size.height).catch(() => {});
  }

  function openNew(date: DateString): void {
    dialog = { type: "new", date, kind: "task" };
  }

  async function togglePin(): Promise<void> {
    const next = !pinned;
    try {
      await setWidgetWindowPinned(next);
      pinned = next;
      // 고정하면 핀이 통통 튄다.
      if (next) springPop(pinButton?.querySelector("svg"), 0.4);
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  async function run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  function scheduleGeometrySave(): void {
    clearTimeout(geometryTimer);
    geometryTimer = setTimeout(() => {
      // 위치 저장의 실패는 알리지 않는다. 다음 이동 때 다시 저장한다.
      void saveWidgetWindowGeometry().catch(() => {});
    }, GEOMETRY_SAVE_DELAY);
  }

  /** 사용자가 창을 닫을 때 모양과 마지막 위치를 저장하고 다음 실행 때 다시 열지 않도록 기록한다. */
  async function beforeClose(): Promise<void> {
    clearTimeout(geometryTimer);
    await flushAppearance();
    // 일정 창을 띄운 채 닫히면 키워 둔 크기를 먼저 되돌린다. 다음에 열 때 원래 크기로 열린다.
    await restoreWidgetWindow().catch(() => {});
    await saveWidgetWindowGeometry().catch(() => {});
    await markWidgetWindowClosed().catch(() => {});
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = resolveAppShortcut(event);
    if (action === null) return;
    // 위젯에는 편집기가 없어 닫기만 쓴다. 나머지 단축키는 웹뷰의 기본 동작(인쇄, 페이지 저장)이 나오지 않게 막기만 한다.
    event.preventDefault();
    if (action !== "close-window" || event.repeat || modal) return;
    void appWindow.close();
  }

  onMount(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    function keep(registration: Promise<() => void>): void {
      void registration
        .then((stop) => {
          if (disposed) stop();
          else stops.push(stop);
        })
        .catch(() => {});
    }

    const loaded = Promise.allSettled([
      getSetting(WIDGET_KEY).then((value) => {
        if (disposed) return;
        const stored = parseAppearance(value);
        saved = serializeAppearance(stored);
        appearance = stored;
      }),
      widgetWindowState().then((state) => {
        if (!disposed) pinned = state.pinned;
      }),
    ]).then(() => {
      ready = true;
    });

    keep(appWindow.onMoved(scheduleGeometrySave));
    keep(appWindow.onResized(scheduleGeometrySave));
    keep(appWindow.onCloseRequested(beforeClose));
    // 백업으로 되돌리면 저장된 모양과 일정이 모두 바뀐다. 화면을 다시 불러온다.
    keep(listen("data-restored", () => location.reload()));
    // 작업 표시줄 설정에 따라 큰 아이콘이 달라진다. 설정을 바꾸면 다시 그린다.
    void getTaskbarPolicy()
      .then((policy) => {
        if (!disposed) return setIconPolicy(policy, currentTheme());
      })
      .catch(() => {});
    keep(
      listen<TaskbarPolicy>("taskbar-policy-changed", (event) => {
        void setIconPolicy(event.payload, currentTheme()).catch(() => {});
      }),
    );
    window.addEventListener("keydown", onKeydown);
    void revealWhenReady(loaded);
    const stopData = data.mount();

    return () => {
      disposed = true;
      stopData();
      clearTimeout(geometryTimer);
      clearTimeout(appearanceTimer);
      window.removeEventListener("keydown", onKeydown);
      for (const stop of stops) stop();
    };
  });
</script>

{#snippet addButton(date: DateString)}
  <button type="button" class="add-link" onclick={() => openNew(date)}>
    <Plus size={15} />
    일정 추가
  </button>
{/snippet}

{#snippet dayList()}
  <DayList
    items={listItems}
    empty={listDate === today ? "오늘은 비어 있어요." : "이 날은 비어 있어요."}
    ontoggle={(item) => void data.toggleTask(item)}
    onopen={(item) => (dialog = { type: "edit", item })}
  />
{/snippet}

<!-- 바탕화면에 띄워 두는 캘린더다. 머리띠를 끌어 옮기고, 메모 관리 창과 같은 일정과 할 일을 보여 준다. 시안의 세 종류 가운데 하나로 보인다. -->
<div class="widget" class:away={roomy} data-type={type} style={tokens} style:opacity={appearance.opacity / 100}>
  <header class="strip" use:dragRegion>
    {#if type === "today"}
      <span class="title"><CalendarDays size={18} /> {shortDayLabel(today)}</span>
    {/if}
    <div class="right">
      <button
        type="button"
        class="strip-button"
        bind:this={pinButton}
        aria-label="항상 위에 고정"
        aria-pressed={pinned}
        title={pinned ? "고정 해제" : "항상 위에 고정"}
        onclick={togglePin}
      >
        <Pin size={15} fill={pinned ? "currentColor" : "none"} />
      </button>
      <!-- 시안의 옮기기 표시다. 머리띠 전체를 끌 수 있으므로 버튼이 아니라 손잡이 표시로만 둔다. -->
      <span class="grip" aria-hidden="true"><Move size={15} /></span>
      <div class="appearance">
        <button
          type="button"
          class="strip-button"
          aria-label="위젯 종류와 모양"
          aria-haspopup="dialog"
          aria-expanded={panelOpen}
          title="위젯 종류와 모양"
          onclick={() => (panelOpen = !panelOpen)}
        >
          <Ellipsis size={17} />
        </button>
        {#if panelOpen}
          <WidgetAppearancePanel
            {appearance}
            onchange={changeAppearance}
            onopenmain={() => void run(openMainWindow)}
            onclose={() => (panelOpen = false)}
          />
        {/if}
      </div>
      <button type="button" class="strip-button" aria-label="닫기" title="닫기" onclick={() => void appWindow.close()}>
        <X size={16} />
      </button>
    </div>
  </header>

  {#if error ?? data.error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error ?? data.error}</p>
  {/if}

  {#if type === "basic"}
    <!-- 기본형: 달력과 고른 날의 목록을 나란히 둔다. 좁으면 위아래로 둔다. -->
    <div class="basic" in:fadeIn>
      <section class="card month" aria-label="달력">
        <MiniMonth
          {selected}
          {today}
          byDate={data.byDate}
          weekStart={WEEK_START}
          onselect={(date) => (selected = date)}
          onopen={openNew}
        />
      </section>
      <section class="card day" aria-label={`${dayLabel(selected)}의 할 일과 일정`}>
        <!-- 시안의 기본형에는 목록 아래의 추가 버튼이 없다. 머리글 끝의 작은 버튼으로 더한다. -->
        <div class="day-head">
          <h2>{listTitle}</h2>
          <button type="button" class="strip-button" aria-label="일정 추가" title="일정 추가" onclick={() => openNew(selected)}>
            <Plus size={16} />
          </button>
        </div>
        {@render dayList()}
      </section>
    </div>
  {:else if type === "today"}
    <!-- 오늘 중심형: 오늘의 할 일과 일정만 둔다. -->
    <section class="today" aria-label="오늘의 할 일과 일정" in:fadeIn>
      {@render dayList()}
      {@render addButton(today)}
    </section>
  {:else}
    <!-- 미니형: 월간 달력만 둔다. 날짜를 두 번 누르면 그 날에 일정을 더한다. -->
    <section class="mini" aria-label="달력" in:fadeIn>
      <MiniMonth
        {selected}
        {today}
        byDate={data.byDate}
        weekStart={WEEK_START}
        heading="month"
        onselect={(date) => (selected = date)}
        onopen={openNew}
      />
    </section>
  {/if}
</div>

{#if dialog}
  <EventDialog
    target={dialog}
    {today}
    onclose={() => (dialog = null)}
    onchanged={data.scheduleReload}
    onopennote={(id) => void run(() => openNoteWindow(id))}
  />
{/if}

<style>
  :global(html[data-window="widget"]),
  :global(html[data-window="widget"] body) {
    background: transparent;
  }

  /* 창에 그리는 것은 모두 둥근 모서리 안에 든다. 창 전체를 덮는 일정 창과 그 바탕도 모서리가 잘린다. */
  :global(html[data-window="widget"] body) {
    border-radius: 18px;
    contain: paint;
  }

  .widget.away {
    visibility: hidden;
  }

  /*
   * 창 전체가 같은 정도로 비친다. 색을 정했으면 이 요소에 준 변수가 안의 화면에 그대로 쓰인다.
   * 시안처럼 모서리가 둥근 카드이며 바탕은 위에서 아래로 옅어진다. 종류에 따른 배치는 창의 크기를 보고 정한다.
   */
  .widget {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    overflow: hidden;
    border: 1px solid var(--pn-border);
    border-radius: 18px;
    background: linear-gradient(170deg, var(--pn-app-selected) 0%, var(--pn-bg) 46%);
    color: var(--pn-text);
    container-type: size;
    transition: opacity 200ms var(--pn-ease-soft);
    animation: widget-in 320ms var(--pn-ease-soft) backwards;
  }

  @keyframes widget-in {
    from {
      opacity: 0;
    }
  }

  .strip {
    display: flex;
    flex: none;
    align-items: center;
    height: 36px;
    padding: 0 8px 0 16px;
    user-select: none;
  }

  /* 미니형은 달 이름의 줄이 머리글이다. 머리띠는 낮게 두어 달력의 자리를 넓힌다. */
  [data-type="mini"] .strip {
    height: 28px;
  }

  [data-type="today"] .strip {
    height: 44px;
  }

  /* 오늘 중심형의 날짜다. 시안의 "12.18 금"이다. */
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 16px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
  }

  .title > :global(svg) {
    flex: none;
    color: var(--pn-accent-text);
  }

  .right {
    display: flex;
    flex: none;
    gap: 2px;
    margin-left: auto;
  }

  .appearance {
    display: flex;
  }

  .grip {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    color: var(--pn-accent-text);
    cursor: move;
  }

  /*
   * 미니형은 시안처럼 달력만 보인다. 머리띠의 버튼은 창에 마우스를 올리거나 키보드로 들어왔을 때 나타난다.
   * 자리는 늘 차지하고 있어 나타나도 달력이 움직이지 않는다.
   */
  [data-type="mini"] .right {
    opacity: 0;
    transition: opacity 180ms var(--pn-ease-soft);
  }

  [data-type="mini"]:hover .right,
  [data-type="mini"] .right:focus-within,
  [data-type="mini"] .right:has([aria-expanded="true"]) {
    opacity: 1;
  }

  .strip-button {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-accent-text);
    cursor: pointer;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .strip-button > :global(svg) {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .strip-button:hover {
    background: var(--pn-hover);
  }

  .strip-button:hover > :global(svg) {
    scale: 1.08;
  }

  .strip-button:active > :global(svg) {
    scale: 0.9;
  }

  .strip-button[aria-pressed="true"],
  .strip-button[aria-expanded="true"] {
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
  }

  .error {
    flex: none;
    margin: 0 10px 6px;
    padding: 8px 12px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }

  /* 안쪽의 흰 카드다. */
  .card {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    border-radius: 14px;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
  }

  .basic {
    display: flex;
    flex: 1;
    gap: 10px;
    min-height: 0;
    padding: 0 12px 12px;
  }

  .card.month {
    flex: 1.2 1 0;
    padding: 6px 10px 8px;
  }

  .card.day {
    flex: 1 1 0;
    padding: 8px 6px 8px;
  }

  .day-head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 4px 4px 10px;
  }

  .day-head .strip-button {
    flex: none;
    color: var(--pn-text-subtle);
  }

  h2 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 13.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 좁은 창에서는 달력을 위에, 목록을 아래에 둔다. 낮기까지 하면 달력만 남긴다. */
  @container (max-width: 430px) {
    .basic {
      flex-direction: column;
    }

    .card.month {
      flex: none;
      height: 232px;
    }
  }

  @container (max-width: 430px) and (max-height: 400px) {
    .card.month {
      flex: 1;
      height: auto;
    }

    .card.day {
      display: none;
    }
  }

  .today {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 10px 8px;
  }

  /* 시안처럼 추가 버튼이 목록 바로 아래에 온다. 목록이 길면 목록만 스크롤된다. */
  .today > :global(.list) {
    flex: 0 1 auto;
  }

  .mini {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 14px 10px;
  }

  /* 시안의 "+ 일정 추가"다. 목록 아래 가운데에 글자로만 둔다. */
  .add-link {
    display: inline-flex;
    flex: none;
    align-items: center;
    align-self: center;
    justify-content: center;
    gap: 4px;
    height: 30px;
    margin-top: 2px;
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
      background-color 180ms var(--pn-ease-soft),
      color 180ms var(--pn-ease-soft);
  }

  .add-link:hover {
    background: var(--pn-hover);
    color: var(--pn-accent-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .widget {
      animation: none;
      transition: none;
    }
  }
</style>
