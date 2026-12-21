<script lang="ts">
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";

  import { t } from "../i18n";
  import { MAX_OPACITY, MIN_OPACITY, OPACITY_STEP } from "../calendar/widgetAppearance";
  import { currentTheme } from "../theme/store";
  import { startColors } from "../theme/theme";
  import Toggle from "../ui/Toggle.svelte";
  import WidgetColorEditor from "../ui/WidgetColorEditor.svelte";
  import { colorNotice, DEFAULT_SENECA_APPEARANCE, type SenecaAppearance } from "./appearance";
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

  const colors = $derived(appearance.colors);
  /** 창이 비치는 정도다. 불투명도의 반대이며 오른쪽으로 갈수록 더 비친다. */
  const transparency = $derived(MAX_OPACITY - appearance.opacity);
  const notice = $derived(colorNotice(colors));
  const untouched = $derived(
    appearance.colors === null && appearance.opacity === DEFAULT_SENECA_APPEARANCE.opacity,
  );
</script>

<Sheet title={t("위젯 색상과 투명도")} {onclose}>
  {#snippet actions()}
    <button
      type="button"
      class="sn-link"
      disabled={untouched}
      onclick={() => onchange({ ...DEFAULT_SENECA_APPEARANCE })}
    >
      <RotateCcw size={14} />
      {t("기본값")}
    </button>
  {/snippet}

  <div class="row between">
    <div class="text">
      <span class="sn-label">{t("앱 테마와 연동")}</span>
      <span class="sn-hint">{t("켜면 pangnote의 앱 색을 그대로 따라요.")}</span>
    </div>
    <Toggle
      checked={colors === null}
      label={t("앱 테마와 연동")}
      onchange={(same) => onchange({ ...appearance, colors: same ? null : startColors(currentTheme()) })}
    />
  </div>

  <!-- 색은 메모의 색 메뉴와 같은 차례로 고른다. 기본 색, 내가 담아 둔 색, 직접 고치는 칸이다. -->
  <div class="block">
    <span class="sn-section-title">{t("위젯 색상")}</span>
    <WidgetColorEditor {colors} {notice} expanded onchange={(next) => onchange({ ...appearance, colors: next })} />
    <p class="sn-hint">
      {t("테두리와 눌렀을 때의 색은 고른 색에서 자동으로 만들어요. 더하기 칸을 누르면 지금 색을 내 색에 담아 다른 위젯에서도 써요.")}
    </p>
  </div>

  <label class="row">
    <span class="sn-label name">{t("창 투명도")}</span>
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
    gap: 10px;
    padding: 14px;
    border: 1px solid var(--pn-border);
    border-radius: 14px;
    background: var(--pn-surface);
  }

  .name {
    flex: none;
    width: 84px;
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
