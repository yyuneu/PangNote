<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { EXTRA_SHORTCUTS, HELP_ITEMS, type HelpItem } from "../help/items";

  let { onclose }: { onclose: () => void } = $props();

  interface Marker {
    item: HelpItem;
    number: number;
    left: number;
    top: number;
    width: number;
    height: number;
    /** 번호 표시를 버튼의 위쪽에 둘지 아래쪽에 둘지다. */
    badgeAbove: boolean;
  }

  const SPOTLIGHT_PADDING = 4;
  /** 번호 표시가 차지하는 높이다. 카드가 버튼과 번호를 가리지 않도록 이만큼 띄운다. */
  const BADGE_SPACE = 36;
  const MIN_EDGE_SPACE = 24;

  let dialog: HTMLElement;
  let confirmButton: HTMLButtonElement;
  let markers = $state<Marker[]>([]);
  let viewport = $state({ width: 0, height: 0 });
  /** 버튼이 모여 있는 위아래 영역이다. 카드는 이 영역을 피해 그 사이에 놓인다. */
  let reserved = $state({ top: MIN_EDGE_SPACE, bottom: MIN_EDGE_SPACE });
  /** 목록에서 가리킨 항목이다. 해당 버튼의 강조 표시를 키운다. */
  let activeTarget = $state<string | null>(null);

  /** 현재 창에 보이는 버튼만 찾아 위치를 계산한다. */
  function measure(): void {
    viewport = { width: window.innerWidth, height: window.innerHeight };
    const found: Marker[] = [];
    for (const item of HELP_ITEMS) {
      const element = document.querySelector<HTMLElement>(`[data-help="${item.target}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      found.push({
        item,
        number: found.length + 1,
        left: rect.left - SPOTLIGHT_PADDING,
        top: rect.top - SPOTLIGHT_PADDING,
        width: rect.width + SPOTLIGHT_PADDING * 2,
        height: rect.height + SPOTLIGHT_PADDING * 2,
        badgeAbove: rect.top > window.innerHeight / 2,
      });
    }
    markers = found;

    let top = MIN_EDGE_SPACE;
    let bottom = MIN_EDGE_SPACE;
    for (const marker of found) {
      if (marker.badgeAbove) {
        bottom = Math.max(bottom, window.innerHeight - marker.top + BADGE_SPACE);
      } else {
        top = Math.max(top, marker.top + marker.height + BADGE_SPACE);
      }
    }
    reserved = { top, bottom };
  }

  function focusableElements(): HTMLElement[] {
    return Array.from(dialog.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])"));
  }

  // 포커스가 어디에 있든 동작하도록 창에서 키 입력을 받는다.
  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onclose();
      return;
    }
    if (event.key !== "Tab") return;
    // 포커스가 안내 밖으로 나가지 않도록 처음과 끝을 잇는다.
    const focusable = focusableElements();
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = document.activeElement;
    const inside = current instanceof HTMLElement && focusable.includes(current);
    if (event.shiftKey && (!inside || current === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (!inside || current === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    measure();
    confirmButton.focus();
    window.addEventListener("keydown", onKeydown, true);
    // 창 크기, 서체 적용, 화면 구성의 변화로 버튼의 위치가 달라지면 다시 계산한다.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    for (const target of document.querySelectorAll("[data-help]")) observer.observe(target);
    void document.fonts.ready.then(measure);
    // 안내가 열린 뒤에 화면에 나타나는 버튼도 표시한다. 안내 자신의 변화에는 반응하지 않도록 앱 화면만 본다.
    const appRoot = document.querySelector("main");
    const mutations = new MutationObserver(measure);
    if (appRoot) mutations.observe(appRoot, { childList: true, subtree: true });
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      observer.disconnect();
      mutations.disconnect();
      previousFocus?.focus();
    };
  });
</script>

<div
  class="overlay"
  role="dialog"
  aria-modal="true"
  aria-labelledby="help-title"
  tabindex="-1"
  style:padding-top="{reserved.top}px"
  style:padding-bottom="{reserved.bottom}px"
  bind:this={dialog}
>
  <!-- 버튼이 있는 자리만 뚫어 둔 반투명 막이다. 막을 누르면 닫힌다. -->
  <svg class="scrim" width={viewport.width} height={viewport.height} aria-hidden="true" onclick={onclose}>
    <defs>
      <mask id="help-spotlight">
        <rect width="100%" height="100%" fill="#fff" />
        {#each markers as marker (marker.item.target)}
          <rect x={marker.left} y={marker.top} width={marker.width} height={marker.height} rx="10" fill="#000" />
        {/each}
      </mask>
    </defs>
    <rect width="100%" height="100%" mask="url(#help-spotlight)" />
  </svg>

  {#each markers as marker, index (marker.item.target)}
    <div
      class="ring"
      class:active={activeTarget === marker.item.target}
      style:left="{marker.left}px"
      style:top="{marker.top}px"
      style:width="{marker.width}px"
      style:height="{marker.height}px"
      style:--delay="{index * 28}ms"
      aria-hidden="true"
    >
      <span class="badge" class:above={marker.badgeAbove}>{marker.number}</span>
    </div>
  {/each}

  <section class="card">
    <header>
      <h2 id="help-title">사용법</h2>
      <button type="button" class="pn-icon-button" aria-label="닫기" onclick={onclose}>
        <X size={18} />
      </button>
    </header>

    <div class="content">
      {#if markers.length > 0}
        <p class="lead">화면의 번호가 가리키는 버튼이에요.</p>
        <ol class="items">
          {#each markers as marker (marker.item.target)}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li
              onmouseenter={() => (activeTarget = marker.item.target)}
              onmouseleave={() => (activeTarget = null)}
            >
              <span class="number">{marker.number}</span>
              <div class="text">
                <strong>{marker.item.name}</strong>
                <span>{marker.item.description}</span>
              </div>
              {#if marker.item.keys}
                <span class="keys">
                  {#each marker.item.keys as keyName (keyName)}<kbd class="pn-kbd">{keyName}</kbd>{/each}
                </span>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}

      <h3>그 밖의 단축키</h3>
      <dl class="shortcuts">
        {#each EXTRA_SHORTCUTS as shortcut (shortcut.name)}
          <div>
            <dt>{shortcut.name}</dt>
            <dd>
              {#each shortcut.keys as keyName (keyName)}<kbd class="pn-kbd">{keyName}</kbd>{/each}
            </dd>
          </div>
        {/each}
      </dl>
    </div>

    <footer>
      <span class="hint">물음표 버튼이나 <kbd class="pn-kbd">F1</kbd>로 언제든 다시 볼 수 있어요.</span>
      <button type="button" class="pn-button-primary" bind:this={confirmButton} onclick={onclose}>
        알겠어요
      </button>
    </footer>
  </section>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    padding: 24px 16px;
    outline: 0;
  }

  .scrim {
    position: absolute;
    inset: 0;
    fill: rgba(46, 38, 64, 0.62);
    animation: fade 180ms var(--pn-ease-out) both;
  }

  .ring {
    position: absolute;
    border: 2px solid #ffffff;
    border-radius: 10px;
    box-shadow: 0 0 0 0 rgba(155, 126, 219, 0);
    pointer-events: none;
    animation: ring-in 320ms var(--pn-ease-out) both;
    animation-delay: var(--delay);
    transition: box-shadow 160ms var(--pn-ease-out);
  }

  .ring.active {
    box-shadow: 0 0 0 5px rgba(200, 182, 230, 0.75);
  }

  .badge {
    position: absolute;
    left: 50%;
    top: calc(100% + 6px);
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    margin-left: -10px;
    border-radius: 50%;
    background: var(--pn-accent-strong);
    box-shadow: 0 2px 6px rgba(46, 38, 64, 0.35);
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
  }

  .badge.above {
    top: auto;
    bottom: calc(100% + 6px);
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(520px, 100%);
    max-height: 100%;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
    animation: card-in 260ms var(--pn-ease-out) both;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 8px 24px;
  }

  h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
  }

  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 24px 8px;
  }

  .lead {
    margin: 0 0 8px;
    color: var(--pn-text-subtle);
    font-size: 13px;
  }

  .items {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .items li {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 -8px;
    padding: 6px 8px;
    border-radius: var(--pn-radius-sm);
    transition: background-color 140ms var(--pn-ease-out);
  }

  .items li:hover {
    background: var(--pn-hover);
  }

  .number {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-size: 12px;
    font-weight: 700;
  }

  .text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .text strong {
    font-weight: 600;
  }

  .text span {
    color: var(--pn-text-subtle);
    font-size: 13px;
    text-wrap: pretty;
  }

  .keys,
  dd {
    display: inline-flex;
    flex: none;
    gap: 4px;
  }

  h3 {
    margin: 20px 0 8px;
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
  }

  .shortcuts {
    display: grid;
    gap: 6px;
    margin: 0;
  }

  .shortcuts div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  dt {
    font-size: 13px;
  }

  dd {
    margin: 0;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 24px 20px;
    border-top: 1px solid var(--pn-border);
  }

  .hint {
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.98);
    }
  }

  @keyframes ring-in {
    from {
      opacity: 0;
      transform: scale(1.25);
    }
  }
</style>
