<script lang="ts">
  import Link2 from "@lucide/svelte/icons/link-2";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import X from "@lucide/svelte/icons/x";

  import { t } from "../i18n";
  import { popIn, popOut } from "../motion/transitions";

  interface Props {
    /** 지금 보이는 폭이다. */
    width: number;
    /** 가로를 세로로 나눈 값이다. 크기를 바꿔도 그대로다. */
    ratio: number;
    /** 가장 작게 줄일 수 있는 폭이다. */
    min: number;
    /** 가장 크게 보일 수 있는 폭이다. 이미지의 제 크기와 본문 폭 가운데 작은 쪽이다. */
    max: number;
    /** 본문의 폭이다. 작게, 중간, 본문 폭의 기준이다. */
    body: number;
    /** 끄는 동안 화면에만 반영한다. */
    onpreview: (width: number) => void;
    /** 폭을 정한다. `null`이면 원래 크기로 되돌린다. */
    oncommit: (width: number | null) => void;
    onclose: () => void;
  }

  let { width, ratio, min, max, body, onpreview, oncommit, onclose }: Props = $props();

  /** 끄거나 적는 동안의 폭이다. 정해지면 바깥의 값과 같아진다. */
  let shown = $state(0);
  $effect(() => {
    shown = Math.round(width);
  });

  const clamp = (value: number): number => Math.round(Math.min(max, Math.max(Math.min(min, max), value)));
  const presets = $derived([
    { label: t("작게"), width: clamp(body * 0.25) },
    { label: t("중간"), width: clamp(body * 0.5) },
    { label: t("본문 폭"), width: clamp(body) },
  ]);

  function commit(value: number): void {
    if (!Number.isFinite(value) || value <= 0) {
      shown = Math.round(width);
      return;
    }
    shown = clamp(value);
    oncommit(shown);
  }

  function onKeydown(event: KeyboardEvent): void {
    // 뒤의 편집기로 넘어가 이미지가 지워지거나 글이 적히지 않게 한다.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onclose();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.target.blur();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="panel"
  role="dialog"
  aria-label={t("이미지 크기")}
  tabindex="-1"
  onkeydown={onKeydown}
  in:popIn={{ y: -6, scale: 0.96, origin: "top left" }}
  out:popOut={{ y: -4, scale: 0.97, origin: "top left" }}
>
  <header>
    <SlidersHorizontal size={16} />
    <strong>{t("이미지 크기")}</strong>
    <button type="button" class="pn-icon-button close" aria-label={t("닫기")} onclick={onclose}><X size={16} /></button>
  </header>

  <div class="fields">
    <label>
      <span>{t("너비")}</span>
      <span class="field">
        <input
          type="number"
          inputmode="numeric"
          min={min}
          max={max}
          value={shown}
          onchange={(event) => commit(event.currentTarget.valueAsNumber)}
        />
        <em>px</em>
      </span>
    </label>
    <span class="linked" title={t("비율은 그대로 유지돼요")}><Link2 size={16} /></span>
    <label>
      <span>{t("높이")}</span>
      <span class="field">
        <input
          type="number"
          inputmode="numeric"
          value={Math.round(shown / ratio)}
          onchange={(event) => commit(event.currentTarget.valueAsNumber * ratio)}
        />
        <em>px</em>
      </span>
    </label>
  </div>

  <input
    class="range"
    type="range"
    aria-label={t("너비")}
    min={Math.min(min, max)}
    max={max}
    step="1"
    value={shown}
    style:--fill="{max > min ? ((shown - min) / (max - min)) * 100 : 100}%"
    oninput={(event) => {
      shown = event.currentTarget.valueAsNumber;
      onpreview(shown);
    }}
    onchange={(event) => commit(event.currentTarget.valueAsNumber)}
  />

  <div class="presets" role="group" aria-label={t("크기 고르기")}>
    {#each presets as preset (preset.label)}
      <button type="button" aria-pressed={Math.abs(shown - preset.width) < 1} onclick={() => commit(preset.width)}>
        {preset.label}
      </button>
    {/each}
  </div>

  <footer>
    <span class="keep"><Link2 size={14} />{t("원본 비율 유지")}</span>
    <button type="button" class="reset" onclick={() => oncommit(null)}>{t("원래 크기")}</button>
  </footer>
</div>

<style>
  .panel {
    box-sizing: border-box;
    width: 272px;
    padding: 12px 14px 12px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
    color: var(--pn-text);
    font-size: 13px;
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
    color: var(--pn-accent);
  }

  header strong {
    flex: 1;
    color: var(--pn-text);
    font-size: 14px;
    font-weight: 600;
  }

  .close {
    width: 26px;
    height: 26px;
    margin: -4px -6px -4px 0;
    color: var(--pn-text-subtle);
  }

  .fields {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: end;
    gap: 8px;
  }

  label {
    display: grid;
    gap: 4px;
    min-width: 0;
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-sm);
    background: var(--pn-surface);
    transition:
      border-color 160ms var(--pn-ease-soft),
      box-shadow 160ms var(--pn-ease-soft);
  }

  .field:focus-within {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .field input {
    flex: 1;
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    outline: none;
    appearance: textfield;
  }

  .field input::-webkit-inner-spin-button,
  .field input::-webkit-outer-spin-button {
    appearance: none;
  }

  .field em {
    color: var(--pn-text-subtle);
    font-style: normal;
  }

  .linked {
    display: grid;
    place-items: center;
    height: 32px;
    color: var(--pn-accent);
  }

  .range {
    width: 100%;
    height: 18px;
    margin: 12px 0 10px;
    background: none;
    cursor: pointer;
    appearance: none;
  }

  .range::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--pn-accent) var(--fill), var(--pn-border) var(--fill));
  }

  .range::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    margin-top: -6px;
    border: 2px solid var(--pn-accent);
    border-radius: 50%;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
    transition: scale 160ms var(--pn-ease-spring);
    appearance: none;
  }

  .range:active::-webkit-slider-thumb {
    scale: 1.15;
  }

  .presets {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-sm);
    overflow: hidden;
  }

  .presets button {
    height: 30px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--pn-text);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .presets button + button {
    border-left: 1px solid var(--pn-border);
  }

  .presets button:hover {
    background: var(--pn-hover);
  }

  .presets button[aria-pressed="true"] {
    background: var(--pn-accent-soft);
    color: var(--pn-accent);
    font-weight: 600;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 10px;
  }

  .keep {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  .reset {
    padding: 2px 0;
    border: 0;
    background: none;
    color: var(--pn-accent);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
  }

  .reset:hover {
    text-decoration: underline;
  }
</style>
