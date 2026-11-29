<script lang="ts">
  import Calendar from "@lucide/svelte/icons/calendar";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import NotepadText from "@lucide/svelte/icons/notepad-text";
  import Plus from "@lucide/svelte/icons/plus";
  import Settings from "@lucide/svelte/icons/settings";
  import Star from "@lucide/svelte/icons/star";
  import Trash2 from "@lucide/svelte/icons/trash-2";

  import type { NoteCounts, NoteView } from "../ipc/notes";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { popIn, popOut } from "../motion/transitions";

  let {
    view,
    counts,
    busy,
    onselect,
    onnew,
    onhelp,
  }: {
    view: NoteView;
    counts: NoteCounts;
    busy: boolean;
    onselect: (view: NoteView) => void;
    onnew: () => void;
    onhelp: () => void;
  } = $props();

  /** 시안의 사이드바 항목이다. 시안에서 개수가 붙는 항목만 개수를 표시한다. */
  const VIEWS = [
    { id: "all", label: "모든 메모", icon: NotepadText, count: true },
    { id: "tasks", label: "할 일", icon: CircleCheck, count: true },
    { id: "scheduled", label: "예정된 항목", icon: Calendar, count: true },
    { id: "favorites", label: "즐겨찾기", icon: Star, count: false },
    { id: "trash", label: "휴지통", icon: Trash2, count: false },
  ] as const;

  const NOT_READY = "아직 준비 중이에요";

  let group: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  /** 직전에 배치한 보기다. 바뀌었을 때만 이동 애니메이션을 준다. */
  let placedView: NoteView | undefined;

  // mount와 해제
  $effect(() => {
    const created = new SlidingIndicator(group, indicator, "both");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  // 선택 변경
  $effect(() => {
    const current = view;
    const changed = placedView !== undefined && placedView !== current;
    placedView = current;
    slider?.place(`[data-view="${current}"]`, changed ? "select" : "instant");
  });
</script>

<aside class="sidebar">
  <button type="button" class="pn-button-primary new" data-help="new-note" disabled={busy} onclick={onnew}>
    <Plus size={18} />
    새 메모
  </button>

  <nav class="views" data-help="views" aria-label="메모 보기" bind:this={group}>
    <!-- 선택 표시다. 선택이 바뀌면 물방울처럼 늘어났다가 새 항목에 붙는다. -->
    <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
    {#each VIEWS as item, index (item.id)}
      {@const Icon = item.icon}
      <button
        type="button"
        class="item view"
        data-view={item.id}
        aria-current={view === item.id ? "page" : undefined}
        style:animation-delay="{50 + index * 60}ms"
        onclick={() => onselect(item.id)}
      >
        <span class="content">
          <Icon size={18} />
          <span class="label">{item.label}</span>
        </span>
        {#if item.count && counts[item.id] > 0}
          <!-- 개수가 바뀌면 배지가 통통 튄다. -->
          <span class="count-slot" in:popIn={{ y: 0, scale: 0.5 }} out:popOut={{ y: 0, scale: 0.6 }}>
            {#key counts[item.id]}
              <span class="count" in:popIn={{ y: 0, scale: 0.7, duration: 320 }}>{counts[item.id]}</span>
            {/key}
          </span>
        {/if}
      </button>
    {/each}
  </nav>

  <div class="section">
    <span>노트북</span>
    <button type="button" class="pn-icon-button small" aria-label="노트북 추가" title={NOT_READY} disabled>
      <Plus size={16} />
    </button>
  </div>

  <div class="footer">
    <button type="button" class="item" title={NOT_READY} disabled>
      <Settings size={18} />
      <span class="label">설정</span>
    </button>
    <button type="button" class="pn-icon-button" data-help="help" aria-label="사용법" title="사용법 (F1)" onclick={onhelp}>
      <CircleQuestionMark size={18} />
    </button>
  </div>
</aside>

<style>
  .sidebar {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 208px;
    padding: 14px 12px 12px;
    border-right: 1px solid var(--pn-border);
    background: #f4effc;
  }

  .new {
    animation: pop-pill 0.8s var(--pn-ease-spring) backwards;
    width: 100%;
    height: 42px;
    margin-bottom: 14px;
    border-radius: 11px;
    font-size: 15px;
  }

  /* 항목의 offsetTop이 이 요소 기준이 되도록 relative로 둔다. */
  .views {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  /* 위치는 transform으로 둔다. 그래서 등장 애니메이션은 transform이 아니라 scale을 쓴다. */
  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 38px;
    border-radius: 10px;
    background: #e6dcf8;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 300ms var(--pn-ease-soft),
      scale 400ms var(--pn-ease-spring);
    animation: indicator-in 0.7s var(--pn-ease-spring) 0.55s backwards;
  }

  .view {
    position: relative;
    z-index: 1;
    animation: slide-right 0.6s var(--pn-ease-soft) backwards;
  }

  /* 누르면 줄고, 선택되지 않은 항목은 올리면 커진다. 행 전체가 아니라 아이콘과 이름만 키워 옆으로 넘치지 않게 한다. */
  .content {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    transform-origin: left center;
    transition:
      scale 300ms var(--pn-ease-spring),
      color 200ms var(--pn-ease-soft);
  }

  .view:not([aria-current="page"]):hover .content {
    scale: 1.08;
  }

  .view:active .content {
    scale: 0.9;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 38px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font-size: 14.5px;
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms var(--pn-ease-out);
  }

  .footer .item:hover:not(:disabled) {
    background: rgba(155, 126, 219, 0.1);
  }

  .item[aria-current="page"] {
    font-weight: 600;
  }

  .item:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count-slot {
    display: inline-flex;
  }

  .count {
    display: inline-block;
    transition: background-color 200ms var(--pn-ease-soft);
    min-width: 22px;
    padding: 1px 7px;
    border-radius: 8px;
    background: rgba(155, 126, 219, 0.16);
    color: var(--pn-text);
    font-size: 12.5px;
    font-weight: 500;
    text-align: center;
  }

  .item[aria-current="page"] .count {
    background: rgba(155, 126, 219, 0.26);
  }

  .section {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 18px;
    padding: 10px 4px 0 10px;
    border-top: 1px solid var(--pn-border);
    color: var(--pn-text);
    font-size: 14px;
    font-weight: 600;
  }

  .small {
    width: 28px;
    height: 28px;
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px solid var(--pn-border);
  }

  .footer .item {
    flex: 1;
    min-width: 0;
  }
</style>
