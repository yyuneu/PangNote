<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import History from "@lucide/svelte/icons/history";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { formatDueDate, isValidDateString, todayLocal } from "../editor/dday";
  import { t } from "../i18n";
  import {
    describeError,
    getNoteVersion,
    listNoteVersions,
    type NoteVersion,
    type NoteVersionDetail,
  } from "../ipc/notes";
  import { enter } from "../motion/enter";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { fadeIn, fadeSoft, popIn, popOut } from "../motion/transitions";
  import { formatDateTime } from "../time";
  import { previewBlocks } from "./docPreview";
  import { noteLabel } from "./noteLabel";
  import { trapFocus } from "./focusTrap";

  let {
    noteId,
    onrestore,
    onclose,
  }: {
    noteId: string;
    /** 고른 버전으로 되돌린다. 저장과 다시 읽기는 부모가 맡는다. */
    onrestore: (versionId: number) => Promise<void>;
    onclose: () => void;
  } = $props();

  let versions = $state<NoteVersion[] | null>(null);
  let selectedId = $state<number | null>(null);
  let detail = $state<NoteVersionDetail | null>(null);
  let error = $state<string | null>(null);
  let restoring = $state(false);

  let dialog: HTMLElement;
  let list = $state<HTMLElement | null>(null);
  let indicator = $state<HTMLElement | null>(null);
  let slider: SlidingIndicator | undefined;
  let placedId: number | null | undefined;
  /** 버전을 빠르게 바꿔 골랐을 때 늦게 도착한 내용을 버리기 위한 번호다. */
  let loadToken = 0;
  /** 이미 읽은 버전의 내용이다. 같은 버전을 다시 고르면 바로 보여 준다. */
  const cache = new Map<number, NoteVersionDetail>();

  const blocks = $derived(detail === null ? [] : previewBlocks(detail.doc));

  async function select(id: number): Promise<void> {
    selectedId = id;
    error = null;
    // 읽어 둔 버전을 골라도 번호를 올린다. 앞서 고른 버전의 내용이 늦게 도착해 이 버전을 덮지 않게 한다.
    const token = ++loadToken;
    const cached = cache.get(id);
    if (cached) {
      detail = cached;
      return;
    }
    try {
      const loaded = await getNoteVersion(id);
      cache.set(id, loaded);
      if (token === loadToken) detail = loaded;
    } catch (cause) {
      if (token === loadToken) error = describeError(cause);
    }
  }

  async function restore(): Promise<void> {
    // 미리보기에 보이는 버전과 고른 버전이 같을 때만 되돌린다. 읽는 중이거나 읽지 못했으면 앞의 버전이 보이고 있다.
    if (selectedId === null || restoring || detail?.id !== selectedId) return;
    restoring = true;
    error = null;
    try {
      await onrestore(selectedId);
    } catch (cause) {
      error = describeError(cause);
    } finally {
      restoring = false;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onclose();
      return;
    }
    if (versions === null || versions.length === 0 || selectedId === null) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // 목록에서 위아래 화살표로 버전을 옮겨 본다.
      if (!(event.target instanceof HTMLElement) || !event.target.closest(".versions")) return;
      event.preventDefault();
      const index = versions.findIndex((version) => version.id === selectedId);
      const next = versions[Math.min(versions.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
      void select(next.id);
      list?.querySelector<HTMLElement>(`[data-version="${next.id}"]`)?.focus();
    }
  }

  // 선택 표시는 목록이 그려진 뒤에 만든다.
  $effect(() => {
    if (list === null || indicator === null) return;
    const created = new SlidingIndicator(list, indicator, "box");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  $effect(() => {
    const current = selectedId;
    void versions;
    void list;
    const changed = placedId !== undefined && placedId !== current;
    placedId = current;
    slider?.place(current === null ? null : `[data-version="${current}"]`, changed ? "select" : "instant");
  });

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.focus();
    window.addEventListener("keydown", onKeydown, true);
    void (async () => {
      try {
        versions = await listNoteVersions(noteId);
        if (versions.length > 0) await select(versions[0].id);
      } catch (cause) {
        versions = [];
        error = describeError(cause);
      }
    })();
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<!-- 메모의 버전 기록이다. 앱 색을 따른다. -->
<div class="backdrop" in:fadeSoft={{ duration: 200 }} out:fadeSoft>
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="versions-title"
    tabindex="-1"
    bind:this={dialog}
    use:trapFocus
    in:popIn={{ y: 14, scale: 0.94, duration: 360 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header class="head">
      <History size={18} />
      <h2 id="versions-title">{t("버전 기록")}</h2>
      <span class="policy">{t("저장할 때 10분마다 한 번, 메모마다 50개까지 남아요")}</span>
      <button type="button" class="pn-icon-button close" aria-label={t("닫기")} onclick={onclose}>
        <X size={18} />
      </button>
    </header>

    <div class="body">
      <div class="versions" bind:this={list}>
        <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
        {#if versions === null}
          <p class="empty">{t("버전을 불러오고 있어요.")}</p>
        {:else if versions.length === 0}
          <p class="empty" in:fadeIn>{t("아직 남은 버전이 없어요. 메모를 고치면 처음 저장할 때부터 남아요.")}</p>
        {:else}
          {#each versions as version, index (version.id)}
            {@const label = noteLabel(version)}
            <button
              type="button"
              class="version"
              data-version={version.id}
              aria-current={version.id === selectedId ? "true" : undefined}
              use:enter={{ index }}
              onclick={() => void select(version.id)}
            >
              <span class="when">{formatDateTime(new Date(version.createdAt))}</span>
              <span class="what">{label.name}</span>
              <span class="snippet">{label.rest || (label.empty || version.title.trim() !== "" ? t("내용 없음") : "\u00a0")}</span>
            </button>
          {/each}
        {/if}
      </div>

      <div class="preview">
        {#if detail}
          {#key detail.id}
            <article class="doc" in:fadeIn>
              <h3 class:untitled={detail.title === ""}>{detail.title || t("제목 없음")}</h3>
              {#each blocks as block, index (index)}
                <div
                  class="block"
                  class:heading={block.kind === "heading"}
                  class:done={block.checked === true}
                  data-level={block.level}
                  style:padding-left="{block.depth * 18}px"
                >
                  {#if block.checked !== null}
                    <span class="box" class:on={block.checked} aria-label={block.checked ? t("완료") : t("할 일")}>
                      {#if block.checked}<Check size={11} strokeWidth={3.2} />{/if}
                    </span>
                  {:else if block.marker}
                    <span class="marker">{block.marker}</span>
                  {/if}
                  <span class="text">{block.text || " "}</span>
                  {#if block.due}<span class="due">{isValidDateString(block.due) ? formatDueDate(block.due, todayLocal()) : block.due}</span>{/if}
                </div>
              {/each}
            </article>
          {/key}
        {/if}
      </div>
    </div>

    <footer class="foot">
      {#if error}
        <p class="error" role="alert" in:popIn={{ y: -4 }}>{error}</p>
      {:else}
        <p class="note">{t("되돌리기 전의 지금 내용도 버전으로 남아서 다시 돌아올 수 있어요.")}</p>
      {/if}
      <button type="button" class="pn-button" onclick={onclose}>{t("닫기")}</button>
      <button
        type="button"
        class="pn-button-primary restore"
        disabled={selectedId === null || restoring || detail?.id !== selectedId}
        onclick={restore}
      >
        <RotateCcw size={15} />
        {t("이 버전으로 되돌리기")}
      </button>
    </footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--pn-scrim);
  }

  .dialog {
    display: flex;
    flex-direction: column;
    width: min(780px, 100%);
    height: min(540px, 100%);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    outline: 0;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
    overflow: hidden;
  }

  .head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 9px;
    padding: 14px 14px 14px 20px;
    border-bottom: 1px solid var(--pn-border);
    color: var(--pn-accent-text);
  }

  h2 {
    margin: 0;
    color: var(--pn-text);
    font-size: 16px;
    font-weight: 700;
  }

  .policy {
    margin-left: 4px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .close {
    margin-left: auto;
  }

  .body {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  /* 항목의 offsetTop이 이 요소 기준이 되도록 relative로 둔다. */
  .versions {
    position: relative;
    flex: none;
    width: 260px;
    padding: 8px;
    border-right: 1px solid var(--pn-border);
    background: var(--pn-bg);
    overflow-x: hidden;
    overflow-y: auto;
  }

  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: 11px;
    background: var(--pn-accent-soft);
    opacity: 0;
    pointer-events: none;
    transition: opacity 300ms var(--pn-ease-soft);
  }

  .version {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 10px 12px;
    border: 0;
    border-radius: 11px;
    background: transparent;
    color: var(--pn-text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color 220ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  /* 고르지 않은 버전은 올리면 옅게 물든다. 고른 버전은 뒤의 표시가 이미 알려 준다. */
  .version:not([aria-current="true"]):hover {
    background: var(--pn-hover);
  }

  .version:active {
    scale: 0.98;
  }

  .version + .version {
    margin-top: 2px;
  }

  .when {
    font-size: 13.5px;
    font-weight: 600;
  }

  .version[aria-current="true"] .when {
    color: var(--pn-accent-text);
  }

  .what,
  .snippet {
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .what {
    color: var(--pn-text);
  }

  .empty {
    margin: 0;
    padding: 16px 10px;
    color: var(--pn-text-subtle);
    font-size: 13px;
    text-wrap: pretty;
  }

  .preview {
    flex: 1;
    min-width: 0;
    padding: 22px 28px;
    overflow-y: auto;
  }

  h3 {
    margin: 0 0 14px;
    font-size: 20px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  h3.untitled {
    color: var(--pn-text-secondary);
  }

  .block {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-height: 24px;
    padding: 2px 0;
    font-size: 14.5px;
    line-height: 1.6;
  }

  .block.heading {
    margin-top: 6px;
    font-weight: 700;
  }

  .block.heading[data-level="1"] {
    font-size: 18px;
  }

  .block.heading[data-level="2"] {
    font-size: 16.5px;
  }

  .text {
    min-width: 0;
    white-space: pre-wrap;
    /* 편집기에서 Tab으로 띄운 칸의 폭이다. 제목과 본문이 같은 자리에서 시작한다. */
    tab-size: 30px;
    overflow-wrap: anywhere;
  }

  .done .text {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  .box {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 16px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 5px;
    color: var(--pn-on-accent);
    translate: 0 3px;
  }

  .box.on {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  .marker {
    flex: none;
    min-width: 14px;
    color: var(--pn-text-subtle);
  }

  .due {
    flex: none;
    padding: 0 7px;
    border-radius: 6px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-size: 12px;
  }

  .foot {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 12px 14px 12px 20px;
    border-top: 1px solid var(--pn-border);
  }

  .note,
  .error {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .error {
    color: var(--pn-danger);
  }

  .foot .pn-button,
  .restore {
    height: 36px;
    padding: 0 14px;
  }

  .restore {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
</style>
