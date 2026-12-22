<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Plus from "@lucide/svelte/icons/plus";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import { onDestroy } from "svelte";

  import { t } from "../i18n";
  import { isCustomColor, NOTE_COLOR_NAMES, NOTE_PRESET_COLORS, type NoteColor } from "../ipc/notes";
  import { contrast, typedHex } from "../theme/color";
  import { applyTheme, currentTheme, onThemeChange, saveSavedSlot, saveTheme } from "../theme/store";
  import {
    APP_DEFAULT,
    APP_SAVED_LIMIT,
    appTokens,
    autoText,
    defaultBackground,
    defaultColors,
    noteColors,
    noteTokens,
    READABLE_CONTRAST,
    sameColors,
    type ThemeColors,
    type ThemeSettings,
  } from "../theme/theme";
  import { expand, popIn } from "../motion/transitions";
  import ColorPicker from "./ColorPicker.svelte";

  let {
    kind,
    color = "lavender",
    compact = false,
    onremoved,
  }: {
    /** 메모 색 하나를 고칠지, 앱 화면의 색을 고칠지다. */
    kind: "note" | "app";
    color?: NoteColor;
    /** 메뉴 안처럼 좁은 곳에 놓는다. 미리 정한 색 목록을 줄인다. */
    compact?: boolean;
    /** 내 색 칸을 지운 뒤에 부른다. 그 색을 쓰던 메모에 다른 색을 정하게 한다. */
    onremoved?: () => void;
  } = $props();

  /** 내 색 칸인지 여부다. 기본값이 없으므로 복원 대신 지운다. */
  const custom = $derived(kind === "note" && isCustomColor(color));
  /** 펼쳐 둔 색 선택기다. 한 번에 하나만 펼친다. */
  let picking = $state<"background" | "accent" | "text" | null>(null);

  /** 화면에 보이는 값이다. 사용자가 입력 중인 글자를 그대로 둔다. */
  let backgroundText = $state("");
  let accentText = $state("");
  let textText = $state("");
  /** 강조색을 바탕색에서 자동으로 만들지 여부다. */
  let autoAccent = $state(true);
  /** 글자색을 바탕색에 맞춰 자동으로 정할지 여부다. */
  let autoTextColor = $state(true);
  /** 앱 색을 원래 디자인 그대로 쓸지 여부다. 계산한 색이 아니라 `app.css`의 값을 쓴다. */
  let useDefault = $state(false);
  let saving = $state(false);
  /** 열고 나서 값을 바꿨고 아직 저장하지 않았는지 여부다. */
  let dirty = $state(false);
  /** 방금 한 일의 안내다. 값을 다시 바꾸면 사라진다. */
  let notice = $state<"saved" | "restored" | "kept" | "dropped" | null>(null);
  /** 저장된 테마가 바뀔 때마다 늘어난다. 저장된 값에 기대는 표시를 다시 계산하게 한다. */
  let themeVersion = $state(0);
  let error = $state<string | null>(null);
  let loadedFor = "";

  // 한글 입력 상태로 친 색 코드도 받는다. 흰색(ffffff)을 한글 상태로 치면 "ㄹㄹㄹㄹㄹㄹ"이 된다.
  const background = $derived(typedHex(backgroundText));
  const accent = $derived(autoAccent ? null : typedHex(accentText));
  const text = $derived(autoTextColor ? null : typedHex(textText));
  const valid = $derived(background !== null && (autoAccent || accent !== null) && (autoTextColor || text !== null));
  /** 지금 바탕색에 맞춰 자동으로 정한 글자색이다. 자동일 때 입력 칸에 보여 준다. */
  const effectiveText = $derived(
    kind === "app" && useDefault ? APP_DEFAULT.text : autoText(background ?? APP_DEFAULT.background),
  );
  /** 직접 고른 글자색이 바탕색 위에서 읽기 어려운지 여부다. 알리기만 하고 색을 고치지 않는다. */
  const hardToRead = $derived(text !== null && background !== null && contrast(text, background) < READABLE_CONTRAST);
  /** 이 색의 기본 바탕색이다. 내 색 칸은 기본값이 없다. */
  const baseBackground = $derived(kind === "app" ? APP_DEFAULT.background : custom ? null : defaultBackground(color));
  /** 지금 값으로 만든 강조색이다. 자동일 때 입력 칸에 보여 준다. */
  const effectiveAccent = $derived(
    background === null
      ? APP_DEFAULT.accent
      : kind === "app"
        ? appTokens({ background, accent: accent ?? undefined })["--pn-accent"]
        : noteTokens({ background, accent: accent ?? undefined })["--pn-accent"],
  );
  /** 저장 버튼의 상태다. 저장할 것이 없으면 "저장됨"으로 보인다. */
  const saveState = $derived(saving ? "saving" : dirty ? "dirty" : "clean");

  /** 저장된 값으로 입력 칸을 채운다. 앱 색을 바꾼 적이 없으면 원래 디자인의 두 색을 보여 준다. */
  function load(settings: ThemeSettings): void {
    if (kind === "app") {
      const app = settings.app;
      useDefault = app === null;
      backgroundText = app?.background ?? APP_DEFAULT.background;
      autoAccent = app !== null && !app.accent;
      accentText = app ? (app.accent ?? "") : APP_DEFAULT.accent;
      autoTextColor = !app?.text;
      textText = app?.text ?? "";
    } else {
      // 바꾼 적이 없으면 기본값을 보인다. 화이트 블루는 기본값에 강조색이 있다.
      const stored = settings.notes[color] ?? defaultColors(color);
      useDefault = false;
      backgroundText = noteColors(settings, color).background;
      autoAccent = !stored.accent;
      accentText = stored.accent ?? "";
      autoTextColor = !stored.text;
      textText = stored.text ?? "";
    }
    dirty = false;
    error = null;
  }

  /** 사용자가 값을 바꿨음을 기록한다. 바꾸기 전에는 미리보기를 하지 않아 화면이 그대로다. */
  function touch(): void {
    dirty = true;
    notice = null;
    useDefault = false;
  }

  // 고칠 대상이 바뀌면 저장된 값을 다시 읽는다.
  $effect(() => {
    const key = `${kind}:${color}`;
    if (key !== loadedFor) {
      loadedFor = key;
      notice = null;
      load(currentTheme());
    }
  });
  // 다른 창에서 저장하면 맞춘다. 고치는 중인 값은 그대로 둔다. 방금 저장했다는 안내도 지우지 않는다.
  const stop = onThemeChange((settings) => {
    themeVersion += 1;
    if (!saving && !dirty) load(settings);
  });

  /** 지금 입력한 색이다. 올바르지 않으면 null이다. */
  const colors = $derived<ThemeColors | null>(
    !valid || background === null ? null : { background, ...(accent ? { accent } : {}), ...(text ? { text } : {}) },
  );

  /** 지금 입력한 값으로 만든 테마 전체다. */
  function draft(): ThemeSettings | null {
    const base = currentTheme();
    if (kind === "app" && useDefault) return { ...base, app: null };
    if (colors === null) return null;
    if (kind === "app") return { ...base, app: colors };
    return { ...base, notes: { ...base.notes, [color]: colors } };
  }

  // 입력하는 대로 화면 전체에 미리 보여 준다. 한 프레임에 한 번만 입힌다. 저장하지 않으면 닫을 때 되돌린다.
  let frame = 0;
  $effect(() => {
    void background;
    void accent;
    void text;
    void autoAccent;
    void autoTextColor;
    void useDefault;
    if (!dirty) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const next = draft();
      if (next) applyTheme(next);
    });
  });

  onDestroy(() => {
    cancelAnimationFrame(frame);
    stop();
    if (dirty) applyTheme(currentTheme());
  });

  async function commit(next: ThemeSettings, done: "saved" | "restored"): Promise<boolean> {
    if (saving) return false;
    saving = true;
    error = null;
    try {
      await saveTheme(next);
      load(next);
      notice = done;
      return true;
    } catch (cause) {
      error = (cause as { message?: string })?.message ?? String(cause);
      return false;
    } finally {
      saving = false;
    }
  }

  function save(): void {
    const next = draft();
    if (next) void commit(next, "saved");
  }

  /**
   * 기본 색으로 되돌리고 저장한다. 메모 색은 저장소 소유자가 준 기본 색, 앱 색은 원래 디자인이다.
   * 내 색 칸은 기본값이 없으므로 칸을 비운다.
   */
  async function restore(): Promise<void> {
    const base = currentTheme();
    const next: ThemeSettings =
      kind === "app"
        ? { ...base, app: null }
        : { ...base, notes: Object.fromEntries(Object.entries(base.notes).filter(([key]) => key !== color)) };
    if ((await commit(next, "restored")) && custom) onremoved?.();
  }

  interface Preset {
    label: string;
    hex: string;
    /** 함께 정해 둔 강조색이다. 없으면 바탕색에서 만든다. */
    accent?: string;
    /** 견본 위 체크 표시의 색이다. 견본 색 위에서 잘 보이는 글자색을 쓴다. */
    tick: string;
    isDefault: boolean;
  }

  function preset(label: string, colors: ThemeColors, isDefault = false): Preset {
    const hex = colors.background;
    return { label, hex, accent: colors.accent, tick: noteTokens({ background: hex })["--pn-text"], isDefault };
  }

  const presets: Preset[] = $derived([
    ...(kind === "app" ? [preset(t("기본"), APP_DEFAULT, true)] : []),
    ...NOTE_PRESET_COLORS.map((c) => preset(NOTE_COLOR_NAMES[c], defaultColors(c))),
  ]);

  function usePreset(item: Preset): void {
    touch();
    backgroundText = item.hex;
    // 미리 정한 색을 고르면 글자색은 그 바탕에 맞춰 다시 자동으로 정한다.
    autoTextColor = true;
    if (item.isDefault) {
      // 원래 디자인이다. 강조색도 원래 값이다.
      useDefault = true;
      autoAccent = false;
      accentText = APP_DEFAULT.accent;
    } else if (item.accent) {
      // 강조색을 함께 정해 둔 색이다(화이트 블루).
      autoAccent = false;
      accentText = item.accent;
    } else {
      autoAccent = true;
    }
  }

  function pressed(item: Preset): boolean {
    return item.isDefault ? useDefault : !useDefault && background === item.hex;
  }

  /** 앱 색으로 담아 둔 내 색이다. 메모의 내 색 칸처럼 여섯 칸이고, 지워도 다른 칸의 자리는 그대로다. */
  const slots = $derived.by(() => {
    const saved = themeVersion >= 0 && kind === "app" ? currentTheme().saved : [];
    return Array.from({ length: APP_SAVED_LIMIT }, (_, index) => saved[index] ?? null);
  });
  /** 지금 색을 담을 수 있는지 여부다. 원래 디자인과 이미 담은 색은 다시 담지 않는다. */
  const canKeep = $derived(
    !useDefault && colors !== null && !slots.some((item) => item !== null && sameColors(item, colors)),
  );
  /** 내 색을 담거나 지우는 중인지 여부다. */
  let keeping = $state(false);

  /** 담아 둔 색의 강조색이다. 견본의 귀퉁이에 점으로 보여 바탕색이 같은 색을 구분한다. */
  function savedAccent(item: ThemeColors): string {
    return appTokens(item)["--pn-accent"];
  }

  function savedPressed(item: ThemeColors): boolean {
    return !useDefault && colors !== null && sameColors(item, colors);
  }

  /** 담아 둔 색을 입력 칸에 올린다. 미리 정한 색처럼 미리 보이고, 저장을 눌러야 앱 색이 된다. */
  function useSaved(item: ThemeColors): void {
    touch();
    backgroundText = item.background;
    autoAccent = !item.accent;
    accentText = item.accent ?? "";
    autoTextColor = !item.text;
    textText = item.text ?? "";
  }

  /** 내 색의 한 칸을 바꿔 저장한다. 앱 색은 건드리지 않는다. */
  async function storeSaved(index: number, value: ThemeColors | null): Promise<void> {
    if (keeping || saving) return;
    keeping = true;
    error = null;
    try {
      await saveSavedSlot(index, value);
      // 저장하면 저장된 테마가 화면에 다시 입혀진다. 미리 보던 색이 있으면 그 색을 다시 입힌다.
      const preview = dirty ? draft() : null;
      if (preview) applyTheme(preview);
      notice = value ? "kept" : "dropped";
    } catch (cause) {
      error = (cause as { message?: string })?.message ?? String(cause);
    } finally {
      keeping = false;
    }
  }

  function keep(index: number): void {
    if (canKeep && colors !== null) void storeSaved(index, colors);
  }

  function drop(index: number): void {
    void storeSaved(index, null);
  }

  /** 저장된 값이 기본 색인지 여부다. 기본이면 복원할 것이 없다. */
  const isDefault = $derived(
    themeVersion >= 0 && !dirty && (kind === "app" ? currentTheme().app === null : !currentTheme().notes[color]),
  );
