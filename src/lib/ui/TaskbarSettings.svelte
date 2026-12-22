<script lang="ts">
  import Search from "@lucide/svelte/icons/search";

  import { t } from "../i18n";
  import type { PresetColor, TaskbarGrouping, TaskbarPolicy } from "../ipc/notes";
  import { enter } from "../motion/enter";
  import { fadeIn, listFlip, popIn, popOut } from "../motion/transitions";
  import { NO_WIDGET_COLORS, taskbarButtons, type WidgetColors } from "../theme/iconArt";
  import { loadWidgetColors } from "../theme/icons";
  import { currentTheme, onThemeChange } from "../theme/store";
  import { NOTE_PRESETS, type ThemeSettings } from "../theme/theme";
  import IconArt from "./IconArt.svelte";
  import Toggle from "./Toggle.svelte";

  let {
    policy,
    onchange,
  }: {
    /** 저장된 설정이다. 아직 읽지 못했으면 `null`이고 그동안에는 바꿀 수 없다. */
    policy: TaskbarPolicy | null;
    onchange: (next: TaskbarPolicy) => void;
  } = $props();

  /** 메모 창을 표시하는 방식이다. 묶는 방식 세 가지와 표시하지 않는 것이다. */
  type Mode = TaskbarGrouping | "hidden";
  const MODES: { id: Mode; label: string; caption: string }[] = [
    { id: "app", label: t("하나로 묶기"), caption: t("메인 앱과 메모 창을 하나로 묶어요.") },
    { id: "kind", label: t("메인 앱과 메모 구분"), caption: t("메인 앱과 메모 창을 별도로 묶어요.") },
    { id: "window", label: t("메모마다 개별 표시"), caption: t("메모 창마다 따로 표시해요.") },
    { id: "hidden", label: t("바탕화면 메모 숨기기"), caption: t("바탕화면 메모는 작업표시줄에 표시하지 않아요.") },
  ];
  /** 미리보기에 입혀 볼 테마 색이다. 시안의 순서대로다. */
  const TEST_COLORS: { id: PresetColor; label: string }[] = [
    { id: "lavender", label: t("라벤더") },
    { id: "sage", label: t("세이지") },
    { id: "butter", label: t("버터") },
    { id: "rose", label: t("로즈") },
    { id: "sky", label: t("스카이") },
  ];
  /** 단추가 이보다 많으면 미리보기의 아이콘을 줄여 한 줄에 놓는다. */
  const ROOMY_LIMIT = 3;

  let theme = $state.raw<ThemeSettings>(currentTheme());
  /** 미리보기에만 입혀 보는 테마 색이다. 앱의 테마는 바꾸지 않는다. */
  let testColor = $state<PresetColor | null>(null);

  const mode = $derived<Mode | null>(policy === null ? null : policy.note ? policy.grouping : "hidden");
  const caption = $derived(MODES.find((item) => item.id === mode)?.caption ?? "");
  const previewTheme = $derived<ThemeSettings>(
    testColor === null ? theme : { ...theme, app: { background: NOTE_PRESETS[testColor] } },
  );
  /** 위젯마다 따로 정한 색이다. 미리보기의 위젯 아이콘에 쓴다. */
  let widgets = $state.raw<WidgetColors>(NO_WIDGET_COLORS);
  const buttons = $derived(policy === null ? [] : taskbarButtons(policy, previewTheme, widgets));
  const iconSize = $derived(buttons.length > ROOMY_LIMIT ? 42 : 56);

  // 설정 창을 연 채로 테마를 바꾸면 미리보기도 따라 바뀐다.
  $effect(() => onThemeChange((settings) => (theme = settings)));

  $effect(() => {
    let disposed = false;
    void loadWidgetColors()
      .then((colors) => {
        if (!disposed) widgets = colors;
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  });

  function chooseMode(next: Mode): void {
    if (policy === null || next === mode) return;
    onchange(next === "hidden" ? { ...policy, note: false } : { ...policy, note: true, grouping: next });
  }
</script>

<!-- 시안의 작업표시줄 설정이다. 고른 방식과 아이콘 연동이 작업표시줄에서 어떻게 보이는지 미리보기로 보여 준다. -->
<div class="block first" use:enter={{ index: 0 }}>
  <strong class="block-title" id="taskbar-mode-title">{t("메모 창 표시 방식")}</strong>
  <span class="muted">{t("바탕화면 메모를 작업표시줄에 표시하는 방식을 선택해요. 시작 메뉴에서 \"pangnote\"를 검색하면 새 메모를 바로 열 수 있어요. 메모마다 개별 표시이면 메모 버튼을 작업표시줄에 고정했을 때 그 메모가 다시 열려요.")}</span>
  <div class="modes" role="radiogroup" aria-labelledby="taskbar-mode-title">
    {#each MODES as item (item.id)}
      {@const chosen = mode === item.id}
      <label class="mode">
        <input
          type="radio"
          name="taskbar-mode"
          checked={chosen}
          disabled={policy === null}
          onchange={() => chooseMode(item.id)}
        />
        <span class="radio" aria-hidden="true">
          {#if chosen}
            <span class="radio-dot" in:popIn={{ y: 0, scale: 0.2, duration: 320 }}></span>
          {/if}
        </span>
        <span>{item.label}</span>
      </label>
    {/each}
  </div>
</div>

<!-- 스크롤해도 위에 붙어 있어 아래의 스위치와 색을 바꾸는 동안에도 보인다. -->
<div class="preview" role="img" aria-label={t("작업표시줄 미리보기. {0}", caption)} use:enter={{ index: 1 }}>
  <div class="shelf">
    <svg class="system logo" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z" />
    </svg>
    <span class="system"><Search size={30} strokeWidth={2.4} /></span>
    {#each buttons as button (button.id)}
      <span
        class="app"
        class:main={button.main}
        animate:listFlip
        in:popIn={{ y: 8, scale: 0.6, duration: 360 }}
        out:popOut={{ y: 4, scale: 0.7 }}
      >
        <span class="art" style:width={`${iconSize}px`} style:height={`${iconSize}px`}>
          <IconArt layers={button.layers} size={iconSize} />
        </span>
        <span class="running"></span>
      </span>
    {/each}
  </div>
  <strong class="preview-title">{t("작업표시줄 미리보기")}</strong>
  <span class="preview-caption">
    {#key caption}
      <span in:fadeIn={{ duration: 220 }}>{caption}</span>
    {/key}
  </span>
</div>

<div class="row" use:enter={{ index: 2 }}>
  <div class="label">
    <strong>{t("앱 테마와 아이콘 연동")}</strong>
    <span>{t("앱 테마에 맞춰 메인 아이콘 색상을 변경해요.")}</span>
  </div>
  <Toggle
    checked={policy?.themeIcon ?? true}
    disabled={policy === null}
    label={t("앱 테마와 아이콘 연동")}
    onchange={(next) => policy && onchange({ ...policy, themeIcon: next })}
  />
</div>
<div class="row" use:enter={{ index: 3 }}>
  <div class="label">
    <strong>{t("메모 색상과 아이콘 연동")}</strong>
    <span>{t("각 메모의 색상에 맞춰 메모 창 아이콘을 변경해요.")}</span>
  </div>
  <Toggle
    checked={policy?.noteIcon ?? true}
    disabled={policy === null}
    label={t("메모 색상과 아이콘 연동")}
    onchange={(next) => policy && onchange({ ...policy, noteIcon: next })}
  />
</div>
<div class="row" use:enter={{ index: 4 }}>
  <div class="label">
    <strong>{t("캘린더 위젯 표시")}</strong>
    <span>{t("띄워 둔 캘린더 위젯을 작업표시줄에 표시해요. 버튼을 작업표시줄에 고정하면 위젯만 바로 열려요. 시작 메뉴에서 \"pangnote\"를 검색해도 열 수 있어요. 하나로 묶으면 메인 앱과 함께 묶여요.")}</span>
  </div>
  <Toggle
    checked={policy?.calendar ?? true}
    disabled={policy === null}
    label={t("캘린더 위젯 표시")}
    onchange={(next) => policy && onchange({ ...policy, calendar: next })}
  />
</div>
<div class="row" use:enter={{ index: 5 }}>
  <div class="label">
    <strong>{t("세네카 계산기 표시")}</strong>
    <span>{t("띄워 둔 세네카 계산기를 작업표시줄에 표시해요. 버튼을 작업표시줄에 고정하면 계산기만 바로 열려요. 시작 메뉴에서 \"pangnote\"를 검색해도 열 수 있어요. 하나로 묶으면 메인 앱과 함께 묶여요.")}</span>
  </div>
  <Toggle
    checked={policy?.seneca ?? true}
    disabled={policy === null}
    label={t("세네카 계산기 표시")}
    onchange={(next) => policy && onchange({ ...policy, seneca: next })}
  />
</div>

<div class="block" use:enter={{ index: 6 }}>
  <strong class="block-title">{t("테마 색상 연동 테스트")}</strong>
  <span class="muted">{t("색을 누르면 그 테마에서 아이콘이 어떻게 보이는지 미리보기에 나와요. 앱의 테마는 바뀌지 않아요.")}</span>
  <div class="swatches" role="group" aria-label={t("미리 볼 테마 색")}>
    {#each TEST_COLORS as item (item.id)}
      <button
        type="button"
        class="swatch"
        aria-pressed={testColor === item.id}
        aria-label={item.label}
        title={item.label}
        style:--swatch={NOTE_PRESETS[item.id]}
        onclick={() => (testColor = testColor === item.id ? null : item.id)}
      ></button>
    {/each}
  </div>
</div>

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px 0 0;
  }

  .block.first {
    padding-top: 6px;
  }

  .block-title,
  .label strong {
    font-size: 14px;
    font-weight: 600;
  }

  .muted,
  .label span {
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-wrap: pretty;
  }

  .modes {
    display: flex;
    flex-direction: column;
    margin-top: 2px;
  }

  .mode {
    display: flex;
    align-items: center;
    align-self: flex-start;
    gap: 12px;
    min-height: 36px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  /* 실제 라디오 버튼은 보이지 않게 두고 시안의 동그라미를 그린다. 키보드와 화면 읽기 프로그램은 라디오 버튼을 쓴다. */
  .mode input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    opacity: 0;
  }

  .radio {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 999px;
    background: var(--pn-surface);
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .mode:hover .radio {
    border-color: var(--pn-accent);
    scale: 1.1;
  }

  .mode:active .radio {
    scale: 0.92;
  }

  .radio-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--pn-on-accent);
  }

  .mode input:checked + .radio {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  .mode input:focus-visible + .radio {
    outline: 2px solid var(--pn-accent);
    outline-offset: 2px;
  }

  .mode input:disabled ~ * {
    opacity: 0.5;
  }

  /*
   * 높이를 정해 두어 단추의 수가 바뀌어도 아래가 움직이지 않는다.
   * 바깥에 화면 바탕색의 테두리를 둘러, 위에 붙어 있을 때 아래로 지나가는 글자가 상자에 닿아 보이지 않는다.
   */
  .preview {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
    height: 164px;
    margin-top: 10px;
    padding: 22px 16px 14px;
    border-radius: 16px;
    background: var(--pn-accent-soft);
    box-shadow: 0 0 0 10px var(--pn-surface);
  }

  .shelf {
    display: flex;
    flex: none;
    align-items: flex-start;
    justify-content: center;
    gap: 16px;
    height: 80px;
  }

  /* Windows의 시작 단추와 검색 단추다. 앱 아이콘과 가운데가 맞게 같은 높이의 칸에 놓는다. */
  .system {
    display: grid;
    flex: none;
    place-items: center;
    width: 34px;
    height: 56px;
    color: var(--pn-text-subtle);
  }

  .logo {
    fill: var(--pn-windows);
  }

  .app {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    height: 72px;
  }

  /* 아이콘의 칸은 늘 같은 높이다. 줄어든 아이콘도 가운데에 놓인다. */
  .art {
    display: grid;
    place-items: center;
    margin: auto 0;
    transition:
      width 320ms var(--pn-ease-soft),
      height 320ms var(--pn-ease-soft);
  }

  .art > :global(svg) {
    width: 100%;
    height: 100%;
  }

  /* 실행 중인 창을 나타내는 줄이다. 메모 관리 창은 강조색이다. */
  .running {
    flex: none;
    width: 22px;
    height: 4px;
    border-radius: 999px;
    background: var(--pn-text-secondary);
    opacity: 0.6;
  }

  .app.main .running {
    background: var(--pn-accent);
    opacity: 1;
  }

  .preview-title {
    margin-top: auto;
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
  }

  .preview-caption {
    display: grid;
    height: 18px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    line-height: 18px;
    text-align: center;
  }

  .preview-caption span {
    grid-area: 1 / 1;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 0;
    border-bottom: 1px solid var(--pn-border);
  }

  .label {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .swatches {
    display: flex;
    gap: 12px;
    padding: 4px 2px 2px;
  }

  .swatch {
    flex: none;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--swatch);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pn-text) 14%, transparent);
    cursor: pointer;
    transition:
      box-shadow 220ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .swatch:hover {
    scale: 1.12;
  }

  .swatch:active {
    scale: 0.92;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .swatch:active::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .swatch[aria-pressed="true"] {
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--pn-text) 14%, transparent),
      0 0 0 2px var(--pn-surface),
      0 0 0 4px var(--pn-accent);
  }
</style>
