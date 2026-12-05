<script lang="ts">
  import LayoutList from "@lucide/svelte/icons/layout-list";
  import { onMount } from "svelte";

  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { expand, fadeIn, popIn, popOut } from "../motion/transitions";
  import { normalizeHex } from "../theme/color";
  import { currentTheme } from "../theme/store";
  import { APP_DEFAULT, appTokens, autoText, type ThemeColors } from "../theme/theme";
  import ColorPicker from "../ui/ColorPicker.svelte";
  import Toggle from "../ui/Toggle.svelte";
  import {
    MAX_OPACITY,
    MIN_OPACITY,
    OPACITY_STEP,
    WIDGET_TYPES,
    type WidgetAppearance,
    type WidgetType,
  } from "./widgetAppearance";

  let {
    appearance,
    onchange,
    onopenmain,
    onclose,
  }: {
    appearance: WidgetAppearance;
    /** 값을 바꿀 때마다 부른다. 바로 화면에 입히고 저장은 위젯 창이 맡는다. */
    onchange: (next: WidgetAppearance) => void;
    onopenmain: () => void;
    onclose: () => void;
  } = $props();

  type Field = "background" | "accent" | "text";
  const FIELDS: { field: Field; label: string }[] = [
    { field: "background", label: "바탕색" },
    { field: "accent", label: "강조색" },
    { field: "text", label: "글자색" },
  ];
  /** 여섯 자리 HEX다. 세 자리 표기는 입력을 마쳤을 때만 받는다. 여섯 자리를 치는 도중에 색이 바뀌지 않게 한다. */
  const FULL_HEX = /^#?[0-9a-f]{6}$/i;

  let panel: HTMLElement;
  let types: HTMLElement;
  /** 고른 종류의 바탕이다. 종류 사이를 미끄러진다. */
  let typePick: HTMLElement;
  let typeSlider: SlidingIndicator | undefined;
  /** 바탕을 마지막으로 놓은 종류다. 처음 놓을 때는 움직이지 않는다. */
  let placedType: WidgetType | undefined;
  /** 마우스를 올렸거나 키보드로 들어온 종류다. 그 종류의 설명을 보여 준다. */
  let peeked = $state<WidgetType | null>(null);
  /** 펼쳐 둔 색 선택기다. 한 번에 하나만 펼친다. */
  let picking = $state<Field | null>(null);
  /** 입력 칸에 보이는 글자다. 입력 중인 글자를 그대로 둔다. */
  let texts = $state<Record<Field, string>>({ background: "", accent: "", text: "" });
  /** 입력 칸에 마지막으로 반영한 값이다. 밖에서 값이 바뀐 때에만 입력 칸을 다시 채운다. */
  const seen: Record<Field, string | undefined> = { background: undefined, accent: undefined, text: undefined };

  const colors = $derived(appearance.colors);
  /** 종류 아래에 보이는 설명이다. 올린 종류가 없으면 고른 종류의 설명이다. */
  const typeHint = $derived(WIDGET_TYPES.find((option) => option.value === (peeked ?? appearance.type))?.hint ?? "");
  /** 창이 비치는 정도다. 불투명도의 반대이며 오른쪽으로 갈수록 더 비친다. */
  const transparency = $derived(MAX_OPACITY - appearance.opacity);
  /** 자동일 때 쓰이는 색이다. 입력 칸의 견본과 흐린 글자로 보여 준다. */
  const effective = $derived.by<Record<Field, string>>(() => {
    const background = colors?.background ?? APP_DEFAULT.background;
    return {
      background,
      accent: appTokens({ background })["--pn-accent"],
      text: autoText(background),
    };
  });

  $effect(() => {
    const created = new SlidingIndicator(types, typePick, "box");
    typeSlider = created;
    return () => {
      created.destroy();
      typeSlider = undefined;
    };
  });

  // 고른 종류가 바뀌면 바탕이 그 종류로 미끄러진다.
  $effect(() => {
    const current = appearance.type;
    const changed = placedType !== undefined && placedType !== current;
    placedType = current;
    typeSlider?.place(`[data-value="${current}"]`, changed ? "select" : "instant");
  });

  $effect(() => {
    for (const { field } of FIELDS) {
      const value = colors?.[field];
      if (seen[field] === value) continue;
      seen[field] = value;
      texts[field] = value ?? "";
    }
  });

  /** 색을 따로 정하기 시작할 때의 값이다. 지금 보이는 앱의 색에서 출발해 켜는 순간에 색이 바뀌지 않게 한다. */
  function appColors(): ThemeColors {
    return { ...(currentTheme().app ?? APP_DEFAULT) };
  }

  function setColor(field: Field, hex: string | undefined): void {
    const next: ThemeColors = { ...(colors ?? appColors()) };
    if (hex !== undefined) next[field] = hex;
    else if (field !== "background") delete next[field];
    else return;
    onchange({ ...appearance, colors: next });
  }

  function onHexInput(field: Field, raw: string): void {
    texts[field] = raw;
    const value = raw.trim();
    // 강조색과 글자색은 비우면 자동이다.
    if (value === "" && field !== "background") setColor(field, undefined);
    else if (FULL_HEX.test(value)) setColor(field, normalizeHex(value) ?? undefined);
  }

  /** 입력을 마치면 세 자리 표기도 받는다. 올바르지 않은 값은 쓰던 색으로 되돌린다. */
  function onHexCommit(field: Field): void {
    const hex = normalizeHex(texts[field]);
    if (hex) setColor(field, hex);
    texts[field] = colors?.[field] ?? "";
  }

  function invalid(field: Field): boolean {
    const value = texts[field].trim();
    if (value === "") return field === "background";
    return normalizeHex(value) === null;
  }

  function onWindowPointerDown(event: PointerEvent): void {
    // 이 판을 여는 버튼은 같은 부모 안에 있다. 그 버튼을 누른 경우는 버튼이 여닫는다.
    if (panel.parentElement?.contains(event.target as Node)) return;
    onclose();
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    // 판이 사라지면 포커스가 갈 곳이 없으므로 이 판을 연 버튼으로 돌려준다.
    panel.parentElement?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
    onclose();
  }

  onMount(() => {
    window.addEventListener("pointerdown", onWindowPointerDown, true);
    window.addEventListener("keydown", onWindowKeydown, true);
    return () => {
      window.removeEventListener("pointerdown", onWindowPointerDown, true);
      window.removeEventListener("keydown", onWindowKeydown, true);
    };
  });
