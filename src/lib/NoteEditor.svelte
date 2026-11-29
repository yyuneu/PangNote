<script lang="ts">
  import Bold from "@lucide/svelte/icons/bold";
  import Calendar from "@lucide/svelte/icons/calendar";
  import Italic from "@lucide/svelte/icons/italic";
  import List from "@lucide/svelte/icons/list";
  import ListOrdered from "@lucide/svelte/icons/list-ordered";
  import SquareCheck from "@lucide/svelte/icons/square-check";
  import Strikethrough from "@lucide/svelte/icons/strikethrough";
  import Underline from "@lucide/svelte/icons/underline";
  import type { Editor } from "@tiptap/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick, type Snippet } from "svelte";

  import { createNoteEditor } from "./editor/createEditor";
  import { isValidDateString, msUntilNextLocalMidnight, todayLocal } from "./editor/dday";
  import { describeError, getNote, isRevisionConflict, saveNote, type Note } from "./ipc/notes";
  import { SaveClient, type SaveState } from "./save/saveClient";

  let {
    noteId,
    readonly = false,
    sticky = false,
    onsaved,
    onloaded,
    onclose,
    toolbarEnd,
  }: {
    noteId: string;
    /** 휴지통의 메모처럼 내용을 바꿀 수 없는 메모다. */
    readonly?: boolean;
    /** 독립 메모 창의 모양으로 표시한다. */
    sticky?: boolean;
    /** 변경이 모두 저장될 때마다 호출된다. */
    onsaved?: () => void;
    /** 메모를 불러온 뒤 호출된다. */
    onloaded?: (note: Note) => void;
    /** 창을 닫기 직전에, 변경을 모두 저장한 뒤 호출된다. */
    onclose?: () => Promise<void> | void;
    /** 도구 모음의 오른쪽 끝에 놓을 버튼이다. */
    toolbarEnd?: Snippet;
  } = $props();

  const SAVE_STATE_LABEL: Record<SaveState, string> = {
    saved: "저장됨",
    saving: "저장 중",
    error: "저장 실패 · 다시 시도 중",
    conflict: "저장할 수 없음",
  };

  const ICON_SIZE = 18;

  let editorElement: HTMLElement;
  let titleInput: HTMLInputElement;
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
  /** 커서 위치에 적용되어 있는 서식이다. 도구 모음의 버튼 상태에 반영한다. */
  let active = $state({
    checkbox: false,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    bulletList: false,
    orderedList: false,
  });

  /** 불러오기가 끝났고 충돌 상태가 아니며 읽기 전용이 아닐 때만 편집할 수 있다. */
  const editable = $derived(loaded && saveState !== "conflict" && !readonly);

  /**
   * 보류 중인 변경을 저장한다. 모든 변경이 저장되었으면 `true`를 반환한다.
   * `false`이면 저장하지 못한 변경이 남아 있다.
   */
  export async function flush(): Promise<boolean> {
    return client ? client.flush() : true;
  }

  /** 바로 입력할 수 있도록 제목이 비어 있으면 제목에, 아니면 본문의 끝에 커서를 둔다. */
  export function focus(): void {
    if (!editor || !editable) return;
    if (title === "") titleInput.focus();
    else editor.commands.focus("end");
  }

  function scheduleSave(): void {
    if (!editor || !client || readonly) return;
    const current = editor;
    // 한글 조합 중의 변경도 저장한다. 조합이 끝나기를 기다리면 공백 없이 이어 쓰는 동안
    // 저장이 계속 미뤄지고, 그 사이에 창을 닫으면 입력한 내용이 사라진다.
    client.update(() => ({ title, doc: JSON.stringify(current.getJSON()) }));
  }

  function refreshActive(): void {
    if (!editor) return;
    active = {
      checkbox: editor.state.selection.$from.parent.attrs.checked != null,
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
    };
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
    if (!editable) return;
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

  function closeDueInput(): void {
    dueTargetId = null;
    editor?.commands.focus();
  }

  function applyDueDate(value: string | null): void {
    if (!editor || dueTargetId === null) return;
    if (value !== null && !isValidDateString(value)) return;
    const pos = findParagraphById(dueTargetId);
    if (pos !== null) {
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "due", value));
    }
    closeDueInput();
  }

  /** 입력창이 열리면 바로 날짜를 입력할 수 있도록 포커스를 옮긴다. */
  function focusOnOpen(node: HTMLElement): void {
    node.focus();
  }

  function onDueKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDueInput();
    }
  }

  /** 입력란에서 Enter를 누르거나 적용 버튼을 누르면 호출된다. */
  function onDueSubmit(event: SubmitEvent): void {
    event.preventDefault();
    applyDueDate(dueValue);
  }

  function onSaveStateChange(state: SaveState): void {
    saveState = state;
    // 충돌 상태에서는 입력해도 저장되지 않으므로 편집을 막는다. 내용은 화면에 남겨 둔다.
    if (state === "conflict") editor?.setEditable(false);
    if (state === "saved") {
      closeBlocked = false;
      onsaved?.();
    }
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
    // 커서만 둔 채 서식을 켜면 문서와 선택 영역이 바뀌지 않으므로 transaction에서 갱신한다.
    created.on("transaction", refreshActive);
    if (readonly) created.setEditable(false);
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
    refreshActive();
    onloaded?.(note);
    await tick();
    if (unmounted || token !== loadToken) return;
    focus();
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

  /** 창을 닫기 전의 처리를 수행한다. 실패해도 닫기를 막지 않는다. */
  async function beforeClose(): Promise<void> {
    try {
      await onclose?.();
    } catch {
      // 닫기 전 처리의 실패로 창이 닫히지 않으면 안 된다. 메모의 저장과는 관계가 없다.
    }
  }

  function closeWithoutSaving(): void {
    void beforeClose().then(() => getCurrentWindow().destroy());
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
          return;
        }
        await beforeClose();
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

<section class="note" class:sticky>
  {#if loadError}
    <div class="banner" role="alert">
      <p>메모를 열 수 없어요. 저장된 내용은 그대로 두었어요.</p>
      <p class="detail">{loadError}</p>
    </div>
  {/if}

  {#if saveState === "conflict"}
    <div class="banner" role="alert">
      <p>
        다른 창에서 이 메모가 먼저 저장돼서 이 창의 변경은 저장할 수 없어요. 필요한 내용을 복사한 뒤 최신 내용을
        불러와 주세요.
      </p>
      <div class="banner-actions">
        <button type="button" class="pn-button" onclick={reload} disabled={loading}>
          최신 내용 불러오기
        </button>
        <!-- 메모 관리 창에서는 다른 메모로 옮기면 되므로 창 전체를 닫는 버튼을 두지 않는다. -->
        {#if sticky}
          <button type="button" class="pn-button" onclick={closeWithoutSaving}>저장하지 않고 닫기</button>
        {/if}
      </div>
    </div>
  {:else if closeBlocked}
    <div class="banner" role="alert">
      <p>저장하지 못한 변경이 있어서 창을 닫지 않았어요.</p>
      <div class="banner-actions">
        <button type="button" class="pn-button" onclick={retrySave}>다시 저장</button>
        <button type="button" class="pn-button" onclick={closeWithoutSaving}>저장하지 않고 닫기</button>
      </div>
    </div>
  {/if}

  <input
    class="title"
    type="text"
    placeholder="제목"
    aria-label="제목"
    disabled={!editable}
    bind:this={titleInput}
    bind:value={title}
    oninput={scheduleSave}
  />

  <div class="body" bind:this={editorElement}></div>

  {#if dueTargetId !== null}
    <!-- 대상 문단이 바뀌면 입력창을 다시 만들어 포커스를 입력란으로 옮긴다. -->
    {#key dueTargetId}
      <!-- Esc로 입력창을 닫기 위해 키 입력을 받는다. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <form class="due-popover" onkeydown={onDueKeydown} onsubmit={onDueSubmit}>
        <label for="due-date">마감일</label>
        <input
          id="due-date"
          type="date"
          min="1900-01-01"
          max="9999-12-31"
          bind:value={dueValue}
          use:focusOnOpen
        />
        <div class="due-actions">
          <button type="button" class="pn-button" onclick={() => applyDueDate(null)}>삭제</button>
          <button type="button" class="pn-button" onclick={closeDueInput}>취소</button>
          <button type="submit" class="pn-button-primary">적용</button>
        </div>
      </form>
    {/key}
  {/if}

  <footer class="toolbar">
    <div class="group">
      <button
        type="button"
        class="pn-icon-button"
        data-help="checkbox"
        aria-label="체크박스"
        aria-pressed={active.checkbox}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleCheckbox().run()}
      >
        <SquareCheck size={ICON_SIZE} />
      </button>
      <button
        type="button"
        class="pn-icon-button"
        data-help="due"
        aria-label="마감일"
        disabled={!editable}
        onclick={requestDueDateAtCursor}
      >
        <Calendar size={ICON_SIZE} />
      </button>
    </div>

    <div class="group format" data-help="format">
      <button
        type="button"
        class="pn-icon-button"
        aria-label="굵게"
        aria-pressed={active.bold}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleBold().run()}
      >
        <Bold size={ICON_SIZE} />
      </button>
      <button
        type="button"
        class="pn-icon-button"
        aria-label="기울임"
        aria-pressed={active.italic}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleItalic().run()}
      >
        <Italic size={ICON_SIZE} />
      </button>
      <button
        type="button"
        class="pn-icon-button"
        aria-label="밑줄"
        aria-pressed={active.underline}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleUnderline().run()}
      >
        <Underline size={ICON_SIZE} />
      </button>
      <button
        type="button"
        class="pn-icon-button"
        aria-label="취소선"
        aria-pressed={active.strike}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleStrike().run()}
      >
        <Strikethrough size={ICON_SIZE} />
      </button>
    </div>

    <div class="group lists" data-help="lists">
      <button
        type="button"
        class="pn-icon-button"
        aria-label="글머리 기호 목록"
        aria-pressed={active.bulletList}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleBulletList().run()}
      >
        <List size={ICON_SIZE} />
      </button>
      <button
        type="button"
        class="pn-icon-button"
        aria-label="번호 목록"
        aria-pressed={active.orderedList}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered size={ICON_SIZE} />
      </button>
    </div>

    <div class="trailing">
      {#if loaded}
        <span
          class="status"
          data-state={saveState}
          data-help="save-status"
          role="status"
          title={SAVE_STATE_LABEL[saveState]}
        >
          <span class="status-label">{SAVE_STATE_LABEL[saveState]}</span>
        </span>
      {/if}
      {#if toolbarEnd}{@render toolbarEnd()}{/if}
    </div>
  </footer>
</section>

<style>
  .note {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 8px 12px 0;
    padding: 10px 14px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }

  .banner p {
    margin: 0;
  }

  .banner .detail {
    flex-basis: 100%;
    opacity: 0.85;
  }

  .banner-actions {
    display: flex;
    gap: 6px;
  }

  .title {
    margin: 0;
    padding: 4px 28px 6px;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .title:disabled {
    opacity: 1;
    -webkit-text-fill-color: var(--pn-text);
  }

  .title::placeholder {
    color: var(--pn-text-secondary);
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px 28px 16px;
  }

  /* 독립 메모 창: 에셋 시트의 메모지 모양이다. 도구 모음은 아래쪽에 붙은 띠로 표시한다. */
  .note.sticky .title {
    padding: 14px 20px 4px;
    font-size: 20px;
  }

  .note.sticky .body {
    padding: 6px 20px 12px;
  }

  .note.sticky .toolbar {
    margin: 0;
    padding: 6px 10px;
    border-width: 1px 0 0;
    border-color: var(--note-line);
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }

  .note.sticky .due-popover {
    bottom: 54px;
    left: 10px;
  }

  .due-popover {
    position: absolute;
    bottom: 64px;
    left: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 248px;
    padding: 14px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
    animation: popover-in 180ms var(--pn-ease-out) both;
  }

  .due-popover label {
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
  }

  .due-popover input {
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-sm);
    background: var(--pn-bg);
  }

  .due-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .due-actions .pn-button-primary {
    height: 32px;
    padding: 0 14px;
  }

  .toolbar {
    /* 도구 모음의 너비에 따라 표시할 묶음을 정한다. */
    container: toolbar / inline-size;
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 12px 12px;
    padding: 6px 8px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
  }

  .group {
    display: flex;
    gap: 2px;
  }

  /* 구분선은 묶음의 바깥에 그린다. 사용법 안내가 묶음의 영역을 버튼에 꼭 맞게 두르기 때문이다. */
  .group + .group {
    position: relative;
    margin-left: 13px;
  }

  .group + .group::before {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -9px;
    width: 1px;
    background: var(--pn-border);
    content: "";
  }

  .trailing {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin-left: auto;
    padding-left: 8px;
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 4px 8px;
    border-radius: var(--pn-radius-sm);
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  .status-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status::before {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pn-sage);
    content: "";
  }

  /* 좁은 창에서는 저장 상태를 점으로만 표시한다. 문구는 마우스를 올리면 볼 수 있다. */
  @container toolbar (max-width: 520px) {
    .status-label {
      display: none;
    }
  }

  /* 독립 메모 창처럼 더 좁은 창에서는 목록 버튼을, 그다음에는 서식 버튼을 숨긴다.
     숨긴 기능은 단축키로 사용할 수 있다. */
  @container toolbar (max-width: 380px) {
    .group.lists {
      display: none;
    }
  }

  @container toolbar (max-width: 300px) {
    .group.format {
      display: none;
    }
  }

  .status[data-state="saving"]::before {
    background: var(--pn-butter);
  }

  .status[data-state="error"],
  .status[data-state="conflict"] {
    color: var(--pn-danger);
  }

  .status[data-state="error"]::before,
  .status[data-state="conflict"]::before {
    background: var(--pn-danger);
  }

  @keyframes popover-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  /* 편집기 본문 */
  .body :global(.ProseMirror) {
    min-height: 100%;
    outline: 0;
    color: var(--pn-text);
    font-size: 15px;
    line-height: 1.7;
  }

  .body :global(.ProseMirror p) {
    margin: 0;
  }

  .body :global(.ProseMirror h1),
  .body :global(.ProseMirror h2),
  .body :global(.ProseMirror h3) {
    margin: 0.9em 0 0.3em;
    line-height: 1.35;
  }

  .body :global(.ProseMirror ul),
  .body :global(.ProseMirror ol) {
    margin: 0;
    padding-left: 1.4em;
  }

  .body :global(.ProseMirror blockquote) {
    margin: 6px 0;
    padding-left: 14px;
    border-left: 3px solid var(--pn-lavender);
    color: var(--pn-text-subtle);
  }

  .body :global(.ProseMirror code) {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--pn-accent-soft);
    font-size: 0.92em;
  }

  .body :global(.ProseMirror pre) {
    margin: 6px 0;
    padding: 10px 12px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-accent-soft);
    overflow-x: auto;
  }

  .body :global(.ProseMirror pre code) {
    padding: 0;
    background: transparent;
  }

  .body :global(.pn-block) {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .body :global(.pn-gutter) {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 8px;
    /* 본문 첫 줄의 높이에 맞춘다. */
    height: 1.7em;
    user-select: none;
  }

  .body :global(.pn-content) {
    flex: 1;
    min-width: 0;
    transition: color 180ms var(--pn-ease-out);
  }

  .body :global(.pn-check) {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1.5px solid var(--pn-accent);
    border-radius: 5px;
    background: var(--pn-surface) center / 12px no-repeat;
    cursor: pointer;
    transition:
      background-color 180ms var(--pn-ease-out),
      border-color 180ms var(--pn-ease-out);
  }

  .body :global(.pn-check:hover) {
    border-color: var(--pn-accent-text);
  }

  .body :global(.pn-block[data-checked="true"] .pn-check) {
    border-color: var(--pn-accent);
    background-color: var(--pn-accent);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-6.5' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  }

  /* 완료 표시는 문단 속성에 따라 적용하며 본문의 서식은 변경하지 않는다. */
  .body :global(.pn-block[data-checked="true"] .pn-content) {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  /* 마감일 칩: 시안의 Due Date (Chip) */
  .body :global(.pn-due) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 4px 0 8px;
    border: 1px solid var(--pn-border);
    border-radius: 7px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 12px;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: border-color 140ms var(--pn-ease-out);
  }

  .body :global(.pn-due:hover) {
    border-color: var(--pn-lavender);
  }

  .body :global(.pn-due::before) {
    width: 13px;
    height: 13px;
    background: currentColor;
    content: "";
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 2v4M16 2v4M3 10h18'/%3E%3Crect x='3' y='4' width='18' height='18' rx='2'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }

  .body :global(.pn-dday) {
    padding: 3px 6px;
    border-radius: 5px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .body :global(.pn-due[data-state="today"] .pn-dday) {
    background: var(--pn-accent-text);
    color: #ffffff;
  }

  .body :global(.pn-due[data-state="overdue"] .pn-dday) {
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
  }
</style>
