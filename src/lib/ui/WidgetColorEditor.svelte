<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Palette from "@lucide/svelte/icons/palette";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import { onDestroy, untrack } from "svelte";

  import { t } from "../i18n";
  import { expand, popIn } from "../motion/transitions";
  import { contrast, hexKeys, typedHex } from "../theme/color";
  import { currentTheme, onThemeChange, saveSavedSlot } from "../theme/store";
  import {
    APP_SAVED_LIMIT,
    appTokens,
    autoText,
    READABLE_CONTRAST,
    sameColors,
    startColors,
    type ThemeColors,
    widgetPresets,
  } from "../theme/theme";
  import ColorPicker from "./ColorPicker.svelte";

  let {
    colors,
    onchange,
    compact = false,
    expanded = false,
    notice = null,
  }: {
    /** 위젯에 정한 색이다. `null`이면 앱의 테마를 따르는 중이다. */
    colors: ThemeColors | null;
    /** 색을 고르거나 고칠 때마다 부른다. 바로 화면에 입히고 저장은 위젯 창이 맡는다. */
    onchange: (next: ThemeColors) => void;
    /** 좁은 판 안에 놓는다. 칸과 간격을 줄인다. */
    compact?: boolean;
    /** 색을 직접 고치는 칸을 처음부터 펼쳐 둔다. */
    expanded?: boolean;
    /** 위젯이 고른 색을 그대로 쓰지 못할 때의 안내다. */
    notice?: string | null;
  } = $props();

  type Field = "background" | "accent" | "text";
  const FIELDS: { field: Field; label: string; autoHint: string }[] = [
    { field: "background", label: t("바탕색"), autoHint: "" },
    { field: "accent", label: t("강조색"), autoHint: t("바탕색에서 자동으로 만들어요") },
    { field: "text", label: t("글자색"), autoHint: t("바탕색에 맞춰 잘 보이는 색으로 정해요") },
  ];
  /** 여섯 자리 HEX다. 세 자리 표기는 입력을 마쳤을 때만 받는다. 여섯 자리를 치는 도중에 색이 바뀌지 않게 한다. */
  const FULL_HEX = /^#?[0-9a-f]{6}$/i;

  /** 색을 직접 고치는 칸을 펼쳤는지 여부다. */
  let open = $state(untrack(() => expanded));
  /** 펼쳐 둔 색 선택기다. 한 번에 하나만 펼친다. */
  let picking = $state<Field | null>(null);
  /** 입력 칸에 보이는 글자다. 입력 중인 글자를 그대로 둔다. */
  let texts = $state<Record<Field, string>>({ background: "", accent: "", text: "" });
  /** 입력 칸에 마지막으로 반영한 값이다. 밖에서 값이 바뀐 때에만 입력 칸을 다시 채운다. */
  const seen: Record<Field, string | undefined> = { background: undefined, accent: undefined, text: undefined };
  /** 내 색을 담거나 지우는 중인지 여부다. */
  let keeping = $state(false);
  let error = $state<string | null>(null);
  /** 저장된 테마가 바뀔 때마다 늘어난다. 기본 색과 내 색을 다시 읽게 한다. */
  let themeVersion = $state(0);
  const stop = onThemeChange(() => (themeVersion += 1));
  onDestroy(stop);

  /** 견본 하나다. 강조색은 귀퉁이의 점으로, 글자색은 체크 표시의 색으로 보인다. */
  interface Swatch {
    colors: ThemeColors;
    accent: string;
    tick: string;
  }

  function swatch(item: ThemeColors): Swatch {
    const tokens = appTokens(item);
    return { colors: item, accent: tokens["--pn-accent"], tick: tokens["--pn-text"] };
  }

  /** 기본 색 일곱 가지다. 메모의 기본 색과 같다. */
  const presets = $derived(
    themeVersion >= 0 ? widgetPresets(currentTheme()).map((item) => ({ ...item, ...swatch(item.colors) })) : [],
  );
  /** 담아 둔 내 색이다. 앱 색의 내 색과 같은 여섯 칸이고, 지워도 다른 칸의 자리는 그대로다. */
  const slots = $derived.by(() => {
    const saved = themeVersion >= 0 ? currentTheme().saved : [];
    return Array.from({ length: APP_SAVED_LIMIT }, (_, index) => (saved[index] ? swatch(saved[index]) : null));
  });
  /** 지금 색을 담을 수 있는지 여부다. 앱의 테마를 따르는 중이거나 이미 담은 색은 담지 않는다. */
  const canKeep = $derived(
    colors !== null && !slots.some((item) => item !== null && sameColors(item.colors, colors)),
  );
  /** 고칠 때 출발하는 색이다. 앱의 테마를 따르는 중이면 지금 보이는 앱의 색이다. */
  const shown = $derived.by(() => {
    void themeVersion;
    return colors ?? startColors(currentTheme());
  });
  /** 자동일 때 쓰이는 색이다. 입력 칸의 견본과 흐린 글자로 보여 준다. */
  const effective = $derived.by<Record<Field, string>>(() => ({
    background: shown.background,
    accent: appTokens({ background: shown.background })["--pn-accent"],
    text: autoText(shown.background),
  }));
  /** 직접 고른 글자색이 바탕색 위에서 읽기 어려운지 여부다. 알리기만 하고 색을 고치지 않는다. */
  const hardToRead = $derived(
    colors?.text !== undefined && contrast(colors.text, colors.background) < READABLE_CONTRAST,
  );

  $effect(() => {
    for (const { field } of FIELDS) {
      const value = colors?.[field];
      if (seen[field] === value) continue;
      seen[field] = value;
      texts[field] = value ?? "";
    }
  });

  function current(item: ThemeColors): boolean {
    return colors !== null && sameColors(item, colors);
  }

  /** 견본의 색을 통째로 위젯에 정한다. */
  function pick(item: ThemeColors): void {
    picking = null;
    if (!current(item)) onchange({ ...item });
  }

  function setColor(field: Field, hex: string | undefined): void {
    const next: ThemeColors = { ...shown };
    if (hex !== undefined) next[field] = hex;
    else if (field !== "background") delete next[field];
    else return;
    onchange(next);
  }

  /** 한글처럼 글자를 조합하는 중에 난 입력인지 여부다. */
  function composing(event: Event): boolean {
    return event instanceof InputEvent && event.isComposing;
  }

  /** 글자를 조합하는 중에는 입력 칸의 글자를 바꾸지 않는다. 조합이 끝나면 다시 부른다. */
  function onHexInput(field: Field, raw: string, composing: boolean): void {
    texts[field] = raw;
    if (composing) return;
    const value = hexKeys(raw).trim();
    // 강조색과 글자색은 비우면 자동이다.
    if (value === "" && field !== "background") setColor(field, undefined);
    else if (FULL_HEX.test(value)) setColor(field, typedHex(value) ?? undefined);
  }

  /** 입력을 마치면 세 자리 표기도 받는다. 올바르지 않은 값은 쓰던 색으로 되돌린다. */
  function onHexCommit(field: Field): void {
    const raw = texts[field].trim();
    const hex = typedHex(raw);
    if (hex) setColor(field, hex);
    texts[field] = hex ?? colors?.[field] ?? "";
    // 말없이 되돌리기만 하면 화면 읽기 프로그램이 실패를 모른다. 테마 편집기와 같은 문구로 알린다.
    error = raw !== "" && hex === null ? t("#RRGGBB 형식으로 적어 주세요. 예: #f5d5ce") : null;
  }

  function invalid(field: Field): boolean {
    const value = texts[field].trim();
    if (value === "") return field === "background" && colors !== null;
    return typedHex(value) === null;
  }

  /** 내 색의 한 칸을 바꿔 저장한다. 앱 색과 위젯에 정한 색은 건드리지 않는다. */
  async function storeSaved(index: number, value: ThemeColors | null): Promise<void> {
    if (keeping) return;
    keeping = true;
    error = null;
    try {
      await saveSavedSlot(index, value);
    } catch (cause) {
      error = (cause as { message?: string })?.message ?? String(cause);
    } finally {
      keeping = false;
    }
  }
