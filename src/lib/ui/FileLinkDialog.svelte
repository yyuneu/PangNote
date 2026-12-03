<script lang="ts" module>
  /** 대화 상자의 탭이다. 직접 입력은 경로를 보고 종류를 짐작한다. */
  export type LinkMode = "file" | "folder" | "network" | "direct";
</script>

<script lang="ts">
  import FileText from "@lucide/svelte/icons/file-text";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import Network from "@lucide/svelte/icons/network";
  import Pencil from "@lucide/svelte/icons/pencil";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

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
    { id: "file", label: "파일", icon: FileText },
    { id: "folder", label: "폴더", icon: FolderIcon },
    { id: "network", label: "네트워크", icon: Network },
    { id: "direct", label: "직접 입력", icon: Pencil },
  ] as const;

  const PLACEHOLDER: Record<LinkMode, string> = {
    file: "D:\\문서\\보고서.pdf",
    folder: "D:\\프로젝트\\자료",
    network: "\\\\NAS\\공유\\문서",
    direct: "D:\\폴더\\파일.pdf 또는 \\\\192.168.0.10\\공유",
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
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="file-link-title"
    in:popIn={{ y: 12, scale: 0.94, duration: 340 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header class="head">
      <FolderIcon size={20} />
      <h2 id="file-link-title">{editing ? "파일/폴더 링크 수정" : "파일/폴더 링크 추가"}</h2>
      <button type="button" class="pn-icon-button close" aria-label="닫기" onclick={oncancel}>
        <X size={18} />
      </button>
    </header>

    <div class="body">
      <div class="tabs" role="tablist" aria-label="링크 종류" bind:this={tabs}>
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

      <label class="field-label" for="file-link-path">경로</label>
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
            class="pn-button browse"
            disabled={browsing}
            in:popIn={{ y: 0, scale: 0.9, duration: 260 }}
            onclick={browse}
          >
            찾아보기…
          </button>
        {/if}
      </div>
      {#if error}
        <p class="error" role="alert" in:popIn={{ y: -4, duration: 240 }}>{error}</p>
      {:else}
        <p class="hint">파일을 복사하지 않고 원래 위치를 가리키는 바로가기로 저장해요.</p>
      {/if}

      <label class="field-label" for="file-link-name">표시 이름</label>
      <div class="input">
        <input
          id="file-link-name"
          type="text"
          maxlength={MAX_LINK_NAME}
          placeholder="비워 두면 파일이나 폴더 이름을 써요"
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
      <button type="button" class="pn-button" onclick={oncancel}>취소</button>
      <button type="button" class="pn-button-primary submit" onclick={submit}>{editing ? "저장" : "추가"}</button>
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

  .dialog {
    display: flex;
    flex-direction: column;
    width: min(460px, 100%);
    max-height: 100%;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
    overflow: auto;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 16px 14px 14px 20px;
    border-bottom: 1px solid var(--pn-border);
    color: var(--pn-accent-strong);
  }

  h2 {
    margin: 0;
    color: var(--pn-text);
    font-size: 16.5px;
    font-weight: 700;
  }

  .close {
    margin-left: auto;
  }

  .body {
    padding: 16px 20px 6px;
  }

  /* 탭: 고른 탭으로 메모 색의 옅은 바탕이 미끄러지듯 옮겨 간다. */
  .tabs {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2px;
    margin-bottom: 16px;
    padding: 3px;
    border: 1px solid var(--pn-border);
    border-radius: 12px;
  }

  .indicator {
    position: absolute;
    top: 3px;
    left: 0;
    height: calc(100% - 6px);
    border-radius: 9px;
    background: var(--pn-accent-soft);
    opacity: 0;
    pointer-events: none;
    transition: opacity 240ms var(--pn-ease-soft);
  }

  .tab {
    position: relative;
    z-index: 1;
    height: 36px;
    padding: 0 6px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13.5px;
    cursor: pointer;
    transition: color 200ms var(--pn-ease-soft);
  }

  .tab[aria-selected="true"] {
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .tab-content {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .tab:not([aria-selected="true"]):hover .tab-content {
    scale: 1.06;
  }

  .tab:active .tab-content {
    scale: 0.92;
  }

  .field-label {
    display: block;
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
  }

  .path-row {
    display: flex;
    gap: 8px;
  }

  .input {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 40px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: var(--pn-surface);
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .input:focus-within {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .input.invalid {
    border-color: var(--pn-danger);
  }

  .input input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: inherit;
    font-size: 14px;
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
  }

  .counter {
    flex: none;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    transition: color 200ms var(--pn-ease-soft);
  }

  .counter.full {
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .hint,
  .error {
    min-height: 18px;
    margin: 6px 2px 16px;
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

  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 14px 20px 18px;
  }

  .foot .pn-button,
  .submit {
    min-width: 92px;
    height: 38px;
    padding: 0 18px;
  }
</style>
