<script lang="ts">
  import Bookmark from "@lucide/svelte/icons/bookmark";
  import Check from "@lucide/svelte/icons/check";
  import History from "@lucide/svelte/icons/history";
  import LayoutGrid from "@lucide/svelte/icons/layout-grid";
  import PencilLine from "@lucide/svelte/icons/pencil-line";
  import Search from "@lucide/svelte/icons/search";
  import Settings2 from "@lucide/svelte/icons/settings-2";

  import { t } from "../i18n";
  import type { CustomPaper, PaperRef } from "../ipc/seneca";
  import { fadeIn } from "../motion/transitions";
  import {
    CATEGORIES,
    defaultValue,
    findPaper,
    fold,
    findWeight,
    isEstimate,
    PAPERS,
    searchPapers,
    weightStatus,
    type CatalogPaper,
    type PaperCategory,
    type PrinterBasis,
  } from "./catalog";
  import { formatInput, formatUm } from "./engine";
  import Sheet from "./Sheet.svelte";
  import { customPaperId, gsmLabel, uniqueRefs, type PaperPick } from "./state";

  let {
    current,
    currentGsm,
    papers,
    basis,
    favorites,
    recents,
    onselect,
    onmanage,
    onclose,
  }: {
    /** 지금 고른 용지다. 목록에서 표시한다. */
    current: string | null;
    currentGsm: number | null;
    papers: readonly CustomPaper[];
    /** 기준으로 고른 인쇄소다. 목록에 보이는 두께도 이 기준을 따른다. */
    basis: PrinterBasis | null;
    favorites: readonly PaperRef[];
    recents: readonly PaperRef[];
    onselect: (pick: PaperPick) => void;
    /** 사용자 용지를 더하고 고치는 판을 연다. */
    onmanage: () => void;
    onclose: () => void;
  } = $props();

  type Filter = "all" | PaperCategory | "favorites" | "recents" | "custom";

  let filter = $state<Filter>("all");
  let query = $state("");

  /** 목록의 한 줄이다. 카탈로그 용지, 평량까지 정해진 용지(즐겨찾기와 최근 사용), 사용자 용지다. */
  type Row = { key: string; title: string; sub: string; tag: string | null; picked: boolean; pick: PaperPick };

  const STATUS_TAGS = {
    official: null,
    printer: null,
    estimate: t("추정값"),
    doubt: t("두께 확인 필요"),
    none: t("두께 미확인"),
  } as const;

  /** 카탈로그 용지의 줄이다. 평량의 목록과 두께를 확인하지 못한 용지인지를 함께 보인다. */
  function catalogRow(paper: CatalogPaper): Row {
    const chosen = paper.weights.map((weight) => defaultValue(weight, basis));
    const known = chosen.filter((value) => value !== null);
    const guessed = known.filter(isEstimate);
    return {
      key: paper.id,
      title: paper.name,
      sub:
        paper.weights.length === 0
          ? t("평량과 두께를 직접 입력해요")
          : t("{0} g|평량", paper.weights.map((weight) => weight.gsm).join(" / ")),
      tag:
        paper.weights.length === 0
          ? t("두께 미확인")
          : known.length < paper.weights.length
            ? t("일부 평량 미확인")
            : guessed.length === 0
              ? null
              : guessed.length === known.length
                ? t("추정값")
                : t("일부 평량 추정"),
      picked: current === paper.id,
      pick: { kind: "catalog", paper: paper.id, gsm: null },
    };
  }

  /** 평량까지 정해진 줄이다. 지워진 사용자 용지나 카탈로그에서 빠진 용지는 줄을 만들지 않는다. */
  function refRow(target: PaperRef): Row | null {
    const customId = customPaperId(target.paper);
    if (customId !== null) {
      const paper = papers.find((item) => item.id === customId);
      return paper ? customRow(paper) : null;
    }
    const paper = findPaper(target.paper);
    if (!paper) return null;
    const weight = target.gsm > 0 ? findWeight(paper, target.gsm) : null;
    const value = weight ? defaultValue(weight, basis) : null;
    return {
      key: `${target.paper}:${target.gsm}`,
      title: weight ? `${paper.name} ${gsmLabel(weight.gsm)}` : paper.name,
      sub: value ? `${formatUm(value.um)} μm` : t("두께를 직접 입력해요"),
      tag: weight ? STATUS_TAGS[weightStatus(weight, basis)] : t("두께 미확인"),
      picked: current === paper.id && (weight === null || currentGsm === weight.gsm),
      pick: { kind: "catalog", paper: paper.id, gsm: weight?.gsm ?? null },
    };
  }

  function customRow(paper: CustomPaper): Row {
    return {
      key: `custom:${paper.id}`,
      title: `${paper.name} ${gsmLabel(paper.gsm)}`,
      sub: [`${formatInput(paper.thicknessUm)} μm`, paper.maker].filter((part) => part !== "").join(" · "),
      tag: t("사용자 지정"),
      picked: current === `custom:${paper.id}`,
      pick: { kind: "custom", paper },
    };
  }

  const rows = $derived.by<Row[]>(() => {
    const needle = fold(query);
    const matches = (row: Row | null): row is Row => row !== null && (needle === "" || fold(row.title).includes(needle));
    if (filter === "favorites") return uniqueRefs(favorites).map(refRow).filter(matches);
    if (filter === "recents") return uniqueRefs(recents).map(refRow).filter(matches);
    if (filter === "custom") return papers.map(customRow).filter(matches);
    const found = searchPapers(PAPERS, query).filter((paper) => filter === "all" || paper.category === filter);
    const list = found.map(catalogRow);
    // 전체에서 찾을 때는 사용자 용지도 함께 찾는다.
    return filter === "all" && needle !== "" ? [...list, ...papers.map(customRow).filter(matches)] : list;
  });

  const emptyText = $derived(
    query.trim() !== ""
      ? t("찾는 용지가 없어요. 사용자 지정 용지로 직접 추가할 수 있어요.")
      : filter === "favorites"
        ? t("즐겨찾는 용지가 없어요. 용지 옆의 책갈피를 누르면 여기에 모여요.")
        : filter === "recents"
          ? t("최근에 쓴 용지가 없어요.")
          : filter === "custom"
            ? t("직접 추가한 용지가 없어요. 인쇄소에서 받은 두께로 용지를 만들어 둘 수 있어요.")
            : t("이 분류에는 용지가 없어요."),
  );
