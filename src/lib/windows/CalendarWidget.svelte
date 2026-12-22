<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import Pin from "@lucide/svelte/icons/pin";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import { onMount, tick, untrack } from "svelte";

  import { t } from "../i18n";
  import { monthDayText } from "../i18n/dates";
  import { followLanguage, reloadWindow } from "../i18n/reload";
  import { CalendarData } from "../calendar/calendarData.svelte";
  import DayLegend from "../calendar/DayLegend.svelte";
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
    type WidgetType,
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
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { popIn, popOut, springPop } from "../motion/transitions";
  import { resolveAppShortcut } from "../shortcuts";
  import { setIconPolicy, setWidgetIconColors } from "../theme/icons";
  import { currentTheme } from "../theme/store";
  import { dayLabel, monthGrid, shortDayLabel, yearMonthOf } from "../ui/calendar";
  import { EASE_SOFT } from "../motion/ease";
  import { dragRegion } from "../ui/dragRegion";
  import ResizeGrips from "../ui/ResizeGrips.svelte";
  import type { Settled } from "../ipc/update";
  import UpdateNotice from "../ui/UpdateNotice.svelte";
  import { revealWhenReady } from "./reveal";

  let {
    helpOpen,
    onhelp,
  }: {
    /** 사용법 안내가 열려 있으면 이 창의 단축키를 쓰지 않는다. */
    helpOpen: boolean;
    onhelp: () => void;
  } = $props();

  /** 창을 옮기거나 크기를 바꾼 뒤 위치를 저장하기까지 기다리는 시간이다. 메모 창과 같다. */
  const GEOMETRY_SAVE_DELAY = 600;
  /** 모양을 바꾼 뒤 저장하기까지 기다리는 시간이다. 색을 끄는 동안의 값은 저장하지 않는다. */
  const APPEARANCE_SAVE_DELAY = 400;
  /** 일정 창이 사라지는 시간이다. 그 뒤에 창을 원래 크기로 되돌린다. */
  const DIALOG_OUT_DELAY = 180;
  /** 미니형의 모서리 손잡이다. 닫기 버튼이 창의 오른쪽 위 끝에서 9px 안에 있어 기본 크기면 버튼을 가린다. */
  const MINI_GRIP_CORNER = 9;
  /** 주는 월요일부터 놓는다. 캘린더 화면과 같다. */
  const WEEK_START = 1;
  /** 종류를 바꿀 때 위젯이 사라지는 시간과 다시 나타나는 시간이다. */
  const SWITCH_OUT = 140;
  const SWITCH_IN = 300;
  /** app.css의 --pn-ease-soft와 같은 곡선이다. */
  const SOFT_EASING = EASE_SOFT;

  const appWindow = getCurrentWindow();
  // 창이 투명하므로 문서의 바탕을 칠하지 않는다. 바탕은 위젯이 불투명도와 함께 칠한다.
  document.documentElement.dataset.window = "widget";

  let appearance = $state<WidgetAppearance>({ ...DEFAULT_APPEARANCE });
  /** 화면에 보이는 종류다. 고른 종류(`appearance.type`)로 바꾸는 동안에는 이전 종류가 남아 있다. */
  let type = $state<WidgetType>(DEFAULT_APPEARANCE.type);
  let frame = $state<HTMLElement | null>(null);
  /** 종류를 바꾸는 중인지다. 바꾸는 동안 또 고른 종류는 같은 흐름이 이어서 처리한다. */
  let switching = false;
  /** 다른 창 위에 항상 표시하는지 여부다. */
  let pinned = $state(false);
  let panelOpen = $state(false);

  // F1로 사용법 안내를 열면 모양 판을 닫는다. 판이 안내 아래에 남아 Esc를 함께 받지 않게 한다.
  $effect(() => {
    if (helpOpen) panelOpen = false;
  });

  const data = new CalendarData();
  /** 달력에서 고른 날짜다. 보이는 달도 이 날짜가 정한다. */
  let selected = $state<DateString>(data.today);
  let dialog = $state<DialogTarget | null>(null);
  /** 일정 창을 열기 전에 포커스가 있던 요소다. 닫은 뒤 그 자리로 돌려준다. */
  let opener: HTMLElement | null = null;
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
  /** 저장된 모양을 읽었는지다. 읽지 못한 채 저장하면 저장해 둔 색을 기본값으로 덮어쓴다. */
  let appearanceLoaded = false;
  let appearanceTimer: ReturnType<typeof setTimeout> | undefined;
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  const tokens = $derived(appearanceStyle(appearance));
  const today = $derived(data.today);
  /** 일정 창이 열려 있는지다. 열려 있는 동안에는 위젯 대신 일정 창이 창 전체를 채운다. */
  const modal = $derived(dialog !== null);
  /** 목록에 보이는 날이다. 오늘 중심형은 늘 오늘이고, 기본형은 달력에서 고른 날이다. */
  const listDate = $derived(type === "today" ? today : selected);
  const listItems = $derived(dayItemsOf(data.byDate, listDate));
  /** 기본형의 목록 머리글이다. 시안처럼 오늘은 "오늘 (12월 18일)"로 쓴다. */
  const listTitle = $derived.by(() => {
    if (selected !== today) return dayLabel(selected);
    const [, month, day] = today.split("-").map(Number);
    return t("오늘 ({0})", monthDayText(month, day));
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
        .then(async () => {
          if (open) return;
          roomy = false;
          // 위젯이 다시 보인 뒤에야 포커스를 줄 수 있다
          await tick();
          restoreFocus();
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

  // 위젯에 정한 색이 바뀌면 창과 바로가기의 아이콘을 다시 그린다. 저장된 모양을 읽은 뒤부터다.
  $effect(() => {
    const colors = $state.snapshot(appearance.colors);
    if (ready) setWidgetIconColors(colors, currentTheme());
  });

  async function persist(json: string): Promise<void> {
    if (!appearanceLoaded) {
      error = t("위젯 모양을 불러오지 못해 바꾼 모양을 저장하지 않았어요. 위젯을 다시 열어 주세요.");
      return;
    }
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

  async function settleForUpdate(): Promise<Settled> {
    if (modal) return "draft";
    await flushAppearance();
    return !ready || serializeAppearance(appearance) === saved ? "ready" : "unsaved";
  }

  /** 모양을 바꾼다. 고른 종류는 판에 바로 표시되고, 화면은 움직임과 함께 따라 바뀐다. */
  function changeAppearance(next: WidgetAppearance): void {
    appearance = next;
    if (next.type !== type) void switchType();
  }

  /** 끝나지 않을 수 있는 기다림에 한도를 둔다. 창이 가려져 움직임이 멈춰도 종류는 바뀐다. */
  function within(work: Promise<unknown>, limit: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, limit);
      const done = (): void => {
        clearTimeout(timer);
        resolve();
      };
      work.then(done, done);
    });
  }

  /**
   * 보이는 종류를 고른 종류로 바꾼다. 창을 그 종류의 크기로 맞추고 오늘로 돌아온다.
   * 배치와 창의 크기가 한꺼번에 바뀌므로 위젯을 잠깐 감춘 사이에 바꾸고 다시 나타나게 한다.
   * 크기를 맞추지 못해도 종류는 바뀌며, 사용자가 창의 크기를 직접 조절할 수 있다.
   */
  async function switchType(): Promise<void> {
    if (switching) return;
    switching = true;
    const element = frame;
    const animated = element !== null && typeof element.animate === "function" && !prefersReducedMotion();
    const hidden = { opacity: 0, transform: "scale(0.97)" };
    const out = animated
      ? element.animate([hidden], { duration: SWITCH_OUT, easing: SOFT_EASING, fill: "forwards" })
      : null;
    try {
      if (out) await within(out.finished, SWITCH_OUT + 120);
      while (type !== appearance.type) {
        const next = appearance.type;
        type = next;
        selected = data.today;
        const size = WIDGET_TYPES.find((option) => option.value === next);
        if (size) await resizeWidgetWindow(size.width, size.height).catch(() => {});
      }
      // 새 배치가 창의 새 크기로 그려진 뒤에 나타난다.
      await tick();
      await within(new Promise((resolve) => requestAnimationFrame(resolve)), 120);
    } finally {
      out?.cancel();
      switching = false;
    }
    // 새 배치를 기다리는 사이에 다른 종류를 골랐으면 그 종류로 다시 바꾼다. 화면과 저장되는 종류가 어긋나지 않는다.
    if (type !== appearance.type) return switchType();
    if (animated) element.animate([hidden, {}], { duration: SWITCH_IN, easing: SOFT_EASING });
  }

  function openDialog(target: DialogTarget): void {
    if (dialog === null) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog = target;
  }

  function openNew(date: DateString): void {
    openDialog({ type: "new", date, kind: "task" });
  }

  /**
   * 일정 창을 닫은 뒤 연 자리로 포커스를 돌려준다. 키보드로 쓰던 자리를 잃지 않는다.
   * 그 자리가 사라졌으면(지운 일정의 줄) 고른 날짜나 일정 추가 버튼으로 간다.
   */
  function restoreFocus(): void {
    if (dialog !== null) return;
    const target = opener;
    opener = null;
    const next = target?.isConnected
      ? target
      : frame?.querySelector<HTMLElement>('.grid [tabindex="0"], .add-link, [data-help="cal-add"]');
    next?.focus({ preventScroll: true });
  }

  async function togglePin(): Promise<void> {
    const next = !pinned;
    try {
      await setWidgetWindowPinned(next);
      pinned = next;
      // 고정하면 핀이 스프링 곡선으로 커졌다가 돌아온다.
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
    if (action !== "close-window" || event.repeat || modal || helpOpen) return;
    void appWindow.close();
  }

  onMount(() => {
    let disposed = false;
    // 사용자가 새로 띄운 위젯은 주소에 표시가 붙어 온다. 표시는 한 번만 쓴다. 화면을 다시 불러와도 고른 종류가 남는다.
    const address = new URL(location.href);
    const fresh = address.searchParams.get("start") === "basic";
    if (fresh) {
      address.searchParams.delete("start");
      history.replaceState(null, "", address);
    }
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
        appearanceLoaded = true;
        // 새로 띄운 위젯은 기본형으로 시작한다. 창도 기본형의 크기로 열려 있다. 투명도와 색은 그대로 둔다.
        appearance = fresh ? { ...stored, type: DEFAULT_APPEARANCE.type } : stored;
        type = appearance.type;
      }),
      widgetWindowState().then((state) => {
        if (!disposed) pinned = state.pinned;
      }),
    ]).then(() => {
      ready = true;
      // 저장된 색을 읽었으므로 아이콘을 위젯의 색으로 그린다.
      if (!disposed) setWidgetIconColors($state.snapshot(appearance.colors), currentTheme());
      // 기본형으로 바꿔 시작했으면 그 종류를 저장한다. 다음 실행 때 창의 크기와 종류가 어긋나지 않는다.
      if (fresh) void flushAppearance();
    });

    keep(appWindow.onMoved(scheduleGeometrySave));
    keep(appWindow.onResized(scheduleGeometrySave));
    keep(appWindow.onCloseRequested(beforeClose));
    keep(followLanguage(settleForUpdate));
    // 백업으로 되돌리면 저장된 모양과 일정이 모두 바뀐다. 화면을 다시 불러온다.
    keep(listen("data-restored", () => void reloadWindow()));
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
  <button type="button" class="add-link" data-help="cal-add" onclick={() => openNew(date)}>
    <Plus size={15} />
    {t("일정 추가")}
  </button>
{/snippet}

{#snippet dayList()}
  <DayList
    items={listItems}
    empty={listDate === today ? t("오늘은 비어 있어요.") : t("이날은 비어 있어요.")}
    ontoggle={(item) => void data.toggleTask(item)}
    onopen={(item) => openDialog({ type: "edit", item })}
  />
{/snippet}

<!--
  바탕화면에 띄워 두는 캘린더다. 메모 관리 창과 같은 일정과 Todo를 보여 준다. 시안의 세 종류 가운데 하나로 보인다.
  버튼과 목록이 아닌 곳은 어디든 끌어 창을 옮긴다.
-->
<div
  class="widget"
  data-help-frame
  class:away={roomy}
  data-type={type}
  style={tokens}
  style:opacity={appearance.opacity / 100}
  bind:this={frame}
  use:dragRegion
>
  <!-- 머리띠는 버튼의 자리만 잡는다. 기본형에서는 달력 카드의 탭이 이 높이까지 올라온다. -->
  <header class="strip" data-help-bar="calendar">
    {#if type === "today"}
      <span class="title"><CalendarDays size={20} /> {shortDayLabel(today)}</span>
    {/if}
    <div class="tools">
      <button
        type="button"
        class="strip-button"
        data-help="pin"
        bind:this={pinButton}
        aria-label={t("항상 위에 고정")}
        aria-pressed={pinned}
        title={pinned ? t("고정 해제") : t("항상 위에 고정")}
        onclick={togglePin}
      >
        <Pin size={16} fill={pinned ? "currentColor" : "none"} />
      </button>
      <div class="appearance">
        <button
          type="button"
          class="strip-button"
          data-help="widget-more"
          aria-label={t("위젯 종류와 모양")}
          aria-haspopup="dialog"
          aria-expanded={panelOpen}
          title={t("위젯 종류와 모양")}
          onclick={() => (panelOpen = !panelOpen)}
        >
          <Ellipsis size={18} />
        </button>
        {#if panelOpen}
          <WidgetAppearancePanel
            {appearance}
            onchange={changeAppearance}
            onopenmain={() => void run(openMainWindow)}
            {onhelp}
            onclose={() => (panelOpen = false)}
          />
        {/if}
      </div>
      <button type="button" class="strip-button" aria-label={t("닫기")} title={t("닫기")} onclick={() => void appWindow.close()}>
        <X size={16} />
      </button>
    </div>
  </header>

  {#if error ?? data.error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error ?? data.error}</p>
  {/if}

  {#if type === "basic"}
    <!-- 기본형: 달력과 고른 날의 목록을 나란히 둔다. 좁으면 위아래로 둔다. 달 이름은 달력 카드 위로 솟은 탭에 놓인다. -->
    <div class="basic">
      <section class="card month" aria-label={t("달력")}>
        <MiniMonth
          {selected}
          {today}
          byDate={data.byDate}
          weekStart={WEEK_START}
          heading="tab"
          onselect={(date) => (selected = date)}
          onopen={openNew}
        />
      </section>
      <section class="card day" aria-label={t("{0}의 Todo와 일정", dayLabel(selected))}>
        <!-- 시안의 기본형에는 목록 아래의 추가 버튼이 없다. 머리글 끝의 작은 버튼으로 더한다. -->
        <div class="day-head">
          <h2>{listTitle}</h2>
          <button
            type="button"
            class="strip-button"
            data-help="cal-add"
            aria-label={t("일정 추가")}
            title={t("일정 추가")}
            onclick={() => openNew(selected)}
          >
            <Plus size={16} />
          </button>
        </div>
        {@render dayList()}
        <div class="day-foot"><DayLegend /></div>
      </section>
    </div>
  {:else if type === "today"}
    <!-- 오늘 중심형: 오늘의 Todo와 일정만 둔다. -->
    <section class="today" aria-label={t("오늘의 Todo와 일정")}>
      {@render dayList()}
      <div class="today-foot">
        {@render addButton(today)}
        <DayLegend />
      </div>
    </section>
  {:else}
    <!-- 미니형: 월간 달력만 둔다. 날짜를 두 번 누르면 그 날에 일정을 더한다. -->
    <section class="mini" aria-label={t("달력")}>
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

  <UpdateNotice away={modal || roomy || panelOpen || helpOpen} settle={settleForUpdate} />
</div>

<!-- 둥근 모서리 밖의 투명한 자리까지 잡히도록 틀 밖에 둔다. -->
<ResizeGrips corner={type === "mini" ? MINI_GRIP_CORNER : undefined} />

<!-- 창은 대상을 처음에만 읽는다. 닫히는 동안 다른 대상을 열면 닫히던 창을 되살리지 않고 새로 만든다. -->
{#if dialog}
  {#key dialog}
    <EventDialog
      target={dialog}
      {today}
      onclose={() => (dialog = null)}
      onchanged={data.scheduleReload}
      onlateerror={(message) => data.showActionError(message)}
      onopennote={(id) => void run(() => openNoteWindow(id))}
    />
  {/key}
{/if}

<style>
  :global(html[data-window="widget"]),
  :global(html[data-window="widget"] body) {
    background: transparent;
  }

  /* 창에 그리는 것은 모두 둥근 모서리 안에 든다. 창 전체를 덮는 일정 창과 그 바탕도 모서리가 잘린다. */
  :global(html[data-window="widget"] body) {
    border-radius: 28px;
    contain: paint;
  }

  .widget.away {
    visibility: hidden;
  }

  /*
   * 창 전체가 같은 정도로 비친다. 색을 정했으면 이 요소에 준 변수가 안의 화면에 그대로 쓰인다.
   * 시안처럼 모서리가 크게 둥근 틀이다. 기본형은 옅게 물든 틀 위에 흰 카드를 얹고, 나머지는 틀이 곧 바탕이다.
   * 종류에 따른 배치는 창의 크기를 보고 정한다.
   */
  .widget {
    /* 목록의 줄, 네모 칸, 글자의 크기다. 시안의 위젯은 메모 관리 창보다 글자가 크고 굵다. */
    --day-row: 38px;
    --day-lead: 42px;
    --day-box: 20px;
    --day-font: 14.5px;
    --day-weight: 700;
    /* 모양을 정하는 판이 뜨는 자리다. 머리띠의 버튼 바로 아래다. */
    --panel-top: 46px;

    position: relative;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--pn-surface) 50%, var(--pn-border));
    border-radius: 28px;
    /* 모든 모양이 같은 바탕이다. 흰색까지 내려가지 않아 색을 바꾼 위젯에서도 위아래의 차이가 크지 않다. */
    background: linear-gradient(128deg, var(--pn-app-selected) 0%, var(--pn-bg) 64%);
    color: var(--pn-text);
    container-type: size;
    /* 어디를 끌어도 창이 옮겨지므로 글자는 선택되지 않게 한다. */
    user-select: none;
    transition: opacity 200ms var(--pn-ease-soft);
    animation: widget-in 320ms var(--pn-ease-soft) backwards;
  }

  .widget[data-type="today"] {
    --day-row: 40px;
    --day-lead: 48px;
    --panel-top: 44px;
  }

  .widget[data-type="mini"] {
    --panel-top: 30px;
  }

  @keyframes widget-in {
    from {
      opacity: 0;
    }
  }

  /*
   * 머리띠는 눌리지 않는다. 그 아래로 올라온 달력의 탭과 위젯의 빈 곳이 누름을 받는다.
   * 안의 버튼과 날짜만 누름을 받는다.
   */
  .strip {
    position: relative;
    z-index: 1;
    display: flex;
    flex: none;
    align-items: flex-start;
    box-sizing: border-box;
    height: 52px;
    /*
     * 사용법 안내의 자리만큼 내려온다. 배치는 창의 크기로 정하므로(container) 창의 여백 대신 여기에 둔다.
     * 달력은 줄이면 날짜가 겹치므로 크기를 지키고 아래 끝이 안내의 막에 가린다.
     */
    margin-top: var(--pn-help-band);
    padding: 14px 14px 0 26px;
    pointer-events: none;
    transition: margin var(--pn-help-shift) var(--pn-ease-soft);
  }

  .basic,
  .mini {
    margin-bottom: calc(-1 * var(--pn-help-band));
    transition: margin var(--pn-help-shift) var(--pn-ease-soft);
  }

  .today {
    margin-bottom: var(--pn-help-band);
    transition: margin var(--pn-help-shift) var(--pn-ease-soft);
  }

  .title,
  .tools {
    pointer-events: auto;
  }

  [data-type="today"] .strip {
    height: 68px;
    padding-top: 12px;
  }

  /* 미니형은 달 이름의 줄이 머리글이다. 머리띠는 낮게 두어 달력의 자리를 넓힌다. */
  [data-type="mini"] .strip {
    height: 24px;
    padding: 3px 8px 0;
  }

  /* 오늘 중심형의 날짜다. 시안의 "12.18 금"이다. 머리띠의 아래쪽에 놓인다. */
  .title {
    display: flex;
    align-items: center;
    align-self: flex-end;
    gap: 10px;
    min-width: 0;
    margin-bottom: 8px;
    font-size: 18px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    line-height: 24px;
  }

  .title > :global(svg) {
    flex: none;
    color: var(--pn-accent-text);
  }

  .tools {
    display: flex;
    flex: none;
    gap: 2px;
    margin-left: auto;
  }

  .appearance {
    display: flex;
  }

  /*
   * 미니형은 시안처럼 달력만 보인다. 머리띠의 버튼은 창에 마우스를 올리거나 키보드로 들어왔을 때 나타난다.
   * 자리는 늘 차지하고 있어 나타나도 달력이 움직이지 않는다.
   */
  [data-type="mini"] .tools {
    opacity: 0;
    transition: opacity 180ms var(--pn-ease-soft);
  }

  [data-type="mini"]:hover .tools,
  /* 사용법 안내가 가리키는 동안에도 보인다. 안내가 덮고 있어 마우스를 올린 것으로 보지 않는다. */
  :global(main[inert]) [data-type="mini"] .tools,
  [data-type="mini"] .tools:focus-within,
  [data-type="mini"] .tools:has([aria-expanded="true"]) {
    opacity: 1;
  }

  /* 시안의 머리띠 버튼은 바탕 없이 강조색 선만 있다. 올리면 옅은 바탕이 깔린다. */
  .strip-button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-accent-text);
    cursor: pointer;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  [data-type="mini"] .strip-button {
    width: 22px;
    height: 22px;
  }

  .strip-button > :global(svg) {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .strip-button:hover {
    background: var(--pn-hover);
  }

  .strip-button:hover > :global(svg) {
    scale: 1.1;
  }

  .strip-button:active > :global(svg) {
    scale: 0.88;
  }

  .strip-button[aria-pressed="true"],
  .strip-button[aria-expanded="true"] {
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
  }

  .error {
    position: relative;
    z-index: 2;
    flex: none;
    margin: 0 14px 6px;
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
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
  }

  /* 달력의 탭이 머리띠의 높이까지 올라오도록 머리띠와 겹친다. */
  .basic {
    display: flex;
    flex: 1;
    gap: 12px;
    min-height: 0;
    margin-top: -20px;
    padding: 0 14px 14px;
  }

  /* 위의 여백은 탭이 카드 위로 솟는 높이다. 작은 달력의 탭과 같은 값이다. */
  .card.month {
    flex: 1.4 1 0;
    margin-top: 28px;
    padding: 0 12px 8px;
  }

  /* 시안처럼 목록 카드는 달력 카드보다 위아래가 조금 짧다. */
  .card.day {
    flex: 1 1 0;
    margin: 38px 0 8px;
    padding: 4px 8px 8px;
  }

  .day-head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 40px;
    padding: 0 2px 0 10px;
  }

  /* 범례는 목록 아래의 오른쪽 끝에 작게 놓는다. 머리글에 두면 좁은 창에서 날짜가 잘린다. */
  .day-foot {
    display: flex;
    flex: none;
    justify-content: flex-end;
    padding: 4px 6px 0;
  }

  .day-head .strip-button {
    flex: none;
    color: var(--pn-text-subtle);
  }

  h2 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 14px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 좁은 창에서는 달력을 위에, 목록을 아래에 둔다. 낮기까지 하면 달력만 남긴다. */
  @container (max-width: 430px) {
    .basic {
      flex-direction: column;
      gap: 10px;
    }

    .card.month {
      flex: none;
      height: 232px;
    }

    .card.day {
      margin: 0;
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
    padding: 12px 16px 10px;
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
    padding: 0 16px 12px;
  }

  /* 시안의 "+ 일정 추가"다. 목록 아래 가운데에 글자로만 둔다. */
  /* 추가 버튼은 가운데에, 범례는 그 줄의 오른쪽 끝에 놓는다. 범례가 버튼의 자리를 밀지 않는다. */
  .today-foot {
    position: relative;
    display: flex;
    flex: none;
    justify-content: center;
    margin-top: 4px;
  }

  /* 영어는 버튼의 이름과 범례가 길어 좁은 창에서 서로 만난다. 버튼을 왼쪽에 둔다. */
  @container (max-width: 360px) {
    :global(html:lang(en)) .today-foot {
      justify-content: flex-start;
    }
  }

  .today-foot > :global(.legend) {
    position: absolute;
    right: 0;
    bottom: 9px;
    pointer-events: none;
  }

  .add-link {
    display: inline-flex;
    flex: none;
    align-items: center;
    align-self: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 14.5px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 180ms var(--pn-ease-soft),
      color 180ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .add-link:hover {
    background: var(--pn-hover);
    color: var(--pn-accent-text);
  }

  .add-link:active {
    scale: 0.96;
  }

  :global([data-motion="reduced"]) .widget {
    animation: none;
    transition: none;
  }
</style>
