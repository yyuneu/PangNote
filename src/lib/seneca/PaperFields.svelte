<script lang="ts">
  import Bookmark from "@lucide/svelte/icons/bookmark";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Check from "@lucide/svelte/icons/check";
  import Layers from "@lucide/svelte/icons/layers";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";

  import { t } from "../i18n";
  import type { CustomPaper } from "../ipc/seneca";
  import { expand, popIn, springPop } from "../motion/transitions";
  import SelectMenu from "../ui/SelectMenu.svelte";
  import {
    CATEGORIES,
    defaultReason,
    defaultValue,
    findPaper,
    isEstimate,
    orderedValues,
    sourcedValues,
    SOURCE_KIND_LABELS,
    sourceOf,
    thicknessRange,
    type PrinterBasis,
  } from "./catalog";
  import { formatInput, formatUm, type IssueReason } from "./engine";
  import NumberField from "./NumberField.svelte";
  import {
    catalogWeight,
    customPaperId,
    defaultThickness,
    pickCatalog,
    pickSource,
    restoreThickness,
    thicknessOrigin,
    typeThickness,
    type GroupState,
  } from "./state";

  let {
    group,
    papers,
    basis,
    favorite,
    issue,
    onchange,
    onpick,
    onfavorite,
  }: {
    group: GroupState;
    /** 사용자 용지다. 고른 용지가 사용자 용지일 때 그 두께와 제지사를 읽는다. */
    papers: readonly CustomPaper[];
    /** 기준으로 고른 인쇄소다. 고르지 않았으면 `null`이다. */
    basis: PrinterBasis | null;
    /** 고른 용지와 평량이 즐겨찾기에 있는지다. */
    favorite: boolean;
    /** 두께 칸이 잘못된 까닭이다. 잘못되지 않았으면 `null`이다. */
    issue: IssueReason | null;
    onchange: (next: GroupState) => void;
    /** 용지를 고르는 판을 연다. */
    onpick: () => void;
    onfavorite: (next: boolean) => void;
  } = $props();

  const uid = $props.id();

  /** 출처별 두께를 펼쳤는지다. */
  let sourcesOpen = $state(false);
  let favoriteButton = $state<HTMLButtonElement | null>(null);

  const paper = $derived(group.paper ? findPaper(group.paper) : null);
  const custom = $derived.by(() => {
    const id = customPaperId(group.paper);
    return id === null ? null : (papers.find((item) => item.id === id) ?? null);
  });
  /** 지워진 사용자 용지를 가리키는지다. 즐겨찾기에 넣어도 목록에 나오지 않으므로 넣지 못하게 한다. */
  const missing = $derived(customPaperId(group.paper) !== null && custom === null);
  const weight = $derived(catalogWeight(group));
  const values = $derived(weight ? orderedValues(weight) : []);
  /** 출처가 낸 값의 수다. 추정값은 세지 않는다. */
  const sourced = $derived(weight ? sourcedValues(weight).length : 0);
  const chosen = $derived(weight ? defaultValue(weight, basis) : null);
  const range = $derived(weight ? thicknessRange(weight) : null);
  const origin = $derived(thicknessOrigin(group, papers, basis));
  const fallback = $derived(defaultThickness(group, papers, basis));
  const weightOptions = $derived(
    (paper?.weights ?? []).map((item) => {
      // 칸에는 평량만 보이고, 펼친 목록에서 평량마다 기본 두께를 함께 본다.
      const value = defaultValue(item, basis);
      const note = !value ? t("두께 미확인") : `${isEstimate(value) ? t("추정 ") : ""}${formatUm(value.um)} μm`;
      return { value: item.gsm, label: t("{0} g/m²", item.gsm), note };
    }),
  );
  /** 용지 아래에 보이는 설명이다. 제지사와 분류다. */
  const meta = $derived.by(() => {
    if (custom) return [custom.maker, t("사용자 지정")].filter((part) => part !== "");
    if (!paper) return [];
    const category = CATEGORIES.find((item) => item.value === paper.category)?.label ?? "";
    return [paper.maker ?? "", paper.line && paper.line !== paper.name ? paper.line : "", category].filter(
      (part) => part !== "",
    );
  });
  /** 기본값이 어느 출처의 값인지다. 칸 옆에 한 줄로 알린다. */
  const originText = $derived.by(() => {
    if (origin.kind === "none") {
      if (group.paper === null) return t("용지를 고르거나 두께를 직접 입력해 주세요.");
      return fallback === null ? t("확인한 두께가 없어요. 인쇄소에서 받은 두께를 직접 입력해 주세요.") : t("두께를 입력하거나 기본값으로 되돌려 주세요.");
    }
    if (origin.kind === "user") return t("직접 입력한 값으로 계산해요.");
    if (origin.kind === "source") return t("{0}의 값이에요.", sourceOf(origin.source).name);
    if (origin.source === null) return t("용지에 넣어 둔 값이에요.");
    if (origin.source === "estimate") return t("추정값이에요. 인쇄소에서 받은 두께가 있으면 그 값으로 바꿔 주세요.");
    if (basis && !basis.sources.includes(origin.source)) {
      return t("{0}에는 이 평량의 값이 없어 {1}의 값을 써요.", basis.name, sourceOf(origin.source).name);
    }
    return `${sourceOf(origin.source).name} · ${SOURCE_KIND_LABELS[sourceOf(origin.source).kind]}`;
  });
  /** 추정값으로 계산하는지다. 안내를 주의하는 색으로 보인다. */
  const estimated = $derived(
    (origin.kind === "default" || origin.kind === "source") && origin.source === "estimate",
  );
  /** 잘못 넣은 값을 알린다. 아직 비워 둔 칸은 잘못으로 보지 않고 안내만 한다. */
  const issueText = $derived(
    issue === "tooLarge"
      ? t("두께가 너무 커요. μm 단위인지 확인해 주세요.")
      : issue === "invalid"
        ? t("0보다 큰 숫자로 입력해 주세요.")
        : null,
  );

  function toggleFavorite(): void {
    const next = !favorite;
    onfavorite(next);
    if (next) springPop(favoriteButton?.querySelector("svg"), 0.5);
  }