</script>

<!-- 창을 끄는 머리띠 안에 놓인다. 색 선택기와 스크롤 막대를 끌 때 창이 옮겨지지 않게 끌기에서 제외한다. -->
<div
  class="panel"
  role="dialog"
  aria-label="위젯 모양"
  data-no-drag
  bind:this={panel}
  in:popIn={{ y: -6, scale: 0.9, origin: "top right" }}
  out:popOut={{ y: -4, scale: 0.94, origin: "top right" }}
>
  <!-- 시안의 세 종류다. 고르기 전에 모양을 알 수 있게 작은 그림으로 보여 준다. 고르면 창이 그 종류의 크기로 바뀐다. -->
  <div class="types" role="group" aria-label="위젯 종류" bind:this={types}>
    <span class="type-pick" aria-hidden="true" bind:this={typePick}></span>
    {#each WIDGET_TYPES as option (option.value)}
      <button
        type="button"
        class="type"
        data-value={option.value}
        aria-pressed={appearance.type === option.value}
        aria-describedby="widget-type-hint"
        onpointerenter={() => (peeked = option.value)}
        onpointerleave={() => (peeked = null)}
        onfocus={() => (peeked = option.value)}
        onblur={() => (peeked = null)}
        onclick={() => {
          if (option.value !== appearance.type) onchange({ ...appearance, type: option.value });
        }}
      >
        <svg class="thumb" viewBox="0 0 64 40" aria-hidden="true">
          {#if option.value === "basic"}
            <rect class="t-frame tinted" x="1" y="1" width="62" height="38" rx="9" />
            <rect class="t-card" x="12" y="7" width="16" height="10" rx="3" />
            <rect class="t-card" x="6" y="13" width="28" height="21" rx="4" />
            <rect class="t-strong" x="16" y="10" width="8" height="2" rx="1" />
            {#each [20, 25, 30] as y (y)}
              {#each [11, 17, 23, 29] as x (x)}
                {#if x === 23 && y === 25}
                  <circle class="t-accent" cx={x} cy={y} r="2.6" />
                {:else}
                  <circle class="t-dot" cx={x} cy={y} r="1.3" />
                {/if}
              {/each}
            {/each}
            <rect class="t-card" x="37" y="16" width="21" height="17" rx="4" />
            <rect class="t-strong" x="40" y="19" width="9" height="2" rx="1" />
            <rect class="t-accent" x="40" y="23.5" width="3" height="3" rx="1" />
            <rect class="t-line" x="45" y="24" width="10" height="2" rx="1" />
            <rect class="t-box" x="40.4" y="28.4" width="2.2" height="2.2" rx="0.8" />
            <rect class="t-line" x="45" y="28.5" width="8" height="2" rx="1" />
          {:else if option.value === "today"}
            <rect class="t-frame" x="15" y="1" width="34" height="38" rx="9" />
            <rect class="t-accent" x="20" y="7" width="5" height="5" rx="1.6" />
            <rect class="t-strong" x="28" y="8.3" width="12" height="2.4" rx="1.2" />
            <rect class="t-box" x="20.5" y="16.5" width="3" height="3" rx="1" />
            <rect class="t-line" x="27" y="17" width="15" height="2" rx="1" />
            <rect class="t-accent" x="20" y="22" width="4" height="4" rx="1.2" />
            <rect class="t-line" x="27" y="23" width="11" height="2" rx="1" />
            <circle class="t-dot" cx="22" cy="30" r="2" />
            <rect class="t-line" x="27" y="29" width="13" height="2" rx="1" />
          {:else}
            <rect class="t-frame" x="16" y="1" width="32" height="38" rx="9" />
            <rect class="t-strong" x="27" y="6.3" width="10" height="2.4" rx="1.2" />
            {#each [15, 21, 27, 33] as y (y)}
              {#each [22, 27, 32, 37, 42] as x (x)}
                {#if x === 32 && y === 21}
                  <circle class="t-accent" cx={x} cy={y} r="2.7" />
                {:else}
                  <circle class="t-dot" cx={x} cy={y} r="1.3" />
                {/if}
              {/each}
            {/each}
          {/if}
        </svg>
        <span class="type-name">{option.label}</span>
      </button>
    {/each}
  </div>
  <!-- 종류의 설명이다. 줄의 높이는 늘 같아 설명이 바뀌어도 아래가 움직이지 않는다. -->
  <p class="type-hint" id="widget-type-hint">
    {#key typeHint}
      <span in:fadeIn={{ duration: 200 }}>{typeHint}</span>
    {/key}
  </p>

  <label class="row">
    <span class="row-label">투명도</span>
    <input
      class="range"
      type="range"
      min="0"
      max={MAX_OPACITY - MIN_OPACITY}
      step={OPACITY_STEP}
      value={transparency}
      aria-valuetext={`${transparency}%`}
      oninput={(event) => onchange({ ...appearance, opacity: MAX_OPACITY - event.currentTarget.valueAsNumber })}
    />
    <span class="range-value">{transparency}%</span>
  </label>

  <div class="row between">
    <span class="row-title">앱 테마와 같은 색</span>
    <Toggle
      checked={colors === null}
      label="앱 테마와 같은 색 쓰기"
      onchange={(same) => {
        picking = null;
        onchange({ ...appearance, colors: same ? null : appColors() });
      }}
    />
  </div>

  {#if colors !== null}
    <div class="colors" transition:expand={{ duration: 260 }}>
      {#each FIELDS as { field, label } (field)}
        {@const auto = field !== "background" && colors[field] === undefined}
        <div class="row">
          <span class="row-label">{label}</span>
          <span class="field" class:invalid={invalid(field)}>
            <button
              type="button"
              class="chip"
              aria-label={`${label} 고르기`}
              aria-expanded={picking === field}
              style:--chip={colors[field] ?? effective[field]}
              onclick={() => (picking = picking === field ? null : field)}
            ></button>
            <input
              class="hex"
              type="text"
              maxlength="7"
              spellcheck="false"
              aria-label={`${label} HEX`}
              placeholder={effective[field]}
              value={texts[field]}
              oninput={(event) => onHexInput(field, event.currentTarget.value)}
              onchange={() => onHexCommit(field)}
            />
          </span>
          {#if field !== "background"}
            <button
              type="button"
              class="auto-toggle"
              aria-pressed={auto}
              title="바탕색에 맞춰 자동으로 정해요"
              onclick={() => setColor(field, auto ? effective[field] : undefined)}
            >
              자동
            </button>
          {/if}
        </div>
        {#if picking === field}
          <div class="picker" transition:expand={{ duration: 260 }}>
            <ColorPicker {label} value={colors[field] ?? effective[field]} onchange={(hex) => setColor(field, hex)} />
          </div>
        {/if}
      {/each}
    </div>
  {/if}

  <div class="separator"></div>
  <button
    type="button"
    class="item"
    onclick={() => {
      onclose();
      onopenmain();
    }}
  >
    <LayoutList size={16} />
    메모 목록 열기
  </button>
</div>

<style>
  /* 머리띠의 버튼 아래에 뜬다. 작은 위젯에서도 창 안에 들어오도록 높이를 창에 맞추고 넘치면 스크롤한다. */
  .panel {
    position: fixed;
    top: var(--panel-top, 38px);
    right: 8px;
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-sizing: border-box;
    width: min(248px, calc(100vw - 16px));
    max-height: calc(100vh - var(--panel-top, 38px) - 8px);
    padding: 12px 10px 6px;
    overflow-y: auto;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
    color: var(--pn-text);
    cursor: default;
  }

  /* 고른 종류의 바탕은 이 요소를 기준으로 놓인다. */
  .types {
    position: relative;
    display: grid;
    flex: none;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }

  /* 고른 종류의 바탕이다. 자리와 크기는 스크립트가 정한다. */
  .type-pick {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: 12px;
    background: var(--pn-accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--pn-accent-line);
    opacity: 0;
    pointer-events: none;
  }

  .type {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-width: 0;
    padding: 7px 2px 6px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    cursor: pointer;
    transition:
      color 220ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .type:active {
    scale: 0.96;
  }

  .type:hover:not([aria-pressed="true"]) {
    color: var(--pn-text);
  }

  .type[aria-pressed="true"] {
    color: var(--pn-accent-text);
  }

  .type-name {
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  /* 종류의 모양을 줄여 그린 그림이다. 위젯의 색을 그대로 쓴다. */
  .thumb {
    display: block;
    width: 64px;
    max-width: 100%;
    height: auto;
    aspect-ratio: 64 / 40;
    transition: scale 320ms var(--pn-ease-spring);
  }

  .type:hover .thumb {
    scale: 1.06;
  }

  .t-frame {
    fill: var(--pn-bg);
    stroke: var(--pn-border);
    stroke-width: 1;
  }

  .t-frame.tinted {
    fill: var(--pn-app-selected);
  }

  .t-card {
    fill: var(--pn-surface);
  }

  .t-strong {
    fill: var(--pn-text);
    opacity: 0.7;
  }

  .t-line,
  .t-dot {
    fill: var(--pn-text-secondary);
    opacity: 0.55;
  }

  .t-accent {
    fill: var(--pn-accent);
  }

  .t-box {
    fill: none;
    stroke: var(--pn-accent-line);
    stroke-width: 1;
  }

  .type-hint {
    display: grid;
    flex: none;
    height: 16px;
    margin: -2px 0 2px;
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 16px;
    text-align: center;
    white-space: nowrap;
  }

  .type-hint span {
    grid-area: 1 / 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 2px;
  }

  .row.between {
    justify-content: space-between;
    min-height: 28px;
  }

  .row-label {
    flex: none;
    width: 44px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .row-title {
    font-size: 13px;
  }

  .range {
    flex: 1;
    min-width: 0;
    height: 20px;
    margin: 0;
    accent-color: var(--pn-accent);
    cursor: pointer;
  }

  .range-value {
    flex: none;
    width: 34px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .colors {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 32px;
    padding: 0 8px 0 4px;
    border: 1px solid var(--pn-border);
    border-radius: 9px;
    background: var(--pn-surface);
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .field:focus-within {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .field.invalid {
    border-color: var(--pn-danger);
  }

  /* 지금 색을 담은 견본이다. 누르면 아래에 색 선택기가 펼쳐진다. */
  .chip {
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 7px;
    background: var(--chip);
    cursor: pointer;
    transition: box-shadow 200ms var(--pn-ease-soft);
  }

  .chip[aria-expanded="true"] {
    box-shadow:
      0 0 0 2px var(--pn-surface),
      0 0 0 3.5px var(--pn-accent);
  }

  .hex {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    text-transform: lowercase;
  }

  .hex::placeholder {
    color: var(--pn-text-secondary);
  }

  .auto-toggle {
    flex: none;
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--pn-border);
    border-radius: 8px;
    background: var(--pn-surface);
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft);
  }

  .auto-toggle:hover {
    border-color: var(--pn-accent-line);
    color: var(--pn-text);
  }

  .auto-toggle[aria-pressed="true"] {
    border-color: var(--pn-accent-line);
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .picker {
    padding: 2px 0;
  }

  .separator {
    flex: none;
    height: 1px;
    margin: 2px 2px 0;
    background: var(--pn-border);
  }

  .item {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    text-align: left;
    cursor: pointer;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .item:hover {
    background: var(--pn-hover);
  }
</style>
