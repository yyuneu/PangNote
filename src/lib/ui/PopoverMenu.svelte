<script lang="ts">
  import type { Snippet } from "svelte";

  import { popIn, popOut } from "../motion/transitions";

  let {
    open = $bindable(false),
    placement = "below",
    label,
    children,
  }: {
    open?: boolean;
    /** 메뉴를 여는 버튼의 아래에 둘지 위에 둘지다. */
    placement?: "below" | "above";
    label: string;
    children: Snippet;
  } = $props();

  let menu = $state<HTMLElement | null>(null);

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
      open = false;
    }
  }

  // 메뉴 안의 항목을 누르면 닫는다. 색상처럼 연속으로 고르는 항목은 `data-keep-open`으로 예외를 둔다.
  function onMenuClick(event: MouseEvent): void {
    const item = (event.target as HTMLElement).closest("button");
    if (item && !item.hasAttribute("data-keep-open")) open = false;
  }
</script>

<svelte:window onpointerdowncapture={onWindowPointerDown} onkeydowncapture={onWindowKeydown} />

{#if open}
  <!-- 메뉴 항목의 클릭을 한곳에서 받아 메뉴를 닫는다. 키보드 조작은 각 항목의 버튼이 받는다. -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="menu"
    class:above={placement === "above"}
    role="menu"
    aria-label={label}
    tabindex="-1"
    bind:this={menu}
    onclick={onMenuClick}
    in:popIn={{ y: placement === "above" ? 6 : -6, scale: 0.9, origin: placement === "above" ? "bottom right" : "top right" }}
    out:popOut={{ y: placement === "above" ? 4 : -4, scale: 0.94, origin: placement === "above" ? "bottom right" : "top right" }}
  >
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
    transition:
      background-color 200ms var(--pn-ease-soft),
      translate 300ms var(--pn-ease-spring);
  }

  /* 올린 항목이 살짝 옆으로 나온다. */
  .menu :global(.menu-item:hover:not(:disabled)) {
    background: var(--pn-hover);
    translate: 3px 0;
  }

  .menu :global(.menu-item:active:not(:disabled)) {
    translate: 1px 0;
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

  .menu :global(.menu-label) {
    padding: 4px 10px 6px;
    color: var(--pn-text-subtle);
    font-size: 12px;
    font-weight: 600;
  }

</style>
