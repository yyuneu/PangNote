<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronUp from "@lucide/svelte/icons/chevron-up";
  import Search from "@lucide/svelte/icons/search";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { popIn, popOut } from "../motion/transitions";

  /** 메모 안에서 찾기 줄이다. 찾는 일은 하지 않고 입력과 단추만 알린다. */
  let {
    query = $bindable(""),
    index,
    total,
    more,
    oninput,
    onstep,
    onclose,
  }: {
    query?: string;
    /** 지금 보고 있는 결과의 순서다. 0부터 세고, 없으면 -1이다. */
    index: number;
    total: number;
    /** 결과가 한도를 넘어 더 있을 수 있는지 여부다. */
    more: boolean;
    oninput: () => void;
    onstep: (step: 1 | -1) => void;
    onclose: () => void;
  } = $props();

  let input: HTMLInputElement;

  export function focus(): void {
    input.focus();
    input.select();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") onclose();
    else if (event.key === "Enter" && event.target === input) onstep(event.shiftKey ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** 단추를 눌러도 입력 칸의 포커스를 유지한다. */
  function keepFocus(event: MouseEvent): void {
    event.preventDefault();
  }

  onMount(focus);
</script>

<div
  class="find-bar"
  role="search"
  aria-label={t("메모 안에서 찾기")}
  in:popIn|global={{ y: -10, scale: 0.94, duration: 320, origin: "top right" }}
  out:popOut={{ y: -8, scale: 0.96, duration: 180, origin: "top right" }}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="field" class:none={query !== "" && total === 0} {onkeydown}>
    <Search size={15} />
    <input
      type="text"
      spellcheck="false"
      autocomplete="off"
      placeholder={t("메모에서 찾기")}
      aria-label={t("찾을 글자")}
      maxlength="200"
      bind:this={input}
      bind:value={query}
      {oninput}
    />
    {#if query !== ""}
      <span class="count" role="status" aria-label={t("{0}개 중 {1}번째", total, index + 1)} in:popIn={{ y: 0, scale: 0.8 }}>
        {index + 1}/{total}{more ? "+" : ""}
      </span>
    {/if}
  </div>
  <button type="button" class="pn-icon-button step up" aria-label={t("이전 결과")} title={t("이전 (Shift+Enter)")} disabled={total === 0} onmousedown={keepFocus} onclick={() => onstep(-1)} {onkeydown}>
    <ChevronUp size={17} />
  </button>
  <button type="button" class="pn-icon-button step down" aria-label={t("다음 결과")} title={t("다음 (Enter)")} disabled={total === 0} onmousedown={keepFocus} onclick={() => onstep(1)} {onkeydown}>
    <ChevronDown size={17} />
  </button>
  <span class="line" aria-hidden="true"></span>
  <button type="button" class="pn-icon-button step" aria-label={t("찾기 닫기")} title={t("닫기 (Esc)")} onmousedown={keepFocus} onclick={onclose} {onkeydown}>
    <X size={16} />
  </button>
</div>

<style>
  .find-bar {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    width: min(340px, calc(100% - 16px));
    height: 42px;
    padding: 5px;
    border-radius: 13px;
    background: var(--pn-surface);
    box-shadow:
      var(--pn-shadow-md),
      inset 0 0 0 1px var(--pn-accent-line);
    color: var(--pn-text);
  }

  .field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 7px;
    box-sizing: border-box;
    min-width: 0;
    height: 32px;
    margin-right: 3px;
    padding: 0 9px;
    border-radius: 9px;
    box-shadow: inset 0 0 0 1px var(--pn-accent-line);
    transition: box-shadow 200ms var(--pn-ease-soft);
  }

  .field:focus-within {
    box-shadow: inset 0 0 0 1.5px var(--pn-accent);
  }

  .field > :global(svg) {
    flex: none;
    color: var(--pn-text-secondary);
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
  }

  input::placeholder {
    color: var(--pn-text-secondary);
  }

  .count {
    flex: none;
    color: var(--pn-text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    transition: color 200ms var(--pn-ease-soft);
  }

  .field.none .count {
    color: var(--pn-danger);
  }

  .step {
    flex: none;
    width: 28px;
    height: 28px;
  }

  /* 누르면 가는 쪽으로 조금 움직인다. */
  .step > :global(svg) {
    transition:
      scale 300ms var(--pn-ease-spring),
      translate 300ms var(--pn-ease-spring);
  }

  .up:active:not(:disabled) > :global(svg) {
    translate: 0 -2px;
  }

  .down:active:not(:disabled) > :global(svg) {
    translate: 0 2px;
  }

  .line {
    flex: none;
    width: 1px;
    height: 18px;
    margin: 0 3px;
    background: var(--pn-accent-line);
  }
</style>
