<script lang="ts">
  import BookOpen from "@lucide/svelte/icons/book-open";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Copy from "@lucide/svelte/icons/copy";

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
    /** 최종 작업 크기를 복사한다. */
    oncopy: (text: string) => void;
  } = $props();

  const uid = $props.id();

  const FORMAT_OPTIONS = [
    ...TRIM_FORMATS.map((format) => ({ value: format.id, label: formatLabel(format) })),
    { value: CUSTOM_FORMAT, label: "직접 입력" },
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
    if (cover.flaps) parts.push(`날개(${formatInput(input.flapFront ?? 0)} × 2)`);
    if (cover.bleedIncluded) parts.push(`도련(${formatInput(input.bleedLeft ?? 0)} × 2)`);
    // 항의 안에서는 줄을 바꾸지 않는다. 좁은 창에서는 더하기 기호 앞에서만 줄이 바뀐다.
    return parts.map((part) => part.replaceAll(" ", " ")).join(" + ");
  });
  /** 크기를 구하지 못한 까닭이다. 책등이 없으면 위쪽의 입력부터 채워야 한다. */
  const problem = $derived.by(() => {
    if (outcome.ok) return null;
    if (failed.has("trimWidth") || failed.has("trimHeight")) return "판형의 가로와 세로를 0보다 큰 숫자로 입력해 주세요.";
    if (failed.has("bleedLeft")) return "도련을 0 이상의 숫자로 입력해 주세요.";
    if (failed.has("flapFront")) return "날개의 폭을 0 이상의 숫자로 입력해 주세요.";
    return "책등 두께가 구해지면 작업 크기가 나와요.";
  });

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
    <span id="{uid}-title">표지 작업 크기 (펼침면)</span>
    {#if !cover.open && sizeText}
      <span class="summary" in:fadeIn>{sizeText}</span>
    {/if}
    <span class="chevron" class:open={cover.open}><ChevronDown size={17} /></span>
  </button>

  {#if cover.open}
    <div class="body" id="{uid}-body" transition:expand={{ duration: 280 }}>
      <div class="fields">
        <div class="cell format">
          <span class="sn-label" id="{uid}-format">판형</span>
          <SelectMenu options={FORMAT_OPTIONS} value={cover.format} labelledby="{uid}-format" onchange={chooseFormat} />
        </div>
        <div class="cell">
          <span class="sn-label">도련</span>
          <NumberField
            value={cover.bleed}
            label="도련"
            unit="mm"
            step={1}
            invalid={failed.has("bleedLeft")}
            oninput={(text) => onchange({ ...cover, bleed: text })}
          />
        </div>
        <div class="cell flaps">
          <span class="sn-label">날개</span>
          <span class="flap-toggle">
            <Toggle checked={cover.flaps} label="날개 사용" onchange={(next) => onchange({ ...cover, flaps: next })} />
            <span class="sn-hint">{cover.flaps ? "사용" : "없음"}</span>
          </span>
        </div>
      </div>

      {#if cover.format === CUSTOM_FORMAT || cover.flaps}
        <div class="extra" transition:expand={{ duration: 220 }}>
          {#if cover.format === CUSTOM_FORMAT}
            <div class="cell">
              <span class="sn-label">가로</span>
              <NumberField
                value={cover.width}
                label="판형의 가로"
                unit="mm"
                invalid={failed.has("trimWidth")}
                oninput={(text) => onchange({ ...cover, width: text })}
              />
            </div>
            <div class="cell">
              <span class="sn-label">세로</span>
              <NumberField
                value={cover.height}
                label="판형의 세로"
                unit="mm"
                invalid={failed.has("trimHeight")}
                oninput={(text) => onchange({ ...cover, height: text })}
              />
            </div>
          {/if}
          {#if cover.flaps}
            <div class="cell">
              <span class="sn-label">날개 폭</span>
              <NumberField
                value={cover.flap}
                label="날개 폭"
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
        <div class="diagram" class:flapped={cover.flaps} role="img" aria-label="뒷표지, 책등, 앞표지의 순서로 놓인 펼침면">
          {#if cover.flaps}<span class="part flap">날개</span>{/if}
          <span class="part">
            뒷표지
            <small>{formatInput(input.trimWidth ?? 0)} mm</small>
          </span>
          <span class="part spine">
            책등
            <strong>{spineMm === null ? "–" : formatMm(spineMm)}</strong>
            <small>mm</small>
          </span>
          <span class="part">
            앞표지
            <small>{formatInput(input.trimWidth ?? 0)} mm</small>
          </span>
          {#if cover.flaps}<span class="part flap">날개</span>{/if}
        </div>
        <div class="final">
          <div class="final-head">
            <span class="sn-label">최종 작업 크기</span>
            <!-- 표지를 한 장으로 뽑을 때처럼 도련 없는 크기가 필요하면 끈다. -->
            <span class="bleed-toggle">
              <Toggle
                checked={cover.bleedIncluded}
                label="작업 크기에 도련 포함"
                onchange={(next) => onchange({ ...cover, bleedIncluded: next })}
              />
              <span class="sn-hint">{cover.bleedIncluded ? "도련 포함" : "도련 제외"}</span>
            </span>
            <button
              type="button"
              class="pn-icon-button copy"
              aria-label="최종 작업 크기 복사"
              title="최종 작업 크기 복사"
              disabled={sizeText === null}
              onclick={() => sizeText && oncopy(sizeText)}
            >
              <Copy size={15} />
            </button>
          </div>
          {#if sizeText}
            <strong class="size">{sizeText}</strong>
            <span class="sn-hint formula">{formula}</span>
          {:else}
            <span class="sn-hint">{problem}</span>
          {/if}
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
  @media (max-width: 400px) {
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
    border-radius: 12px;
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
    border-radius: 12px;
    background: var(--pn-surface);
  }

  .final-head {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .bleed-toggle {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-width: 0;
  }

  .bleed-toggle > .sn-hint {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .copy {
    flex: none;
    width: 28px;
    height: 28px;
    margin: -4px -6px -4px 0;
    color: var(--pn-accent-text);
  }

  .size {
    font-size: 15.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: -0.01em;
    user-select: text;
  }

  .formula {
    font-variant-numeric: tabular-nums;
    user-select: text;
  }
</style>
