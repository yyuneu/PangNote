<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Palette from "@lucide/svelte/icons/palette";
  import Plus from "@lucide/svelte/icons/plus";
  import { onDestroy } from "svelte";

  import { t } from "../i18n";
  import {
    CUSTOM_COLORS,
    NOTE_COLOR_NAMES,
    NOTE_PRESET_COLORS,
    PRESET_COLORS,
    type CustomColor,
    type NoteColor,
  } from "../ipc/notes";
  import { expand, popIn } from "../motion/transitions";
  import { currentTheme, onThemeChange, saveTheme } from "../theme/store";
  import { defaultColors, noteColors, type ThemeColors } from "../theme/theme";
  import ThemeColorEditor from "./ThemeColorEditor.svelte";

  let {
    value,
    onselect,
    disabled = false,
    customizable = true,
  }: {
    /**
     * 하나를 고르는 곳에서는 지금 색을, 여러 색을 함께 고르는 곳에서는 고른 색들을 준다.
     * 여러 색을 고르는 곳에는 빈 내 색 칸과 색 편집이 없다.
     */
    value: NoteColor | readonly NoteColor[];
    onselect: (color: NoteColor) => void;
    disabled?: boolean;
    /** 내 색 칸을 보이고, 고른 색의 바탕색·강조색을 직접 바꿀 수 있게 한다. 폴더처럼 처음부터 있던 기본 색만 받는 곳에서는 끈다. */
    customizable?: boolean;
  } = $props();

  let customOpen = $state(false);
  let adding = $state(false);
  let error = $state<string | null>(null);
  /** 저장된 테마가 바뀔 때마다 늘어난다. 내 색 칸의 채워진 상태를 다시 읽게 한다. */
  let themeVersion = $state(0);
  const stop = onThemeChange(() => (themeVersion += 1));
  onDestroy(stop);

  /** 색이 들어 있는 내 색 칸이다. */
  const filled = $derived(themeVersion >= 0 ? CUSTOM_COLORS.filter((slot) => currentTheme().notes[slot]) : []);
  /** 윗줄에 보일 기본 색이다. 메모는 일곱 가지, 폴더는 여섯 가지다. */
  const presets = $derived<readonly NoteColor[]>(customizable ? NOTE_PRESET_COLORS : PRESET_COLORS);
  /** 하나를 고르는 곳의 지금 색이다. 여러 색을 고르는 곳에서는 null이다. */
  const single = $derived(typeof value === "string" ? value : null);
  /** 둘째 줄에 보일 칸이다. 하나를 고르는 곳은 빈칸까지 여섯 칸을, 여러 색을 고르는 곳은 색이 든 칸만 보인다. */
  const customSlots = $derived<readonly CustomColor[]>(!customizable ? [] : single === null ? filled : CUSTOM_COLORS);

  function picked(color: NoteColor): boolean {
    return typeof value === "string" ? value === color : value.includes(color);
  }

  /**
   * 빈칸에 지금 색을 그대로 담아 내 색을 만들고 이 메모에 정한다. 보이는 색은 그대로이고, 이어서 아래에서 바꾼다.
   * 메모가 그 칸을 쓰게 한 뒤에 고치므로 바꾸는 대로 메모에 바로 보인다.
   */
  async function addCustom(slot: CustomColor): Promise<void> {
    const source = single;
    if (adding || source === null) return;
    adding = true;
    error = null;
    try {
      const base = currentTheme();
      const { background } = noteColors(base, source);
      // 정해 둔 강조색과 글자색만 옮긴다. 자동인 값은 새 칸에서도 자동이다.
      const { accent, text } = base.notes[source] ?? defaultColors(source);
      const colors: ThemeColors = { background, ...(accent ? { accent } : {}), ...(text ? { text } : {}) };
      await saveTheme({ ...base, notes: { ...base.notes, [slot]: colors } });
      onselect(slot);
      customOpen = true;
    } catch (cause) {
      error = (cause as { message?: string })?.message ?? String(cause);
    } finally {
      adding = false;
    }
  }
</script>

