<!-- 한 버전의 패치노트를 보여 주는 창이다. GitHub의 릴리스에 적은 글을 읽어 온다. -->
<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { describeError } from "../ipc/notes";
  import { getReleaseNotes, openReleasePage } from "../ipc/update";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";
  import { parsePatchNotes, type NoteBlock } from "./patchNotes";

  let {
    version = null,
    onclose,
  }: {
    /** 보여 줄 버전이다. 없으면 지금 쓰는 버전이다. */
    version?: string | null;
    onclose: () => void;
  } = $props();

  let blocks = $state.raw<NoteBlock[] | null>(null);
  let shown = $state<string | null>(null);
  let error = $state<string | null>(null);
  let dialog: HTMLElement;

  async function load(): Promise<void> {
    error = null;
    blocks = null;
    try {
      const notes = await getReleaseNotes(version);
      shown = notes.version;
      // 첫 줄의 큰 제목은 창의 제목과 같으므로 뺀다.
      const parsed = parsePatchNotes(notes.text);
      blocks = parsed[0]?.kind === "heading" && parsed[0].level === 1 ? parsed.slice(1) : parsed;
    } catch (cause) {
      error = describeError(cause);
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    } else if (event.key === "Tab") {
      // 포커스가 창 밖으로 나가지 않게 한다.
      const stops = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']")];
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    }
  }

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.focus();
    window.addEventListener("keydown", onKeydown, true);
    void load();
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class="backdrop"
  data-patch-notes
  in:fadeSoft={{ duration: 200 }}
  out:fadeSoft
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="dialog"
    bind:this={dialog}
    tabindex="-1"
    role="dialog"
    aria-modal="true"
    aria-labelledby="patch-notes-title"
    in:popIn={{ y: 12, scale: 0.94, duration: 320 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header>
      <h2 id="patch-notes-title">{shown ?? version ? `v${shown ?? version} 패치노트` : "패치노트"}</h2>
      <button type="button" class="pn-icon-button" aria-label="닫기" onclick={onclose}><X size={16} /></button>
    </header>
    <!-- 긴 패치노트를 키보드로 넘길 수 있게 포커스를 받는다. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="content" tabindex="0" role="document">
      {#if error}
        <p class="failed" role="alert">{error}</p>
      {:else if blocks === null}
        <p class="waiting">패치노트를 불러오고 있어요</p>
      {:else}
        {#each blocks as block, index (index)}
          {#if block.kind === "rule"}
            <hr />
          {:else}
            <svelte:element
              this={block.kind === "heading" ? (block.level === 3 ? "h4" : "h3") : block.kind === "item" ? "div" : "p"}
              class={block.kind}
            >
              {#each block.spans as span, at (at)}
                {#if span.kind === "bold"}<strong>{span.text}</strong>{:else if span.kind === "code"}<code>{span.text}</code>{:else}{span.text}{/if}
              {/each}
            </svelte:element>
          {/if}
        {/each}
      {/if}
    </div>
    <footer>
      {#if error}
        <button type="button" class="pn-button" onclick={() => void load()}>다시 불러오기</button>
      {/if}
      <button type="button" class="pn-button" onclick={() => void openReleasePage(shown ?? version).catch(() => {})}>
        브라우저에서 보기
      </button>
      <button type="button" class="pn-button pn-button-primary" onclick={onclose}>닫기</button>
    </footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--pn-scrim);
  }

  .dialog {
    display: flex;
    flex-direction: column;
    width: min(520px, 100%);
    max-height: min(640px, 100%);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    outline: 0;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 12px 22px;
  }

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }

  .content {
    flex: 1;
    min-height: 120px;
    overflow-y: auto;
    padding: 0 22px 8px;
    outline: 0;
    line-height: 1.65;
    user-select: text;
  }

  .content :global(h3) {
    margin: 18px 0 6px;
    font-size: 15px;
    font-weight: 700;
  }

  .content :global(h4) {
    margin: 14px 0 4px;
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 700;
  }

  .content :global(p) {
    margin: 0 0 8px;
    text-wrap: pretty;
  }

  .content :global(.item) {
    position: relative;
    margin: 2px 0;
    padding-left: 16px;
    text-wrap: pretty;
  }

  .content :global(.item)::before {
    content: "";
    position: absolute;
    top: 0.7em;
    left: 4px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--pn-text-subtle);
  }

  .content :global(code) {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--pn-surface-sunken, var(--pn-border));
    font-size: 0.92em;
  }

  hr {
    height: 1px;
    margin: 16px 0;
    border: 0;
    background: var(--pn-border);
  }

  .waiting,
  .failed {
    margin: 32px 0;
    color: var(--pn-text-subtle);
    text-align: center;
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 18px 16px;
  }

  footer .pn-button {
    height: 34px;
    padding: 0 14px;
  }
</style>
