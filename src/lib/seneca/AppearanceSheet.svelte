<script lang="ts">
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";

  import { MAX_OPACITY, MIN_OPACITY, OPACITY_STEP } from "../calendar/widgetAppearance";
  import { expand } from "../motion/transitions";
  import { normalizeHex } from "../theme/color";
  import { currentTheme } from "../theme/store";
  import { APP_DEFAULT, appTokens, type ThemeColors } from "../theme/theme";
  import ColorPicker from "../ui/ColorPicker.svelte";
  import Toggle from "../ui/Toggle.svelte";
  import {
    colorNotice,
    DEFAULT_SENECA_APPEARANCE,
    SENECA_COLOR_PRESETS,
    type SenecaAppearance,
  } from "./appearance";
  import Sheet from "./Sheet.svelte";

  let {
    appearance,
    onchange,
    onclose,
  }: {
    appearance: SenecaAppearance;
    /** 값을 바꿀 때마다 부른다. 바로 화면에 입히고 저장은 계산기 창이 맡는다. */
    onchange: (next: SenecaAppearance) => void;
    onclose: () => void;
  } = $props();

  type Field = "background" | "accent";
  const FIELDS: { field: Field; label: string }[] = [
    { field: "background", label: "기본 배경" },
    { field: "accent", label: "포인트 색상" },
  ];
  /** 여섯 자리 HEX다. 세 자리 표기는 입력을 마쳤을 때만 받는다. 여섯 자리를 치는 도중에 색이 바뀌지 않게 한다. */
  const FULL_HEX = /^#?[0-9a-f]{6}$/i;

  /** 펼쳐 둔 색 선택기다. 한 번에 하나만 펼친다. */
  let picking = $state<Field | null>(null);
  /** 입력 칸에 보이는 글자다. 입력 중인 글자를 그대로 둔다. */
  let texts = $state<Record<Field, string>>({ background: "", accent: "" });
  /** 입력 칸에 마지막으로 반영한 값이다. 밖에서 값이 바뀐 때에만 입력 칸을 다시 채운다. */
  const seen: Record<Field, string | undefined> = { background: undefined, accent: undefined };

  const colors = $derived(appearance.colors);
  /** 창이 비치는 정도다. 불투명도의 반대이며 오른쪽으로 갈수록 더 비친다. */
  const transparency = $derived(MAX_OPACITY - appearance.opacity);
  /** 화면에 실제로 쓰이는 색이다. 앱 테마를 따르면 앱의 색이고, 강조색을 비웠으면 바탕색에서 만든 색이다. */
  const effective = $derived.by<Record<Field, string>>(() => {
    const used = colors ?? appColors();
    return { background: used.background, accent: appTokens(used)["--pn-accent"] };
  });
  const notice = $derived(colorNotice(colors));
  const untouched = $derived(
    appearance.colors === null && appearance.opacity === DEFAULT_SENECA_APPEARANCE.opacity,
  );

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
    const app = currentTheme().app ?? APP_DEFAULT;
    return { background: app.background, accent: appTokens(app)["--pn-accent"] };
  }

  function setColor(field: Field, hex: string): void {
    onchange({ ...appearance, colors: { ...(colors ?? appColors()), [field]: hex } });
  }

  function onHexInput(field: Field, raw: string): void {
    texts[field] = raw;
    if (FULL_HEX.test(raw.trim())) setColor(field, normalizeHex(raw) ?? effective[field]);
  }

  /** 입력을 마치면 세 자리 표기도 받는다. 올바르지 않은 값은 쓰던 색으로 되돌린다. */
  function onHexCommit(field: Field): void {
    const hex = normalizeHex(texts[field]);
    if (hex) setColor(field, hex);
    texts[field] = colors?.[field] ?? "";
  }

  function invalid(field: Field): boolean {
    const value = texts[field].trim();
    return value !== "" && normalizeHex(value) === null;
  }

  function samePreset(preset: (typeof SENECA_COLOR_PRESETS)[number]): boolean {
    return colors !== null && colors.background === preset.colors.background && colors.accent === preset.colors.accent;
  }
</script>

