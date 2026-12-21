<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Search from "@lucide/svelte/icons/search";
  import { onMount, tick } from "svelte";

  import { t } from "../i18n";
  import { cachedFonts, cssFontFamily, filterFonts, findFont, FONT_SAMPLE, loadFonts } from "../fonts";
  import type { FontFamily } from "../ipc/notes";
  import { popIn, slideFrom } from "../motion/transitions";

  let {
    value,
    scope = "note",
    onselect,
    onback,
  }: {
    /** 고른 글꼴이다. `null`이면 메모에서는 기본 글꼴, 설정에서는 앱의 글꼴이다. */
    value: string | null;
    /** 메모 하나의 글꼴을 고르는지(`note`), 설정에서 모든 메모의 기본 글꼴을 고르는지(`default`)다. */
    scope?: "note" | "default";
    onselect: (font: string | null) => void;
    /** 메뉴의 처음 화면으로 돌아간다. */
    onback: () => void;
  } = $props();

  /** 쓰는 곳에 따라 달라지는 글이다. 글꼴을 고르지 않은 줄은 메모에서는 기본 글꼴, 설정에서는 앱에 실린 글꼴이다. */
  const COPY = {
    note: {
      title: t("메모 글꼴"),
      hint: t("이 메모의 본문에만 적용돼요."),
      none: t("기본 글꼴"),
      noneFont: "var(--pn-body-font)",
      missing: t("이 PC에 없는 글꼴이라 기본 글꼴로 보여요."),
    },
    default: {
      title: t("기본 글꼴"),
      hint: t("글꼴을 따로 고르지 않은 모든 메모의 본문에 적용돼요."),
      none: t("Pretendard (처음 글꼴)"),
      noneFont: "var(--pn-font)",
      missing: t("이 PC에 없는 글꼴이라 Pretendard로 보여요."),
    },
  } as const;
  const copy = $derived(COPY[scope]);

  /** 목록 한 줄의 높이다. CSS의 `.row`와 같아야 한다. 줄의 높이가 같아야 보이는 줄만 그릴 수 있다. */
  const ROW_HEIGHT = 46;
  /** 보이는 영역의 위아래로 미리 그려 두는 줄의 수다. */
  const OVERSCAN = 3;

  let fonts = $state<FontFamily[] | null>(cachedFonts());
  let loading = $state(false);
  let failed = $state(false);
  let query = $state("");
  /** 화살표 키로 가리킨 줄이다. 가리킨 줄이 없으면 -1이다. */
  let active = $state(-1);
  let scrollTop = $state(0);
  let viewHeight = $state(0);
  let page = $state<HTMLElement | null>(null);
  let list = $state<HTMLElement | null>(null);
  let searchInput = $state<HTMLInputElement | null>(null);

  const filtered = $derived(fonts ? filterFonts(fonts, query) : []);
  /** 이 메모의 글꼴에 해당하는 설치된 글꼴이다. */
  const selected = $derived(value !== null && fonts ? findFont(fonts, value) : undefined);
  /** 저장된 글꼴이 이 PC에 없는 경우다. 이름은 지우지 않고 기본 글꼴로 보인다. */
  const missing = $derived(value !== null && fonts !== null && selected === undefined);

  // 글꼴이 수백 개여도 보이는 줄과 그 주변만 그린다. 줄마다 다른 글꼴로 미리보기를 그리므로 한꺼번에 그리면 느리다.
  const first = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN));
  const last = $derived(Math.min(filtered.length, Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + OVERSCAN));
  const visible = $derived(filtered.slice(first, last));

  async function load(refresh = false): Promise<void> {
    if (loading) return;
    loading = true;
    failed = false;
    try {
      fonts = await loadFonts(refresh);
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  }

  /** 줄이 보이도록 목록을 옮긴다. `center`이면 가운데에 오게 한다. */
  function reveal(index: number, center = false): void {
    if (!list || index < 0) return;
    const top = index * ROW_HEIGHT;
    if (center) list.scrollTop = Math.max(0, top - (list.clientHeight - ROW_HEIGHT) / 2);
    else if (top < list.scrollTop) list.scrollTop = top;
    else if (top + ROW_HEIGHT > list.scrollTop + list.clientHeight) list.scrollTop = top + ROW_HEIGHT - list.clientHeight;
  }

  function onQueryInput(): void {
    active = -1;
    if (list) list.scrollTop = 0;
  }

  function onSearchKeydown(event: KeyboardEvent): void {
    // 한글을 조합하는 중의 키는 건드리지 않는다.
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (filtered.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active = Math.min(filtered.length - 1, Math.max(0, active + step));
      reveal(active);
    } else if (event.key === "Enter") {
      const font = filtered[active] ?? (filtered.length === 1 ? filtered[0] : undefined);
      if (!font) return;
      event.preventDefault();
      onselect(font.family);
    }
  }

  onMount(() => {
    // 메뉴의 화면이 옆에서 미끄러져 들어온다.
    slideFrom(page, 14, 0, 260);
    searchInput?.focus({ preventScroll: true });
    void load()
      .then(tick)
      .then(() => {
        if (selected) reveal(filtered.indexOf(selected), true);
      });
  });
</script>

<!-- 글꼴을 고르는 화면이다. 메모의 더보기 메뉴와 설정의 일반 항목에서 처음 화면 대신 보인다. 고르는 대로 본문에 바로 적용된다. -->
<div class="font-page" class:fill={scope === "default"} class:with-missing={missing} bind:this={page}>
  <div class="head">
    <button type="button" class="head-button" data-keep-open aria-label={t("뒤로")} title={t("뒤로")} onclick={onback}>
      <ChevronLeft size={16} />
    </button>
    <span class="title">{copy.title}</span>
    <button
      type="button"
      class="head-button"
      class:spinning={loading}
      data-keep-open
      aria-label={t("글꼴 목록 새로 고침")}
      title={t("글꼴 목록 새로 고침")}
      disabled={loading}
      onclick={() => void load(true)}
    >
      <RefreshCw size={14} />
    </button>
  </div>
  <p class="hint">{copy.hint}</p>

  <label class="search">
    <Search size={14} />
    <input
      type="text"
      spellcheck="false"
      autocomplete="off"
      placeholder={t("글꼴 검색")}
      aria-label={t("글꼴 검색")}
      bind:this={searchInput}
      bind:value={query}
      oninput={onQueryInput}
      onkeydown={onSearchKeydown}
    />
  </label>

  <button type="button" class="row" data-keep-open aria-pressed={value === null} onclick={() => onselect(null)}>
    <span class="row-text">
      <span class="row-name">{copy.none}</span>
      <span class="row-sample" style:font-family={copy.noneFont}>{FONT_SAMPLE}</span>
    </span>
    {#if value === null}
      <span class="tick" in:popIn={{ y: 0, scale: 0.4, duration: 300 }}><Check size={15} /></span>
    {/if}
  </button>
  {#if missing}
    <div class="row missing" aria-current="true">
      <span class="row-text">
        <span class="row-name">{value}</span>
        <span class="row-note">{copy.missing}</span>
      </span>
      <span class="tick"><Check size={15} /></span>
    </div>
  {/if}
  <div class="divider"></div>

  <div
    class="list"
    role="group"
    aria-label={t("설치된 글꼴")}
    bind:this={list}
    bind:clientHeight={viewHeight}
    onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
  >
    {#if fonts === null}
      <div class="state">
        {#if failed}
          <p>{t("글꼴 목록을 읽지 못했어요.")}</p>
          <button type="button" class="retry" data-keep-open onclick={() => void load(true)}>{t("다시 시도")}</button>
        {:else}
          <p>{t("글꼴을 불러오는 중이에요.")}</p>
        {/if}
      </div>
    {:else if filtered.length === 0}
      <div class="state"><p>{t("찾는 글꼴이 없어요.")}</p></div>
    {:else}
      <div class="rows" style:height="{filtered.length * ROW_HEIGHT}px">
        {#each visible as font, offset (font.family)}
          {@const index = first + offset}
          {@const chosen = font.family === selected?.family}
          <button
            type="button"
            class="row"
            class:active={index === active}
            data-keep-open
            aria-pressed={chosen}
            style:top="{index * ROW_HEIGHT}px"
            onclick={() => onselect(font.family)}
          >
            <span class="row-text">
              <span class="row-name">{font.name}</span>
              <span class="row-sample" style:font-family="{cssFontFamily(font.family)}, var(--pn-font)">
                {FONT_SAMPLE}
              </span>
            </span>
            {#if chosen}
              <span class="tick" in:popIn={{ y: 0, scale: 0.4, duration: 300 }}><Check size={15} /></span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  /* 색 버튼 줄과 같은 폭이다. 화면을 바꿔도 메뉴의 폭이 달라지지 않는다. */
  .font-page {
    display: flex;
    flex-direction: column;
    width: 250px;
  }

  /* 설정 창에서는 자리의 폭을 다 쓴다. */
  .font-page.fill {
    width: 100%;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 34px;
  }

  .title {
    flex: 1;
    color: var(--pn-text);
    font-size: 13.5px;
    font-weight: 600;
  }

  .head-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text-subtle);
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .head-button:hover:not(:disabled) {
    background: var(--pn-hover);
    color: var(--pn-text);
  }

  .head-button:active:not(:disabled) {
    scale: 0.9;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .head-button:active:not(:disabled)::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .head-button:disabled {
    cursor: default;
  }

  /* 목록을 다시 읽는 동안 돈다. */
  .head-button.spinning :global(svg) {
    animation: font-refresh 900ms linear infinite;
  }

  @keyframes font-refresh {
    to {
      rotate: 360deg;
    }
  }

  .hint {
    margin: 0 4px 8px 6px;
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 1.4;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    margin: 0 2px 6px;
    padding: 0 9px;
    border: 1px solid var(--pn-border);
    border-radius: 9px;
    background: var(--pn-surface);
    color: var(--pn-text-subtle);
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .search:focus-within {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
  }

  .search input::placeholder {
    color: var(--pn-text-subtle);
  }

  /* 글꼴 한 줄이다. 위에 이름을 앱의 글꼴로 쓰고, 아래에 그 글꼴로 쓴 미리보기를 둔다. */
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 46px;
    padding: 0 8px 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .row:hover,
  .row.active {
    background: var(--pn-hover);
  }

  .row[aria-pressed="true"],
  .row.missing {
    background: var(--pn-accent-soft);
  }

  .row.missing {
    cursor: default;
  }

  .row-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .row-name {
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row[aria-pressed="true"] .row-name,
  .row.missing .row-name {
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  /* 글꼴마다 글자의 높이가 달라도 줄의 높이는 같게 둔다. 폭이 넓은 글꼴도 선택 표시 옆에서 잘리지 않는 크기다. */
  .row-sample {
    overflow: hidden;
    height: 21px;
    font-size: 13.5px;
    line-height: 21px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-note {
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    line-height: 21px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tick {
    display: inline-flex;
    flex: none;
    color: var(--pn-accent);
  }

  .divider {
    height: 1px;
    margin: 6px 4px;
    background: var(--pn-border);
  }

  /* 창이 낮으면 목록이 줄어든다. 메뉴가 창 밖으로 나가지 않게 한다. */
  .list {
    position: relative;
    height: clamp(92px, calc(100vh - 290px), 230px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* 이 PC에 없는 글꼴을 알리는 줄이 하나 더 있으면 그만큼 목록을 줄인다. */
  .font-page.with-missing .list {
    height: clamp(92px, calc(100vh - 336px), 230px);
  }

  .rows {
    position: relative;
  }

  .rows .row {
    position: absolute;
    left: 0;
    width: calc(100% - 2px);
  }

  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 100%;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .state p {
    margin: 0;
  }

  .retry {
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-sm);
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .retry:hover {
    background: var(--pn-hover);
  }

  :global([data-motion="reduced"]) .head-button.spinning :global(svg) {
    animation: none;
  }
</style>
