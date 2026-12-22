<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronsDownUp from "@lucide/svelte/icons/chevrons-down-up";
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import LayoutList from "@lucide/svelte/icons/layout-list";
  import Pin from "@lucide/svelte/icons/pin";
  import Plus from "@lucide/svelte/icons/plus";
  import StickyNote from "@lucide/svelte/icons/sticky-note";
  import X from "@lucide/svelte/icons/x";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick, untrack, type Snippet } from "svelte";

  import { t } from "../i18n";
  import { followLanguage } from "../i18n/reload";
  import NoteEditor from "../NoteEditor.svelte";
  import {
    createNote,
    describeError,
    getTaskbarPolicy,
    listNoteWindows,
    markNoteWindowClosed,
    noteWindowState,
    openMainWindow,
    openNoteWindow,
    rollNoteWindow,
    saveNoteWindowGeometry,
    setNoteColor,
    setNoteFont,
    setNoteWindowPinned,
    unrollNoteWindow,
    type NoteColor,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import { resolveAppShortcut } from "../shortcuts";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { fadeIn, fadeSoft, popIn, popOut, slideFrom, springPop } from "../motion/transitions";
  import ColorSwatches from "../ui/ColorSwatches.svelte";
  import FontMenuItem from "../ui/FontMenuItem.svelte";
  import FontPicker from "../ui/FontPicker.svelte";
  import { dragRegion } from "../ui/dragRegion";
  import { revealWhenReady } from "./reveal";
  import { setIconPolicy, setNoteShortcutOwner, setStickyIconColor } from "../theme/icons";
  import { currentTheme, onThemeChange } from "../theme/store";
  import PopoverMenu from "../ui/PopoverMenu.svelte";
  import ResizeGrips from "../ui/ResizeGrips.svelte";
  import type { NoteLabel } from "../ui/noteLabel";
  import UpdateNotice from "../ui/UpdateNotice.svelte";
  import { ROLL_MILLISECONDS, rolledWidth } from "../ui/rollUp";

  let {
    noteId,
    helpOpen,
    onhelp,
  }: {
    noteId: string;
    helpOpen: boolean;
    onhelp: () => void;
  } = $props();

  /** 창을 옮기거나 크기를 바꾼 뒤 위치를 저장하기까지 기다리는 시간이다. */
  const GEOMETRY_SAVE_DELAY = 600;

  const appWindow = getCurrentWindow();

  let noteEditor = $state<NoteEditor | null>(null);
  let color = $state<NoteColor>("lavender");
  /** 메모를 읽어 `color`가 그 메모의 색이 되었는지다. */
  let colorKnown = false;
  /** 이 메모의 본문 글꼴이다. `null`이면 기본 글꼴이다. */
  let font = $state<string | null>(null);
  /** 글꼴을 바꾼 요청의 순번이다. 연달아 고르면 마지막 요청의 결과만 반영한다. */
  let fontRequest = 0;
  /** 색 요청의 순번이다. 연달아 바꿀 때 앞 요청의 실패가 뒤 요청의 색을 덮지 않게 한다. */
  let colorRequest = 0;

  // 메모 창의 작업 표시줄·창 전환 아이콘을 메모 색으로 그린다. 색이나 테마가 바뀌면 다시 그린다.
  $effect(() => {
    const next = color;
    void setStickyIconColor(next, currentTheme()).catch(() => {});
    return onThemeChange((settings) => void setStickyIconColor(next, settings).catch(() => {}));
  });
  /** 다른 창 위에 항상 표시하는지 여부다. */
  let pinned = $state(false);
  let menuOpen = $state(false);
  /** 더보기 메뉴가 글꼴을 고르는 화면을 보이는지 여부다. */
  let fontPage = $state(false);
  // 메뉴를 닫으면 다음에 열 때 처음 화면부터 보인다.
  $effect(() => {
    if (!menuOpen) fontPage = false;
  });
  let pinButton = $state<HTMLButtonElement | null>(null);
  let error = $state<string | null>(null);
  /** 머리띠만 남기고 접은 창에 보이는 이름이다. 펴져 있으면 `null`이다. */
  let rolled = $state<NoteLabel | null>(null);
  /** 접고 펴는 동안과 접혀 있는 동안 고정하는 편집기의 크기다. */
  let editorSize = $state<{ width: number; height: number } | null>(null);
  /** 접고 펴는 일의 줄이다. 앞의 움직임이 끝난 뒤에 다음을 시작한다. */
  let rolling: Promise<void> = Promise.resolve();
  let root: HTMLElement;
  let header: HTMLElement;
  let barName = $state<HTMLElement | null>(null);
  let barPin = $state<HTMLButtonElement | null>(null);
  let busy = $state(false);
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  /** 메모를 불러오면 창을 보인다. 그 전에는 숨겨져 있다. */
  let markLoaded: () => void = () => {};
  const loaded = new Promise<void>((resolve) => (markLoaded = resolve));

  // 도움말이나 오류처럼 펼쳐야 보이는 것이 생기면 편다.
  $effect(() => {
    if (helpOpen || error !== null) untrack(() => void unroll());
  });

  function roll(): void {
    rolling = rolling.then(rollNow).catch((cause: unknown) => {
      error = describeError(cause);
    });
  }

  /** 접혀 있으면 편다. 다 펴진 뒤에 끝난다. 펴져 있으면 아무것도 하지 않는다. */
  function unroll(): Promise<void> {
    rolling = rolling.then(unrollNow).catch((cause: unknown) => {
      error = describeError(cause);
    });
    return rolling;
  }

  function toggleRoll(): void {
    if (rolled) void unroll();
    else roll();
  }

  async function rollNow(): Promise<void> {
    if (rolled || helpOpen) return;
    const name = noteEditor?.prepareRoll();
    if (!name) return;
    error = null;
    menuOpen = false;
    // 보이지 않는 본문에 입력이 들어가지 않게 한다.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const from = titleLeft();
    const bar = header.offsetHeight;
    paintPage();
    editorSize = { width: window.innerWidth, height: window.innerHeight - bar };
    rolled = name;
    await tick();
    const text = barName;
    if (from !== null && text) slideFrom(text, from - text.getBoundingClientRect().left, 0, ROLL_MILLISECONDS);
    try {
      const name = text?.firstElementChild as HTMLElement | null;
      const open = await rollNoteWindow(rolledWidth(name?.offsetWidth ?? 0), !prefersReducedMotion());
      // 최대화한 창을 접었으면 최대화하기 전의 크기로 펴진다. 펴는 동안 본문이 다시 배치되지 않게 미리 맞춘다.
      editorSize = { width: open.width, height: open.height - bar };
    } catch (cause) {
      rolled = null;
      editorSize = null;
      throw cause;
    }
  }

  async function unrollNow(): Promise<void> {
    if (!rolled) return;
    const from = barName?.getBoundingClientRect().left ?? null;
    const before = rolled;
    paintPage();
    rolled = null;
    await tick();
    const to = titleLeft();
    if (from !== null && to !== null) {
      slideFrom(header.querySelector(".strip-title .field"), from - to, 0, ROLL_MILLISECONDS);
    }
    try {
      await unrollNoteWindow(!prefersReducedMotion());
    } catch (cause) {
      rolled = before;
      throw cause;
    }
    editorSize = null;
    // 접기 전의 커서 자리에서 바로 이어 쓸 수 있게 한다.
    if (!helpOpen) noteEditor?.restoreFocus();
  }

  /**
   * 페이지의 바탕을 메모 색으로 칠한다. 창이 커지는 동안 화면이 한 프레임 늦게 따라오면 그 자리에 페이지의 바탕이 비친다.
   */
  function paintPage(): void {
    document.body.style.backgroundColor = getComputedStyle(root).backgroundColor;
  }

  /** 머리띠에 있는 제목 글자의 왼쪽 끝이다. 제목이 보이지 않으면 `null`이다. */
  function titleLeft(): number | null {
    const title = header.querySelector(".strip-title");
    const text = title?.querySelector(".sizer");
    if (!title || !text) return null;
    return text.getBoundingClientRect().left + 9;
  }

  export function focusEditor(): void {
    noteEditor?.focus();
  }

  async function togglePin(): Promise<void> {
    const next = !pinned;
    try {
      await setNoteWindowPinned(next);
      pinned = next;
      // 고정하면 핀이 스프링 곡선으로 커졌다가 돌아온다.
      if (next) springPop((barPin ?? pinButton)?.querySelector("svg"), 0.4);
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  async function chooseColor(next: NoteColor): Promise<void> {
    if (next === color) return;
    const previous = color;
    const request = ++colorRequest;
    color = next;
    try {
      await setNoteColor(noteId, next);
      error = null;
    } catch (cause) {
      // 마지막 요청만 되돌린다. 뒤 요청이 이미 색을 바꿨으면 그 색이 맞다.
      if (request === colorRequest) color = previous;
      error = describeError(cause);
    }
  }

  /** 이 메모의 본문 글꼴을 바꾼다. `null`이면 기본 글꼴로 되돌린다. */
  async function chooseFont(next: string | null): Promise<void> {
    if (next === font) return;
    const request = ++fontRequest;
    try {
      await setNoteFont(noteId, next);
      if (request === fontRequest) font = next;
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  /** 새 메모를 만들어 새 독립 창으로 연다. */
  async function newNote(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const note = await createNote();
      await openNoteWindow(note.id);
      error = null;
    } catch (cause) {
      error = describeError(cause);
    } finally {
      busy = false;
    }
  }

  async function showMain(): Promise<void> {
    try {
      await openMainWindow();
    } catch (cause) {
      error = describeError(cause);
    }
  }

  /**
   * 열려 있는 메모 창 가운데 이 창이 새 메모 바로가기의 아이콘을 맡는지 다시 정한다. 종류별로 묶은 메모 단추가 그 아이콘을
   * 쓰므로 한 창만 맡아야 한다. 식별자가 가장 앞서는 메모의 창이 맡는다. 창을 여닫는 순서와 무관하게 모든 창이 같은 답을 낸다.
   * `closed`는 방금 닫힌 창의 메모다. 메모를 읽어 색을 알기 전에는 맡지 않는다. 기본 색으로 한 번 더 그리지 않게 한다.
   */
  async function claimNoteShortcut(closed?: string): Promise<void> {
    if (!colorKnown) return;
    try {
      const open = (await listNoteWindows()).filter((id) => id !== closed);
      await setNoteShortcutOwner(
        open.every((id) => noteId <= id),
        currentTheme(),
      );
    } catch {
      // 정하지 못하면 맡지 않은 상태로 둔다. 창의 아이콘은 그대로 메모 색이다.
    }
  }

  function scheduleGeometrySave(): void {
    clearTimeout(geometryTimer);
    geometryTimer = setTimeout(() => {
      // 위치 저장의 실패는 메모 내용과 관계가 없으므로 알리지 않는다. 다음 이동 때 다시 저장한다.
      void saveNoteWindowGeometry().catch(() => {});
    }, GEOMETRY_SAVE_DELAY);
  }

  /** 사용자가 창을 닫을 때 마지막 위치를 저장하고 다음 실행 때 다시 열지 않도록 기록한다. */
  async function beforeClose(): Promise<void> {
    clearTimeout(geometryTimer);
    await saveNoteWindowGeometry().catch(() => {});
    await markNoteWindowClosed();
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = resolveAppShortcut(event);
    if (action === null || action === "help") return;
    event.preventDefault();
    if (event.repeat || helpOpen) return;
    switch (action) {
      case "new-note":
        void newNote();
        break;
      case "save":
        void noteEditor?.flush();
        break;
      case "find":
        void unroll().then(() => noteEditor?.openFind());
        break;
      case "close-window":
        // 닫기 요청은 저장 확인을 거친다.
        void appWindow.close();
        break;
    }
  }

  onMount(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    function keep(registration: Promise<() => void>): void {
      void registration.then((stop) => {
        if (disposed) stop();
        else stops.push(stop);
      });
    }

    void noteWindowState()
      .then((state) => {
        if (!disposed) pinned = state?.pinned ?? false;
      })
      .catch(() => {});

    keep(appWindow.onMoved(scheduleGeometrySave));
    keep(appWindow.onResized(scheduleGeometrySave));
    // 접은 창은 편 다음 다시 불러온다. 다시 불러온 화면은 펴진 모양으로 시작한다.
    keep(
      followLanguage(async () => {
        if ((await noteEditor?.flush()) === false) return "unsaved";
        await unroll();
        return rolled === null ? "ready" : "unsaved";
      }),
    );
    // 메모 관리 창에서 색상을 바꾸면 이 창도 맞춘다.
    keep(
      listen<{ id: string; color: NoteColor }>("note-color-changed", (event) => {
        if (event.payload.id === noteId) color = event.payload.color;
      }),
    );
    // 메모 창이 열리거나 닫히면 새 메모 바로가기의 아이콘을 맡을 창을 다시 정한다. 처음에는 메모를 읽은 뒤에 정한다.
    keep(listen("note-window-opened", () => void claimNoteShortcut()));
    keep(listen<string>("note-window-closed", (event) => void claimNoteShortcut(event.payload)));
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
    // 메모 관리 창에서 이 창을 보려고 하면 펴서 내용을 보여 준다.
    keep(appWindow.listen("note-window-raised", () => void unroll()));
    // 메모 관리 창에서 글꼴을 바꾸면 이 창의 본문도 맞춘다.
    keep(
      listen<{ id: string; font: string | null }>("note-font-changed", (event) => {
        if (event.payload.id === noteId) font = event.payload.font;
      }),
    );
    window.addEventListener("keydown", onKeydown);
    void revealWhenReady(loaded);

    return () => {
      disposed = true;
      clearTimeout(geometryTimer);
      window.removeEventListener("keydown", onKeydown);
      for (const stop of stops) stop();
    };
  });
</script>

<!-- 에셋 시트의 메모지 창이다. 머리띠를 끌어 바탕화면의 원하는 곳에 둔다. -->
<div class="sticky" data-note-color={color} bind:this={root}>
  <NoteEditor
    bind:this={noteEditor}
    {noteId}
    sticky
    fontFamily={font}
    onloaded={(note) => {
      color = note.color;
      colorKnown = true;
      void claimNoteShortcut();
      font = note.fontFamily ?? null;
      markLoaded();
    }}
    onclose={beforeClose}
    onneedview={() => void unroll()}
    rolled={editorSize && { ...editorSize, hidden: rolled !== null }}
    {strip}
  />
  <UpdateNotice away={rolled !== null || helpOpen} settle={async () => ((await noteEditor?.flush()) === false ? "unsaved" : "ready")} />
</div>

<!-- 변은 창의 테두리가 잡아 준다. 대각선으로 끌 수 있게 모서리에만 손잡이를 둔다. -->
{#if !rolled}
  <ResizeGrips edges={false} corner={12} />
{/if}

<!-- 제목란은 편집기가 준다. 제목도 본문과 함께 저장하기 때문이다. -->
{#snippet strip(titleField: Snippet)}
  <header
    class="strip"
    class:rolled={rolled !== null}
    data-help-bar="sticky"
    bind:this={header}
    use:dragRegion={{ ondoubleclick: toggleRoll }}
  >
    <button
      type="button"
      class="strip-button"
      data-help="new-sticky"
      aria-label={t("새 메모")}
      title={t("새 메모")}
      disabled={busy}
      onclick={newNote}
    >
      <Plus size={18} />
    </button>
    {@render titleField()}
    <div class="right">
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
      <div class="more" data-no-drag>
        <button
          type="button"
          class="strip-button"
          data-help="sticky-more"
          aria-label={t("더보기")}
          title={t("더보기")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onclick={() => (menuOpen = !menuOpen)}
        >
          <Ellipsis size={18} />
        </button>
        <PopoverMenu bind:open={menuOpen} label={t("더보기")}>
          {#if fontPage}
            <FontPicker value={font} onselect={chooseFont} onback={() => (fontPage = false)} />
          {:else}
            <div class="menu-page" in:fadeIn={{ duration: 180 }}>
              <div class="menu-label">{t("메모 색상")}</div>
              <ColorSwatches value={color} onselect={chooseColor} />
              <div class="menu-separator"></div>
              <FontMenuItem value={font} onopen={() => (fontPage = true)} />
              <!-- 제목이 길어 머리띠에 두 번 누를 빈 곳이 없을 때도 접을 수 있게 한다. -->
              <button type="button" class="menu-item" role="menuitem" onclick={roll}>
                <ChevronsDownUp size={16} />
                {t("머리띠만 남기고 접기")}
              </button>
              <button type="button" class="menu-item" role="menuitem" onclick={showMain}>
                <LayoutList size={16} />
                {t("메모 목록 열기")}
              </button>
              <button type="button" class="menu-item" role="menuitem" onclick={onhelp}>
                <CircleQuestionMark size={16} />
                {t("사용법")}
              </button>
            </div>
          {/if}
        </PopoverMenu>
      </div>
      <button
        type="button"
        class="strip-button"
        aria-label={t("닫기")}
        title={t("닫기")}
        onclick={() => void appWindow.close()}
      >
        <X size={18} />
      </button>
    </div>

    <!-- 접은 창이다(컴팩트 바 시안). 머리띠 위에 겹쳐 두고, 마우스를 올리면 핀, 더보기, 닫기가 나온다. -->
    {#if rolled}
      <div class="bar" in:fadeSoft={{ duration: 200 }} out:fadeSoft={{ duration: 140 }}>
        <span class="bar-icon"><StickyNote size={16} /></span>
        <span class="bar-name" class:empty={rolled.empty} title={rolled.name} bind:this={barName}>
          <span>{rolled.name}</span>
        </span>
        <div class="bar-tools">
          <button
            type="button"
            class="strip-button"
            bind:this={barPin}
            aria-label={t("항상 위에 고정")}
            aria-pressed={pinned}
            title={pinned ? t("고정 해제") : t("항상 위에 고정")}
            onclick={togglePin}
          >
            <Pin size={16} fill={pinned ? "currentColor" : "none"} />
          </button>
          <!-- 메뉴는 접은 창에 들어가지 않으므로 펴고 나서 연다. -->
          <button
            type="button"
            class="strip-button"
            aria-label={t("더보기")}
            title={t("더보기")}
            onclick={() => void unroll().then(() => (menuOpen = true))}
          >
            <Ellipsis size={18} />
          </button>
          <button type="button" class="strip-button" aria-label={t("닫기")} title={t("닫기")} onclick={() => void appWindow.close()}>
            <X size={18} />
          </button>
          <span class="bar-line" aria-hidden="true"></span>
        </div>
        <button type="button" class="strip-button open" aria-label={t("펴기")} title={t("펴기")} onclick={() => void unroll()}>
          <ChevronDown size={18} />
        </button>
      </div>
    {/if}
  </header>

  {#if error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
  {/if}
{/snippet}

<style>
  /* 메모 안의 물방울과 같은 높이에서 솟아 도구 모음을 가리지 않게 한다. */
  .sticky {
    --drop-bottom: 71px;
  }

  /* 도구 모음이 내려가 있으면 새 버전 알림도 그만큼 내려와 창의 아래 끝에서 솟는다. */
  .sticky:has(:global(.note.sticky.tucked)) {
    --drop-shift: 45px;
  }

  /* 메모 창이 열리면 내용이 부드럽게 떠오른다. 머리띠는 위에서 내려온다. */
  .sticky {
    animation: rise-soft 0.5s var(--pn-ease-soft) backwards;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    /* 사용법 안내의 자리다. 안내가 떠 있을 때만 있다. */
    padding: var(--pn-help-band) 0;
    /* 안의 내용이 창보다 넓어져도 창 전체가 옆으로 밀리지 않게 한다. 밀리면 앱 색의 스크롤 막대와 바탕이 드러난다. */
    min-width: 0;
    overflow: hidden;
    background: var(--note-body);
    transition:
      background-color 200ms var(--pn-ease-out),
      padding var(--pn-help-shift) var(--pn-ease-soft);
  }

  .strip {
    animation: strip-in 0.6s var(--pn-ease-spring) 80ms backwards;
    /* 더보기 메뉴가 본문 위에 펼쳐지게 한다. */
    position: relative;
    z-index: 20;
    display: flex;
    flex: none;
    align-items: center;
    height: 36px;
    padding: 0 6px;
    border-bottom: 1px solid var(--note-line);
    background: var(--note-head);
    user-select: none;
    transition: background-color 200ms var(--pn-ease-out);
  }

  /* 접으면 머리띠의 원래 단추와 제목이 사라지고 접은 창의 모양이 나타난다. */
  .strip > :global(*:not(.bar)) {
    transition:
      background-color 200ms var(--pn-ease-soft),
      opacity 180ms var(--pn-ease-soft),
      visibility 180ms;
  }

  .strip.rolled {
    border-bottom-color: transparent;
  }

  .strip.rolled > :global(*:not(.bar)) {
    visibility: hidden;
    opacity: 0 !important;
    transition-duration: 90ms;
  }

  .bar {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    padding: 0 4px 0 11px;
  }

  .bar-icon {
    display: grid;
    flex: none;
    margin-right: 10px;
    color: var(--pn-accent-strong);
  }

  .bar-icon > :global(svg) {
    fill: var(--pn-surface);
  }

  .bar-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--pn-text);
    font-size: 13.5px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 26px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bar-name.empty {
    color: var(--pn-text-secondary);
    font-weight: 600;
  }

  /* 긴 제목 위에 겹칠 때 글자가 비치지 않도록 왼쪽이 옅어지는 바탕을 둔다. */
  .bar-tools {
    position: absolute;
    top: 0;
    right: 32px;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: 18px;
    background: linear-gradient(to right, transparent, var(--note-head) 16px);
    opacity: 0;
    pointer-events: none;
    translate: 8px 0;
    transition:
      opacity 200ms var(--pn-ease-soft),
      translate 320ms var(--pn-ease-spring);
  }

  .bar:hover .bar-tools,
  .bar:focus-within .bar-tools {
    opacity: 1;
    pointer-events: auto;
    translate: 0;
  }

  .bar-line {
    width: 1px;
    height: 16px;
    margin: 0 4px 0 3px;
    background: var(--note-line);
  }

  .open:hover > :global(svg) {
    translate: 0 1px;
  }

  .right {
    display: flex;
    flex: none;
    gap: 2px;
  }

  .strip-button {
    display: grid;
    flex: none;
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

  .strip-button:hover:not(:disabled) {
    background: var(--note-hover);
  }

  .strip-button:hover:not(:disabled) > :global(svg) {
    scale: 1.08;
  }

  .strip-button:active:not(:disabled) > :global(svg) {
    scale: 0.9;
  }

  @keyframes strip-in {
    from {
      opacity: 0;
      transform: translateY(-10px);
    }
  }

  .strip-button[aria-pressed="true"]:not(:disabled),
  .strip-button[aria-expanded="true"]:not(:disabled) {
    background: var(--note-pressed);
  }

  .strip-button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .more {
    position: relative;
    flex: none;
  }

  /* 낮은 창에서는 메뉴 안에서 굴린다. 창 밖으로 잘려 닿을 수 없는 항목이 생기지 않게 한다. */
  .more :global(.menu) {
    box-sizing: border-box;
    max-height: calc(100vh - 50px);
    overflow: hidden auto;
  }

  /* 좁은 창에서는 메뉴를 단추가 아니라 창의 오른쪽 끝에 맞춘다. 왼쪽이 잘리지 않는다. */
  @media (max-width: 340px) {
    .more {
      position: static;
    }

    .more :global(.menu) {
      right: clamp(0px, calc(100vw - 260px), 6px);
      padding-inline: 4px;
      max-height: calc(100vh - 48px);
      scrollbar-width: none;
    }
  }

  .error {
    margin: 8px 10px 0;
    padding: 8px 12px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }
</style>
