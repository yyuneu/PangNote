<script lang="ts">
  import type { Editor } from "@tiptap/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  import { createNoteEditor } from "./editor/createEditor";
  import { isValidDateString, msUntilNextLocalMidnight, todayLocal } from "./editor/dday";
  import { describeError, getNote, isRevisionConflict, saveNote } from "./ipc/notes";
  import { SaveClient, type SaveState } from "./save/saveClient";

  let { noteId }: { noteId: string } = $props();

  const SAVE_STATE_LABEL: Record<SaveState, string> = {
    saved: "저장 완료",
    saving: "저장 중",
    error: "저장 실패, 재시도 중",
    conflict: "저장할 수 없음",
  };

  let editorElement: HTMLElement;
  let editor: Editor | null = null;
  let client: SaveClient | null = null;
  /** 컴포넌트가 제거된 뒤에 도착한 불러오기 결과를 무시하기 위한 표시다. */
  let unmounted = false;
  /** 불러오기가 겹쳤을 때 가장 마지막 요청의 결과만 반영하기 위한 번호다. */
  let loadToken = 0;

  let title = $state("");
  let loaded = $state(false);
  let loading = $state(false);
  let saveState = $state<SaveState>("saved");
  let loadError = $state<string | null>(null);
  /** 저장하지 못한 변경 때문에 창 닫기를 막은 상태다. */
  let closeBlocked = $state(false);
  /** 마감일을 입력받는 중인 문단의 식별자다. `null`이면 입력창을 닫는다. */
  let dueTargetId = $state<string | null>(null);
  let dueValue = $state("");

  /** 불러오기가 끝났고 충돌 상태가 아닐 때만 편집할 수 있다. */
  const editable = $derived(loaded && saveState !== "conflict");

  /**
   * 보류 중인 변경을 저장한다. 모든 변경이 저장되었으면 `true`를 반환한다.
   * `false`이면 저장하지 못한 변경이 남아 있다.
   */
  export async function flush(): Promise<boolean> {
    return client ? client.flush() : true;
  }

  function scheduleSave(): void {
    if (!editor || !client) return;
    const current = editor;
    // 한글 조합 중의 변경도 저장한다. 조합이 끝나기를 기다리면 공백 없이 이어 쓰는 동안
    // 저장이 계속 미뤄지고, 그 사이에 창을 닫으면 입력한 내용이 사라진다.
    client.update(() => ({ title, doc: JSON.stringify(current.getJSON()) }));
  }

  function findParagraphById(id: string): number | null {
    let found: number | null = null;
    editor?.state.doc.descendants((node, pos) => {
      if (found !== null) return false;
      if (node.type.name === "paragraph" && node.attrs.id === id) found = pos;
      return true;
    });
    return found;
  }

  function requestDueDate(pos: number): void {
    const node = editor?.state.doc.nodeAt(pos);
    if (!node || node.type.name !== "paragraph" || typeof node.attrs.id !== "string") return;
    // 입력창이 열린 동안 본문이 바뀌면 위치가 달라지므로 식별자로 대상을 기억한다.
    dueTargetId = node.attrs.id;
    dueValue = node.attrs.due ?? "";
  }

  function requestDueDateAtCursor(): void {
    if (!editor) return;
    // Svelte 컴포넌트에서는 $로 시작하는 변수 이름을 쓸 수 없다.
    const cursor = editor.state.selection.$from;
    if (cursor.parent.type.name === "paragraph") requestDueDate(cursor.before());
  }

  function applyDueDate(value: string | null): void {
    if (!editor || dueTargetId === null) return;
    if (value !== null && !isValidDateString(value)) return;
    const pos = findParagraphById(dueTargetId);
    if (pos !== null) {
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "due", value));
    }
    dueTargetId = null;
    editor.commands.focus();
  }

  function onSaveStateChange(state: SaveState): void {
    saveState = state;
    // 충돌 상태에서는 입력해도 저장되지 않으므로 편집을 막는다. 내용은 화면에 남겨 둔다.
    if (state === "conflict") editor?.setEditable(false);
    if (state === "saved") closeBlocked = false;
  }

  async function load(): Promise<void> {
    const token = ++loadToken;
    loading = true;
    try {
      await loadNote(token);
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  async function loadNote(token: number): Promise<void> {
    const note = await getNote(noteId);
    // 컴포넌트가 제거되었거나 더 새로운 불러오기가 시작되었으면 이 결과는 버린다.
    if (unmounted || token !== loadToken) return;
    // 스키마에 맞지 않는 문서이면 여기에서 예외가 발생하고 저장 클라이언트를 만들지 않는다.
    const created = createNoteEditor({
      element: editorElement,
      content: JSON.parse(note.doc),
      onUpdate: scheduleSave,
      onRequestDueDate: requestDueDate,
    });
    title = note.title;
    client = new SaveClient({
      noteId,
      revision: note.revision,
      save: saveNote,
      isConflict: isRevisionConflict,
      onStateChange: onSaveStateChange,
    });
    editor = created;
    saveState = "saved";
    loaded = true;
  }

  function reportLoadError(error: unknown): void {
    loadError = describeError(error);
  }

  /** 저장된 최신 내용을 다시 불러온다. 이 창에서 저장하지 못한 변경은 버려진다. */
  function reload(): void {
    if (loading) return;
    client?.dispose();
    client = null;
    editor?.destroy();
    editor = null;
    loaded = false;
    loadError = null;
    closeBlocked = false;
    dueTargetId = null;
    load().catch(reportLoadError);
  }

  async function retrySave(): Promise<void> {
    await flush();
  }

  function closeWithoutSaving(): void {
    void getCurrentWindow().destroy();
  }

  onMount(() => {
    let lastDay = todayLocal();
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    let stopCloseListener: (() => void) | undefined;

    function refreshIfDayChanged(): void {
      const today = todayLocal();
      if (today !== lastDay) {
        lastDay = today;
        editor?.commands.refreshDueLabels();
      }
    }

    // 자정이 지나면 D-Day를 다시 계산한다. 절전 복귀나 시각 변경은 창이 활성화될 때 확인한다.
    function scheduleMidnightRefresh(): void {
      midnightTimer = setTimeout(() => {
        refreshIfDayChanged();
        scheduleMidnightRefresh();
      }, msUntilNextLocalMidnight() + 1000);
    }

    load().catch(reportLoadError);
    scheduleMidnightRefresh();
    window.addEventListener("focus", refreshIfDayChanged);

    // 창을 닫기 전에 보류 중인 변경을 저장한다. 저장하지 못했으면 닫지 않고 사용자에게 알린다.
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (!(await flush())) {
          event.preventDefault();
          closeBlocked = true;
        }
      })
      .then((unlisten) => {
        if (unmounted) unlisten();
        else stopCloseListener = unlisten;
      });

    return () => {
      unmounted = true;
      clearTimeout(midnightTimer);
      window.removeEventListener("focus", refreshIfDayChanged);
      stopCloseListener?.();

      const closingEditor = editor;
      const closingClient = client;
      editor = null;
      client = null;
      // 진행 중이거나 보류 중인 저장을 끝까지 수행한다. 실패하면 저장 클라이언트가 계속 재시도하므로
      // 정리하지 않고 둔다. 편집기는 마지막 내용을 넘겨준 뒤에 정리한다.
      const flushed = closingClient ? closingClient.flush() : Promise.resolve(true);
      void flushed.finally(() => closingEditor?.destroy());
    };
  });