{#snippet swatch(color: NoteColor)}
  <button
    type="button"
    class="swatch"
    data-note-color={color}
    data-keep-open
    aria-label={NOTE_COLOR_NAMES[color]}
    aria-pressed={picked(color)}
    title={NOTE_COLOR_NAMES[color]}
    {disabled}
    onclick={() => onselect(color)}
    in:popIn={{ y: 0, scale: 0.5, duration: 320 }}
  >
    {#if picked(color)}
      <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={14} strokeWidth={3} /></span>
    {/if}
  </button>
{/snippet}

<!-- 메모 색상 선택이다. 윗줄은 기본 색, 아랫줄은 내가 만든 색이다. 선택된 색상에 체크 표시가 붙는다. -->
<div class="swatches" role="group" aria-label={t("기본 색")} style:--columns={presets.length}>
  {#each presets as color (color)}
    {@render swatch(color)}
  {/each}
</div>
{#if customSlots.length > 0}
  <div class="swatches" role="group" aria-label={t("내 색")} style:--columns={presets.length}>
    {#each customSlots as slot (slot)}
      {#if filled.includes(slot)}
        {@render swatch(slot)}
      {:else}
        <button
          type="button"
          class="swatch empty"
          data-keep-open
          aria-label={t("지금 색으로 내 색 만들기")}
          title={t("내 색 만들기")}
          disabled={disabled || adding}
          onclick={() => void addCustom(slot)}
          in:popIn={{ y: 0, scale: 0.5, duration: 320 }}
        >
          <Plus size={13} />
        </button>
      {/if}
    {/each}
  </div>
{/if}
{#if error}
  <p class="error" role="alert" in:popIn={{ y: -3, duration: 220 }}>{error}</p>
{/if}

{#if customizable && single !== null}
  <!-- 고른 색을 직접 바꾼다. 그 색을 쓰는 모든 메모에 적용된다. -->
  <button
    type="button"
    class="custom-toggle"
    data-keep-open
    data-menu-hover
    aria-expanded={customOpen}
    {disabled}
    onclick={() => (customOpen = !customOpen)}
  >
    <Palette size={14} />
    <span class="custom-label">{t("색 직접 바꾸기")}</span>
    <span class="chevron"><ChevronDown size={14} /></span>
  </button>
  {#if customOpen}
    <div class="custom" transition:expand>
      <div class="custom-inner">
        {#key single}
          <ThemeColorEditor
            kind="note"
            color={single}
            compact
            onremoved={() => {
              // 지운 칸을 쓰던 이 메모는 기본 색으로 돌린다
              customOpen = false;
              onselect("lavender");
            }}
          />
        {/key}
      </div>
    </div>
  {/if}
{/if}

<style>
  /* 기본 색의 수만큼 칸을 나눠 줄을 가득 채운다. 내 색의 줄도 같은 수로 나눠 칸의 크기와 자리를 맞춘다.
     색 편집 영역을 펼쳐도 메뉴의 폭이 바뀌지 않게 같은 폭으로 둔다. */
  .swatches {
    display: grid;
    grid-template-columns: repeat(var(--columns, 6), 1fr);
    gap: 6px;
    box-sizing: border-box;
    width: 250px;
    padding: 2px 8px 6px;
  }

  /* 칸은 정사각형이다. 가로만 길면 눌린 것처럼 보인다. */
  .swatch {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    padding: 0;
    border: 1px solid var(--note-line);
    border-radius: 9px;
    background: var(--note-dot);
    color: var(--pn-text);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      border-color 200ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .swatch:hover:not(:disabled) {
    scale: 1.1;
  }

  .swatch:active:not(:disabled) {
    scale: 0.92;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .swatch:active:not(:disabled)::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .tick {
    display: grid;
    place-items: center;
  }

  .swatch[aria-pressed="true"] {
    border-color: var(--pn-accent);
  }

  .swatch:disabled {
    cursor: default;
  }

  /* 빈칸: 점선 테두리에 더하기 표시다. 올리면 강조색으로 바뀐다. */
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

  .error {
    width: 234px;
    margin: 0 8px 6px;
    color: var(--pn-danger);
    font-size: 12px;
  }

  .custom-toggle {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
    transition: color 200ms var(--pn-ease-soft);
  }

  /* 배경은 메뉴의 강조 배경이 맡는다. */
  .custom-toggle:hover:not(:disabled) {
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

  .custom {
    width: 250px;
  }

  .custom-inner {
    padding: 4px 8px 8px;
  }
</style>