</script>

<!--
  내지 한 묶음의 용지다. 용지와 평량을 고르면 카탈로그의 기본 두께가 채워지고, 두께는 언제든 직접 고칠 수 있다.
  직접 넣은 값은 그 계산에만 쓰이고 카탈로그는 바꾸지 않는다. "기본값"을 누르면 카탈로그의 값으로 돌아간다.
-->
<div class="paper">
  <div class="pick">
    <!-- 혼합 내지면 여럿이다. 사용법 안내는 화면에서 처음 나오는 내지 1의 버튼을 가리킨다. -->
    <button type="button" class="paper-button" data-help="seneca-paper" aria-haspopup="dialog" onclick={onpick}>
      <Layers size={17} />
      <span class="paper-name" class:placeholder={group.name === ""}>{group.name === "" ? t("용지 선택") : group.name}</span>
      <ChevronDown size={16} />
    </button>
    <!-- 저장해 둔 평량이 지금 카탈로그에 없으면(카탈로그 개정 뒤의 옛 기록) 고정 글자로 보인다. -->
    {#if paper && group.gsm !== null && weightOptions.some((option) => option.value === group.gsm)}
      <div class="weight" id="{uid}-weight" data-help="seneca-weight" aria-label={t("평량")} role="group">
        <SelectMenu
          options={weightOptions}
          value={group.gsm}
          labelledby="{uid}-weight"
          onchange={(gsm) => onchange(pickCatalog(group, paper.id, gsm, basis))}
        />
      </div>
    {:else if group.gsm !== null}
      <span class="weight fixed">{t("{0} g/m²", formatInput(group.gsm))}</span>
    {/if}
    <button
      type="button"
      class="pn-icon-button favorite"
      data-help="seneca-favorite"
      bind:this={favoriteButton}
      aria-label={t("즐겨찾기")}
      aria-pressed={favorite}
      title={favorite ? t("즐겨찾기에서 빼기") : t("이 용지와 평량을 즐겨찾기에 넣기")}
      disabled={group.paper === null || (missing && !favorite)}
      onclick={toggleFavorite}
    >
      <Bookmark size={17} fill={favorite ? "currentColor" : "none"} />
    </button>
  </div>
  {#if meta.length > 0}
    <p class="sn-hint meta">{meta.join(" · ")}</p>
  {/if}

  <div class="thickness">
    <span class="thickness-label">
      <span class="sn-label">{t("용지 1장 두께")}</span>
      {#if origin.kind === "user"}
        <span class="sn-tag" in:popIn={{ y: 0, scale: 0.7, duration: 240 }}>{t("직접 입력")}</span>
      {/if}
    </span>
    <NumberField
      value={group.thickness}
      label={t("용지 1장 두께")}
      unit="μm"
      width={104}
      step={1}
      invalid={issueText !== null}
      describedby="{uid}-origin"
      help="seneca-thickness"
      oninput={(text) => onchange(typeThickness(group, text))}
    />
    <button
      type="button"
      class="sn-link restore"
      title={fallback === null ? t("확인한 기본값이 없어요") : t("기본값 {0} μm로 되돌리기", formatInput(fallback))}
      disabled={fallback === null || origin.kind === "default"}
      onclick={() => onchange(restoreThickness(group, papers, basis))}
    >
      <RotateCcw size={14} />
      {t("기본값")}
    </button>
  </div>
  {#if issueText}
    <p class="sn-error" id="{uid}-origin" role="alert">{issueText}</p>
  {:else if originText}
    <p class="sn-hint" class:warn={origin.kind === "none" || estimated} id="{uid}-origin">{originText}</p>
  {/if}

  {#if values.length > 0}
    <button
      type="button"
      class="sn-link sources-toggle"
      data-help={sourced > 0 ? "seneca-sources" : undefined}
      aria-expanded={sourcesOpen}
      aria-controls="{uid}-sources"
      onclick={() => (sourcesOpen = !sourcesOpen)}
    >
      <span class="chevron" class:open={sourcesOpen}><ChevronDown size={14} /></span>
      {#if sourced === 0}
        {t("추정한 방법")}
      {:else}
        {t("출처별 두께 {0}곳", sourced)}
      {/if}
      {#if range && range.min !== range.max}
        <span class="range">{formatUm(range.min)}–{formatUm(range.max)} μm</span>
      {/if}
    </button>
    {#if sourcesOpen}
      <div class="sources" id="{uid}-sources" transition:expand={{ duration: 240 }}>
        <ul class="source-list" role="radiogroup" aria-label={t("두께의 출처")}>
          {#each values as entry (entry.source)}
            {@const source = sourceOf(entry.source)}
            {@const picked =
              (origin.kind === "source" && origin.source === entry.source) ||
              (origin.kind === "default" && origin.source === entry.source)}
            <li role="presentation">
              <button
                type="button"
                class="source"
                role="radio"
                aria-checked={picked}
                onclick={() => onchange(entry === chosen ? restoreThickness(group, papers, basis) : pickSource(group, entry.source))}
              >
                <span class="radio" aria-hidden="true">
                  {#if picked}<Check size={12} strokeWidth={3} />{/if}
                </span>
                <span class="source-text">
                  <span class="source-name">{source.name}</span>
                  <span class="source-kind">
                    {#if entry.method}
                      {entry.method}
                    {:else}
                      {SOURCE_KIND_LABELS[source.kind]}{entry.tolerance ? t(" · 허용 오차 ±{0} μm", formatUm(entry.tolerance)) : ""}
                    {/if}
                  </span>
                  {#if entry.doubt}
                    <span class="doubt"><TriangleAlert size={12} /> {entry.doubt}</span>
                  {/if}
                </span>
                {#if entry === chosen}<span class="sn-tag">{t("기본")}</span>{/if}
                <span class="um">{formatUm(entry.um)} μm</span>
              </button>
            </li>
          {/each}
        </ul>
        <p class="sn-hint">
          {chosen ? defaultReason(chosen, basis) : t("믿을 수 있는 값이 없어 기본값을 두지 않았어요. 직접 입력해 주세요.")}
          {#if sourced > 1}{t("출처마다 값이 다르면 평균하지 않고 그대로 보여 줘요.")}{/if}
        </p>
        {#if paper?.note}<p class="sn-hint">{paper.note}</p>{/if}
      </div>
    {/if}
  {:else if paper?.note}
    <p class="sn-hint note"><TriangleAlert size={13} /> {paper.note}</p>
  {/if}
</div>

<style>
  .paper {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .pick {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  /* 용지를 고르는 단추다. 시안의 선택 칸과 같은 모양이다. */
  .paper-button {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    height: 38px;
    min-width: 0;
    padding: 0 10px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    transition:
      border-color 160ms var(--pn-ease-soft),
      background-color 160ms var(--pn-ease-soft);
  }

  .paper-button:hover {
    border-color: var(--pn-accent-line);
    background: var(--pn-hover);
  }

  .paper-button > :global(svg) {
    flex: none;
    color: var(--pn-text-subtle);
  }

  .paper-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .paper-name.placeholder {
    color: var(--pn-text-subtle);
    font-weight: 500;
  }

  .weight {
    display: flex;
    flex: none;
    width: 132px;
  }

  .weight.fixed {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    width: auto;
    height: 38px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .favorite {
    flex: none;
    width: 38px;
    height: 38px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: var(--pn-surface);
  }

  .meta {
    padding-left: 2px;
  }

  .thickness {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    margin-top: 6px;
  }

  /* 꼬리표는 이름 옆의 빈 곳에 놓인다. 나타나도 입력 칸이 움직이지 않는다. */
  .thickness-label {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .restore {
    flex: none;
    margin-right: -4px;
  }

  .sources-toggle {
    align-self: flex-start;
    margin-left: -8px;
  }

  .chevron {
    display: inline-flex;
    transition: rotate 240ms var(--pn-ease-soft);
  }

  .chevron.open {
    rotate: 180deg;
  }

  .range {
    color: var(--pn-text-subtle);
    font-variant-numeric: tabular-nums;
    font-weight: 500;
  }

  .sources {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .source-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    list-style: none;
  }

  .source {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 40px;
    padding: 4px 8px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text);
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .source:hover {
    background: var(--pn-hover);
  }

  .radio {
    display: grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 16px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 50%;
    color: var(--pn-on-accent);
    transition:
      background-color 160ms var(--pn-ease-soft),
      border-color 160ms var(--pn-ease-soft);
  }

  .source[aria-checked="true"] .radio {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  .source-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .source-name {
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source-kind {
    color: var(--pn-text-subtle);
    font-size: 11.5px;
  }

  .doubt {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    color: var(--pn-warning);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .doubt > :global(svg) {
    flex: none;
    margin-top: 2px;
  }

  .um {
    flex: none;
    min-width: 52px;
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .note {
    display: flex;
    align-items: flex-start;
    gap: 5px;
  }

  .note > :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--pn-warning);
  }
</style>