</script>

<!--
  위젯의 색을 고른다. 메모의 색 메뉴와 같은 차례다. 윗줄은 기본 색, 아랫줄은 내가 담아 둔 색이고 그 아래에서 색을 직접 고친다.
  세네카 계산기와 캘린더 위젯이 함께 쓴다.
-->
<div class="editor" class:compact>
  <div class="swatches" role="group" aria-label={t("기본 색")}>
    {#each presets as item (item.id)}
      <button
        type="button"
        class="swatch"
        title={item.label}
        aria-label={item.label}
        aria-pressed={current(item.colors)}
        style:--swatch={item.colors.background}
        style:--dot={item.accent}
        style:--tick={item.tick}
        onclick={() => pick(item.colors)}
      >
        {#if current(item.colors)}
          <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={14} strokeWidth={3} /></span>
        {/if}
        <span class="dot" aria-hidden="true"></span>
      </button>
    {/each}
  </div>

  <!-- 내 색이다. 빈칸을 누르면 지금 색을 담고, 담은 색을 누르면 위젯에 정한다. 앱 색의 내 색과 같은 칸을 쓴다. -->
  <div class="swatches" role="group" aria-label={t("내 색")}>
    {#each slots as item, index (index)}
      {#if item}
        <span class="saved" in:popIn={{ y: 0, scale: 0.5, duration: 320 }}>
          <button
            type="button"
            class="swatch"
            title={t("내 색 {0}", index + 1)}
            aria-label={t("내 색 {0} {1}", index + 1, item.colors.background)}
            aria-pressed={current(item.colors)}
            style:--swatch={item.colors.background}
            style:--dot={item.accent}
            style:--tick={item.tick}
            onclick={() => pick(item.colors)}
            onkeydown={(event) => {
              if (event.key === "Delete") void storeSaved(index, null);
            }}
          >
            {#if current(item.colors)}
              <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={14} strokeWidth={3} /></span>
            {/if}
            <span class="dot" aria-hidden="true"></span>
          </button>
          <button
            type="button"
            class="remove"
            aria-label={t("내 색 {0} 지우기", index + 1)}
            title={t("내 색 지우기 (Delete)")}
            disabled={keeping}
            onclick={() => void storeSaved(index, null)}
          >
            <X size={10} strokeWidth={3.5} />
          </button>
        </span>
      {:else}
        <button
          type="button"
          class="swatch empty"
          aria-label={t("지금 색을 내 색에 담기")}
          title={canKeep
            ? t("지금 색을 내 색에 담아요")
            : colors === null
              ? t("색을 따로 정하면 내 색에 담을 수 있어요")
              : t("이미 담은 색이에요")}
          disabled={!canKeep || keeping}
          onclick={() => {
            if (colors !== null) void storeSaved(index, colors);
          }}
        >
          <Plus size={13} />
        </button>
      {/if}
    {/each}
  </div>
  {#if error}
    <p class="message danger" role="alert" transition:expand={{ duration: 200 }}>{error}</p>
  {/if}

  <button type="button" class="custom-toggle" aria-expanded={open} onclick={() => (open = !open)}>
    <Palette size={14} />
    <span class="custom-label">{t("색 직접 바꾸기")}</span>
    <span class="chevron"><ChevronDown size={14} /></span>
  </button>
  {#if open}
    <div class="fields" transition:expand={{ duration: 260 }}>
      {#each FIELDS as { field, label, autoHint } (field)}
        {@const auto = field !== "background" && shown[field] === undefined}
        <div class="row">
          <span class="row-label">{label}</span>
          <span class="field" class:invalid={invalid(field)}>
            <button
              type="button"
              class="chip"
              aria-label={t("{0} 고르기", label)}
              aria-expanded={picking === field}
              style:--chip={shown[field] ?? effective[field]}
              onclick={() => (picking = picking === field ? null : field)}
            ></button>
            <input
              class="hex"
              type="text"
              maxlength="7"
              spellcheck="false"
              autocomplete="off"
              aria-label={`${label} HEX`}
              placeholder={shown[field] ?? effective[field]}
              value={texts[field]}
              oninput={(event) => onHexInput(field, event.currentTarget.value, composing(event))}
              oncompositionend={(event) => onHexInput(field, event.currentTarget.value, false)}
              onchange={() => onHexCommit(field)}
            />
          </span>
          {#if field !== "background"}
            <button
              type="button"
              class="auto-toggle"
              aria-pressed={auto}
              title={autoHint}
              onclick={() => setColor(field, auto ? effective[field] : undefined)}
            >
              {t("자동")}
            </button>
          {/if}
        </div>
        {#if picking === field}
          <div class="picker" transition:expand={{ duration: 260 }}>
            <ColorPicker {label} value={shown[field] ?? effective[field]} onchange={(hex) => setColor(field, hex)} />
          </div>
        {/if}
      {/each}
      {#if hardToRead}
        <p class="message warn" role="status" transition:expand={{ duration: 200 }}>
          {t("글자색이 바탕색과 비슷해서 읽기 어려울 수 있어요. \"자동\"을 누르면 잘 보이는 색으로 돌아가요.")}
        </p>
      {/if}
      {#if notice}
        <p class="message warn" role="status" transition:expand={{ duration: 200 }}>{notice}</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .editor {
    --swatch-size: 34px;
    --swatch-gap: 8px;
    --field-height: 36px;
    --label-width: 52px;

    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .editor.compact {
    /* 기본 색 일곱 개가 한 줄에 들어가는 크기다. */
    --swatch-size: 26px;
    --swatch-gap: 4px;
    --field-height: 32px;
    --label-width: 44px;
  }

  :global(html:lang(en)) .editor {
    --label-width: 72px;
  }

  /* 칸의 크기는 늘 같다. 창이 넓어져도 늘어나지 않고 좁으면 다음 줄로 넘어간다. */
  .swatches {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: var(--swatch-gap);
  }

  /* 견본 하나다. 바탕색으로 채우고 귀퉁이에 강조색의 점을 둔다. 고른 색에는 체크 표시와 강조색의 고리가 생긴다. */
  .swatch {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: var(--swatch-size);
    height: var(--swatch-size);
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 9px;
    background: var(--swatch);
    color: var(--tick);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      box-shadow 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft);
  }

  .swatch:hover:not(:disabled) {
    scale: 1.1;
  }

  .swatch:active:not(:disabled) {
    scale: 0.92;
  }

  .swatch[aria-pressed="true"] {
    box-shadow:
      0 0 0 2px var(--pn-surface),
      0 0 0 4px var(--pn-accent);
  }

  .tick {
    display: grid;
  }

  .dot {
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--dot);
    box-shadow: 0 0 0 1.5px var(--swatch);
  }

  /* 내 색의 빈칸이다. 메모의 내 색 칸과 같은 모양이다. 점선 테두리에 더하기 표시가 있고 올리면 강조색으로 바뀐다. */
  .swatch.empty {
    border: 1px dashed var(--pn-accent-line);
    background: transparent;
    color: var(--pn-text-secondary);
  }

  .swatch.empty:hover:not(:disabled) {
    border-color: var(--pn-accent);
    background: var(--pn-hover);
    color: var(--pn-accent-text);
  }

  .swatch.empty:disabled {
    opacity: 0.5;
    cursor: default;
  }

  /* 담아 둔 색 하나다. 지우는 버튼을 견본의 귀퉁이에 얹는다. 견본의 자리는 그대로다. */
  .saved {
    position: relative;
    display: grid;
    flex: none;
  }

  .remove {
    position: absolute;
    top: -6px;
    right: -6px;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 999px;
    background: var(--pn-surface);
    color: var(--pn-text-subtle);
    opacity: 0;
    scale: 0.6;
    cursor: pointer;
    transition:
      opacity 160ms var(--pn-ease-soft),
      scale 260ms var(--pn-ease-spring),
      background-color 160ms var(--pn-ease-soft),
      border-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .saved:hover .remove,
  .saved:focus-within .remove {
    opacity: 1;
    scale: 1;
  }

  .remove:hover:not(:disabled) {
    border-color: var(--pn-danger);
    background: var(--pn-danger);
    color: var(--pn-on-danger, #ffffff);
  }

  .custom-toggle {
    display: flex;
    flex: none;
    align-items: center;
    gap: 7px;
    height: 30px;
    margin: 0 -6px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .custom-toggle:hover {
    background: var(--pn-hover);
    color: var(--pn-text);
  }

  .custom-label {
    flex: 1;
  }

  /* 펼치면 화살표가 스프링 곡선으로 돌아간다. */
  .chevron {
    display: inline-flex;
    transition: rotate 320ms var(--pn-ease-spring);
  }

  .custom-toggle[aria-expanded="true"] .chevron {
    rotate: 180deg;
  }

  .fields {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .row-label {
    flex: none;
    width: var(--label-width);
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    min-width: 0;
    height: var(--field-height);
    padding: 0 8px 0 5px;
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
    width: 100%;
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
    user-select: text;
  }

  .hex::placeholder {
    color: var(--pn-text-secondary);
  }

  /* 누르면 글자가 굵어진다. 폭을 잡아 두어 앞의 입력칸 끝이 줄마다 어긋나지 않게 한다. */
  .auto-toggle {
    flex: none;
    min-width: 42px;
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-sm);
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

  .message {
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 1.5;
    text-wrap: pretty;
  }

  .message.warn {
    color: var(--pn-warning);
  }

  .message.danger {
    color: var(--pn-danger);
  }
</style>
