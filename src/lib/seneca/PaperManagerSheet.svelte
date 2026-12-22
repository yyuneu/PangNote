<script lang="ts">
  import Pencil from "@lucide/svelte/icons/pencil";
  import Plus from "@lucide/svelte/icons/plus";
  import Trash2 from "@lucide/svelte/icons/trash-2";

  import { t } from "../i18n";
  import { MAX_GSM, MAX_NAME_CHARS, type CustomPaper, type CustomPaperInput } from "../ipc/seneca";
  import { expand } from "../motion/transitions";
  import { formatInput, MAX_THICKNESS_UM, parseNumber } from "./engine";
  import NumberField from "./NumberField.svelte";
  import Sheet from "./Sheet.svelte";
  import { gsmLabel } from "./state";

  let {
    papers,
    onsave,
    ondelete,
    onclose,
    drafting = $bindable(false),
  }: {
    papers: readonly CustomPaper[];
    /** 용지를 만들거나 고친다. 저장했으면 `true`다. */
    onsave: (id: string | null, input: CustomPaperInput) => Promise<boolean>;
    ondelete: (paper: CustomPaper) => void;
    onclose: () => void;
    /** 용지를 적는 칸이 열려 있는지다. 창을 다시 불러오거나 닫기 전에 본다. */
    drafting?: boolean;
  } = $props();

  /** 고치는 중인 용지다. `new`는 새로 만드는 중이다. */
  let editing = $state<string | null>(null);
  let name = $state("");
  let maker = $state("");
  let gsmText = $state("");
  let thicknessText = $state("");
  let tried = $state(false);
  let saving = $state(false);

  function positive(text: string, max: number): boolean {
    const parsed = parseNumber(text);
    return typeof parsed === "number" && parsed > 0 && parsed <= max;
  }

  const nameOk = $derived(name.trim() !== "");
  const gsmOk = $derived(positive(gsmText, MAX_GSM));
  const thicknessOk = $derived(positive(thicknessText, MAX_THICKNESS_UM));

  $effect(() => {
    drafting = editing !== null;
    return () => (drafting = false);
  });

  // 고치던 용지가 목록에서 지워지면(지우기 단추) 편집 폼도 닫는다. 지워진 id로 저장하지 않게 한다.
  $effect(() => {
    if (editing !== null && editing !== "new" && !papers.some((paper) => paper.id === editing)) editing = null;
  });

  function startNew(): void {
    editing = "new";
    name = "";
    maker = "";
    gsmText = "";
    thicknessText = "";
    tried = false;
  }

  function startEdit(paper: CustomPaper): void {
    editing = paper.id;
    name = paper.name;
    maker = paper.maker;
    gsmText = formatInput(paper.gsm);
    thicknessText = formatInput(paper.thicknessUm);
    tried = false;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    tried = true;
    if (!nameOk || !gsmOk || !thicknessOk || saving || editing === null) return;
    saving = true;
    const saved = await onsave(editing === "new" ? null : editing, {
      name: name.trim(),
      maker: maker.trim(),
      gsm: parseNumber(gsmText) as number,
      thicknessUm: parseNumber(thicknessText) as number,
    });
    saving = false;
    if (saved) editing = null;
  }
</script>

<Sheet title={t("용지 관리")} {onclose}>
  <p class="sn-hint">
    {t("카탈로그에 없는 용지나, 인쇄소·제지사에서 직접 받은 두께를 내 용지로 저장해요. 내 용지는 카탈로그와 따로 보관하고 카탈로그의 값을 바꾸지 않아요.")}
  </p>

  {#if papers.length === 0 && editing === null}
    <p class="sn-empty">{t("직접 추가한 용지가 없어요.")}</p>
  {:else}
    <ul class="sn-list">
      {#each papers as paper (paper.id)}
        <li class="sn-row">
          <span class="sn-row-main static">
            <span class="sn-row-title">{paper.name} {gsmLabel(paper.gsm)}</span>
            <span class="sn-row-sub">
              {formatInput(paper.thicknessUm)} μm{paper.maker === "" ? "" : ` · ${paper.maker}`}
            </span>
          </span>
          <button type="button" class="pn-icon-button" aria-label={t("{0} 고치기", paper.name)} onclick={() => startEdit(paper)}>
            <Pencil size={15} />
          </button>
          <button type="button" class="pn-icon-button" aria-label={t("{0} 지우기", paper.name)} onclick={() => ondelete(paper)}>
            <Trash2 size={15} />
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if editing === null}
    <button type="button" class="pn-button add" onclick={startNew}>
      <Plus size={15} />
      {t("용지 추가")}
    </button>
  {:else}
    <form class="sn-form" novalidate onsubmit={submit} transition:expand={{ duration: 240 }}>
      <p class="sn-section-title">{editing === "new" ? t("새 용지") : t("용지 고치기")}</p>
      <label class="sn-form-row">
        <span class="sn-label">{t("용지 이름")}</span>
        <span class="sn-field" class:invalid={tried && !nameOk}>
          <input type="text" maxlength={MAX_NAME_CHARS} placeholder={t("예: 그린라이트")} autocomplete="off" bind:value={name} />
        </span>
      </label>
      <label class="sn-form-row">
        <span class="sn-label">{t("제지사")}</span>
        <span class="sn-field">
          <input type="text" maxlength={MAX_NAME_CHARS} placeholder={t("비워 둬도 돼요")} autocomplete="off" bind:value={maker} />
        </span>
      </label>
      <div class="sn-form-row">
        <span class="sn-label">{t("평량")}</span>
        <NumberField
          value={gsmText}
          label={t("평량")}
          unit={t("g/m²")}
          invalid={tried && !gsmOk}
          oninput={(text) => (gsmText = text)}
        />
      </div>
      <div class="sn-form-row">
        <span class="sn-label">{t("1장 두께")}</span>
        <NumberField
          value={thicknessText}
          label={t("용지 1장 두께")}
          unit="μm"
          invalid={tried && !thicknessOk}
          oninput={(text) => (thicknessText = text)}
        />
      </div>
      {#if tried && (!nameOk || !gsmOk || !thicknessOk)}
        <p class="sn-error" role="alert">{t("이름을 넣고, 평량과 두께는 0보다 큰 숫자로 입력해 주세요. 두께는 μm 단위예요(0.1 mm = 100 μm).")}</p>
      {:else}
        <p class="sn-hint">{t("두께는 μm 단위예요. 0.1 mm는 100 μm예요.")}</p>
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

  .static {
    cursor: default;
  }

  .pn-button-primary {
    height: 32px;
  }
</style>
