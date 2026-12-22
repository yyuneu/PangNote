<!-- 한 버전의 패치노트를 보여 주는 창이다. GitHub의 릴리스에 적은 글을 읽어 온다. -->
<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { appInfo, describeError } from "../ipc/notes";
  import { getReleaseImage, getReleaseNotes, openReleasePage } from "../ipc/update";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";
  import { parsePatchNotes, withoutInstallerGuide, type NoteBlock } from "./patchNotes";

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
  /** 스토어판인지다. 설치 파일의 안내와 받는 곳을 보이지 않는다. 알기 전에는 `null`이다. */
  let store = $state<boolean | null>(null);
  const origin = appInfo().then(
    (info) => (store = info.store),
    () => (store = false),
  );
  /** 받아 온 이미지다. 주소마다 화면에 그릴 주소를 둔다. 받는 중이면 없고, 받지 못했으면 `null`이다. */
  let pictures = $state<Record<string, string | null>>({});
  /** 지금 불러오는 차례다. 다시 불러오면 앞의 차례가 받은 이미지는 버린다. */
  let round = 0;
  let dialog: HTMLElement;

  /** 받아 둔 이미지를 메모리에서 지운다. */
  function dropPictures(): void {
    for (const shownUrl of Object.values(pictures)) if (shownUrl) URL.revokeObjectURL(shownUrl);
    pictures = {};
  }

  /** 패치노트의 이미지를 받아 온다. 앱에 저장하지 않고 창을 닫으면 지운다. 글은 이미지를 기다리지 않고 먼저 보인다. */
  function loadPictures(found: NoteBlock[], mine: number): void {
    const urls = new Set(found.flatMap((block) => (block.kind === "image" ? [block.url] : [])));
    for (const url of urls) {
      void getReleaseImage(url).then(
        (bytes) => {
          const shownUrl = URL.createObjectURL(new Blob([bytes]));
          if (mine === round) pictures[url] = shownUrl;
          else URL.revokeObjectURL(shownUrl);
        },
        () => {
          if (mine === round) pictures[url] = null;
        },
      );
    }
  }

  async function load(): Promise<void> {
    error = null;
    blocks = null;
    const mine = ++round;
    dropPictures();
    try {
      const notes = await getReleaseNotes(version);
      shown = notes.version;
      // 첫 줄의 큰 제목은 창의 제목과 같으므로 뺀다.
      const read = parsePatchNotes(notes.text);
      const parsed = (await origin) ? withoutInstallerGuide(read) : read;
      if (mine !== round) return;
      blocks = parsed[0]?.kind === "heading" && parsed[0].level === 1 ? parsed.slice(1) : parsed;
      loadPictures(blocks, mine);
    } catch (cause) {
      if (mine === round) error = describeError(cause);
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
      round += 1;
      dropPictures();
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
      <h2 id="patch-notes-title">{shown ?? version ? t("v{0} 패치노트", shown ?? version) : t("패치노트")}</h2>
      <button type="button" class="pn-icon-button" aria-label={t("닫기")} onclick={onclose}><X size={16} /></button>
    </header>
    <!-- 긴 패치노트를 키보드로 넘길 수 있게 포커스를 받는다. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="content" tabindex="0" role="document">
      {#if error}
        <p class="failed" role="alert">{error}</p>
      {:else if blocks === null}
        <p class="waiting">{t("패치노트를 불러오고 있어요.")}</p>
      {:else}
        {#each blocks as block, index (index)}
          {#if block.kind === "rule"}
            <hr />
          {:else if block.kind === "image"}
            <!-- 받지 못한 이미지는 자리를 두지 않는다. 받는 동안은 옅은 자리를 보인다. -->
            {@const picture = pictures[block.url]}
            {#if picture}
              <img class="picture" src={picture} alt={block.alt} draggable="false" in:fadeSoft={{ duration: 240 }} />
            {:else if picture === undefined}
              <div class="picture waiting-picture" aria-hidden="true"></div>
            {/if}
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
        <button type="button" class="pn-button" onclick={() => void load()}>{t("다시 불러오기")}</button>
      {/if}
      {#if store === false}
        <button type="button" class="pn-button" onclick={() => void openReleasePage(shown ?? version).catch(() => {})}>
          {t("브라우저에서 보기")}
        </button>
      {/if}
      <button type="button" class="pn-button-primary" onclick={onclose}>{t("닫기")}</button>
    </footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: grid;
    /* 줄의 높이를 창 안으로 묶는다. 묶지 않으면 긴 글과 이미지의 높이만큼 줄이 커져 창이 화면 아래로 밀린다. */
    grid-template-rows: minmax(0, 1fr);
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

  /* 바뀐 화면을 보여 주는 이미지다. 창의 폭을 넘지 않는다. */
  .picture {
    display: block;
    box-sizing: border-box;
    max-width: 100%;
    height: auto;
    margin: 10px 0 14px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md, 10px);
  }

  .waiting-picture {
    height: 140px;
    border-style: dashed;
    background: var(--pn-hover);
    animation: picture-wait 1.2s var(--pn-ease-soft) infinite alternate;
  }

  @keyframes picture-wait {
    from {
      opacity: 0.45;
    }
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

  footer .pn-button,
  footer .pn-button-primary {
    height: 34px;
    padding: 0 14px;
  }
</style>
