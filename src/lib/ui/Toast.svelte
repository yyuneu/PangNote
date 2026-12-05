<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { untrack } from "svelte";

  import { popIn, popOut } from "../motion/transitions";

  let {
    message,
    actionLabel = null,
    duration,
    busy = false,
    onaction,
    onclose,
  }: {
    message: string;
    /** 동작 버튼의 이름이다. 없으면 버튼을 두지 않는다. */
    actionLabel?: string | null;
    /** 안내가 보이는 시간(ms)이다. 마우스를 올리거나 포커스가 있는 동안에는 세지 않는다. */
    duration: number;
    busy?: boolean;
    onaction?: () => void;
    onclose: () => void;
  } = $props();

  /** 마우스가 올라와 있거나 포커스가 안에 있는지다. 읽거나 누르려는 동안 사라지지 않게 한다. */
  let held = $state(false);

  // 다시 세는 것은 마우스나 포커스가 떠났을 때뿐이다. 부모가 다시 그려져도 처음부터 세지 않는다.
  $effect(() => {
    if (held) return;
    const timer = setTimeout(() => onclose(), untrack(() => duration));
    return () => clearTimeout(timer);
  });
</script>

<!-- 새 안내는 화면 낭독기가 하던 말을 끊지 않고 읽는다. -->
<div
  class="toast"
  role="status"
  aria-live="polite"
  in:popIn={{ y: 10, scale: 0.96, duration: 300 }}
  out:popOut={{ y: 6, scale: 0.98 }}
  onpointerenter={() => (held = true)}
  onpointerleave={() => (held = false)}
  onfocusin={() => (held = true)}
  onfocusout={() => (held = false)}
>
  <span class="message">{message}</span>
  {#if actionLabel}
    <button type="button" class="action" disabled={busy} onclick={onaction}>{actionLabel}</button>
  {/if}
  <button type="button" class="pn-icon-button close" aria-label="안내 닫기" onclick={onclose}>
    <X size={15} />
  </button>
</div>

<style>
  /*
   * 창의 아래 가운데에, 편집 영역의 도구 모음을 가리지 않는 높이에 뜬다. 확인 창과 설정 화면보다는 아래에 있다.
   * 왼쪽을 50%에 두고 당겨 오면 쓸 수 있는 너비가 창의 절반이 되어 좁은 창에서 글이 잘린다. 양쪽 여백으로 가운데에 둔다.
   */
  .toast {
    position: fixed;
    right: 0;
    bottom: 76px;
    left: 0;
    z-index: 70;
    display: flex;
    align-items: center;
    gap: 6px;
    width: fit-content;
    max-width: min(440px, calc(100% - 32px));
    margin-inline: auto;
    padding: 6px 6px 6px 16px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
    color: var(--pn-text);
    font-size: 13.5px;
  }

  .message {
    min-width: 0;
    padding-right: 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .action {
    flex: none;
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .action:hover:not(:disabled) {
    background: var(--pn-app-selected);
    scale: 1.03;
  }

  .action:active:not(:disabled) {
    scale: 0.96;
  }

  .action:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .close {
    flex: none;
    width: 28px;
    height: 28px;
    color: var(--pn-text-subtle);
  }
</style>
