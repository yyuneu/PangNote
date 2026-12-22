<script lang="ts" module>
  /** 대화 상자의 탭이다. 직접 입력은 경로를 보고 종류를 짐작한다. */
  export type LinkMode = "file" | "folder" | "network" | "direct";
</script>

<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import FileText from "@lucide/svelte/icons/file-text";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import Network from "@lucide/svelte/icons/network";
  import Pencil from "@lucide/svelte/icons/pencil";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import {
    checkLinkPath,
    defaultLinkName,
    guessLinkKind,
    MAX_LINK_NAME,
    type LinkKind,
  } from "../editor/linkPath";
  import type { FileLinkAttrs } from "../editor/fileLink";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";
  import { trapFocus } from "./focusTrap";

  let {
    mode: initialMode,
    path: initialPath = "",
    name: initialName = "",
    editing = false,
    onbrowse,
    onsubmit,
    oncancel,
  }: {
    mode: LinkMode;
    path?: string;
    name?: string;
    /** 이미 있는 링크를 고치는 중인지 여부다. 버튼 문구가 "저장"이 된다. */
    editing?: boolean;
    /** Windows 선택 창으로 파일이나 폴더를 고른다. 고르지 않으면 `null`이다. */
    onbrowse: (folder: boolean) => Promise<string | null>;
    onsubmit: (attrs: FileLinkAttrs) => void;
    oncancel: () => void;
  } = $props();

  const TABS = [
    { id: "file", label: t("파일"), icon: FileText },
    { id: "folder", label: t("폴더"), icon: FolderIcon },
    { id: "network", label: t("네트워크"), icon: Network },
    { id: "direct", label: t("직접 입력|경로"), icon: Pencil },
  ] as const;

  const PLACEHOLDER: Record<LinkMode, string> = {
    file: t("D:\\문서\\보고서.pdf"),
    folder: t("D:\\프로젝트\\자료"),
    network: t("\\\\NAS\\공유\\문서"),
    direct: t("D:\\폴더\\파일.pdf 또는 \\\\192.168.0.10\\공유"),
  };

  // 처음 받은 값으로 시작하고 이후에는 이 창 안에서 고친다.
  // svelte-ignore state_referenced_locally
  let mode = $state<LinkMode>(initialMode);
  // svelte-ignore state_referenced_locally
  let path = $state(initialPath);
  // svelte-ignore state_referenced_locally
  let name = $state(initialName || (initialPath ? defaultLinkName(initialPath) : ""));
  /** 사용자가 이름을 직접 고쳤는지 여부다. 고치지 않았으면 경로가 바뀔 때 이름도 따라 바뀐다. */
  // svelte-ignore state_referenced_locally
  let nameTouched = $state(initialName !== "" && initialName !== defaultLinkName(initialPath));
  let error = $state<string | null>(null);
  let browsing = $state(false);

  let tabs: HTMLElement;
  let indicator: HTMLElement;
  let pathInput: HTMLInputElement;
  let slider: SlidingIndicator | undefined;
  let placedMode: LinkMode | undefined;

  const nameLength = $derived([...name].length);
  const canBrowse = $derived(mode !== "direct");
  const kind = $derived<LinkKind>(mode === "direct" ? guessLinkKind(path.trim()) : mode);

  function setPath(next: string): void {
    path = next;
    error = null;
    if (!nameTouched) name = defaultLinkName(next.trim());
  }

  async function browse(): Promise<void> {
    if (browsing) return;
    browsing = true;
    error = null;
    try {
      const picked = await onbrowse(mode !== "file");
      if (picked) setPath(picked);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? cause);
    } finally {
      browsing = false;
      pathInput?.focus();
    }
  }

  function submit(): void {
    const checked = checkLinkPath(path);
    if (!checked.ok) {
      error = checked.message;
      pathInput.focus();
      return;
    }
    const label = name.trim() || defaultLinkName(checked.path);
    onsubmit({ path: checked.path, name: [...label].slice(0, MAX_LINK_NAME).join(""), kind });
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    } else if (event.key === "Enter" && !event.isComposing && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      submit();
    }
  }

  $effect(() => {
    const created = new SlidingIndicator(tabs, indicator, "horizontal");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  $effect(() => {
    const current = mode;
    const changed = placedMode !== undefined && placedMode !== current;
    placedMode = current;
    slider?.place(`[data-mode="${current}"]`, changed ? "select" : "instant");
  });

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pathInput.focus();
    pathInput.select();
    window.addEventListener("keydown", onKeydown, true);
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<div class="backdrop" in:fadeSoft={{ duration: 180 }} out:fadeSoft>
  <div
    class="dialog pn-soft"
    role="dialog"
    aria-modal="true"
    aria-labelledby="file-link-title"
    use:trapFocus
    in:popIn={{ y: 12, scale: 0.94, duration: 340 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header class="head">
      <span class="head-icon" aria-hidden="true"><FolderIcon size={18} strokeWidth={2.2} /></span>
      <h2 id="file-link-title">{editing ? t("파일/폴더 링크 수정") : t("파일/폴더 링크 추가")}</h2>
      <button type="button" class="close" aria-label={t("닫기")} onclick={oncancel}>
        <X size={17} strokeWidth={2.2} />
      </button>
    </header>

    <div class="body">
      <div class="tabs" role="tablist" aria-label={t("링크 종류")} bind:this={tabs}>
        <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
        {#each TABS as tab (tab.id)}
          {@const Icon = tab.icon}
          <button
            type="button"
            class="tab"
            role="tab"
            data-mode={tab.id}
            aria-selected={mode === tab.id}
            onclick={() => {
              mode = tab.id;
              error = null;
              pathInput.focus();
            }}
          >
            <span class="tab-content">
              <Icon size={16} />
              {tab.label}
            </span>
          </button>
        {/each}
      </div>

      <label class="field-label" for="file-link-path">{t("경로")}</label>
      <div class="path-row">
        <div class="input path" class:invalid={error !== null}>
          <span class="kind-icon" data-kind={kind} aria-hidden="true"></span>
          <input
            id="file-link-path"
            type="text"
            spellcheck="false"
            autocomplete="off"
            placeholder={PLACEHOLDER[mode]}
            value={path}
            bind:this={pathInput}
            oninput={(event) => setPath(event.currentTarget.value)}
          />
        </div>
        {#if canBrowse}
          <button
            type="button"
            class="pn-soft-button tint browse"
            disabled={browsing}
            in:popIn={{ y: 0, scale: 0.9, duration: 260 }}
            onclick={browse}
          >
            {t("찾아보기…")}
          </button>
        {/if}
      </div>
      {#if error}
        <p class="error" role="alert" in:popIn={{ y: -4, duration: 240 }}>{error}</p>
      {:else}
        <p class="hint">{t("파일을 복사하지 않고 원래 위치를 가리키는 바로가기로 저장해요.")}</p>
      {/if}

      <label class="field-label" for="file-link-name">{t("표시 이름")}</label>
      <div class="input">
        <input
          id="file-link-name"
          type="text"
          maxlength={MAX_LINK_NAME}
          placeholder={t("비워 두면 파일이나 폴더 이름을 써요")}
          value={name}
          oninput={(event) => {
            name = event.currentTarget.value;
            nameTouched = true;
          }}
        />
        <span class="counter" class:full={nameLength >= MAX_LINK_NAME}>{nameLength} / {MAX_LINK_NAME}</span>
      </div>
    </div>

    <footer class="foot">
      <button type="button" class="pn-soft-button neutral" onclick={oncancel}>{t("취소")}</button>
      <button type="button" class="pn-soft-button primary" onclick={submit}>
        <Check size={17} strokeWidth={2.6} />
        {editing ? t("저장") : t("추가")}
      </button>
    </footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 85;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--pn-scrim);
  }

  /* 날짜 선택기와 같은 모양의 카드다. 색은 app.css의 .pn-soft에서 온다. */
  .dialog {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: min(440px, 100%);
    max-height: 100%;
    border: 1px solid var(--pn-soft-edge);
    border-radius: 24px;
    background: var(--pn-soft-card);
    box-shadow: var(--pn-soft-shadow);
    color: var(--pn-text);
    font-family: var(--pn-font);
    overflow: auto;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 18px 16px 6px 20px;
  }

  .head-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: var(--pn-soft-tint);
    color: var(--pn-accent-strong);
  }

  h2 {
    margin: 0;
    color: var(--pn-soft-ink);
    font-size: 18px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  /* 날짜 선택기의 달 넘김 단추와 같은 모양이다. */
  .close {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-left: auto;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: color-mix(in srgb, var(--pn-accent-soft) 56%, var(--pn-surface));
    color: var(--pn-text-subtle);
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .close > :global(svg) {
    transition: scale 300ms var(--pn-ease-spring);
  }

  .close:hover {
    background: var(--pn-soft-hover);
    color: var(--pn-accent-text);
  }

  .close:hover > :global(svg) {
    scale: 1.12;
  }

  .close:active > :global(svg) {
    scale: 0.86;
  }

  .close:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 2px;
  }

  .body {
    padding: 14px 20px 16px;
  }

  /* 탭: 날짜 선택기의 요일 띠 같은 옅은 띠 위에서 고른 탭으로 카드 색 조각이 미끄러진다. */
  .tabs {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2px;
    margin-bottom: 16px;
    padding: 4px;
    border-radius: 14px;
    background: var(--pn-soft-tint);
  }

  .indicator {
    position: absolute;
    top: 4px;
    left: 0;
    height: calc(100% - 8px);
    border-radius: 10px;
    background: var(--pn-surface);
    box-shadow: 0 2px 6px color-mix(in srgb, var(--pn-accent) 16%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 240ms var(--pn-ease-soft);
  }

  .tab {
    position: relative;
    z-index: 1;
    height: 34px;
    padding: 0 6px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition: color 200ms var(--pn-ease-soft);
  }

  .tab[aria-selected="true"] {
    color: var(--pn-accent-text);
    font-weight: 700;
  }

  .tab:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 1px;
  }

  .tab-content {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .tab:not([aria-selected="true"]):hover .tab-content {
    scale: 1.06;
  }

  .tab:active .tab-content {
    scale: 0.92;
  }

  /* 좁은 메모 창에서는 아이콘을 빼고 글자 길이에 맞춰 칸을 나눈다. 탭 이름이 두 줄로 꺾이지 않는다. */
  @media (max-width: 460px) {
    .tabs {
      grid-template-columns: repeat(4, auto);
    }

    .tab {
      padding: 0 4px;
      font-size: 12.5px;
    }

    .tab-content > :global(svg) {
      display: none;
    }
  }

  .field-label {
    display: block;
    margin: 0 0 7px 2px;
    color: var(--pn-soft-ink);
    font-size: 13px;
    font-weight: 700;
  }

  .path-row {
    display: flex;
    gap: 8px;
  }

  /* 입력 칸은 날짜 칸처럼 테두리가 옅은 둥근 칸이다. 포커스는 고른 날짜의 둘레처럼 옅은 테를 두른다. */
  .input {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 40px;
    padding: 0 12px;
    border: 1px solid var(--pn-soft-divider);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 240ms var(--pn-ease-soft);
  }

  .input:focus-within {
    border-color: var(--pn-accent-line);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--pn-accent) 22%, var(--pn-surface));
  }

  .input.invalid {
    border-color: var(--pn-danger);
    box-shadow: 0 0 0 4px var(--pn-danger-soft);
  }

  .input input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 14px;
  }

  .input input::placeholder {
    color: var(--pn-text-secondary);
  }

  .kind-icon {
    flex: none;
    width: 17px;
    height: 17px;
    background: var(--pn-text-subtle);
    mask: var(--pn-icon-file) center / contain no-repeat;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .kind-icon[data-kind="folder"] {
    mask-image: var(--pn-icon-folder);
  }

  .kind-icon[data-kind="network"] {
    mask-image: var(--pn-icon-network);
  }

  .input:focus-within .kind-icon {
    background: var(--pn-accent-strong);
  }

  .browse {
    flex: none;
    height: 40px;
    padding: 0 14px;
    font-size: 13.5px;
  }

  /* 글자 수는 날짜 선택기의 D-day처럼 알약에 담는다. */
  .counter {
    flex: none;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--pn-soft-tint);
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .counter.full {
    background: var(--pn-soft-badge);
    color: var(--pn-soft-ink);
    font-weight: 700;
  }

  /* 안내와 오류는 두 줄까지 같은 높이를 차지한다. 오류가 나타나도 아래 칸이 밀리지 않는다. */
  .hint,
  .error {
    min-height: calc(2 * 1.45em);
    margin: 7px 2px 16px;
    font-size: 12.5px;
    line-height: 1.45;
    text-wrap: pretty;
  }

  .hint {
    color: var(--pn-text-subtle);
  }

  .error {
    color: var(--pn-danger);
  }

  /* 날짜 선택기의 아래 단추 줄과 같다. 옅은 선 아래에 취소와 주 동작을 둔다. */
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    margin: 0 20px;
    padding: 12px 0 18px;
    border-top: 1px solid var(--pn-soft-divider);
  }

  .foot .pn-soft-button {
    min-width: 84px;
    height: 34px;
  }
</style>
