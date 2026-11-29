<script lang="ts">
  import Check from "@lucide/svelte/icons/check";

  import { NOTE_COLOR_NAMES, NOTE_COLORS, type NoteColor } from "../ipc/notes";
  import { popIn } from "../motion/transitions";

  let {
    value,
    onselect,
    disabled = false,
  }: {
    value: NoteColor;
    onselect: (color: NoteColor) => void;
    disabled?: boolean;
  } = $props();
</script>

<!-- 시안의 메모 색상 선택이다. 선택된 색상에 체크 표시가 붙는다. -->
<div class="swatches" role="group" aria-label="메모 색상">
  {#each NOTE_COLORS as color (color)}
    <button
      type="button"
      class="swatch"
      data-note-color={color}
      data-keep-open
      aria-label={NOTE_COLOR_NAMES[color]}
      aria-pressed={value === color}
      title={NOTE_COLOR_NAMES[color]}
      {disabled}
      onclick={() => onselect(color)}
    >
      {#if value === color}
        <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 360 }}><Check size={14} strokeWidth={3} /></span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .swatches {
    display: flex;
    gap: 6px;
    padding: 2px 8px 8px;
  }

  .swatch {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--note-line);
    border-radius: 7px;
    background: var(--note-head);
    color: var(--pn-text);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      border-color 200ms var(--pn-ease-soft);
  }

  .swatch:hover:not(:disabled) {
    scale: 1.12;
  }

  .swatch:active:not(:disabled) {
    scale: 0.9;
  }

  .tick {
    display: grid;
    place-items: center;
  }

  .swatch[aria-pressed="true"] {
    border-color: var(--pn-accent);
  }

  .swatch:disabled {
    cursor: default;
  }
</style>
