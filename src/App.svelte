<script lang="ts">
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import PictureInPicture2 from "@lucide/svelte/icons/picture-in-picture-2";
  import Plus from "@lucide/svelte/icons/plus";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick } from "svelte";

  import NoteEditor from "./lib/NoteEditor.svelte";
  import {
    createNote,
    describeError,
    getSetting,
    listNotes,
    listNoteWindows,
    openNoteWindow,
    setSetting,
  } from "./lib/ipc/notes";
  import { resolveAppShortcut } from "./lib/shortcuts";
  import EmptyState from "./lib/ui/EmptyState.svelte";
  import HelpOverlay from "./lib/ui/HelpOverlay.svelte";

  const UNSAVED_MESSAGE = "저장하지 못한 변경이 있어서 이동하지 않았어요. 저장 상태를 확인해 주세요.";
  /** 사용법 안내를 한 번이라도 보았는지 기록하는 설정 키다. */
  const HELP_SEEN_KEY = "help.seen";

  // 독립 메모 창은 주소의 note 값으로 표시할 메모를 전달받는다.
  const standaloneNoteId = new URLSearchParams(window.location.search).get("note");
  const isStandalone = standaloneNoteId !== null;

  let currentId = $state<string | null>(standaloneNoteId);
  /** 메모 관리 창이 처음 내용을 불러왔는지다. 불러오기 전에는 빈 화면을 보여 주지 않는다. */
  let ready = $state(isStandalone);
  /** 독립 창에서 편집 중인 메모다. 같은 메모를 두 창에서 동시에 편집하지 않는다. */
  let detached = $state<string[]>([]);
  let error = $state<string | null>(null);
  let noteEditor = $state<NoteEditor | null>(null);
  /** 메모 전환이나 창 분리가 진행 중이면 같은 동작을 다시 시작하지 않는다. */
  let busy = $state(false);
  let helpOpen = $state(false);
  /** 메모를 불러오지 못한 상태다. 메모가 없는 것과 구분하여 빈 화면을 보여 주지 않는다. */
  let loadFailed = $state(false);

  const isDetached = $derived(currentId !== null && detached.includes(currentId));

  /** 현재 편집기의 변경이 모두 저장되었는지 확인한다. 편집기가 없으면 저장할 것도 없다. */
  async function flushCurrent(): Promise<boolean> {
    return noteEditor ? noteEditor.flush() : true;
  }

  async function start(): Promise<void> {
    error = null;
    loadFailed = false;
    try {
      // 메모 관리 창이 다시 불러와져도 열려 있는 독립 창의 메모를 여기에서 편집하지 않도록 한다.
      detached = await listNoteWindows();
      const [latest] = await listNotes(1, 0);
      currentId = latest?.id ?? null;
      ready = true;
    } catch (cause) {
      error = describeError(cause);
      loadFailed = true;
      return;
    }
    // 메모가 있을 때만 안내한다. 메모가 없으면 편집 버튼이 화면에 없으므로 첫 메모를 만든 뒤에 안내한다.
    if (currentId !== null) await showHelpOnFirstRun();
  }

  /** 처음 실행했을 때 사용법 안내를 한 번 보여 준다. 실패해도 메모 편집에는 영향을 주지 않는다. */
  async function showHelpOnFirstRun(): Promise<void> {
    try {
      if ((await getSetting(HELP_SEEN_KEY)) !== null) return;
      helpOpen = true;
      await setSetting(HELP_SEEN_KEY, "1");
    } catch (cause) {
      error = describeError(cause);
    }
  }

  async function newNote(): Promise<void> {
    if (busy) return;
    busy = true;
    error = null;
    try {
      if (!(await flushCurrent())) {
        error = UNSAVED_MESSAGE;
        return;
      }
      currentId = (await createNote()).id;
    } catch (cause) {
      error = describeError(cause);
      return;
    } finally {
      busy = false;
    }
    await showHelpOnFirstRun();
  }

  async function detach(): Promise<void> {
    if (busy || currentId === null || isDetached) return;
    const id = currentId;
    busy = true;
    error = null;
    try {
      // 독립 창이 최신 내용을 읽도록 저장을 마친 뒤에 연다.
      if (!(await flushCurrent())) {
        error = UNSAVED_MESSAGE;
        return;
      }
      await openNoteWindow(id);
      if (!detached.includes(id)) detached = [...detached, id];
    } catch (cause) {
      error = describeError(cause);
    } finally {
      busy = false;
    }
  }

  async function closeHelp(): Promise<void> {
    helpOpen = false;
    await tick();
    // 안내를 열기 전에 포커스가 있던 곳이 사라졌으면 편집기로 돌려놓는다.
    if (document.activeElement === document.body) noteEditor?.focus();
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = resolveAppShortcut(event);
    if (action === null) return;
    event.preventDefault();
    // 키를 누르고 있어도 한 번만 실행한다.
    if (event.repeat) return;
    // 사용법 안내가 열려 있는 동안에는 안내를 닫는 동작만 받는다.
    if (helpOpen && action !== "help") return;
    switch (action) {
      case "help":
        if (helpOpen) void closeHelp();
        else helpOpen = true;
        break;
      case "save":
        void flushCurrent();
        break;
      case "new-note":
        if (!isStandalone) void newNote();
        break;
      case "close-window":
        // 닫기 요청은 저장 확인을 거친다. 메모 관리 창은 실수로 닫히지 않도록 단축키로 닫지 않는다.
        if (isStandalone) void getCurrentWindow().close();
        break;
    }
  }

  onMount(() => {
    window.addEventListener("keydown", onKeydown);
    if (isStandalone) {
      return () => window.removeEventListener("keydown", onKeydown);
    }

    void start();

    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>("note-window-closed", (event) => {
      detached = detached.filter((id) => id !== event.payload);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("keydown", onKeydown);
    };
  });
</script>

<!-- 사용법 안내가 열려 있는 동안에는 뒤의 화면이 포커스와 입력을 받지 않는다. -->
<main inert={helpOpen}>
  {#if !isStandalone}
    <header class="bar">
      <button
        type="button"
        class="pn-button-primary"
        data-help="new-note"
        onclick={newNote}
        disabled={busy}
      >
        <Plus size={18} />
        새 메모
      </button>
      <button
        type="button"
        class="pn-icon-button"
        data-help="detach"
        aria-label="독립 창으로 열기"
        onclick={detach}
        disabled={busy || currentId === null || isDetached}
      >
        <PictureInPicture2 size={18} />
      </button>
      <button
        type="button"
        class="pn-icon-button help"
        data-help="help"
        aria-label="사용법"
        aria-expanded={helpOpen}
        onclick={() => (helpOpen = true)}
      >
        <CircleQuestionMark size={18} />
      </button>
    </header>
  {/if}

  {#if error}
    <p class="error" role="alert">{error}</p>
  {/if}

  {#if loadFailed}
    <div class="notice">
      <p>메모를 불러오지 못했어요.</p>
      <button type="button" class="pn-button" onclick={() => void start()}>다시 시도</button>
    </div>
  {:else if !ready}
    <p class="notice">메모를 불러오고 있어요.</p>
  {:else if currentId === null}
    <EmptyState oncreate={newNote} disabled={busy} />
  {:else if isDetached}
    <p class="notice">
      이 메모는 독립 창에서 편집하고 있어요. 그 창을 닫으면 여기에서 다시 편집할 수 있어요.
    </p>
  {:else}
    {#key currentId}
      <NoteEditor
        bind:this={noteEditor}
        noteId={currentId}
        onhelp={isStandalone ? () => (helpOpen = true) : undefined}
      />
    {/key}
  {/if}

</main>

{#if helpOpen}
  <HelpOverlay onclose={closeHelp} />
{/if}

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 12px 12px 4px;
  }

  .help {
    margin-left: auto;
  }

  .notice {
    margin: 0;
    padding: 24px;
    color: var(--pn-text-subtle);
  }

  .notice p {
    margin: 0 0 12px;
  }

  .error {
    margin: 8px 12px 0;
    padding: 10px 14px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }
</style>