</script>

<Sheet title={t("용지 선택")} {onclose}>
  {#snippet actions()}
    <button type="button" class="sn-link" onclick={onmanage}>
      <Settings2 size={14} />
      {t("용지 관리")}
    </button>
  {/snippet}

  <label class="sn-field search">
    <Search size={16} />
    <input
      type="text"
      placeholder={t("용지 이름 검색 (예: 랑데뷰, 스노우지)")}
      aria-label={t("용지 이름 검색")}
      autocomplete="off"
      spellcheck="false"
      maxlength="40"
      data-autofocus
      bind:value={query}
    />
  </label>

  <div class="columns">
    <div class="rail" role="group" aria-label={t("용지 분류")}>
      <button type="button" class="tab" aria-pressed={filter === "all"} onclick={() => (filter = "all")}>
        <LayoutGrid size={15} /> {t("전체")}
      </button>
      {#each CATEGORIES as category (category.value)}
        <button
          type="button"
          class="tab"
          aria-pressed={filter === category.value}
          onclick={() => (filter = category.value)}
        >
          {category.label}
        </button>
      {/each}
      <span class="divider" aria-hidden="true"></span>
      <button type="button" class="tab" aria-pressed={filter === "favorites"} onclick={() => (filter = "favorites")}>
        <Bookmark size={15} /> {t("즐겨찾기")}
      </button>
      <button type="button" class="tab" aria-pressed={filter === "recents"} onclick={() => (filter = "recents")}>
        <History size={15} /> {t("최근 사용")}
      </button>
      <button type="button" class="tab" aria-pressed={filter === "custom"} onclick={() => (filter = "custom")}>
        <PencilLine size={15} /> {t("사용자 지정")}
      </button>
    </div>

    {#key filter}
      <div class="results" in:fadeIn={{ duration: 160 }}>
        {#if rows.length === 0}
          <p class="sn-empty">{emptyText}</p>
        {:else}
          <ul class="sn-list">
            {#each rows as row (row.key)}
              <li class="sn-row" aria-current={row.picked ? "true" : undefined}>
                <button type="button" class="sn-row-main" onclick={() => onselect(row.pick)}>
                  <span class="sn-row-title">{row.title}</span>
                  <span class="sn-row-sub">{row.sub}</span>
                </button>
                {#if row.tag}<span class="sn-tag quiet">{row.tag}</span>{/if}
                {#if row.picked}<span class="tick"><Check size={16} strokeWidth={2.6} /></span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
        {#if filter === "custom"}
          <button type="button" class="pn-button manage" onclick={onmanage}>
            <PencilLine size={15} />
            {t("용지 추가와 고치기")}
          </button>
        {/if}
      </div>
    {/key}
  </div>

  <button type="button" class="sn-link none" onclick={() => onselect({ kind: "none" })}>
    {t("용지를 고르지 않고 두께만 입력하기")}
  </button>
</Sheet>

<style>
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

  .columns {
    display: flex;
    flex: 1;
    gap: 10px;
    min-height: 0;
  }

  .rail {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    width: 104px;
    overflow-y: auto;
  }

  .tab {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .tab:hover {
    background: var(--pn-hover);
  }

  .tab[aria-pressed="true"] {
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
  }

  .divider {
    flex: none;
    height: 1px;
    margin: 6px 8px;
    background: var(--pn-border);
  }

  .results {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding-left: 8px;
    overflow-y: auto;
    border-left: 1px solid var(--pn-border);
  }

  .tick {
    display: inline-flex;
    flex: none;
    margin-right: 4px;
    color: var(--pn-accent-text);
  }

  .manage {
    align-self: flex-start;
    flex: none;
    margin-left: 8px;
  }

  .none {
    align-self: center;
    flex: none;
  }
</style>
