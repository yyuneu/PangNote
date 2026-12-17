<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ListChecks from "@lucide/svelte/icons/list-checks";
  import PictureInPicture2 from "@lucide/svelte/icons/picture-in-picture-2";
  import Search from "@lucide/svelte/icons/search";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import Star from "@lucide/svelte/icons/star";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import { tick, untrack } from "svelte";

  import { formatDday, formatDueDate, isValidDateString, todayLocal } from "../editor/dday";
  import type { NoteColor, NoteOrder, NoteSummary, NoteView } from "../ipc/notes";
  import { dragReorder } from "../motion/dragReorder";
  import { enter } from "../motion/enter";
  import { prefersReducedMotion } from "../motion/prefersReducedMotion";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { listFlip, popIn, popOut } from "../motion/transitions";
  import { formatUpdatedAt } from "../time";
  import ColorSwatches from "./ColorSwatches.svelte";
  import { splitMatches } from "./highlight";
  import { noteLabel } from "./noteLabel";
  import PopoverMenu from "./PopoverMenu.svelte";
  import SelectMenu from "./SelectMenu.svelte";
  import { currentAfterRemoval } from "./selection";

  let {
    notes,
    view,
    selectedId,
    inFolder,
    order,
    filterColors,
    listKey,
    limit,
    selecting,
    selectedIds,
    floatingIds = [],
    busy,
    query = $bindable(""),
    searchInput = $bindable(null),
    onselect,
    onpick,
    onselecting,
    onselectall,
    onclear,
    ondelete,
    onundo = null,
    onorder,
    onfilter,
    onreorder,
  }: {
    notes: NoteSummary[];
    view: NoteView;
    selectedId: string | null;
    /** 폴더 안의 메모를 보고 있는지 여부다. */
    inFolder: boolean;
    /** 목록의 순서다. 예정된 항목은 이 값과 관계없이 마감일순이다. */
    order: NoteOrder;
    /** 목록을 가리는 색상이다. 비어 있으면 가리지 않는다. */
    filterColors: readonly NoteColor[];
    /**
     * 목록의 조건(보기, 폴더, 검색어, 색상)이다. 바뀌면 목록 전체를 한 번에 바꾼다.
     * 항목마다 사라지는 애니메이션을 주면 200개가 한꺼번에 움직여 저사양 PC에서 느려진다.
     */
    listKey: string;
    /** 한 번에 불러오는 메모의 수다. 이만큼 불러오면 더 있을 수 있다고 알린다. */
    limit: number;
    /** 여러 메모를 고르는 중인지 여부다. */
    selecting: boolean;
    /** 고른 메모다. */
    selectedIds: readonly string[];
    /** 바탕화면의 메모 창으로 떠 있는 메모다. 여기서는 편집할 수 없으므로 항목에 표시한다. */
    floatingIds?: readonly string[];
    /** 전환이나 삭제가 진행 중인지 여부다. 그동안에는 삭제를 받지 않는다. */
    busy: boolean;
    /** 검색어다. 입력을 멈추면 부모가 목록을 다시 읽는다. */
    query?: string;
    searchInput?: HTMLInputElement | null;
    onselect: (id: string) => void;
    /** 고르는 중에 누른 메모, 또는 Ctrl이나 Shift를 누른 채 누른 메모다. `range`는 기준 메모부터 그 메모까지다. */
    onpick: (id: string, mode: "toggle" | "range") => void;
    onselecting: (on: boolean) => void;
    onselectall: () => void;
    onclear: () => void;
    /** 지울 메모다. 항목의 삭제 버튼, Delete 키, 고른 메모의 삭제 버튼이 부른다. */
    ondelete: (ids: string[]) => Promise<boolean>;
    /** 방금 지운 메모를 되돌린다. 되돌릴 것이 없으면 null이다. 목록에 포커스가 있을 때 Ctrl+Z가 부른다. */
    onundo?: (() => void) | null;
    /** 목록의 순서를 고른다. */
    onorder: (order: NoteOrder) => void;
    /** 목록을 가릴 색상을 받는다. 빈 배열이면 가리지 않는다. */
    onfilter: (colors: NoteColor[]) => void;
    /** 메모를 끌어 놓았을 때 보이는 메모의 새 순서를 받는다. */
    onreorder: (ids: string[]) => void;
  } = $props();

  /** 검색에서 강조할 글자다. 앞뒤 공백은 찾지 않는다. */
  const needle = $derived(query.trim());
  const filtering = $derived(filterColors.length > 0);
  let filterOpen = $state(false);

  function toggleFilterColor(color: NoteColor): void {
    onfilter(filterColors.includes(color) ? filterColors.filter((item) => item !== color) : [...filterColors, color]);
  }

  const ORDER_OPTIONS: readonly { value: NoteOrder; label: string }[] = [
    { value: "updated", label: "최근 수정순" },
    { value: "created", label: "만든 날짜순" },
    { value: "title", label: "제목순" },
    { value: "manual", label: "직접 정렬" },
  ];
  /** 예정된 항목은 마감일순으로만 본다. */
  const DUE_ORDER_LABEL = "마감일순";

  const EMPTY_LABEL: Record<NoteView, string> = {
    all: "아직 메모가 없어요",
    tasks: "남은 할 일이 없어요",
    scheduled: "예정된 항목이 없어요",
    favorites: "즐겨찾기한 메모가 없어요",
  };

  const chosen = $derived(new Set(selectedIds));
  const floating = $derived(new Set(floatingIds));
  const allChosen = $derived(notes.length > 0 && selectedIds.length >= notes.length);
  /**
   * 메모를 끌어서 순서를 바꿀 수 있는지다. 마감일순인 목록, 검색어나 색상으로 가린 목록, 여러 메모를 고르는 중에는
   * 바꾸지 않는다. 가린 목록은 일부만 보이므로 끌어 놓은 자리가 전체 목록의 어디인지 정할 수 없다.
   */
  const sortable = $derived(view !== "scheduled" && needle === "" && !filtering && !selecting && !busy);
  /** 끌어 놓은 순서를 반영할 때다. 항목이 이미 새 자리에 있으므로 선택 표시도 움직임 없이 옮긴다. */
  let dropped = false;

  function commitOrder(ids: string[]): void {
    dropped = pane.querySelector("[data-reordering]") !== null;
    onreorder(ids);
  }

  let pane: HTMLElement;
  /**
   * 목록에서 삭제를 시작했을 때, 지운 뒤에 포커스를 둘 메모다. 지운 항목의 아래(없으면 위)에 남는 메모다.
   * 편집 화면에 열린 메모로 옮기지 않는다. Delete를 한 번 더 눌렀을 때 보고 있던 메모가 지워지지 않게 한다.
   */
  let refocus: { id: string | null } | null = null;
  let scroller: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  /** 직전에 배치한 메모다. 바뀌었을 때만 이동 애니메이션을 준다. 첫 배치 전에는 undefined다. */
  let placedId: string | null | undefined;

  // 선택 표시를 만들고, 목록이 사라질 때 해제한다.
  $effect(() => {
    const created = new SlidingIndicator(scroller, indicator, "box");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  /** 목록이 바뀌었을 때 먼저 그리는 항목 수다. 화면에 보이는 항목보다 조금 많다. */
  const FIRST_ROWS = 24;
  /** 그 뒤로 한 화면마다 더 그리는 항목 수다. 한 번에 200개를 그리면 저사양 PC에서 수백 ms 동안 멈춘다. */
  const MORE_ROWS = 20;
  /** 이 순번부터는 화면에 보일 때까지 배치와 그리기를 미룬다(content-visibility). 등장 애니메이션이 없는 항목이다. */
  const LAZY_FROM = 12;

  let grownKey = $state("");
  let grown = $state(0);
  /** 지금 그리는 항목 수다. 조건이 바뀐 직후에는 FIRST_ROWS개만 그리고 다음 화면부터 늘린다. */
  const rowLimit = $derived(grownKey === listKey ? grown : FIRST_ROWS);
  const rows = $derived(notes.length > rowLimit ? notes.slice(0, rowLimit) : notes);

  // 조건이 바뀌면 처음부터 나누어 그린다. 같은 조건의 갱신(저장 뒤 순서 변경 등)은 다 그린 상태를 유지한다.
  $effect(() => {
    const key = listKey;
    let frame = 0;
    grownKey = key;
    grown = FIRST_ROWS;
    const grow = (): void => {
      grown += MORE_ROWS;
      if (grown < notes.length) frame = requestAnimationFrame(grow);
      else grown = Number.POSITIVE_INFINITY;
    };
    frame = requestAnimationFrame(grow);
    return () => cancelAnimationFrame(frame);
  });

  // 선택 변경은 애니메이션으로, 목록 내용의 변경(저장 뒤의 순서 변경 등)은 즉시 반영한다.
  $effect(() => {
    const current = selectedId;
    void rows;
    const changed = placedId !== undefined && placedId !== current;
    placedId = current;
    // 선택이 같고 목록만 바뀌었으면 항목의 자리 이동(listFlip)을 따라간다.
    const mode = changed ? "select" : dropped ? "instant" : "follow";
    dropped = false;
    slider?.place(current === null ? null : `[data-note="${CSS.escape(current)}"]`, mode);
  });

  /** 항목의 아랫줄에 표시할 문구다. 예정된 항목에서는 마감일과 남은 날을 보여 준다. */
  function meta(note: NoteSummary): string {
    if (view === "scheduled" && isValidDateString(note.nextDue)) {
      const today = todayLocal();
      return `${formatDueDate(note.nextDue, today)} · ${formatDday(note.nextDue, today)}`;
    }
    return formatUpdatedAt(note.updatedAt);
  }

  /** 항목을 누른다. 고르는 중이거나 Ctrl, Shift를 누르고 있으면 메모를 열지 않고 고른다. */
  function clickRow(event: MouseEvent, id: string): void {
    if (event.shiftKey) onpick(id, "range");
    else if (selecting || event.ctrlKey || event.metaKey) onpick(id, "toggle");
    else onselect(id);
  }

  function remove(ids: string[]): void {
    if (ids.length === 0 || busy) return;
    const order = notes.map((note) => note.id);
    const from = ids.reduce((last, id) => (order.indexOf(id) > order.indexOf(last) ? id : last), ids[0]);
    const target = { id: currentAfterRemoval(order, ids, from) };
    refocus = target;
    // 묻는 창에서 취소했거나 지우지 못했으면 포커스를 옮기지 않는다.
    void ondelete(ids).then((deleted) => {
      if (!deleted && refocus === target) refocus = null;
    });
  }

  /** 글자를 넣는 곳에서 온 키인지다. 검색 칸의 Delete와 Ctrl+A는 글자에 쓴다. */
  function fromTextField(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]") !== null;
  }

  /**
   * 목록 안에 포커스가 있을 때의 키다. 편집기와 검색 칸의 키는 건드리지 않는다.
   * 키를 누르고 있어도 한 번만 받는다. Delete를 누르고 있다고 메모가 연달아 지워지지 않는다.
   */
  function onPaneKeydown(event: KeyboardEvent): void {
    if (fromTextField(event.target) || event.repeat || event.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (event.key === "Delete" && !mod && !event.altKey && !event.shiftKey) {
      const row = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-note]") : null;
      const ids = selecting ? [...selectedIds] : row?.dataset.note ? [row.dataset.note] : [];
      if (ids.length === 0) return;
      event.preventDefault();
      remove(ids);
    } else if (event.key === "Escape" && selecting) {
      event.preventDefault();
      event.stopPropagation();
      onselecting(false);
    } else if (mod && !event.altKey && !event.shiftKey && (event.code === "KeyA" || event.key.toLowerCase() === "a")) {
      if (notes.length === 0) return;
      event.preventDefault();
      onselectall();
    } else if (mod && !event.altKey && !event.shiftKey && (event.code === "KeyZ" || event.key.toLowerCase() === "z")) {
      // 실행 취소 버튼은 탭 순서의 끝에 있어 키보드로는 제때 닿기 어렵다.
      if (onundo === null) return;
      event.preventDefault();
      onundo();
    }
  }

  $effect(() => {
    const node = pane;
    node.addEventListener("keydown", onPaneKeydown);
    return () => node.removeEventListener("keydown", onPaneKeydown);
  });

  /** 고르기를 끝낸 뒤 고름 표시가 작아지며 사라지는 시간이다. CSS의 전환 시간과 같다. */
  const CHECK_LEAVE_MILLISECONDS = 150;
  /** 고름 표시를 그리는지다. 고르기를 끝내도 사라지는 동안에는 남겨 둔다. */
  let checksShown = $state(false);
  /** 고름 표시가 사라지는 중인지다. 표시를 항목마다 따로 움직이지 않고 목록의 상태 하나로 함께 움직인다. */
  let checksLeaving = $state(false);

  $effect(() => {
    if (selecting) {
      checksShown = true;
      checksLeaving = false;
      return;
    }
    if (!untrack(() => checksShown)) return;
    if (prefersReducedMotion()) {
      checksShown = false;
      return;
    }
    checksLeaving = true;
    const timer = setTimeout(() => {
      checksShown = false;
      checksLeaving = false;
    }, CHECK_LEAVE_MILLISECONDS);
    return () => clearTimeout(timer);
  });

  // 고르기를 시작하거나 끝내면 누른 버튼이 사라진다. 포커스를 막대의 첫 버튼으로 옮겨 Esc와 Delete를 계속 받는다.
  // 바뀌는 동안에는 사라지는 막대도 남아 있으므로 새로 나타난 막대에서 찾는다.
  let selectingSeen: boolean | undefined;
  $effect(() => {
    const first = selectingSeen === undefined;
    selectingSeen = selecting;
    // 처음 그릴 때는 옮기지 않는다.
    if (first) return;
    void tick().then(() => {
      // 누른 버튼은 사라지는 막대 안에 잠시 남아 있다. 포커스가 그 막대에 있거나 이미 잃었을 때만 옮긴다.
      const active = document.activeElement;
      if (active !== document.body && active?.closest(".bar") == null) return;
      const bar = selecting ? "select" : "sort";
      pane.querySelector<HTMLElement>(`.bar [data-bar="${bar}"] .text-button`)?.focus({ preventScroll: true });
    });
  });

  // 지운 항목에 있던 포커스는 그 자리에 남는 항목으로 옮긴다. 다른 곳에 포커스가 있으면 건드리지 않는다.
  $effect(() => {
    void rows;
    const target = refocus;
    if (target === null) return;
    void tick().then(() => {
      const active = document.activeElement;
      // 지운 항목은 사라지는 애니메이션 동안 화면에 남아 있다. 그 안의 포커스는 이미 잃은 것으로 본다.
      const row = active instanceof HTMLElement ? active.closest("li.row") : null;
      const leavingId = row?.querySelector<HTMLElement>("[data-note]")?.dataset.note;
      const leaving = leavingId !== undefined && !rows.some((note) => note.id === leavingId);
      if (active !== null && active !== document.body && document.contains(active) && !leaving) return;
      refocus = null;
      if (target.id === null) return;
      scroller.querySelector<HTMLElement>(`[data-note="${CSS.escape(target.id)}"]`)?.focus({ preventScroll: true });
    });
  });
</script>

<section class="list-pane" aria-label="메모 목록" bind:this={pane}>
  <div class="search-row" data-list-search>
    <label class="search" data-help="search">
      <Search size={16} />
      <input
        type="search"
        placeholder="메모 검색 (Ctrl+K)"
        aria-label="메모 검색"
        spellcheck="false"
        bind:value={query}
        bind:this={searchInput}
        onkeydown={(event) => {
          if (event.key === "Escape" && query !== "") {
            event.preventDefault();
            query = "";
          }
        }}
      />
    </label>
    <div class="filter-anchor">
      <button
        type="button"
        class="pn-icon-button filter"
        class:active={filtering}
        aria-label={filtering ? `필터 (색상 ${filterColors.length}개 적용 중)` : "필터"}
        aria-haspopup="menu"
        aria-expanded={filterOpen}
        title="필터"
        onclick={() => (filterOpen = !filterOpen)}
      >
        <SlidersHorizontal size={17} />
        {#if filtering}
          <span class="filter-dot" aria-hidden="true" in:popIn={{ y: 0, scale: 0.3, duration: 280 }} out:popOut={{ y: 0, scale: 0.3 }}></span>
        {/if}
      </button>
      <PopoverMenu bind:open={filterOpen} label="메모 필터">
        <div class="menu-label">색상으로 보기</div>
        <ColorSwatches value={filterColors} onselect={toggleFilterColor} />
        <div class="menu-separator"></div>
        <button type="button" class="menu-item" role="menuitem" disabled={!filtering} onclick={() => onfilter([])}>
          <X size={16} />
          필터 지우기
        </button>
      </PopoverMenu>
    </div>
  </div>

  <!-- 고르는 중에는 정렬 표시의 자리에 고른 수와 동작을 둔다. 높이가 같아 목록이 움직이지 않는다.
       두 내용은 같은 칸에 겹쳐 놓인다. 고르기를 시작하면 정렬 표시가 위로 빠지고 선택 막대가 아래에서 올라오며,
       끝내면 반대로 움직인다. -->
  <div class="bar">
    {#if selecting}
      <div class="bar-inner" data-bar="select" in:popIn={{ y: 9, scale: 1, duration: 300 }} out:popOut={{ y: 7, scale: 1, duration: 140 }}>
        <span class="count" aria-live="polite">{selectedIds.length}개 선택</span>
        <button type="button" class="text-button" onclick={() => (allChosen ? onclear() : onselectall())}>
          {allChosen ? "선택 해제" : "전체 선택"}
        </button>
        <button
          type="button"
          class="pn-icon-button bar-button danger"
          aria-label="고른 메모 삭제"
          title="고른 메모 삭제 (Delete)"
          disabled={busy || selectedIds.length === 0}
          onclick={() => remove([...selectedIds])}
        >
          <Trash2 size={16} />
        </button>
        <button
          type="button"
          class="pn-icon-button bar-button"
          aria-label="선택 끝내기"
          title="선택 끝내기 (Esc)"
          onclick={() => onselecting(false)}
        >
          <X size={16} />
        </button>
      </div>
    {:else}
      <div class="bar-inner" data-bar="sort" in:popIn={{ y: -9, scale: 1, duration: 300 }} out:popOut={{ y: -7, scale: 1, duration: 140 }}>
        {#if view === "scheduled"}
          <span class="sort">{DUE_ORDER_LABEL}</span>
        {:else}
          <span class="sort">
            <span class="label-hidden" id="note-order-label">목록 순서</span>
            <SelectMenu compact options={ORDER_OPTIONS} value={order} labelledby="note-order-label" onchange={onorder} />
          </span>
        {/if}
        {#if notes.length > 0}
          <button type="button" class="text-button" title="여러 메모 고르기" onclick={() => onselecting(true)}>
            <ListChecks size={14} />
            선택
          </button>
        {/if}
      </div>
    {/if}
  </div>

  <!-- 스크롤 영역이 선택 표시의 기준이다. 표시가 목록과 함께 스크롤된다. -->
  <div class="scroller" bind:this={scroller}>
    <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
    {#key listKey}
    {#if notes.length === 0}
      <p class="empty">
        {needle !== ""
          ? "찾는 메모가 없어요"
          : filtering
            ? "고른 색상의 메모가 없어요"
            : inFolder && view === "all"
              ? "이 폴더에 메모가 없어요"
              : EMPTY_LABEL[view]}
      </p>
    {:else}
      <ul class="items" class:checks-leaving={checksLeaving} use:dragReorder={{ item: "li.row", scroller: ".scroller", disabled: !sortable, oncommit: commitOrder }}>
        {#each rows as note, index (note.id)}
          {@const label = noteLabel(note)}
          <li
            class="row"
            data-reorder-id={note.id}
            class:lazy={index >= LAZY_FROM}
            class:chosen={selecting && chosen.has(note.id)}
            style:--check-order={index < LAZY_FROM ? index : null}
            animate:listFlip
            out:popOut={{ y: 0, scale: 0.94 }}
          >
            <button
              type="button"
              class="note"
              data-note={note.id}
              aria-current={note.id === selectedId ? "true" : undefined}
              aria-pressed={selecting ? chosen.has(note.id) : undefined}
              use:enter={{ index }}
              onclick={(event) => clickRow(event, note.id)}
            >
              <span class="content">
                <span class="head">
                  <span class="title" class:untitled={label.empty}>
                    {#if label.empty}{label.name}{:else}{@render marked(label.name)}{/if}
                  </span>
                  {#if note.favorite}
                    <span class="star-slot" in:popIn={{ y: 0, scale: 0.3, duration: 360 }} out:popOut={{ y: 0, scale: 0.5 }}>
                      <Star size={13} fill="currentColor" class="star" />
                    </span>
                  {/if}
                  <span class="dot" data-note-color={note.color} aria-hidden="true"></span>
                </span>
                <span class="preview">
                  {#if note.snippet}{@render marked(note.snippet)}{:else}{@render marked(label.rest || (label.empty || note.title.trim() !== "" ? "내용 없음" : "\u00a0"))}{/if}
                </span>
                <!-- 메모 창으로 떠 있다는 표시는 날짜 줄 안에 놓는다. 줄의 높이가 그대로라 목록이 움직이지 않는다. -->
                <span class="meta">
                  {#if floating.has(note.id)}
                    <span
                      class="floating"
                      title="바탕화면의 메모 창에서 편집하고 있어요"
                      in:popIn={{ y: 0, scale: 0.6, duration: 320 }}
                    >
                      <PictureInPicture2 size={12} />
                      바탕화면에 띄움
                    </span>
                  {/if}
                  <span class="meta-text">{meta(note)}</span>
                </span>
              </span>
            </button>
            <!-- 삭제 버튼과 고름 표시는 같은 자리에 놓인다. 고르기를 시작해도 내용이 밀리지 않는다. -->
            {#if checksShown}
              <span class="check" class:on={chosen.has(note.id)} aria-hidden="true">
                {#if chosen.has(note.id)}<Check size={12} strokeWidth={3} />{/if}
              </span>
            {:else}
              <!-- 키보드로는 항목에서 Delete를 누른다. 항목마다 Tab이 두 번 멈추지 않게 한다. -->
              <button
                type="button"
                class="row-delete"
                tabindex="-1"
                data-no-drag
                aria-label={`${label.name} 메모 삭제`}
                title="메모 삭제 (Delete)"
                disabled={busy}
                onclick={() => remove([note.id])}
              >
                <Trash2 size={15} />
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if notes.length >= limit}
        <p class="more">최근 {limit}개까지 보여요. 검색으로 더 찾아 주세요.</p>
      {/if}
    {/if}
    {/key}
  </div>
</section>

{#snippet marked(text: string)}
  {#each splitMatches(text, needle) as part, index (index)}
    {#if part.match}<mark>{part.text}</mark>{:else}{part.text}{/if}
  {/each}
{/snippet}

<style>
  .list-pane {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 256px;
    min-height: 0;
    border-right: 1px solid var(--pn-border);
    background: var(--pn-app-list);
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

  /* 필터 메뉴의 기준이다. 메뉴는 버튼의 오른쪽 끝에 맞춰 아래로 펼쳐진다. */
  .filter-anchor {
    position: relative;
    flex: none;
  }

  .filter {
    position: relative;
    width: 36px;
    height: 36px;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .filter.active {
    background: var(--pn-accent-soft);
    color: var(--pn-accent-strong);
  }

  /* 조건이 적용되어 있다는 표시다. */
  .filter-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 7px;
    height: 7px;
    border: 1.5px solid var(--pn-app-list);
    border-radius: 50%;
    background: var(--pn-accent);
  }

  .bar {
    animation: rise-soft 0.6s var(--pn-ease-soft) 180ms backwards;
    display: grid;
    flex: none;
    height: 36px;
    padding: 4px 8px 0 18px;
  }

  .bar-inner {
    display: flex;
    grid-area: 1 / 1;
    align-items: center;
    gap: 2px;
    min-width: 0;
    height: 100%;
  }

  .sort {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-right: auto;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  /* 순서를 고르는 칸의 글자를 이전의 순서 표시와 같은 자리, 같은 크기로 둔다. */
  .bar .sort :global(.field.compact) {
    margin-left: -8px;
  }

  .bar .sort :global(.field.compact .trigger) {
    font-size: 13px;
    font-weight: 400;
  }

  .label-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* 끄는 메모는 떠 있는 것처럼 보인다. 화면 밖 항목에 쓰는 그리기 제한을 풀어 그림자가 잘리지 않게 한다. */
  li.row:global([data-dragging]) {
    content-visibility: visible;
  }

  li.row:global([data-dragging]) .note {
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
  }

  li.row:global([data-dragging]) .row-delete {
    opacity: 0;
  }

  /* 끄는 동안 선택 표시는 항목을 따라가지 못한다. 표시를 숨기고 열려 있는 메모에 같은 바탕을 준다. */
  .scroller:has(:global([data-reordering])) .indicator {
    visibility: hidden;
  }

  .items:global([data-reordering]) .note[aria-current="true"] {
    background: var(--pn-app-selected-list);
    /* 표시와 바탕이 같은 순간에 바뀌어야 깜빡이지 않는다. */
    transition: box-shadow 160ms var(--pn-ease-soft);
  }

  .count {
    margin-right: auto;
    color: var(--pn-accent-text);
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .text-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .text-button:hover {
    background: var(--pn-hover);
    color: var(--pn-text);
  }

  .bar-button {
    flex: none;
    width: 28px;
    height: 28px;
  }

  /* 지우는 동작은 강조색이 아니라 위험 색으로 구분한다. */
  .bar-button.danger:not(:disabled) {
    color: var(--pn-danger);
  }

  .bar-button.danger:hover:not(:disabled) {
    background: var(--pn-danger-soft);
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
    background: var(--pn-app-selected-list);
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

  .row {
    position: relative;
    transition: scale 320ms var(--pn-ease-spring);
  }

  /* 항목의 삭제 버튼이다. 날짜가 있는 줄의 오른쪽에 놓이고, 항목에 올리거나 포커스가 있을 때만 보인다. */
  .row-delete {
    position: absolute;
    right: 8px;
    bottom: 8px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--pn-text-subtle);
    opacity: 0;
    cursor: pointer;
    transition:
      opacity 160ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .row:hover .row-delete,
  .row:focus-within .row-delete {
    opacity: 1;
  }

  .row-delete:hover:not(:disabled) {
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
  }

  .row-delete:disabled {
    cursor: default;
  }

  /* 화면 밖에서 미뤄 그리는 항목은 양옆으로 8px씩 넓다. 같은 자리에 오도록 그만큼 안으로 들인다. */
  .lazy .row-delete {
    right: 16px;
  }

  .lazy .check {
    right: 19px;
  }

  /* 고른 메모의 표시다. 삭제 버튼과 같은 자리에 놓인다. */
  .check {
    position: absolute;
    right: 11px;
    bottom: 11px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 6px;
    background: var(--pn-surface);
    color: var(--pn-on-accent);
    pointer-events: none;
    /* 처음 그려지는 항목들은 위에서부터 차례로 나타난다. 미뤄 그리는 항목은 차례를 두지 않는다. */
    animation: check-in 260ms var(--pn-ease-spring) calc(var(--check-order, 0) * 16ms) backwards;
    transition:
      background-color 160ms var(--pn-ease-soft),
      border-color 160ms var(--pn-ease-soft),
      opacity 150ms var(--pn-ease-soft),
      scale 150ms var(--pn-ease-soft);
  }

  .check.on {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  /* 고른 표시의 체크는 커지며 나타난다. */
  .check > :global(svg) {
    animation: check-in 220ms var(--pn-ease-spring) backwards;
  }

  /* 고르기를 끝내면 모든 표시가 함께 작아지며 사라진다. */
  .checks-leaving .check {
    opacity: 0;
    scale: 0.5;
  }

  @keyframes check-in {
    from {
      opacity: 0;
      scale: 0.4;
    }
  }

  /* 고른 메모는 테두리로, 편집 화면에 열린 메모는 바탕으로 구분한다. */
  .row.chosen .note {
    box-shadow: inset 0 0 0 1.5px var(--pn-accent-line);
  }

  /* 화면 밖의 항목은 보일 때까지 배치와 그리기를 건너뛴다. 크기는 처음 그린 뒤 기억한다. */
  li.lazy {
    content-visibility: auto;
    contain-intrinsic-size: auto 90px;
    /* content-visibility는 항목 밖으로 그리지 못하게 자른다. 올렸을 때 커지는 내용이 잘리지 않게 그리는 영역만 양옆으로 넓힌다. */
    margin-inline: -8px;
    padding-inline: 8px;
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
    transition:
      background-color 120ms var(--pn-ease-out),
      box-shadow 160ms var(--pn-ease-soft);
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
    color: var(--pn-star);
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
  .meta-text {
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 날짜 줄이다. 메모 창으로 띄운 메모는 날짜 앞에 표시가 붙는다. 삭제 버튼의 자리는 비워 둔다. */
  .meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding-right: 24px;
    font-size: 12.5px;
  }

  .meta-text {
    min-width: 0;
    font-size: inherit;
  }

  .floating {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 3px;
    color: var(--pn-accent-text);
    font-weight: 600;
    white-space: nowrap;
  }

  /* 검색어와 맞는 글자다. 메모 색과 관계없이 같은 색으로 강조한다. */
  mark {
    border-radius: 3px;
    background: var(--pn-app-badge-active);
    color: inherit;
  }

  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .more {
    margin: 0;
    padding: 4px 18px 16px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }
</style>
