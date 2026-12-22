<script lang="ts">
  import BookOpen from "@lucide/svelte/icons/book-open";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";

  import { t } from "../i18n";
  import { smoothHeight } from "../motion/smoothHeight";
  import { expand, fadeIn } from "../motion/transitions";
  import SelectMenu from "../ui/SelectMenu.svelte";
  import Toggle from "../ui/Toggle.svelte";
  import { formatMm, formatInput, type CoverField, type CoverOutcome } from "./engine";
  import { CUSTOM_FORMAT, findFormat, formatLabel, TRIM_FORMATS } from "./formats";
  import NumberField from "./NumberField.svelte";
  import { coverInput, type CoverState } from "./state";

  let {
    cover,
    spineMm,
    outcome,
    onchange,
    oncopy,
  }: {
    cover: CoverState;
    /** 책등의 두께다. 구하지 못했으면 `null`이다. */
    spineMm: number | null;
    outcome: CoverOutcome;
    onchange: (next: CoverState) => void;
    /** 최종 작업 크기를 복사한다. 복사했으면 `true`다. */
    oncopy: (text: string) => Promise<boolean>;
  } = $props();

  const uid = $props.id();

  const FORMAT_OPTIONS = [
    ...TRIM_FORMATS.map((format) => ({ value: format.id, label: formatLabel(format) })),
    { value: CUSTOM_FORMAT, label: t("직접 입력") },
  ];

  const input = $derived(coverInput(cover, spineMm));
  const failed = $derived(new Set<CoverField>(outcome.ok ? [] : outcome.issues.map((issue) => issue.field)));
  /** 최종 크기의 글자다. 복사하는 글자와 같다. */
  const sizeText = $derived(
    outcome.ok ? `${formatMm(outcome.result.width)} × ${formatMm(outcome.result.height)} mm` : null,
  );
  /** 가로를 어떻게 더했는지다. 시안처럼 식으로 보여 준다. */
  const formula = $derived.by(() => {
    if (!outcome.ok || spineMm === null) return "";
    const parts = [`(${formatInput(input.trimWidth ?? 0)} × 2)`, formatMm(spineMm)];
    if (cover.flaps) parts.push(t("날개({0} × 2)", formatInput(input.flapFront ?? 0)));
    if (cover.bleedIncluded) parts.push(t("도련({0} × 2)", formatInput(input.bleedLeft ?? 0)));
    // 항의 안에서는 줄을 바꾸지 않는다. 좁은 창에서는 더하기 기호 앞에서만 줄이 바뀐다.
    return parts.map((part) => part.replaceAll(" ", " ")).join(" + ");
  });
  /** 크기를 구하지 못한 까닭이다. 책등이 없으면 위쪽의 입력부터 채워야 한다. */
  const problem = $derived.by(() => {
    if (outcome.ok) return null;
    if (failed.has("trimWidth") || failed.has("trimHeight")) return t("판형의 가로와 세로를 0보다 큰 숫자로 입력해 주세요.");
    if (failed.has("bleedLeft")) return t("도련을 0 이상의 숫자로 입력해 주세요.");
    if (failed.has("flapFront")) return t("날개의 폭을 0 이상의 숫자로 입력해 주세요.");
    return t("책등 두께가 구해지면 작업 크기가 나와요.");
  });

  /** 크기를 복사한 뒤 잠깐 체크 표시를 보인다. */
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  async function copySize(): Promise<void> {
    if (sizeText === null || !(await oncopy(sizeText))) return;
    clearTimeout(copiedTimer);
    copied = true;
    copiedTimer = setTimeout(() => (copied = false), 1500);
  }

  $effect(() => () => clearTimeout(copiedTimer));

  function chooseFormat(id: string): void {
    if (id !== CUSTOM_FORMAT) {
      onchange({ ...cover, format: id });
      return;
    }
    // 직접 넣기로 바꾸면 고르고 있던 판형의 크기에서 시작한다.
    const from = findFormat(cover.format);
    onchange({
      ...cover,
      format: CUSTOM_FORMAT,
      width: cover.width.trim() === "" && from ? String(from.width) : cover.width,
      height: cover.height.trim() === "" && from ? String(from.height) : cover.height,
    });
  }
</script>

<!--
  표지를 펼친 작업 크기다. 뒷표지, 책등, 앞표지를 나란히 놓고 날개와 도련을 더한다.
  접어 두면 내용을 그리지 않는다.
