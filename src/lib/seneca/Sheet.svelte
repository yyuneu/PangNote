<script lang="ts" module>
  /** 판에 보일 오류를 넘기는 컨텍스트의 이름이다. 계산기 창이 오류를 읽는 함수를 넣는다. */
  export const SHEET_ERROR = "seneca-sheet-error";

  /**
   * 떠 있는 판의 차례다. 판이 바뀔 때 이전 판은 사라지는 동안에도 keydown 리스너를 들고 있으므로,
   * 맨 위의 판만 Escape를 받게 하여 이전 판이 새 판을 닫아 버리지 않게 한다.
   */
  const sheets: symbol[] = [];
</script>

<script lang="ts">
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import { getContext, onMount, type Snippet } from "svelte";

  import { t } from "../i18n";
  import { fadeSoft, riseIn } from "../motion/transitions";
  import { trapFocus } from "../ui/focusTrap";

  let {
    title,
    onclose,
    actions,
    children,
  }: {
    title: string;
    onclose: () => void;
    /** 머리글의 오른쪽에 놓는 동작이다. */
    actions?: Snippet;
    children: Snippet;
  } = $props();

  let sheet: HTMLElement;
  /** 판이 떠 있는 동안 생긴 오류다. 판이 창을 덮으므로 판 안에 보인다. */
  const readError = getContext<(() => string | null) | undefined>(SHEET_ERROR);
  const error = $derived(readError?.() ?? null);

  const me = Symbol("sheet");

  function leaveSheets(): void {
    const at = sheets.indexOf(me);
    if (at >= 0) sheets.splice(at, 1);
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    // 맨 위의 판이 아니면(사라지는 중이거나 위에 다른 판이 있으면) 받지 않는다.
    if (sheets[sheets.length - 1] !== me) return;
    // 판 안에 떠 있는 목록이나 입력이 먼저 닫히도록 그쪽에서 막지 않은 Escape만 받는다.
    event.preventDefault();
    event.stopPropagation();
    // 닫히는 판이 다음 Escape까지 받지 않도록 차례에서 바로 빠진다.
    leaveSheets();
    onclose();
  }

  onMount(() => {
    sheets.push(me);
    // 찾기 칸처럼 먼저 쓰는 칸이 있으면 거기에, 없으면 돌아가기 단추에 포커스를 둔다.
    (sheet.querySelector<HTMLElement>("[data-autofocus]") ?? sheet.querySelector<HTMLElement>("button"))?.focus();
    window.addEventListener("keydown", onWindowKeydown);
    return () => {
      leaveSheets();
      window.removeEventListener("keydown", onWindowKeydown);
      // 판을 연 메뉴 항목은 닫을 때 이미 사라져 있다. 포커스가 갈 곳이 없으면 판을 여는 단추에 둔다.
      queueMicrotask(() => {
        if (document.activeElement !== null && document.activeElement !== document.body) return;
        document.querySelector<HTMLElement>("[data-sheet-return]")?.focus();
      });
    };
  });
</script>

<!--
  계산기 창을 덮는 판이다. 용지 선택, 계산 기록, 프리셋, 색상처럼 가끔 쓰는 화면을 여기에 띄운다.
  열 때만 그리므로 계산기를 띄워 두는 동안에는 메모리를 쓰지 않는다. 머리글의 빈 곳으로는 창을 옮길 수 있다.
-->
<div
  class="sheet"
  role="dialog"
  aria-modal="true"
  aria-label={title}
  bind:this={sheet}
  use:trapFocus
  in:riseIn={{ y: 14, duration: 280 }}
  out:fadeSoft={{ duration: 140 }}
>
  <header class="head">
    <button type="button" class="pn-icon-button" aria-label={t("돌아가기")} title={t("돌아가기 (Esc)")} onclick={onclose}>
      <ArrowLeft size={18} />
    </button>
    <h2>{title}</h2>
    {#if actions}
      <div class="actions">{@render actions()}</div>
    {/if}
  </header>
  {#if error}
    <p class="sn-error error" role="alert">{error}</p>
  {/if}
  <div class="body" data-no-drag>
    {@render children()}
  </div>
</div>

<style>
  .sheet {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    background: var(--pn-bg);
    color: var(--pn-text);
  }

  .head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 52px;
    padding: 0 12px 0 10px;
  }

  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 15.5px;
    font-weight: 800;
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
  }

  .error {
    flex: none;
    padding: 0 20px 8px;
  }

  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding: 4px 16px 18px;
    overflow-y: auto;
    /* 판 안의 글자는 복사할 수 있다. 계산기의 바탕은 어디를 끌어도 창이 옮겨지므로 글자를 선택하지 않는다. */
    user-select: text;
  }
</style>
