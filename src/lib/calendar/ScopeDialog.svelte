<script lang="ts">
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import type { EventScope } from "../ipc/calendar";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";
  import { trapFocus } from "../ui/focusTrap";

  let {
    action,
    oneBlocked = null,
    onchoose,
    oncancel,
  }: {
    /** 고치는 중인지 지우는 중인지다. 문구와 버튼의 색이 달라진다. */
    action: "save" | "delete";
    /** "이 일정만"을 고를 수 없는 이유다. 반복 일정 전체의 값을 바꾼 경우이며, 고를 수 있으면 `null`이다. */
    oneBlocked?: string | null;
    onchoose: (scope: EventScope) => void;
    oncancel: () => void;
  } = $props();

  const OPTIONS: { scope: EventScope; label: string; hint: string }[] = [
    { scope: "one", label: t("이 일정만"), hint: t("다른 날의 일정은 그대로 둬요") },
    { scope: "following", label: t("이 일정과 이후 일정"), hint: t("이 날부터의 일정에 적용해요") },
    { scope: "all", label: t("모든 반복 일정"), hint: t("지난 일정까지 모두 적용해요") },
  ];

  /** 고칠 때는 그 날부터 반복을 새로 만든다. 뒤쪽에서 따로 고치거나 지운 것은 이어지지 않으므로 미리 알린다. */
  const FOLLOWING_SAVE_HINT = t("이 날부터의 일정에 적용해요. 뒤에서 따로 고치거나 지운 날은 처음 상태로 돌아가요");

  function hintOf(option: { scope: EventScope; hint: string }): string {
    if (option.scope === "one" && oneBlocked !== null) return oneBlocked;
    return option.scope === "following" && action === "save" ? FOLLOWING_SAVE_HINT : option.hint;
  }

  let dialog: HTMLElement;

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    }
  }

  onMount(() => {
    dialog.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<div class="backdrop" in:fadeSoft={{ duration: 200 }} out:fadeSoft>
  <div
    class="dialog"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="scope-title"
    bind:this={dialog}
    use:trapFocus
    in:popIn={{ y: 12, scale: 0.92, duration: 340 }}
    out:popOut={{ scale: 0.95 }}
  >
    <h2 id="scope-title">{action === "delete" ? t("반복 일정을 지울까요?") : t("반복 일정을 어떻게 고칠까요?")}</h2>
    <div class="options">
      {#each OPTIONS as option (option.scope)}
        {@const blocked = option.scope === "one" && oneBlocked !== null}
        <button
          type="button"
          class="option"
          class:danger={action === "delete"}
          disabled={blocked}
          onclick={() => onchoose(option.scope)}
        >
          <span class="label">{option.label}</span>
          <span class="hint">{hintOf(option)}</span>
        </button>
      {/each}
    </div>
    <div class="actions">
      <button type="button" class="pn-button" onclick={oncancel}>{t("취소")}</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 110;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--pn-scrim);
  }

  .dialog {
    width: min(340px, 100%);
    max-height: calc(100vh - 32px);
    padding: 20px 18px 16px;
    overflow: auto;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
  }

  h2 {
    margin: 0 4px 14px;
    font-size: 16px;
    font-weight: 700;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  /* 고르면 바로 적용된다. 올려도 크기와 자리는 그대로이고 바탕만 바뀐다. */
  .option {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 10px 14px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft);
  }

  .option:hover:not(:disabled) {
    border-color: var(--pn-accent-line);
    background: var(--pn-hover);
  }

  .option.danger:hover:not(:disabled) {
    border-color: var(--pn-danger);
    background: var(--pn-danger-soft);
  }

  .option:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .label {
    font-size: 14px;
    font-weight: 600;
  }

  .option.danger .label {
    color: var(--pn-danger);
  }

  .hint {
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 14px;
  }

  .actions .pn-button {
    height: 36px;
    padding: 0 16px;
  }
</style>
