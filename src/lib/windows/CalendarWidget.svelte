<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Pin from "@lucide/svelte/icons/pin";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import CalendarBoard from "../calendar/CalendarBoard.svelte";
  import WidgetAppearancePanel from "../calendar/WidgetAppearancePanel.svelte";
  import {
    appearanceStyle,
    DEFAULT_APPEARANCE,
    parseAppearance,
    serializeAppearance,
    WIDGET_KEY,
    type WidgetAppearance,
  } from "../calendar/widgetAppearance";
  import {
    markWidgetWindowClosed,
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
  import { popIn, popOut, springPop } from "../motion/transitions";
  import { resolveAppShortcut } from "../shortcuts";
  import { setIconPolicy } from "../theme/icons";
  import { currentTheme } from "../theme/store";
  import { dragRegion } from "../ui/dragRegion";
  import { revealWhenReady } from "./reveal";

  /** 창을 옮기거나 크기를 바꾼 뒤 위치를 저장하기까지 기다리는 시간이다. 메모 창과 같다. */
  const GEOMETRY_SAVE_DELAY = 600;
  /** 모양을 바꾼 뒤 저장하기까지 기다리는 시간이다. 색을 끄는 동안의 값은 저장하지 않는다. */
  const APPEARANCE_SAVE_DELAY = 400;

  const appWindow = getCurrentWindow();
  // 창이 투명하므로 문서의 바탕을 칠하지 않는다. 바탕은 위젯이 불투명도와 함께 칠한다.
  document.documentElement.dataset.window = "widget";

  let appearance = $state<WidgetAppearance>({ ...DEFAULT_APPEARANCE });
  /** 다른 창 위에 항상 표시하는지 여부다. */
  let pinned = $state(false);
  let panelOpen = $state(false);
  /** 일정 창이 열려 있는지다. 열려 있는 동안에는 창이 비치지 않게 해 글자를 읽기 쉽게 한다. */
  let modal = $state(false);
  let error = $state<string | null>(null);
  let pinButton = $state<HTMLButtonElement | null>(null);

  /** 저장된 모양을 읽었는지 여부다. 읽기 전에는 저장하지 않는다. */
  let ready = false;
  /** 마지막으로 저장한 값이다. 같은 값은 다시 저장하지 않는다. */
  let saved = serializeAppearance(DEFAULT_APPEARANCE);
  let appearanceTimer: ReturnType<typeof setTimeout> | undefined;
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  const tokens = $derived(appearanceStyle(appearance));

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

    return () => {
      disposed = true;
      clearTimeout(geometryTimer);
      clearTimeout(appearanceTimer);
      window.removeEventListener("keydown", onKeydown);
      for (const stop of stops) stop();
    };
  });
</script>

<!-- 바탕화면에 띄워 두는 캘린더다. 머리띠를 끌어 옮기고, 메모 관리 창과 같은 일정과 할 일을 보여 준다. -->
<div class="widget" style={tokens} style:opacity={modal ? 1 : appearance.opacity / 100}>
  <header class="strip" use:dragRegion>
    <span class="title"><CalendarDays size={15} /> 캘린더</span>
    <div class="right">
      <div class="appearance">
        <button
          type="button"
          class="strip-button"
          aria-label="위젯 모양"
          aria-haspopup="dialog"
          aria-expanded={panelOpen}
          title="위젯 모양"
          onclick={() => (panelOpen = !panelOpen)}
        >
          <SlidersHorizontal size={16} />
        </button>
        {#if panelOpen}
          <WidgetAppearancePanel
            {appearance}
            onchange={(next) => (appearance = next)}
            onopenmain={() => void run(openMainWindow)}
            onclose={() => (panelOpen = false)}
          />
        {/if}
      </div>
      <button
        type="button"
        class="strip-button"
        bind:this={pinButton}
        aria-label="항상 위에 고정"
        aria-pressed={pinned}
        title={pinned ? "고정 해제" : "항상 위에 고정"}
        onclick={togglePin}
      >
        <Pin size={16} fill={pinned ? "currentColor" : "none"} />
      </button>
      <button type="button" class="strip-button" aria-label="닫기" title="닫기" onclick={() => void appWindow.close()}>
        <X size={18} />
      </button>
    </div>
  </header>

  {#if error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
  {/if}

  <CalendarBoard
    variant="widget"
    bind:view={appearance.view}
    bind:modal
    onopennote={(id) => void run(() => openNoteWindow(id))}
  />
</div>

<style>
  :global(html[data-window="widget"]),
  :global(html[data-window="widget"] body) {
    background: transparent;
  }

  /* 창 전체가 같은 정도로 비친다. 색을 정했으면 이 요소에 준 변수가 안의 화면에 그대로 쓰인다. */
  .widget {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    border: 1px solid var(--pn-border);
    background: var(--pn-bg);
    color: var(--pn-text);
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
    height: 34px;
    padding: 0 6px 0 12px;
    user-select: none;
  }

  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-weight: 600;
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

  .strip-button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--pn-text);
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

  @media (prefers-reduced-motion: reduce) {
    .widget {
      animation: none;
      transition: none;
    }
  }
</style>
