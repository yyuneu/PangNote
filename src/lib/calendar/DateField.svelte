<script lang="ts">
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";

  import type { DateString } from "../editor/dday";
  import { listCalendar } from "../ipc/calendar";
  import { popIn, popOut } from "../motion/transitions";
  import { fitScale, fullDayLabel } from "../ui/calendar";
  import DatePicker from "../ui/DatePicker.svelte";

  let {
    value,
    today,
    label,
    disabled = false,
    onchange,
  }: {
    value: DateString;
    today: DateString;
    /** 화면 읽기 프로그램에 읽히는 칸의 이름이다. */
    label: string;
    disabled?: boolean;
    onchange: (date: DateString) => void;
  } = $props();

  /** 창의 가장자리와 달력 사이에 두는 간격이다. */
  const EDGE = 8;

  let open = $state(false);
  let field: HTMLElement;
  let trigger: HTMLButtonElement;

  function close(): void {
    open = false;
    trigger.focus();
  }

  /**
   * 달력을 버튼의 아래에 둔다. 아래가 좁으면 위에 두고, 창 밖으로 나가지 않게 맞춘다.
   * 스크롤되는 대화 상자 안에서도 잘리지 않도록 창을 기준으로 놓는다. 창이 달력보다 작으면 줄인다.
   */
  function place(node: HTMLElement): void {
    let width = node.offsetWidth;
    let height = node.offsetHeight;
    const scale = fitScale(width, height, window.innerWidth - EDGE * 2, window.innerHeight - EDGE * 2);
    // 새로 만든 요소에는 배율이 없으므로 처음 잰 크기가 원래 크기다. 줄일 때만 배율을 쓰고 다시 잰다.
    // 배율을 쓰면 달력 전체의 스타일과 배치를 다시 계산하기 때문이다.
    if (scale !== 1) {
      node.style.setProperty("--picker-zoom", String(scale));
      width = node.offsetWidth;
      height = node.offsetHeight;
    }
    const anchor = trigger.getBoundingClientRect();
    const below = anchor.bottom + 6 + height <= window.innerHeight - EDGE;
    const top = below ? anchor.bottom + 6 : Math.max(EDGE, anchor.top - 6 - height);
    const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - EDGE - width));
    node.style.top = `${top}px`;
    node.style.left = `${left}px`;
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (open && !field.contains(event.target as Node)) open = false;
  }

  /** 달력 밖이 스크롤되면 닫는다. 달력은 자리가 고정되어 있어 그대로 두면 단추에서 떨어져 보인다. */
  function onWindowScroll(event: Event): void {
    if (open && event.target instanceof Node && !field.contains(event.target)) open = false;
  }
</script>

<svelte:window onpointerdowncapture={onWindowPointerDown} onscrollcapture={onWindowScroll} onresize={() => (open = false)} />

<div class="field" bind:this={field}>
  <button
    type="button"
    class="trigger"
    aria-label={`${label} ${fullDayLabel(value)}`}
    aria-haspopup="dialog"
    aria-expanded={open}
    {disabled}
    bind:this={trigger}
    onclick={() => (open = !open)}
  >
    <CalendarDays size={16} />
    <span class="value">{fullDayLabel(value)}</span>
    <span class="chevron"><ChevronDown size={15} /></span>
  </button>

  {#if open}
    <div
      class="popover"
      role="dialog"
      aria-label={label}
      data-popover
      use:place
      in:popIn={{ y: -6, scale: 0.95, origin: "top left" }}
      out:popOut={{ y: -4, scale: 0.96, origin: "top left" }}
    >
      <DatePicker
        {value}
        {today}
        weekStart={1}
        onpick={(date) => {
          close();
          if (date !== value) onchange(date);
        }}
        oncancel={close}
        listItems={listCalendar}
      />
    </div>
  {/if}
</div>

<style>
  .field {
    min-width: 0;
  }

  .trigger {
    display: flex;
    align-items: center;
    gap: 8px;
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
      background-color 200ms var(--pn-ease-soft);
  }

  .trigger > :global(svg) {
    flex: none;
    color: var(--pn-accent-text);
  }

  .trigger:hover:not(:disabled),
  .trigger[aria-expanded="true"] {
    border-color: var(--pn-accent-line);
    background: var(--pn-hover);
  }

  .trigger:disabled {
    opacity: 0.55;
    cursor: default;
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

  /* 카드의 모양은 날짜 선택기가 가진다. 여기서는 자리만 잡는다. */
  .popover {
    position: fixed;
    z-index: 120;
  }
</style>
