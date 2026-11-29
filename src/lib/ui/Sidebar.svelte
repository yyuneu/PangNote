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
</script>

<aside class="sidebar">
  <button type="button" class="pn-button-primary new" data-help="new-note" disabled={busy} onclick={onnew}>
    <Plus size={18} />
    새 메모
  </button>

  <nav class="views" data-help="views" aria-label="메모 보기">
    {#each VIEWS as item (item.id)}
      {@const Icon = item.icon}
      <button
        type="button"
        class="item"
        aria-current={view === item.id ? "page" : undefined}
        onclick={() => onselect(item.id)}
      >
        <Icon size={18} />
        <span class="label">{item.label}</span>
        {#if item.count && counts[item.id] > 0}
          <span class="count">{counts[item.id]}</span>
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
    width: 100%;
    height: 42px;
    margin-bottom: 14px;
    border-radius: 11px;
    font-size: 15px;
  }

  .views {
    display: flex;
    flex-direction: column;
    gap: 2px;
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

  .item:hover:not(:disabled) {
    background: rgba(155, 126, 219, 0.1);
  }

  .item[aria-current="page"] {
    background: #e6dcf8;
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

  .count {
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
