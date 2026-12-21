<script lang="ts">
  import FilePlus from "@lucide/svelte/icons/file-plus";
  import Search from "@lucide/svelte/icons/search";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { describeError, listNotes, type NoteSummary } from "../ipc/notes";
  import { noteLabel } from "../ui/noteLabel";
  import Sheet from "./Sheet.svelte";

  let {
    lines,
    busy,
    onadd,
    onclose,
  }: {
    /** 메모에 넣을 계산 내역이다. 넣기 전에 보여 준다. */
    lines: readonly string[];
    /** 메모에 넣는 중인지다. 그동안에는 다시 누를 수 없다. */
    busy: boolean;
    /** 메모에 넣는다. `null`이면 새 메모를 만들어 넣는다. */
    onadd: (noteId: string | null) => void;
    onclose: () => void;
  } = $props();

  /** 한 번에 보여 주는 메모의 수다. 더 찾으려면 이름으로 찾는다. */
  const LIMIT = 40;
  /** 글자를 치고 나서 찾기까지 기다리는 시간이다. */
  const SEARCH_DELAY = 220;

  let query = $state("");
  let notes = $state.raw<NoteSummary[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  /** 마지막으로 보낸 조회다. 늦게 온 앞선 결과가 새 결과를 덮지 않게 한다. */
  let request = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load(text: string): Promise<void> {
    const mine = ++request;
    try {
      const found = await listNotes({ view: "all", query: text.trim() === "" ? null : text.trim() }, LIMIT, 0);
      if (mine !== request) return;
      notes = found;
      error = null;
    } catch (cause) {
      if (mine === request) error = describeError(cause);
    } finally {
      if (mine === request) loading = false;
    }
  }

  function onSearch(text: string): void {
    query = text;
    clearTimeout(timer);
    timer = setTimeout(() => void load(text), SEARCH_DELAY);
  }

  onMount(() => {
    void load("");
    return () => clearTimeout(timer);
  });
</script>

<Sheet title={t("계산 내역을 메모에 추가")} {onclose}>
  <div class="preview" aria-label={t("메모에 넣을 내용")}>
    {#each lines as line, index (index)}
      <span>{line}</span>
    {/each}
  </div>

  <button type="button" class="pn-button-primary new" disabled={busy} data-autofocus onclick={() => onadd(null)}>
    <FilePlus size={16} />
    {t("새 메모에 추가")}
  </button>

  <span class="sn-section-title">{t("또는 쓰던 메모의 끝에 추가")}</span>
  <label class="sn-field search">
    <Search size={16} />
    <input
      type="text"
      placeholder={t("메모 검색")}
      aria-label={t("메모 검색")}
      autocomplete="off"
      spellcheck="false"
      maxlength="60"
      value={query}
      oninput={(event) => onSearch(event.currentTarget.value)}
    />
  </label>

  {#if error}
    <p class="sn-error" role="alert">{error}</p>
  {:else if !loading && notes.length === 0}
    <p class="sn-empty">{query.trim() === "" ? t("아직 메모가 없어요.") : t("찾는 메모가 없어요.")}</p>
  {:else}
    <ul class="sn-list">
      {#each notes as note (note.id)}
        {@const label = noteLabel(note)}
        <li class="sn-row">
          <span class="dot" data-note-color={note.color} aria-hidden="true"></span>
          <button type="button" class="sn-row-main" disabled={busy} onclick={() => onadd(note.id)}>
            <span class="sn-row-title">{label.name}</span>
            {#if label.rest.trim() !== ""}<span class="sn-row-sub">{label.rest}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</Sheet>

<style>
  .preview {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    max-height: 132px;
    padding: 10px 12px;
    overflow-y: auto;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 1.55;
  }

  .preview > span:first-child {
    color: var(--pn-text);
    font-weight: 700;
  }

  .new {
    flex: none;
    height: 40px;
  }

  .search {
    flex: none;
    gap: 8px;
    height: 40px;
    color: var(--pn-text-subtle);
  }

  .search > input {
    color: var(--pn-text);
    font-weight: 500;
  }

  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--note-dot);
  }
</style>
