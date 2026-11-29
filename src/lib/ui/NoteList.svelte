<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Search from "@lucide/svelte/icons/search";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import Star from "@lucide/svelte/icons/star";

  import { formatDday, formatDueDate, isValidDateString, todayLocal } from "../editor/dday";
  import type { NoteSummary, NoteView } from "../ipc/notes";
  import { enter } from "../motion/enter";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { listFlip, popIn, popOut } from "../motion/transitions";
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

  let scroller: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  /** 직전에 배치한 메모다. 바뀌었을 때만 이동 애니메이션을 준다. 첫 배치 전에는 undefined다. */
  let placedId: string | null | undefined;

  // mount와 해제
  $effect(() => {
    const created = new SlidingIndicator(scroller, indicator, "box");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  // 선택 변경은 애니메이션으로, 목록 내용의 변경(저장 뒤의 순서 변경 등)은 즉시 반영한다.
  $effect(() => {
    const current = selectedId;
    void notes;
    const changed = placedId !== undefined && placedId !== current;
    placedId = current;
    // 선택이 같고 목록만 바뀌었으면 항목의 자리 이동(listFlip)을 따라간다.
    slider?.place(current === null ? null : `[data-note="${CSS.escape(current)}"]`, changed ? "select" : "follow");
  });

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

  <!-- 스크롤 영역이 선택 표시의 기준이다. 표시가 목록과 함께 스크롤된다. -->
  <div class="scroller" bind:this={scroller}>
    <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
    {#if notes.length === 0}
      <p class="empty">{EMPTY_LABEL[view]}</p>
    {:else}
      <ul class="items">
        {#each notes as note, index (note.id)}
          <li animate:listFlip out:popOut={{ y: 0, scale: 0.94 }}>
            <button
              type="button"
              class="note"
              data-note={note.id}
              aria-current={note.id === selectedId ? "true" : undefined}
              use:enter={{ index }}
              onclick={() => onselect(note.id)}
            >
              <span class="content">
                <span class="head">
                  <span class="title" class:untitled={note.title === ""}>{note.title || "제목 없음"}</span>
                  {#if note.favorite}
                    <span class="star-slot" in:popIn={{ y: 0, scale: 0.3, duration: 360 }} out:popOut={{ y: 0, scale: 0.5 }}>
                      <Star size={13} fill="currentColor" class="star" />
                    </span>
                  {/if}
                  <span class="dot" data-note-color={note.color} aria-hidden="true"></span>
                </span>
                <span class="preview">{note.preview || "내용 없음"}</span>
                <span class="meta">{meta(note)}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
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
    animation: rise-soft 0.6s var(--pn-ease-soft) 120ms backwards;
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
    animation: rise-soft 0.6s var(--pn-ease-soft) 180ms backwards;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 12px 18px 8px;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  .empty {
    animation: rise-soft 0.5s var(--pn-ease-soft) backwards;
    margin: 0;
    padding: 24px 18px;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
  }

  /* 항목의 offsetTop이 이 요소 기준이 되도록 relative로 둔다. hover로 커진 글자가 가로 스크롤을 만들지 않게 한다. */
  .scroller {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: 12px;
    background: #e9e0f8;
    opacity: 0;
    pointer-events: none;
    transition: opacity 300ms var(--pn-ease-soft);
    animation: indicator-in 0.7s var(--pn-ease-spring) 0.3s backwards;
  }

  .items {
    margin: 0;
    padding: 0 8px 10px;
    list-style: none;
  }

  li + li {
    margin-top: 2px;
  }

  .note {
    position: relative;
    z-index: 1;
    display: flex;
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

  /* 누르면 줄고, 선택되지 않은 항목은 올리면 커진다. 버튼이 아니라 내용만 키워 목록 밖으로 넘치지 않게 한다. */
  .content {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    transform-origin: left center;
    transition:
      scale 300ms var(--pn-ease-spring),
      color 200ms var(--pn-ease-soft);
  }

  .note:not([aria-current="true"]):hover .content {
    scale: 1.08;
  }

  .note:active .content {
    scale: 0.9;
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

  .star-slot {
    display: inline-flex;
    flex: none;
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
