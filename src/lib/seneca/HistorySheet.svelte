<script lang="ts">
  import Copy from "@lucide/svelte/icons/copy";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import NotebookPen from "@lucide/svelte/icons/notebook-pen";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Search from "@lucide/svelte/icons/search";
  import Star from "@lucide/svelte/icons/star";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Undo2 from "@lucide/svelte/icons/undo-2";

  import { language, t } from "../i18n";
  import { formatDateTime } from "../time";
  import { MAX_NAME_CHARS, type HistoryEntry } from "../ipc/seneca";
  import { fold } from "./catalog";
  import { expand, listFlip, springPop } from "../motion/transitions";
  import Segmented from "../ui/Segmented.svelte";
  import { formatMm } from "./engine";
  import Sheet from "./Sheet.svelte";

  let {
    history,
    onload,
    onrename,
    onfavorite,
    oncopy,
    onmemo,
    ondelete,
    onclose,
  }: {
    history: readonly HistoryEntry[];
    /** 기록의 입력을 계산기로 불러온다. */
    onload: (entry: HistoryEntry) => void;
    onrename: (entry: HistoryEntry, title: string) => void;
    onfavorite: (entry: HistoryEntry, favorite: boolean) => void;
    oncopy: (entry: HistoryEntry) => void;
    onmemo: (entry: HistoryEntry) => void;
    ondelete: (entry: HistoryEntry) => void;
    onclose: () => void;
  } = $props();

  const FILTERS = [
    { value: "all", label: t("전체") },
    { value: "favorites", label: t("즐겨찾기") },
  ] as const;

  let filter = $state<"all" | "favorites">("all");
  let query = $state("");
  /** 동작을 펼쳐 둔 기록이다. 한 번에 하나만 펼친다. */
  let openId = $state<string | null>(null);
  let renamingId = $state<string | null>(null);
  let draft = $state("");

  const shown = $derived.by(() => {
    const needle = fold(query);
    return history.filter(
      (entry) => (filter === "all" || entry.favorite) && (needle === "" || fold(entry.title).includes(needle)),
    );
  });

  const dateFormat = new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  function when(entry: HistoryEntry): string {
    const date = new Date(entry.createdAt);
    if (Number.isNaN(date.getTime())) return "";
    return language === "en" ? formatDateTime(date) : dateFormat.format(date);
  }

  function startRename(entry: HistoryEntry): void {
    draft = entry.title;
    renamingId = entry.id;
  }

  /** 이름 바꾸기를 마친다. Enter로 마치면 입력 칸이 사라지며 blur도 일어나므로 한 번만 처리한다. */
  function commitRename(entry: HistoryEntry): void {
    if (renamingId !== entry.id) return;
    renamingId = null;
    const title = draft.trim();
    if (title !== "" && title !== entry.title) onrename(entry, title);
  }

  function focusInput(node: HTMLInputElement): void {
    node.focus();
    node.select();
  }

  function toggleFavorite(entry: HistoryEntry, button: HTMLElement): void {
    onfavorite(entry, !entry.favorite);
    if (!entry.favorite) springPop(button.querySelector("svg"), 0.5);
  }
</script>

<Sheet title={t("계산 기록")} {onclose}>
  <div class="tools">
    <label class="sn-field search">
      <Search size={16} />
      <input
        type="text"
        placeholder={t("기록 이름 검색")}
        aria-label={t("기록 이름 검색")}
        autocomplete="off"
        spellcheck="false"
        maxlength="40"
        data-autofocus
        bind:value={query}
      />
    </label>
    <Segmented options={FILTERS} value={filter} label={t("보기")} size="sm" onchange={(next) => (filter = next)} />
  </div>

  {#if shown.length === 0}
    <p class="sn-empty">
      {#if history.length === 0}
        {t("저장한 계산이 없어요. 더보기 메뉴의 \"계산 기록 저장\"으로 지금 계산을 남길 수 있어요.")}
      {:else}
        {t("조건에 맞는 기록이 없어요.")}
      {/if}
    </p>
  {:else}
    <ul class="sn-list">
      {#each shown as entry (entry.id)}
        <li class="entry" animate:listFlip>
          <div class="sn-row">
            {#if renamingId === entry.id}
              <span class="sn-field rename">
                <input
                  type="text"
                  aria-label={t("기록 이름")}
                  maxlength={MAX_NAME_CHARS}
                  bind:value={draft}
                  use:focusInput
                  onkeydown={(event) => {
                    // 한글 조합을 끝내는 Enter로는 이름을 확정하지 않는다.
                    if (event.key === "Enter" && !event.isComposing) commitRename(entry);
                    else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      renamingId = null;
                    }
                  }}
                  onblur={() => commitRename(entry)}
                />
              </span>
            {:else}
              <button type="button" class="sn-row-main" title={t("이 기록의 입력을 계산기로 불러와요")} onclick={() => onload(entry)}>
                <span class="sn-row-title">{entry.title}</span>
                <span class="sn-row-sub">{formatMm(entry.spineMm)} mm · {when(entry)}</span>
              </button>
            {/if}
            <button
              type="button"
              class="pn-icon-button star"
              aria-label={t("즐겨찾기")}
              aria-pressed={entry.favorite}
              title={entry.favorite ? t("즐겨찾기에서 빼기") : t("즐겨찾기에 넣기")}
              onclick={(event) => toggleFavorite(entry, event.currentTarget)}
            >
              <Star size={16} fill={entry.favorite ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              class="pn-icon-button"
              aria-label={t("{0} 동작", entry.title)}
              aria-expanded={openId === entry.id}
              onclick={() => (openId = openId === entry.id ? null : entry.id)}
            >
              <Ellipsis size={16} />
            </button>
          </div>
          {#if openId === entry.id}
            <div class="actions" transition:expand={{ duration: 220 }}>
              <button type="button" class="sn-link" onclick={() => onload(entry)}><Undo2 size={14} /> {t("불러오기")}</button>
              <button type="button" class="sn-link" onclick={() => startRename(entry)}><Pencil size={14} /> {t("이름")}</button>
              <button type="button" class="sn-link" onclick={() => oncopy(entry)}><Copy size={14} /> {t("복사")}</button>
              <button type="button" class="sn-link" onclick={() => onmemo(entry)}><NotebookPen size={14} /> {t("메모에")}</button>
              <button type="button" class="sn-link danger" onclick={() => ondelete(entry)}><Trash2 size={14} /> {t("지우기")}</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p class="sn-hint foot">
    {t("기록은 저장한 때의 용지 두께를 그대로 담아요. 불러와도 카탈로그의 새 값으로 바꾸지 않아요.")}
  </p>
</Sheet>

<style>
  .tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
  }

  .search {
    flex: 1;
    gap: 8px;
    height: 40px;
    color: var(--pn-text-subtle);
  }

  .search > input {
    color: var(--pn-text);
    font-weight: 500;
  }

  .entry {
    display: flex;
    flex-direction: column;
  }

  .rename {
    flex: 1;
  }

  .star[aria-pressed="true"] {
    background: transparent;
    color: var(--pn-star);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 0 6px 6px;
  }

  .danger {
    color: var(--pn-danger);
  }

  .foot {
    flex: none;
    margin-top: auto;
    padding-top: 8px;
  }
</style>
