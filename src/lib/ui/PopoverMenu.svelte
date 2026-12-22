<script lang="ts">
  import { tick, type Snippet } from "svelte";

  import { popIn, popOut } from "../motion/transitions";

  let {
    open = $bindable(false),
    placement = "below",
    align = "end",
    label,
    children,
  }: {
    open?: boolean;
    /** 메뉴를 여는 버튼의 아래에 둘지 위에 둘지다. */
    placement?: "below" | "above";
    /** 메뉴의 어느 쪽 끝을 기준 요소에 맞출지다. `end`면 오른쪽 끝을 맞추고 왼쪽으로 펼친다. `start`면 그 반대다. */
    align?: "end" | "start";
    label: string;
    children: Snippet;
  } = $props();

  let menu = $state<HTMLElement | null>(null);

  /** 메뉴가 펼쳐지기 시작하는 모서리다. 기준 요소에 붙은 쪽이다. */
  const origin = $derived(`${placement === "above" ? "bottom" : "top"} ${align === "start" ? "left" : "right"}`);

  /** 강조 배경이 따라가는 항목이다. */
  const HOVER_TARGET = ".menu-item, [data-menu-hover]";
  /** 이 시간 안에 다른 항목으로 넘어가면 구분선을 건넌 것으로 보고 미끄러지게 한다. */
  const GLIDE_GRACE_MILLISECONDS = 160;

  let pill = $state<HTMLElement | null>(null);
  let hovered: HTMLElement | null = null;
  let pillVisible = false;
  let pillHiddenAt = 0;

  /** 메뉴를 열 때 포커스가 있던 요소다. 메뉴 안에 포커스를 둔 채 닫으면 여기로 돌려준다. */
  let opener: Element | null = null;
  $effect.pre(() => {
    if (open) opener ??= document.activeElement;
    else opener = null;
  });

  /** 메뉴를 닫는다. 항목의 동작이 포커스를 이미 다른 곳으로 옮겼으면 그대로 둔다. */
  function close(): void {
    if (menu?.contains(document.activeElement) && opener instanceof HTMLElement && opener.isConnected) {
      opener.focus({ preventScroll: true });
    }
    open = false;
  }

  // 메뉴를 닫으면 강조 배경의 상태를 잊는다. 다시 열 때 구석에서 미끄러져 오지 않게 한다.
  $effect(() => {
    if (open) return;
    hovered = null;
    pillVisible = false;
    pillHiddenAt = 0;
  });

  function hidePill(): void {
    if (!pill || !pillVisible) return;
    pill.style.opacity = "0";
    pillVisible = false;
    pillHiddenAt = performance.now();
    hovered = null;
  }

  /**
   * 올린 항목 뒤로 강조 배경을 옮긴다. 항목마다 배경을 따로 켜면 옮겨 갈 때 뚝뚝 끊겨 보이므로,
   * 배경 하나가 항목 사이를 미끄러지게 한다. 처음 올릴 때는 그 자리에서 나타난다.
   */
  function onMenuPointerOver(event: PointerEvent): void {
    if (!menu || !pill || event.pointerType === "touch") return;
    const item = (event.target as HTMLElement).closest<HTMLButtonElement>(HOVER_TARGET);
    if (!item || !menu.contains(item) || item.disabled) {
      hidePill();
      return;
    }
    if (item === hovered) return;
    hovered = item;

    // 메뉴가 열리며 커지는 중에도 맞도록, 변형의 영향을 받지 않는 offset으로 잰다.
    let x = 0;
    let y = 0;
    for (let node: HTMLElement | null = item; node && node !== menu; node = node.offsetParent as HTMLElement | null) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    const glide = pillVisible || performance.now() - pillHiddenAt < GLIDE_GRACE_MILLISECONDS;
    pill.style.transitionProperty = glide ? "" : "opacity";
    pill.style.translate = `${x}px ${y}px`;
    pill.style.width = `${item.offsetWidth}px`;
    pill.style.height = `${item.offsetHeight}px`;
    pill.style.opacity = "1";
    pillVisible = true;
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (!open || !menu) return;
    const target = event.target as Node;
    // 메뉴를 여는 버튼은 메뉴와 같은 부모 안에 있다. 그 버튼을 누른 경우는 버튼이 여닫는다.
    if (menu.parentElement?.contains(target)) return;
    open = false;
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  // 메뉴 안의 항목을 누르면 닫는다. 색상처럼 연속으로 고르는 항목은 `data-keep-open`으로 예외를 둔다.
  function onMenuClick(event: MouseEvent): void {
    const item = (event.target as HTMLElement).closest("button");
    if (!item) return;
    if (!item.hasAttribute("data-keep-open")) {
      close();
      return;
    }
    // 누른 항목이 메뉴의 다른 화면으로 바뀌어 사라졌으면 강조 배경이 빈자리에 남지 않게 숨긴다.
    void tick().then(() => {
      if (!item.isConnected) hidePill();
    });
  }
</script>

<svelte:window onpointerdowncapture={onWindowPointerDown} onkeydowncapture={onWindowKeydown} />

{#if open}
  <!-- 메뉴 항목의 클릭을 한곳에서 받아 메뉴를 닫는다. 키보드 조작은 각 항목의 버튼이 받는다. -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="menu"
    class:above={placement === "above"}
    class:start={align === "start"}
    role="menu"
    aria-label={label}
    tabindex="-1"
    bind:this={menu}
    onclick={onMenuClick}
    onpointerover={onMenuPointerOver}
    onpointerleave={hidePill}
    in:popIn={{ y: placement === "above" ? 6 : -6, scale: 0.9, origin }}
    out:popOut={{ y: placement === "above" ? 4 : -4, scale: 0.94, origin }}
  >
    <span class="pill" aria-hidden="true" bind:this={pill}></span>
    {@render children()}
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    min-width: 188px;
    padding: 6px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
  }

  .menu.above {
    top: auto;
    bottom: calc(100% + 6px);
  }

  .menu.start {
    right: auto;
    left: 0;
  }

  /* 올린 항목의 강조 배경이다. 하나가 항목 사이를 미끄러진다. 위치와 크기는 스크립트가 정한다. */
  .pill {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 0;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-hover);
    opacity: 0;
    pointer-events: none;
    transition:
      translate 260ms var(--pn-ease-soft),
      width 260ms var(--pn-ease-soft),
      height 260ms var(--pn-ease-soft),
      opacity 200ms var(--pn-ease-soft);
  }

  :global([data-motion="reduced"]) .pill {
    transition: none;
  }

  /* 강조 배경의 위에 그린다. */
  .menu :global(.menu-item),
  .menu :global([data-menu-hover]) {
    position: relative;
    z-index: 1;
  }

  .menu :global(.menu-item) {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text);
    font-size: 13.5px;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition: translate 300ms var(--pn-ease-spring);
  }

  /* 올린 항목이 옆으로 조금 나온다. 배경은 강조 배경이 맡는다. */
  .menu :global(.menu-item:hover:not(:disabled)) {
    translate: 3px 0;
  }

  .menu :global(.menu-item:active:not(:disabled)) {
    translate: 1px 0;
  }

  /* 옆으로 나온 만큼 왼쪽을 채운다. 없으면 왼쪽 끝에서 마우스가 항목을 벗어났다 들어오기를 반복하며 떨린다. */
  .menu :global(.menu-item:hover:not(:disabled)::after) {
    position: absolute;
    inset: 0 100% 0 -6px;
    content: "";
  }

  .menu :global(.menu-item:disabled) {
    opacity: 0.45;
    cursor: default;
  }

  .menu :global(.menu-item.danger) {
    color: var(--pn-danger);
  }

  .menu :global(.menu-separator) {
    height: 1px;
    margin: 6px 4px;
    background: var(--pn-border);
  }

  /* 항목의 오른쪽에 지금 값을 흐리게 보인다. 길면 줄인다. */
  .menu :global(.menu-value) {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-align: right;
    text-overflow: ellipsis;
  }

  /* 메뉴 안에서 화면을 바꿔 보일 때 한 화면을 감싼다. */
  .menu :global(.menu-page) {
    display: flex;
    flex-direction: column;
  }

  .menu :global(.menu-label) {
    padding: 4px 10px 6px;
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-weight: 600;
  }

</style>
