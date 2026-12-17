<script lang="ts" generics="T extends string | number">
  import Check from "@lucide/svelte/icons/check";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import { tick, type Snippet } from "svelte";

  import { popIn, popOut } from "../motion/transitions";

  let {
    options,
    value,
    labelledby,
    disabled = false,
    icon,
    compact = false,
    onchange,
  }: {
    /** `note`는 목록에서만 항목의 오른쪽에 보이는 덧붙임이다. 칸에는 `label`만 보인다. */
    options: readonly { value: T; label: string; note?: string }[];
    value: T;
    /** 칸의 이름이 적힌 요소의 id다. 화면 읽기 프로그램이 이름과 고른 값을 함께 읽는다. */
    labelledby: string;
    disabled?: boolean;
    /** 칸의 앞에 놓는 아이콘이다. */
    icon?: Snippet;
    /** 제목 줄에 놓는 작은 칸이다. 테두리가 없고 내용만큼만 자리를 쓴다. 목록은 항목의 글자가 다 보이는 너비로 연다. */
    compact?: boolean;
    onchange: (value: T) => void;
  } = $props();

  /** 창의 가장자리와 목록 사이에 두는 간격이다. */
  const EDGE = 8;
  /** 칸과 목록 사이의 간격이다. */
  const GAP = 6;
  /** 항목 한 줄의 높이, 목록의 위아래 여백과 테두리의 합이다. CSS와 같은 값이다. 목록을 놓을 자리를 열기 전에 계산한다. */
  const ROW = 34;
  const FRAME = 14;
  const MAX_HEIGHT = 250;

  const uid = $props.id();

  let open = $state(false);
  /** 목록을 칸의 위에 두는지다. 아래가 좁을 때다. */
  let above = $state(false);
  let box = $state({ left: 0, width: 0, offset: 0, height: MAX_HEIGHT });
  let field: HTMLElement;
  let trigger: HTMLButtonElement;
  let list = $state<HTMLElement | null>(null);

  const current = $derived(options.find((option) => option.value === value));
  /** 덧붙임이 있는 목록인지다. 칸보다 넓어질 수 있고 덧붙임의 자리를 줄마다 맞춘다. */
  const noted = $derived(options.some((option) => option.note !== undefined));

  /**
   * 목록을 칸의 아래에 연다. 아래가 좁으면 위에 연다.
   * 스크롤되는 대화 상자 안에서도 잘리지 않도록 창을 기준으로 놓는다.
   */
  async function show(): Promise<void> {
    const anchor = trigger.getBoundingClientRect();
    const wanted = Math.min(options.length * ROW + FRAME, MAX_HEIGHT);
    const below = window.innerHeight - EDGE - anchor.bottom - GAP;
    const room = anchor.top - GAP - EDGE;
    above = below < wanted && room > below;
    box = {
      left: anchor.left,
      width: anchor.width,
      offset: above ? window.innerHeight - anchor.top + GAP : anchor.bottom + GAP,
      height: Math.max(ROW + FRAME, Math.min(wanted, above ? room : below)),
    };
    open = true;
    await tick();
    // 칸보다 넓어진 목록이 창의 오른쪽을 넘으면 넘은 만큼 왼쪽으로 옮긴다.
    const over = list ? box.left + list.offsetWidth - (window.innerWidth - EDGE) : 0;
    if (over > 0) box = { ...box, left: Math.max(EDGE, box.left - over) };
    const chosen = list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>("[role=option]");
    chosen?.scrollIntoView({ block: "nearest" });
    chosen?.focus({ preventScroll: true });
  }

  function hide(refocus: boolean): void {
    if (!open) return;
    open = false;
    if (refocus) trigger.focus();
  }

  function choose(next: T): void {
    hide(true);
    if (next !== value) onchange(next);
  }

  function onTriggerKeydown(event: KeyboardEvent): void {
    if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    void show();
  }

  function onListKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      // 전파를 막아 바깥의 대화 상자가 함께 닫히지 않게 한다.
      event.preventDefault();
      event.stopPropagation();
      hide(true);
      return;
    }
    if (event.key === "Tab") {
      // 칸으로 포커스를 돌려준 뒤 닫는다. Tab은 칸의 다음 자리로 이어진다.
      hide(true);
      return;
    }
    const items = [...(list?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "ArrowDown"
        ? Math.min(items.length - 1, index + 1)
        : event.key === "ArrowUp"
          ? Math.max(0, index - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (open && !field.contains(event.target as Node)) hide(false);
  }

  /** 대화 상자를 스크롤하면 목록이 칸에서 떨어진다. 목록 안의 스크롤이 아니면 닫는다. */
  function onWindowScroll(event: Event): void {
    if (open && !list?.contains(event.target as Node)) hide(false);
  }
</script>

<svelte:window
  onpointerdowncapture={onWindowPointerDown}
  onscrollcapture={onWindowScroll}
  onresize={() => hide(false)}
/>

<!--
  여럿 가운데 하나를 고르는 칸이다. 운영체제의 선택 상자는 펼쳐지는 목록의 모양과 움직임을 바꿀 수 없어 직접 그린다.
  목록은 칸에서 펼쳐지며 나타나고, 방향키와 Home, End로 옮기고 Enter로 고른다.
-->
<div class="field" class:compact bind:this={field}>
  <button
    type="button"
    class="trigger"
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={`${uid}-list`}
    aria-labelledby={`${labelledby} ${uid}-value`}
    {disabled}
    bind:this={trigger}
    onclick={() => (open ? hide(false) : void show())}
    onkeydown={onTriggerKeydown}
  >
    {#if icon}<span class="icon">{@render icon()}</span>{/if}
    <span class="value" id={`${uid}-value`}>{current?.label ?? ""}</span>
    <span class="chevron"><ChevronDown size={15} /></span>
  </button>

  {#if open}
    <div
      class="list"
      id={`${uid}-list`}
      role="listbox"
      tabindex="-1"
      aria-labelledby={labelledby}
      data-popover
      bind:this={list}
      style:left={`${box.left}px`}
      style:width={noted || compact ? "max-content" : `${box.width}px`}
      style:min-width={`${box.width}px`}
      style:max-height={`${box.height}px`}
      style:top={above ? undefined : `${box.offset}px`}
      style:bottom={above ? `${box.offset}px` : undefined}
      onkeydown={onListKeydown}
      in:popIn={{ y: above ? 6 : -6, scale: 0.96, duration: 240, origin: above ? "bottom center" : "top center" }}
      out:popOut={{ y: above ? 4 : -4, scale: 0.97, origin: above ? "bottom center" : "top center" }}
    >
      {#each options as option (option.value)}
        <button
          type="button"
          class="option"
          role="option"
          aria-selected={option.value === value}
          onclick={() => choose(option.value)}
        >
          <span class="option-label">{option.label}</span>
          {#if option.note !== undefined}<span class="option-note">{option.note}</span>{/if}
          {#if option.value === value}
            <span class="tick"><Check size={15} strokeWidth={2.6} /></span>
          {:else if noted}
            <span class="tick" aria-hidden="true"></span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .field {
    flex: 1;
    min-width: 0;
  }

  .trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    width: 100%;
    height: 38px;
    padding: 0 10px 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 200ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .field.compact {
    flex: 0 1 auto;
  }

  .compact .trigger {
    gap: 5px;
    height: 28px;
    padding: 0 6px 0 8px;
    border-color: transparent;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-weight: 600;
  }

  .trigger:hover:not(:disabled),
  .trigger[aria-expanded="true"] {
    border-color: var(--pn-accent-line);
    background: var(--pn-hover);
  }

  .trigger:focus-visible {
    border-color: var(--pn-accent);
    outline: 0;
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .trigger:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .icon {
    display: inline-flex;
    flex: none;
    color: var(--pn-accent-text);
  }

  .value {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    display: inline-flex;
    flex: none;
    color: var(--pn-text-subtle);
    transition: rotate 320ms var(--pn-ease-spring);
  }

  .trigger[aria-expanded="true"] .chevron {
    rotate: 180deg;
  }

  /* 줄 높이는 스크립트의 ROW, 위아래 여백과 테두리의 합은 FRAME과 같다. */
  .list {
    position: fixed;
    z-index: 120;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-width: calc(100vw - 16px);
    padding: 6px;
    overflow-y: auto;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
  }

  .option {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    height: 34px;
    padding: 0 8px 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .option:hover,
  .option:focus-visible {
    background: var(--pn-hover);
  }

  .option[aria-selected="true"] {
    color: var(--pn-accent-text);
    font-weight: 600;
  }

  .option-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .option-note {
    flex: none;
    margin-left: 8px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 500;
    white-space: nowrap;
  }

  .tick {
    display: inline-flex;
    flex: none;
    width: 15px;
    color: var(--pn-accent-text);
  }
</style>