<Sheet title="위젯 색상과 투명도" {onclose}>
  {#snippet actions()}
    <button
      type="button"
      class="sn-link"
      disabled={untouched}
      onclick={() => {
        picking = null;
        onchange({ ...DEFAULT_SENECA_APPEARANCE });
      }}
    >
      <RotateCcw size={14} />
      기본값
    </button>
  {/snippet}

  <div class="row between">
    <div class="text">
      <span class="sn-label">앱 테마와 연동</span>
      <span class="sn-hint">켜면 pangnote의 앱 색을 그대로 따라요.</span>
    </div>
    <Toggle
      checked={colors === null}
      label="앱 테마와 연동"
      onchange={(same) => {
        picking = null;
        onchange({ ...appearance, colors: same ? null : appColors() });
      }}
    />
  </div>

  <div class="block">
    <span class="sn-section-title">테마 색상</span>
    <div class="presets" role="group" aria-label="미리 정한 색">
      {#each SENECA_COLOR_PRESETS as preset (preset.id)}
        <button
          type="button"
          class="preset"
          aria-pressed={samePreset(preset)}
          aria-label={preset.label}
          title={preset.label}
          style:--preset-bg={preset.colors.background}
          style:--preset-accent={preset.colors.accent}
          onclick={() => {
            picking = null;
            onchange({ ...appearance, colors: { ...preset.colors } });
          }}
        >
          <span class="dot"></span>
        </button>
      {/each}
    </div>
  </div>

  <div class="block">
    <span class="sn-section-title">직접 지정</span>
    {#each FIELDS as { field, label } (field)}
      <div class="row">
        <span class="sn-label name">{label}</span>
        <span class="sn-field hex" class:invalid={invalid(field)}>
          <button
            type="button"
            class="chip"
            aria-label={`${label} 고르기`}
            aria-expanded={picking === field}
            style:--chip={effective[field]}
            onclick={() => (picking = picking === field ? null : field)}
          ></button>
          <input
            type="text"
            maxlength="7"
            spellcheck="false"
            autocomplete="off"
            aria-label={`${label} HEX`}
            placeholder={effective[field]}
            value={texts[field]}
            oninput={(event) => onHexInput(field, event.currentTarget.value)}
            onchange={() => onHexCommit(field)}
          />
        </span>
      </div>
      {#if picking === field}
        <div class="picker" transition:expand={{ duration: 260 }}>
          <ColorPicker {label} value={effective[field]} onchange={(hex) => setColor(field, hex)} />
        </div>
      {/if}
    {/each}
    {#if notice}
      <p class="sn-hint notice" role="status" transition:expand={{ duration: 200 }}>{notice}</p>
    {/if}
    <p class="sn-hint">글자색, 테두리, 눌렀을 때의 색은 두 색에서 자동으로 만들어요. 글자는 읽기 좋은 명암비로 맞춰요.</p>
  </div>

  <label class="row">
    <span class="sn-label name">창 투명도</span>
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
</Sheet>

<style>
  .row {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    min-height: 38px;
  }

  .row.between {
    justify-content: space-between;
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .block {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
    padding: 14px;
    border: 1px solid var(--pn-border);
    border-radius: 14px;
    background: var(--pn-surface);
  }

  .presets {
    display: flex;
    gap: 10px;
  }

  /* 미리 정한 색이다. 바탕색의 원 안에 강조색의 점을 둔다. */
  .preset {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 50%;
    background: var(--preset-bg);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      box-shadow 160ms var(--pn-ease-soft);
  }

  .preset:hover {
    scale: 1.08;
  }

  .preset:active {
    scale: 0.94;
  }

  .preset[aria-pressed="true"] {
    box-shadow:
      0 0 0 2px var(--pn-surface),
      0 0 0 4px var(--pn-accent);
  }

  .dot {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--preset-accent);
  }

  .name {
    flex: none;
    width: 84px;
  }

  .hex {
    flex: 1;
    gap: 8px;
    padding-left: 7px;
  }

  .hex > input {
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    font-size: 13px;
    font-weight: 500;
  }

  .chip {
    flex: none;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 6px;
    background: var(--chip);
    cursor: pointer;
  }

  .picker {
    padding: 2px 0 6px;
  }

  .notice {
    color: var(--pn-warning);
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
    width: 38px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
</style>
