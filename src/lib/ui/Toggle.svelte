<script lang="ts">
  let {
    checked,
    disabled = false,
    label,
    onchange,
  }: {
    checked: boolean;
    disabled?: boolean;
    label: string;
    onchange: (next: boolean) => void;
  } = $props();
</script>

<!-- 시안의 켜기/끄기 스위치다. 손잡이는 스프링 곡선으로 옮겨 가고 색은 부드럽게 바뀐다. -->
<button
  type="button"
  class="toggle"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={() => onchange(!checked)}
>
  <span class="knob"></span>
</button>

<style>
  .toggle {
    position: relative;
    flex: none;
    width: 40px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--pn-app-control);
    cursor: pointer;
    transition: background-color 220ms var(--pn-ease-soft);
  }

  .toggle[aria-checked="true"] {
    background: var(--pn-accent);
  }

  .toggle:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--pn-on-accent);
    box-shadow: 0 1px 2px rgba(46, 38, 64, 0.25);
    transition:
      translate 320ms var(--pn-ease-spring),
      scale 260ms var(--pn-ease-spring);
  }

  .toggle[aria-checked="true"] .knob {
    translate: 18px 0;
  }

  /* 올리면 손잡이가 조금 커진다. */
  .toggle:hover:not(:disabled) .knob {
    scale: 1.12;
  }

  .toggle:active:not(:disabled) .knob {
    scale: 1.15 0.9;
  }
</style>
