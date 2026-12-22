<script lang="ts">
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";

  let {
    title,
    message,
    confirmLabel,
    cancelLabel = t("취소"),
    danger = true,
    onconfirm,
    oncancel,
  }: {
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
    /** 되돌릴 수 없거나 내용을 지우는 동작인지 여부다. 아니면 확인 버튼을 위험 색으로 칠하지 않는다. */
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  let cancelButton: HTMLButtonElement;
  let confirmButton: HTMLButtonElement;

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    } else if (event.key === "Tab") {
      // 포커스가 대화 상자 밖으로 나가지 않게 두 버튼 사이에서만 옮긴다.
      event.preventDefault();
      (document.activeElement === cancelButton ? confirmButton : cancelButton).focus();
    }
  }

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // 되돌릴 수 없는 동작이므로 취소 버튼에 먼저 포커스를 둔다.
    cancelButton.focus();
    window.addEventListener("keydown", onKeydown, true);
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<div class="backdrop" in:fadeSoft={{ duration: 200 }} out:fadeSoft>
  <div class="dialog" in:popIn={{ y: 12, scale: 0.92, duration: 340 }} out:popOut={{ scale: 0.95 }} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
    <h2 id="confirm-title">{title}</h2>
    <p id="confirm-message">{message}</p>
    <div class="actions">
      <button type="button" class="pn-button" bind:this={cancelButton} onclick={oncancel}>{cancelLabel}</button>
      <button type="button" class="pn-button" class:danger bind:this={confirmButton} onclick={onconfirm}>
        {confirmLabel}
      </button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--pn-scrim);
  }

  .dialog {
    width: min(360px, 100%);
    padding: 22px 22px 18px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
  }

  h2 {
    margin: 0 0 8px;
    font-size: 17px;
    font-weight: 700;
  }

  p {
    margin: 0 0 20px;
    color: var(--pn-text-subtle);
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .actions .pn-button {
    height: 36px;
    padding: 0 16px;
  }

  .danger {
    border-color: var(--pn-danger);
    background: var(--pn-danger);
    color: var(--pn-on-danger);
  }

  .danger:hover:not(:disabled) {
    background: var(--pn-danger-strong);
  }

</style>