</script>

<div class="editor" class:compact>
  {#if !compact}
    <div class="presets" role="group" aria-label={t("기본 색")}>
      {#each presets as item (item.label)}
        <button
          type="button"
          class="preset"
          data-keep-open
          title={item.label}
          aria-label={`${item.label} ${item.hex}`}
          aria-pressed={pressed(item)}
          style:--swatch={item.hex}
          style:--tick={item.tick}
          onclick={() => usePreset(item)}
        >
          {#if pressed(item)}
            <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={15} strokeWidth={3} /></span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
  {#if kind === "app" && !compact}
    <!-- 내 색이다. 빈칸을 누르면 지금 입력한 바탕색·강조색·글자색을 담고, 담은 색을 누르면 입력 칸에 다시 올린다. -->
    <div class="presets" role="group" aria-label={t("내 색")}>
      {#each slots as item, index (index)}
        {#if item}
          <span class="saved" in:popIn={{ y: 0, scale: 0.5, duration: 320 }}>
            <button
              type="button"
              class="preset"
              data-keep-open
              title={t("내 색 {0}", index + 1)}
              aria-label={t("내 색 {0} {1}", index + 1, item.background)}
              aria-pressed={savedPressed(item)}
              style:--swatch={item.background}
              style:--tick={noteTokens({ background: item.background })["--pn-text"]}
              style:--dot={savedAccent(item)}
              onclick={() => useSaved(item)}
              onkeydown={(event) => {
                if (event.key === "Delete") drop(index);
              }}
            >
              {#if savedPressed(item)}
                <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={15} strokeWidth={3} /></span>
              {/if}
              <span class="saved-dot" aria-hidden="true"></span>
            </button>
            <button
              type="button"
              class="saved-remove"
              data-keep-open
              aria-label={t("내 색 {0} 지우기", index + 1)}
              title={t("내 색 지우기 (Delete)")}
              disabled={keeping}
              onclick={() => drop(index)}
            >
              <X size={10} strokeWidth={3.5} />
            </button>
          </span>
        {:else}
          <button
            type="button"
            class="preset empty"
            data-keep-open
            aria-label={t("지금 색을 내 색에 담기")}
            title={canKeep
              ? t("지금 색을 내 색에 담아요")
              : useDefault
                ? t("기본 색은 담지 않아도 늘 있어요")
                : colors === null
                  ? t("색을 올바르게 적으면 담을 수 있어요")
                  : t("이미 담은 색이에요")}
            disabled={!canKeep || keeping}
            onclick={() => keep(index)}
            in:popIn={{ y: 0, scale: 0.5, duration: 320 }}
          >
            <Plus size={14} />
          </button>
        {/if}
      {/each}
    </div>
  {/if}

  <div class="row">
    <span class="row-label">{t("바탕색")}</span>
    <span class="field" class:invalid={background === null}>
      <button
        type="button"
        class="chip"
        data-keep-open
        aria-label={t("바탕색 고르기")}
        aria-expanded={picking === "background"}
        style:--chip={background ?? "#ffffff"}
        onclick={() => (picking = picking === "background" ? null : "background")}
      ></button>
      <input
        class="hex"
        type="text"
        maxlength="7"
        spellcheck="false"
        aria-label={t("바탕색 HEX")}
        value={backgroundText}
        oninput={(event) => {
          touch();
          backgroundText = event.currentTarget.value;
        }}
      />
    </span>
    {#if baseBackground !== null}
      <button
        type="button"
        class="auto-toggle"
        data-keep-open
        aria-pressed={background === baseBackground}
        title={t("바탕색만 기본값으로 되돌려요")}
        onclick={() => {
          if (background === baseBackground) return;
          touch();
          backgroundText = baseBackground;
        }}
      >
        {t("기본")}
      </button>
    {/if}
  </div>
  {#if picking === "background"}
    <div class="picker" transition:expand={{ duration: 260 }}>
      <ColorPicker
        label={t("바탕색")}
        value={background ?? "#ffffff"}
        onchange={(hex) => {
          touch();
          backgroundText = hex;
        }}
      />
    </div>
  {/if}

  <div class="row">
    <span class="row-label">{t("강조색")}</span>
    <span class="field" class:invalid={!autoAccent && accent === null} class:auto={autoAccent}>
      <button
        type="button"
        class="chip"
        data-keep-open
        aria-label={t("강조색 고르기")}
        aria-expanded={picking === "accent"}
        style:--chip={accent ?? effectiveAccent}
        onclick={() => (picking = picking === "accent" ? null : "accent")}
      ></button>
      <input
        class="hex"
        type="text"
        maxlength="7"
        spellcheck="false"
        aria-label={t("강조색 HEX")}
        placeholder={effectiveAccent}
        value={autoAccent ? "" : accentText}
        oninput={(event) => {
          touch();
          accentText = event.currentTarget.value;
          autoAccent = event.currentTarget.value.trim() === "";
        }}
      />
    </span>
    <button
      type="button"
      class="auto-toggle"
      data-keep-open
      aria-pressed={autoAccent}
      title={t("바탕색에서 자동으로 만들어요")}
      onclick={() => {
        const next = !autoAccent;
        if (!next) accentText = effectiveAccent;
        touch();
        autoAccent = next;
      }}
    >
      {t("자동")}
    </button>
  </div>
  {#if picking === "accent"}
    <div class="picker" transition:expand={{ duration: 260 }}>
      <ColorPicker
        label={t("강조색")}
        value={accent ?? effectiveAccent}
        onchange={(hex) => {
          touch();
          autoAccent = false;
          accentText = hex;
        }}
      />
    </div>
  {/if}

  <div class="row">
    <span class="row-label">{t("글자색")}</span>
    <span class="field" class:invalid={!autoTextColor && text === null} class:auto={autoTextColor}>
      <button
        type="button"
        class="chip"
        data-keep-open
        aria-label={t("글자색 고르기")}
        aria-expanded={picking === "text"}
        style:--chip={text ?? effectiveText}
        onclick={() => (picking = picking === "text" ? null : "text")}
      ></button>
      <input
        class="hex"
        type="text"
        maxlength="7"
        spellcheck="false"
        aria-label={t("글자색 HEX")}
        placeholder={effectiveText}
        value={autoTextColor ? "" : textText}
        oninput={(event) => {
          touch();
          textText = event.currentTarget.value;
          autoTextColor = event.currentTarget.value.trim() === "";
        }}
      />
    </span>
    <button
      type="button"
      class="auto-toggle"
      data-keep-open
      aria-pressed={autoTextColor}
      title={t("바탕색에 맞춰 잘 보이는 색으로 정해요")}
      onclick={() => {
        const next = !autoTextColor;
        if (!next) textText = effectiveText;
        touch();
        autoTextColor = next;
      }}
    >
      {t("자동")}
    </button>
  </div>
  {#if picking === "text"}
    <div class="picker" transition:expand={{ duration: 260 }}>
      <ColorPicker
        label={t("글자색")}
        value={text ?? effectiveText}
        onchange={(hex) => {
          touch();
          autoTextColor = false;
          textText = hex;
        }}
      />
    </div>
  {/if}
  {#if hardToRead}
    <!-- 글자가 안 보이면 다른 버튼도 읽을 수 없으므로, 늘 읽히는 이 안내 안에 되돌리는 버튼을 둔다. -->
    <p class="message warn" transition:expand={{ duration: 220 }}>
      <span class="warn-text">{t("글자색이 바탕색과 비슷해서 읽기 어려울 수 있어요.")}</span>
      <button
        type="button"
        class="warn-action"
        data-keep-open
        onclick={() => {
          touch();
          autoTextColor = true;
        }}
      >
        {t("자동으로")}
      </button>
    </p>
  {/if}

  <!-- 지금 상태를 한 줄로 알린다. 저장했는지, 아직인지가 늘 보인다. -->
  <div class="status" aria-live="polite">
    {#if !valid && !useDefault}
      <p class="message bad" role="alert" in:popIn={{ y: -3, duration: 220 }}>{t("#RRGGBB 형식으로 적어 주세요. 예: #f5d5ce")}</p>
    {:else if error}
      <p class="message bad" role="alert" in:popIn={{ y: -3, duration: 220 }}>{error}</p>
    {:else if dirty}
      <p class="message pending" in:popIn={{ y: -3, duration: 220 }}>
        <span class="dot" aria-hidden="true"></span>
        {t("미리 보는 중이에요. 저장을 눌러야 유지돼요.")}
      </p>
    {:else if notice}
      <p class="message good" in:popIn={{ y: -3, duration: 220 }}>
        <Check size={13} strokeWidth={3} />
        {notice === "saved"
          ? t("저장했어요. 다시 실행해도 유지돼요.")
          : notice === "kept"
            ? t("내 색에 담았어요. 언제든 다시 고를 수 있어요.")
            : notice === "dropped"
              ? t("내 색을 지웠어요.")
              : custom
                ? t("색을 지웠어요.")
                : t("기본 색상으로 되돌렸어요.")}
      </p>
    {:else if kind === "note"}
      <p class="message">{t("이 색을 쓰는 모든 메모가 바뀌어요.")}</p>
    {/if}
  </div>

  <div class="actions">
    <button type="button" class="pn-button small" data-keep-open disabled={saving || isDefault} onclick={restore}>
      {#if custom}
        <Trash2 size={14} />
        {t("내 색 지우기")}
      {:else}
        <RotateCcw size={14} />
        {t("기본 색상 복원")}
      {/if}
    </button>
    <button
      type="button"
      class="pn-button-primary small save"
      class:done={saveState === "clean"}
      data-keep-open
      disabled={saveState !== "dirty" || (!valid && !useDefault)}
      onclick={save}
    >
      {#key saveState}
        <span class="save-label" in:popIn={{ y: 0, scale: 0.7, duration: 300 }}>
          {#if saveState === "clean"}
            <Check size={14} strokeWidth={3} />
            {t("저장됨")}
          {:else if saveState === "saving"}
            {t("저장 중")}
          {:else}
            {t("저장")}
          {/if}
        </span>
      {/key}
    </button>
  </div>
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 4px;
  }

  /* 미리 정한 색: 고른 색에는 체크 표시와 테마 강조색의 고리가 생긴다. */
  .preset {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 9px;
    background: var(--swatch);
    color: var(--tick);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .preset:hover {
    scale: 1.1;
  }

  .preset:active {
    scale: 0.92;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .preset:active::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .preset[aria-pressed="true"] {
    box-shadow:
      0 0 0 2px var(--pn-surface),
      0 0 0 4px var(--pn-accent);
  }

  .tick {
    display: grid;
  }

  /* 내 색의 빈칸이다. 메모의 내 색 칸과 같은 모양이다. 점선 테두리에 더하기 표시가 있고 올리면 강조색으로 바뀐다. */
  .preset.empty {
    border: 1px dashed var(--pn-accent-line);
    background: transparent;
    color: var(--pn-text-secondary);
  }

  .preset.empty:hover:not(:disabled) {
    border-color: var(--pn-accent);
    background: var(--pn-hover);
    color: var(--pn-accent-text);
  }

  .preset.empty:disabled {
    opacity: 0.5;
    cursor: default;
    scale: 1;
  }

  /* 담아 둔 색 하나다. 지우는 버튼을 견본의 귀퉁이에 얹는다. 견본의 자리는 그대로다. */
  .saved {
    position: relative;
    display: grid;
  }

  .saved .preset {
    position: relative;
  }

  /* 이 색의 강조색이다. 바탕색이 같은 색을 구분한다. */
  .saved-dot {
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--dot);
    box-shadow: 0 0 0 1.5px var(--swatch);
  }

  .saved-remove {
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
      color 160ms var(--pn-ease-soft);
  }

  .saved:hover .saved-remove,
  .saved:focus-within .saved-remove {
    opacity: 1;
    scale: 1;
  }

  .saved-remove:hover {
    border-color: var(--pn-danger);
    background: var(--pn-danger);
    color: var(--pn-on-danger);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .row-label {
    flex: none;
    width: 44px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  :global(html:lang(en)) .row-label {
    width: 72px;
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

  .field.auto .hex::placeholder {
    color: var(--pn-text-secondary);
  }

  /* 색 고르기: 지금 색을 담은 둥근 견본이다. 누르면 아래에 앱의 색 선택기가 펼쳐진다. */
  .chip {
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 7px;
    background: var(--chip);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .chip:hover {
    scale: 1.1;
  }

  .chip:active {
    scale: 0.92;
  }

  .chip[aria-expanded="true"] {
    box-shadow:
      0 0 0 2px var(--pn-surface),
      0 0 0 3.5px var(--pn-accent);
  }

  .picker {
    padding: 2px 0;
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
      border-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  :global(html:lang(en)) .auto-toggle {
    min-width: 58px;
  }

  .auto-toggle:hover {
    border-color: var(--pn-accent-line);
    color: var(--pn-text);
    scale: 1.05;
  }

  .auto-toggle:active {
    scale: 0.94;
  }

  .auto-toggle[aria-pressed="true"] {
    border-color: var(--pn-accent-line);
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  /* 안내가 바뀌어도 아래 버튼이 움직이지 않게 높이를 잡아 둔다. */
  .status {
    min-height: 18px;
  }

  .message {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 1.5;
  }

  .message.bad {
    color: var(--pn-danger);
  }

  /* 읽기 어려운 조합의 안내다. 글자색을 따르면 이 문구도 안 보이므로 테마와 관계없는 경고 색을 쓴다. */
  .message.warn {
    padding: 5px 9px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-warning-soft);
    color: var(--pn-warning);
  }

  .warn-text {
    flex: 1;
  }

  .warn-action {
    flex: none;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--pn-warning);
    border-radius: 7px;
    background: transparent;
    color: var(--pn-warning);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .warn-action:hover {
    background: var(--pn-warning);
    color: var(--pn-warning-soft);
    scale: 1.05;
  }

  .warn-action:active {
    scale: 0.94;
  }

  .message.good,
  .message.pending {
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--pn-accent);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .small {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 11px;
    font-size: 12.5px;
  }

  /* 저장 버튼: 저장할 것이 있으면 진한 강조색, 없으면 옅은 "저장됨"이다. 글자가 바뀌어도 폭은 그대로다. */
  .save {
    width: 82px;
    padding: 0;
  }

  .save.done:disabled {
    background: var(--pn-accent-soft);
    box-shadow: none;
    color: var(--pn-accent-text);
    opacity: 1;
  }

  .save-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .compact .row-label {
    width: 40px;
  }

  :global(html:lang(en)) .compact .row-label {
    width: 70px;
  }

  /* 이름과 "Default"가 길어 색 코드가 잘리지 않게 줄인다. */
  :global(html:lang(en)) .compact .row {
    gap: 5px;
  }

  :global(html:lang(en)) .compact .auto-toggle {
    padding: 0 5px;
  }

  :global(html:lang(en)) .compact .hex {
    font-size: 12px;
  }
</style>
