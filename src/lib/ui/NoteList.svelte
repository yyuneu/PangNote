<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Search from "@lucide/svelte/icons/search";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import Star from "@lucide/svelte/icons/star";

  import { formatDday, formatDueDate, isValidDateString, todayLocal } from "../editor/dday";
  import type { NoteSummary, NoteView } from "../ipc/notes";
  import { formatUpdatedAt } from "../time";

  let {
    notes,
    view,
    selectedId,
    onselect,
  }: {
    notes: NoteSummary[];
    view: NoteView;
    selectedId: string | null;
    onselect: (id: string) => void;
  } = $props();

  const NOT_READY = "아직 준비 중이에요";

  const SORT_LABEL: Record<NoteView, string> = {
    all: "최근 수정순",
    tasks: "최근 수정순",
    scheduled: "마감일순",
    favorites: "최근 수정순",
    trash: "최근 삭제순",
  };

  const EMPTY_LABEL: Record<NoteView, string> = {
    all: "아직 메모가 없어요",
    tasks: "남은 할 일이 없어요",
    scheduled: "예정된 항목이 없어요",
    favorites: "즐겨찾기한 메모가 없어요",
    trash: "휴지통이 비어 있어요",
  };

  /** 항목의 아랫줄에 표시할 문구다. 예정된 항목에서는 마감일과 남은 날을 보여 준다. */
  function meta(note: NoteSummary): string {
    if (view === "scheduled" && isValidDateString(note.nextDue)) {
      const today = todayLocal();
      return `${formatDueDate(note.nextDue, today)} · ${formatDday(note.nextDue, today)}`;
    }
    if (view === "trash" && note.deletedAt) return `삭제 ${formatUpdatedAt(note.deletedAt)}`;
    return formatUpdatedAt(note.updatedAt);
  }
</script>

<section class="list-pane" aria-label="메모 목록">
  <div class="search-row">
    <label class="search" title={NOT_READY}>
      <Search size={16} />
      <input type="text" placeholder="메모 검색 (Ctrl+K)" aria-label="메모 검색" disabled />
    </label>
    <button type="button" class="pn-icon-button filter" aria-label="필터" title={NOT_READY} disabled>
      <SlidersHorizontal size={17} />
    </button>
  </div>

  <div class="sort">
    {SORT_LABEL[view]}
    <ChevronDown size={14} />
  </div>

  {#if notes.length === 0}
    <p class="empty">{EMPTY_LABEL[view]}</p>
  {:else}
    <ul class="items">
      {#each notes as note (note.id)}
        <li>
          <button
            type="button"
            class="note"
            aria-current={note.id === selectedId ? "true" : undefined}
            onclick={() => onselect(note.id)}
          >
            <span class="head">
              <span class="title" class:untitled={note.title === ""}>{note.title || "제목 없음"}</span>
              {#if note.favorite}
                <Star size={13} fill="currentColor" class="star" />
              {/if}
              <span class="dot" data-note-color={note.color} aria-hidden="true"></span>
            </span>
            <span class="preview">{note.preview || "내용 없음"}</span>
            <span class="meta">{meta(note)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .list-pane {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 256px;
    min-height: 0;
    border-right: 1px solid var(--pn-border);
    background: #f8f5fe;
  }

  .search-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 14px 12px 0;
  }

  .search {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: var(--pn-surface);
    color: var(--pn-text-secondary);
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font-size: 13.5px;
  }

  .search input::placeholder {
    color: var(--pn-text-secondary);
  }

  .filter {
    flex: none;
    width: 36px;
    height: 36px;
  }

  .sort {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 12px 18px 8px;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  .empty {
    margin: 0;
    padding: 24px 18px;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
  }

  .items {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 8px 10px;
    overflow-y: auto;
    list-style: none;
  }

  li + li {
    margin-top: 2px;
  }

  .note {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    padding: 12px 12px 11px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--pn-text);
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms var(--pn-ease-out);
  }

  .note:hover {
    background: rgba(155, 126, 219, 0.08);
  }

  .note[aria-current="true"] {
    background: #e9e0f8;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title.untitled {
    color: var(--pn-text-secondary);
    font-weight: 500;
  }

  .head :global(.star) {
    flex: none;
    color: #e2b93b;
  }

  .dot {
    flex: none;
    width: 12px;
    height: 12px;
    border: 1px solid var(--note-line);
    border-radius: 4px;
    background: var(--note-dot);
  }

  .preview,
  .meta {
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta {
    font-size: 12.5px;
  }
</style>