-->
<section class="cover" aria-labelledby="{uid}-title">
  <button
    type="button"
    class="toggle"
    aria-expanded={cover.open}
    aria-controls="{uid}-body"
    onclick={() => onchange({ ...cover, open: !cover.open })}
  >
    <BookOpen size={17} />
    <span id="{uid}-title">{t("표지 작업 크기 (펼침면)")}</span>
    {#if !cover.open && sizeText}
      <span class="summary" in:fadeIn>{sizeText}</span>
    {/if}
    <span class="chevron" class:open={cover.open}><ChevronDown size={17} /></span>
  </button>

  {#if cover.open}
    <div class="body" id="{uid}-body" transition:expand={{ duration: 280 }}>
      <div class="fields">
        <div class="cell format">
          <span class="sn-label" id="{uid}-format">{t("판형")}</span>
          <SelectMenu options={FORMAT_OPTIONS} value={cover.format} labelledby="{uid}-format" onchange={chooseFormat} />
        </div>
        <div class="cell">
          <span class="sn-label">{t("도련")}</span>
          <NumberField
            value={cover.bleed}
            label={t("도련")}
            unit="mm"
            step={1}
            invalid={failed.has("bleedLeft")}
            oninput={(text) => onchange({ ...cover, bleed: text })}
          />
        </div>
        <div class="cell flaps">
          <span class="sn-label">{t("날개")}</span>
          <span class="flap-toggle">
            <Toggle checked={cover.flaps} label={t("날개 사용")} onchange={(next) => onchange({ ...cover, flaps: next })} />
            <span class="sn-hint">{cover.flaps ? t("사용") : t("없음|날개")}</span>
          </span>
        </div>
      </div>

      {#if cover.format === CUSTOM_FORMAT || cover.flaps}
        <div class="extra" transition:expand={{ duration: 220 }}>
          {#if cover.format === CUSTOM_FORMAT}
            <div class="cell">
              <span class="sn-label">{t("가로")}</span>
              <NumberField
                value={cover.width}
                label={t("판형의 가로")}
                unit="mm"
                invalid={failed.has("trimWidth")}
                oninput={(text) => onchange({ ...cover, width: text })}
              />
            </div>
            <div class="cell">
              <span class="sn-label">{t("세로")}</span>
              <NumberField
                value={cover.height}
                label={t("판형의 세로")}
                unit="mm"
                invalid={failed.has("trimHeight")}
                oninput={(text) => onchange({ ...cover, height: text })}
              />
            </div>
          {/if}
          {#if cover.flaps}
            <div class="cell">
              <span class="sn-label">{t("날개 폭")}</span>
              <NumberField
                value={cover.flap}
                label={t("날개 폭")}
                unit="mm"
                step={5}
                invalid={failed.has("flapFront")}
                oninput={(text) => onchange({ ...cover, flap: text })}
              />
            </div>
          {/if}
        </div>
      {/if}

      <div class="result">
        <!-- 펼친 표지의 그림이다. 폭은 실제 비율이 아니라 자리의 순서만 보여 준다. -->
        <div class="diagram" class:flapped={cover.flaps} role="img" aria-label={t("뒤표지, 책등, 앞표지의 순서로 놓인 펼침면")}>
          {#if cover.flaps}<span class="part flap">{t("날개")}</span>{/if}
          <span class="part">
            {t("뒤표지")}
            <small>{formatInput(input.trimWidth ?? 0)} mm</small>
          </span>
          <span class="part spine">
            {t("책등")}
            <strong>{spineMm === null ? "–" : formatMm(spineMm)}</strong>
            <small>mm</small>
          </span>
          <span class="part">
            {t("앞표지")}
            <small>{formatInput(input.trimWidth ?? 0)} mm</small>
          </span>
          {#if cover.flaps}<span class="part flap">{t("날개")}</span>{/if}
        </div>
        <!--
          시안의 오른쪽 카드다. 도련을 넣을지는 이름 옆의 작은 알약으로 바꾸고, 크기는 눌러서 복사한다. 버튼을 따로 늘어놓지 않는다.
          식이 길어지거나 짧아져 줄 수가 바뀌면 카드의 높이가 미끄러지듯 따라간다.
        -->
        <div class="final">
          <div class="final-head">
            <span class="sn-label">{t("최종 작업 크기")}</span>
            <button
              type="button"
              class="bleed"
              aria-pressed={cover.bleedIncluded}
              aria-label={t("작업 크기에 도련 포함")}
              title={cover.bleedIncluded ? t("도련을 뺀 크기로 바꿔요") : t("도련을 더한 크기로 바꿔요")}
              onclick={() => onchange({ ...cover, bleedIncluded: !cover.bleedIncluded })}
            >
              <span class="bleed-dot" aria-hidden="true"></span>
              <span class="bleed-text" aria-hidden="true">
                {#key cover.bleedIncluded}
                  <span in:fadeIn={{ duration: 200 }}>{cover.bleedIncluded ? t("도련 포함") : t("도련 제외")}</span>
                {/key}
              </span>
            </button>
          </div>
          <div class="final-body" use:smoothHeight>
            <div class="final-content">
              {#if sizeText}
                <button
                  type="button"
                  class="size"
                  class:copied
                  aria-label={t("최종 작업 크기 {0} 복사", sizeText)}
                  title={t("눌러서 복사")}
                  onclick={() => void copySize()}
                >
                  <span class="size-text">{sizeText}</span>
                  <span class="size-icon" aria-hidden="true">
                    {#if copied}<Check size={14} strokeWidth={3} />{:else}<Copy size={14} />{/if}
                  </span>
                </button>
                <span class="sn-hint formula">{formula}</span>
              {:else}
                <span class="sn-hint">{problem}</span>
              {/if}
            </div>
          </div>
        </div>
      </div>
    </div>
  {/if}
</section>

<style>
  .cover {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--pn-border);
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 46px;
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: var(--pn-text);
    font-size: 13.5px;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
  }

  .toggle > :global(svg) {
    flex: none;
    color: var(--pn-accent-text);
  }

  .toggle > span:first-of-type {
    flex: 1;
    min-width: 0;
  }

  .summary {
    flex: none;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .chevron {
    display: inline-flex;
    flex: none;
    color: var(--pn-text-subtle);
    transition: rotate 280ms var(--pn-ease-soft);
  }

  .chevron.open {
    rotate: 180deg;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 4px;
  }

  .fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 92px auto;
    gap: 10px;
  }

  .extra {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .cell.format > :global(.field) {
    flex: none;
  }

  .flap-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 36px;
  }

  .result {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
  }

  /* 계산기는 창을 가득 채우므로 창의 폭으로 좁은 때를 안다. 좁으면 그림과 크기를 위아래로 둔다. */
  @media (max-width: 432px) {
    .result {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .diagram {
    display: flex;
    align-items: stretch;
    gap: 2px;
    min-height: 92px;
    padding: 10px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-accent-soft);
  }

  .part {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    border-radius: 6px;
    background: var(--pn-surface);
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .part small {
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 500;
  }

  .part.flap {
    flex: 0.42;
    font-size: 10.5px;
    writing-mode: vertical-rl;
  }

  .part.spine {
    flex: none;
    width: 54px;
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .part.spine strong {
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
  }

  .final {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    padding: 10px 12px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
  }

  .final-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 22px;
  }

  .final-head > .sn-label {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
  }

  /* 도련을 넣을지 바꾸는 작은 알약이다. 켜면 강조색으로 차고 점이 채워진다. 글자가 바뀌어도 폭은 같다. */
  .bleed {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 9px 0 8px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--pn-border);
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 220ms var(--pn-ease-soft),
      box-shadow 220ms var(--pn-ease-soft),
      color 220ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .bleed[aria-pressed="true"] {
    background: var(--pn-accent-soft);
    box-shadow: inset 0 0 0 1px transparent;
    color: var(--pn-accent-text);
  }

  .bleed:hover {
    scale: 1.05;
  }

  .bleed:active {
    scale: 0.94;
  }

  .bleed-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px currentColor;
    transition:
      background-color 220ms var(--pn-ease-soft),
      scale 320ms var(--pn-ease-spring);
  }

  .bleed[aria-pressed="true"] .bleed-dot {
    background: currentColor;
    scale: 1.15;
  }

  /* 바뀐 글자는 같은 자리에서 나타난다. */
  .bleed-text {
    display: grid;
  }

  .bleed-text > :global(span) {
    grid-area: 1 / 1;
  }

  .final-content {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
  }

  /* 크기를 누르면 복사한다. 올리면 옅은 바탕과 복사 아이콘이 나타나고, 복사하면 아이콘이 체크로 바뀐다. */
  .size {
    position: relative;
    display: inline-flex;
    align-items: center;
    max-width: calc(100% + 12px);
    margin: 0 -6px;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 15.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: -0.01em;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .size-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 기본 폭의 창에서 크기가 잘리지 않도록 자리를 차지하지 않고 글자 끝에 겹친다. */
  .size-icon {
    position: absolute;
    right: 4px;
    display: inline-flex;
    padding: 2px;
    border-radius: 4px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    opacity: 0;
    scale: 0.6;
    transition:
      opacity 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .size:hover,
  .size:focus-visible,
  .size.copied {
    background: var(--pn-accent-soft);
  }

  .size:focus-visible {
    outline: 0;
  }

  .size:hover .size-icon,
  .size:focus-visible .size-icon,
  .size.copied .size-icon {
    opacity: 1;
    scale: 1;
  }

  .size:active {
    scale: 0.97;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .bleed:active::after,
  .size:active::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .size.copied .size-icon > :global(svg) {
    animation: pop-check 380ms var(--pn-ease-spring);
  }

  @keyframes pop-check {
    from {
      scale: 0.3;
      rotate: -20deg;
    }
  }

  .formula {
    font-variant-numeric: tabular-nums;
    user-select: text;
  }
</style>
