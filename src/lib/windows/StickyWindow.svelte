<script lang="ts">
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import LayoutList from "@lucide/svelte/icons/layout-list";
  import Pin from "@lucide/svelte/icons/pin";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, type Snippet } from "svelte";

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
    saveNoteWindowGeometry,
    setNoteColor,
    setNoteFont,
    setNoteWindowPinned,
    type NoteColor,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import { resolveAppShortcut } from "../shortcuts";
  import { fadeIn, popIn, popOut, springPop } from "../motion/transitions";
  import ColorSwatches from "../ui/ColorSwatches.svelte";
  import FontMenuItem from "../ui/FontMenuItem.svelte";
  import FontPicker from "../ui/FontPicker.svelte";
  import { dragRegion } from "../ui/dragRegion";
  import { revealWhenReady } from "./reveal";
  import { setIconPolicy, setNoteShortcutOwner, setStickyIconColor } from "../theme/icons";
  import { currentTheme, onThemeChange } from "../theme/store";
  import PopoverMenu from "../ui/PopoverMenu.svelte";
  import ResizeGrips from "../ui/ResizeGrips.svelte";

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
  let busy = $state(false);
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  /** 메모를 불러오면 창을 보인다. 그 전에는 숨겨져 있다. */
  let markLoaded: () => void = () => {};
  const loaded = new Promise<void>((resolve) => (markLoaded = resolve));

  export function focusEditor(): void {
    noteEditor?.focus();
  }

  async function togglePin(): Promise<void> {
    const next = !pinned;
    try {
      await setNoteWindowPinned(next);
      pinned = next;
      // 고정하면 핀이 스프링 곡선으로 커졌다가 돌아온다.
      if (next) springPop(pinButton?.querySelector("svg"), 0.4);
      error = null;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  async function chooseColor(next: NoteColor): Promise<void> {
    if (next === color) return;
    const previous = color;
    color = next;
    try {
      await setNoteColor(noteId, next);
      error = null;
    } catch (cause) {
      color = previous;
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
        noteEditor?.openFind();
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
<div class="sticky" data-note-color={color}>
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
    {strip}
  />
</div>

<!-- 변은 창의 테두리가 잡아 준다. 대각선으로 끌 수 있게 모서리에만 손잡이를 둔다. -->
<ResizeGrips edges={false} corner={12} />

<!-- 제목란은 편집기가 준다. 제목도 본문과 함께 저장하기 때문이다. -->
{#snippet strip(titleField: Snippet)}
  <header class="strip" data-help-bar="sticky" use:dragRegion>
    <button
      type="button"
      class="strip-button"
      data-help="new-sticky"
      aria-label="새 메모"
      title="새 메모"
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
        aria-label="항상 위에 고정"
        aria-pressed={pinned}
        title={pinned ? "고정 해제" : "항상 위에 고정"}
        onclick={togglePin}
      >
        <Pin size={16} fill={pinned ? "currentColor" : "none"} />
      </button>
      <div class="more" data-no-drag>
        <button
          type="button"
          class="strip-button"
          data-help="sticky-more"
          aria-label="더보기"
          title="더보기"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onclick={() => (menuOpen = !menuOpen)}
        >
          <Ellipsis size={18} />
        </button>
        <PopoverMenu bind:open={menuOpen} label="더보기">
          {#if fontPage}
            <FontPicker value={font} onselect={chooseFont} onback={() => (fontPage = false)} />
          {:else}
            <div class="menu-page" in:fadeIn={{ duration: 180 }}>
              <div class="menu-label">메모 색상</div>
              <ColorSwatches value={color} onselect={chooseColor} />
              <div class="menu-separator"></div>
              <FontMenuItem value={font} onopen={() => (fontPage = true)} />
              <button type="button" class="menu-item" role="menuitem" onclick={showMain}>
                <LayoutList size={16} />
                메모 목록 열기
              </button>
              <button type="button" class="menu-item" role="menuitem" onclick={onhelp}>
                <CircleQuestionMark size={16} />
                사용법
              </button>
            </div>
          {/if}
        </PopoverMenu>
      </div>
      <button
        type="button"
        class="strip-button"
        aria-label="닫기"
        title="닫기"
        onclick={() => void appWindow.close()}
      >
        <X size={18} />
      </button>
    </div>
  </header>

  {#if error}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
  {/if}
{/snippet}

<style>
  /* 메모 창이 열리면 내용이 부드럽게 떠오른다. 머리띠는 위에서 내려온다. */
  .sticky {
    animation: rise-soft 0.5s var(--pn-ease-soft) backwards;
    display: flex;
    flex-direction: column;
    height: 100%;
    /* 안의 내용이 창보다 넓어져도 창 전체가 옆으로 밀리지 않게 한다. 밀리면 앱 색의 스크롤 막대와 바탕이 드러난다. */
    min-width: 0;
    overflow: hidden;
    background: var(--note-body);
    transition: background-color 200ms var(--pn-ease-out);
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
