<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { onMount } from "svelte";

  import NoteEditor from "./lib/NoteEditor.svelte";
  import {
    createNote,
    describeError,
    listNotes,
    listNoteWindows,
    openNoteWindow,
  } from "./lib/ipc/notes";

  const UNSAVED_MESSAGE = "저장하지 못한 변경이 있어 이동하지 않았다. 저장 상태를 확인한다.";

  // 독립 메모 창은 주소의 note 값으로 표시할 메모를 전달받는다.
  const standaloneNoteId = new URLSearchParams(window.location.search).get("note");

  let currentId = $state<string | null>(standaloneNoteId);
  /** 독립 창에서 편집 중인 메모다. 같은 메모를 두 창에서 동시에 편집하지 않는다. */
  let detached = $state<string[]>([]);
  let error = $state<string | null>(null);
  let noteEditor = $state<NoteEditor | null>(null);
  /** 메모 전환이나 창 분리가 진행 중이면 같은 동작을 다시 시작하지 않는다. */
  let busy = $state(false);

  const isDetached = $derived(currentId !== null && detached.includes(currentId));

  /** 현재 편집기의 변경이 모두 저장되었는지 확인한다. 편집기가 없으면 저장할 것도 없다. */
  async function flushCurrent(): Promise<boolean> {
    return noteEditor ? noteEditor.flush() : true;
  }

  async function start(): Promise<void> {
    // 메모 관리 창이 다시 불러와져도 열려 있는 독립 창의 메모를 여기에서 편집하지 않도록 한다.
    detached = await listNoteWindows();
    const [latest] = await listNotes(1, 0);
    currentId = latest?.id ?? (await createNote()).id;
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
    } finally {
      busy = false;
    }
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

  onMount(() => {
    if (standaloneNoteId !== null) return;

    start().catch((cause: unknown) => {
      error = describeError(cause);
    });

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
    };
  });
</script>

<main>
  {#if standaloneNoteId === null}
    <header class="actions">
      <button type="button" onclick={newNote} disabled={busy}>새 메모</button>
      <button type="button" onclick={detach} disabled={busy || currentId === null || isDetached}>
        독립 창으로 열기
      </button>
    </header>
  {/if}

  {#if error}
    <p class="error" role="alert">{error}</p>
  {/if}

  {#if currentId === null}
    <p class="notice">메모를 불러오는 중이다.</p>
  {:else if isDetached}
    <p class="notice">이 메모는 독립 창에서 편집 중이다. 창을 닫으면 여기에서 다시 편집할 수 있다.</p>
  {:else}
    {#key currentId}
      <NoteEditor bind:this={noteEditor} noteId={currentId} />
    {/key}
  {/if}
</main>

<style>
  :global(html),
  :global(body),
  :global(#app) {
    height: 100%;
    margin: 0;
  }

  :global(body) {
    font-family: system-ui, sans-serif;
    background: #fafaf8;
  }

  main {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .actions {
    display: flex;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid #e5e5e5;
    font-size: 13px;
  }

  .notice {
    padding: 16px;
    color: #737373;
  }

  .error {
    margin: 0;
    padding: 10px 16px;
    background: #fdecea;
    color: #8c1d18;
    font-size: 13px;
  }
</style>
