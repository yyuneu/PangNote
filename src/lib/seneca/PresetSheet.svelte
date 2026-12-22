<script lang="ts">
  import Pencil from "@lucide/svelte/icons/pencil";
  import Plus from "@lucide/svelte/icons/plus";
  import Trash2 from "@lucide/svelte/icons/trash-2";

  import { t } from "../i18n";
  import { MAX_NAME_CHARS, type PrinterPreset, type PrinterPresetInput } from "../ipc/seneca";
  import { expand } from "../motion/transitions";
  import { formatInput, MAX_ALLOWANCE_MM, parseNumber } from "./engine";
  import NumberField from "./NumberField.svelte";
  import Sheet from "./Sheet.svelte";

  let {
    presets,
    allowance,
    bleed,
    onapply,
    onsave,
    ondelete,
    onclose,
    drafting = $bindable(false),
  }: {
    presets: readonly PrinterPreset[];
    /** 계산기에 지금 들어 있는 제본 보정값과 도련이다. 새 프리셋의 시작 값이다. */
    allowance: string;
    bleed: string;
    onapply: (preset: PrinterPreset) => void;
    /** 프리셋을 만들거나 고친다. 저장했으면 `true`다. */
    onsave: (id: string | null, input: PrinterPresetInput) => Promise<boolean>;
    ondelete: (preset: PrinterPreset) => void;
    onclose: () => void;
    /** 프리셋을 적는 칸이 열려 있는지다. 창을 다시 불러오거나 닫기 전에 본다. */
    drafting?: boolean;
  } = $props();

  /** 고치는 중인 프리셋이다. `new`는 새로 만드는 중이다. */
  let editing = $state<string | null>(null);
  let name = $state("");
  let allowanceText = $state("");
  let bleedText = $state("");
  let tried = $state(false);
  let saving = $state(false);

  function inRange(text: string): boolean {
    const parsed = parseNumber(text);
    return typeof parsed === "number" && parsed <= MAX_ALLOWANCE_MM;
  }

  const nameOk = $derived(name.trim() !== "");
  const allowanceOk = $derived(inRange(allowanceText));
  const bleedOk = $derived(inRange(bleedText));

  $effect(() => {
    drafting = editing !== null;
    return () => (drafting = false);
  });

  // 고치던 프리셋을 지우면 입력 칸을 닫는다.
  $effect(() => {
    if (editing !== null && editing !== "new" && !presets.some((preset) => preset.id === editing)) editing = null;
  });

  function startNew(): void {
    editing = "new";
    name = "";
    allowanceText = inRange(allowance) ? allowance.trim() : "0";
    bleedText = inRange(bleed) ? bleed.trim() : "3";
    tried = false;
  }

  function startEdit(preset: PrinterPreset): void {
    editing = preset.id;
    name = preset.name;
    allowanceText = formatInput(preset.allowanceMm);
    bleedText = formatInput(preset.bleedMm);
    tried = false;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    tried = true;
    if (!nameOk || !allowanceOk || !bleedOk || saving || editing === null) return;
    saving = true;
    const saved = await onsave(editing === "new" ? null : editing, {
      name: name.trim(),
      allowanceMm: parseNumber(allowanceText) as number,
      bleedMm: parseNumber(bleedText) as number,
    });
    saving = false;
    if (saved) editing = null;
  }
</script>

<Sheet title={t("인쇄소별 프리셋")} {onclose}>
  <p class="sn-hint">
    {t("인쇄소마다 책등에 더하는 여유(제본 보정)와 요구하는 도련이 달라요. 자주 맡기는 인쇄소의 값을 저장해 두고 한 번에 넣어요. 프리셋은 용지의 두께를 바꾸지 않아요.")}
  </p>

  {#if presets.length === 0 && editing === null}
    <p class="sn-empty">{t("저장한 프리셋이 없어요.")}</p>
  {:else}
    <ul class="sn-list">
      {#each presets as preset (preset.id)}
        <li class="sn-row">
          <button type="button" class="sn-row-main" title={t("이 값을 계산기에 넣어요")} onclick={() => onapply(preset)}>
            <span class="sn-row-title">{preset.name}</span>
            <span class="sn-row-sub">{t("제본 보정 {0} mm · 도련 {1} mm", formatInput(preset.allowanceMm), formatInput(preset.bleedMm))}</span>
          </button>
          <button type="button" class="sn-link" onclick={() => onapply(preset)}>{t("적용")}</button>
          <button type="button" class="pn-icon-button" aria-label={t("{0} 고치기", preset.name)} onclick={() => startEdit(preset)}>
            <Pencil size={15} />
          </button>
          <button type="button" class="pn-icon-button" aria-label={t("{0} 지우기", preset.name)} onclick={() => ondelete(preset)}>
            <Trash2 size={15} />
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if editing === null}
    <button type="button" class="pn-button add" onclick={startNew}>
      <Plus size={15} />
      {t("프리셋 추가")}
    </button>
  {:else}
    <form class="sn-form" novalidate onsubmit={submit} transition:expand={{ duration: 240 }}>
      <p class="sn-section-title">{editing === "new" ? t("새 프리셋") : t("프리셋 고치기")}</p>
      <label class="sn-form-row">
        <span class="sn-label">{t("인쇄소 이름")}</span>
        <span class="sn-field" class:invalid={tried && !nameOk}>
          <input type="text" maxlength={MAX_NAME_CHARS} placeholder={t("예: ○○인쇄")} autocomplete="off" bind:value={name} />
        </span>
      </label>
      <div class="sn-form-row">
        <span class="sn-label">{t("제본 보정")}</span>
        <NumberField
          value={allowanceText}
          label={t("제본 보정")}
          unit="mm"
          step={0.1}
          invalid={tried && !allowanceOk}
          oninput={(text) => (allowanceText = text)}
        />
      </div>
      <div class="sn-form-row">
        <span class="sn-label">{t("도련")}</span>
        <NumberField
          value={bleedText}
          label={t("도련")}
          unit="mm"
          step={1}
          invalid={tried && !bleedOk}
          oninput={(text) => (bleedText = text)}
        />
      </div>
      {#if tried && (!nameOk || !allowanceOk || !bleedOk)}
        <p class="sn-error" role="alert">{t("이름을 넣고, 값은 0부터 {0}까지의 숫자로 입력해 주세요.", MAX_ALLOWANCE_MM)}</p>
      {/if}
      <div class="sn-form-actions">
        <button type="button" class="pn-button" onclick={() => (editing = null)}>{t("취소")}</button>
        <button type="submit" class="pn-button-primary" disabled={saving}>{t("저장")}</button>
      </div>
    </form>
  {/if}
</Sheet>

<style>
  .add {
    align-self: flex-start;
    flex: none;
  }

  .pn-button-primary {
    height: 32px;
  }
</style>