</script>

<section class="note">
  {#if loadError}
    <p class="banner" role="alert">
      메모를 열 수 없다: {loadError}
      <span>저장된 내용은 변경하지 않았다.</span>
    </p>
  {/if}

  {#if saveState === "conflict"}
    <p class="banner" role="alert">
      다른 창에서 이 메모가 먼저 저장되어 이 창의 변경을 저장할 수 없다. 필요한 내용을 복사한 뒤 최신 내용을 불러온다.
      <button type="button" onclick={reload} disabled={loading}>최신 내용 불러오기</button>
      <button type="button" onclick={closeWithoutSaving}>저장하지 않고 닫기</button>
    </p>
  {:else if closeBlocked}
    <p class="banner" role="alert">
      저장하지 못한 변경이 있어 창을 닫지 않았다.
      <button type="button" onclick={retrySave}>다시 저장</button>
      <button type="button" onclick={closeWithoutSaving}>저장하지 않고 닫기</button>
    </p>
  {/if}

  <input
    class="title"
    type="text"
    placeholder="제목"
    aria-label="제목"
    disabled={!editable}
    bind:value={title}
    oninput={scheduleSave}
  />

  <div class="body" bind:this={editorElement}></div>

  <footer class="toolbar">
    <button
      type="button"
      disabled={!editable}
      onclick={() => editor?.chain().focus().toggleCheckbox().run()}
    >
      체크박스
    </button>
    <button
      type="button"
      disabled={!editable}
      onclick={() => editor?.chain().focus().toggleChecked().run()}
    >
      완료 전환
    </button>
    <button type="button" disabled={!editable} onclick={requestDueDateAtCursor}>마감일</button>

    {#if dueTargetId !== null}
      <span class="due-input">
        <input type="date" aria-label="마감일" bind:value={dueValue} />
        <button type="button" onclick={() => applyDueDate(dueValue)}>적용</button>
        <button type="button" onclick={() => applyDueDate(null)}>삭제</button>
        <button type="button" onclick={() => (dueTargetId = null)}>취소</button>
      </span>
    {/if}

    {#if loaded}
      <span class="status" data-state={saveState} role="status">{SAVE_STATE_LABEL[saveState]}</span>
    {/if}
  </footer>
</section>

<style>
  .note {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 10px 16px;
    background: #fdecea;
    color: #8c1d18;
    font-size: 13px;
  }

  .title {
    border: 0;
    outline: 0;
    padding: 12px 16px 4px;
    font: inherit;
    font-size: 18px;
    font-weight: 700;
    color: #1a1a1a;
    background: transparent;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 16px 12px;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-top: 1px solid #e5e5e5;
    font-size: 13px;
  }

  .due-input {
    display: inline-flex;
    gap: 4px;
  }

  .status {
    margin-left: auto;
    color: #737373;
  }

  .status[data-state="error"],
  .status[data-state="conflict"] {
    color: #b3261e;
  }

  .body :global(.ProseMirror) {
    min-height: 100%;
    outline: 0;
    font-size: 15px;
    line-height: 1.7;
    color: #1a1a1a;
  }

  .body :global(.ProseMirror p) {
    margin: 0;
  }

  .body :global(.pn-block) {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .body :global(.pn-gutter) {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    /* 본문 첫 줄의 높이에 맞춘다. */
    height: 1.7em;
    user-select: none;
  }

  .body :global(.pn-content) {
    flex: 1;
    min-width: 0;
    transition: color 180ms ease;
  }

  .body :global(.pn-check) {
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1.5px solid #999999;
    border-radius: 4px;
    background: #ffffff;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      border-color 180ms ease;
  }

  .body :global(.pn-block[data-checked="true"] .pn-check) {
    border-color: #1a1a1a;
    background: #1a1a1a
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.5l2.5 2.5L12 5.5' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
      center / 12px no-repeat;
  }

  /* 완료 표시는 문단 속성에 따라 적용하며 본문의 서식은 변경하지 않는다. */
  .body :global(.pn-block[data-checked="true"] .pn-content) {
    color: #999999;
    text-decoration: line-through;
  }

  .body :global(.pn-due) {
    padding: 0 6px;
    border: 0;
    border-radius: 4px;
    background: #e6e8ed;
    color: #737373;
    font: inherit;
    font-size: 12px;
    line-height: 1.6;
    white-space: nowrap;
    cursor: pointer;
  }

  @media (prefers-reduced-motion: reduce) {
    .body :global(.pn-content),
    .body :global(.pn-check) {
      transition: none;
    }
  }
</style>
