<script lang="ts">
  import { t } from "../i18n";
  let {
    value = $bindable(""),
    editable,
    always,
    oninput,
    onleave,
  }: {
    value?: string;
    editable: boolean;
    /** 마우스를 올리지 않아도 늘 보일지 여부다. 아니면 머리띠에 마우스를 올리거나 포커스가 있을 때만 보인다. */
    always: boolean;
    oninput: () => void;
    /** Enter나 ↓로 본문으로 내려갈 때 호출된다. */
    onleave: () => void;
  } = $props();

  const PLACEHOLDER = t("제목");

  let input: HTMLInputElement;

  /** 제목의 끝에 커서를 둔다. */
  export function focus(): void {
    input.focus();
    input.setSelectionRange(value.length, value.length);
  }

  function onKeydown(event: KeyboardEvent): void {
    // 한글 조합을 끝내는 키는 넘긴다. 조합 중인 글자가 본문으로 옮겨 가지 않게 한다.
    if (event.isComposing || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    if (event.key !== "Enter" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onleave();
  }
</script>

<!-- 창의 가운데에 둔다. 제목이 길어 오른쪽 단추에 닿으면 왼쪽의 빈자리(spacer)부터 줄어든다. -->
<div class="strip-title" class:always>
  <span class="spacer"></span>
  <!-- 끌면 창을 옮기고 누르면 입력한다(dragRegion). -->
  <label class="field" data-help="title">
    <!-- 입력 칸의 폭을 글자에 맞추는 글이다. 보이지 않는다. -->
    <span class="sizer" aria-hidden="true">{value === "" ? PLACEHOLDER : value}</span>
    <input
      type="text"
      spellcheck="false"
      autocomplete="off"
      placeholder={PLACEHOLDER}
      aria-label={t("제목")}
      title={value}
      data-drag-click
      readonly={!editable}
      bind:this={input}
      bind:value
      {oninput}
      onkeydown={onKeydown}
    />
  </label>
</div>

<style>
  .strip-title {
    /* 오른쪽 단추 세 개의 폭에서 왼쪽 단추 한 개의 폭을 뺀 값이다. 이만큼 비워야 제목이 창의 가운데에 온다. */
    --side-gap: 60px;
    display: flex;
    flex: 1;
    justify-content: center;
    min-width: 0;
    margin: 0 4px;
    opacity: 0;
    transition: opacity 220ms var(--pn-ease-soft);
  }

  .strip-title.always,
  .strip-title:focus-within,
  :global(.strip:hover) > .strip-title {
    opacity: 1;
  }

  .spacer {
    flex: 0 1000 var(--side-gap);
  }

  .field {
    position: relative;
    flex: 0 1 auto;
    min-width: 0;
    height: 26px;
    border-radius: var(--pn-radius-sm);
    font-size: 13.5px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 26px;
    transition: scale 420ms var(--pn-ease-spring);
  }

  /* 누르고 있는 동안 살짝 눌린다. 떼면 스프링으로 돌아온다. */
  .field:active:not(:focus-within) {
    scale: 0.94;
    transition-duration: 140ms;
  }

  /* 바탕은 가운데에서 퍼지며 나타난다. 입력을 시작하면 좌우로 조금 더 넓어지고 테가 생긴다.
     글자와 입력 칸의 크기는 바꾸지 않으므로 제목의 자리가 움직이지 않는다. */
  .field::before {
    position: absolute;
    inset: 0;
    border-radius: 9px;
    background: var(--note-hover);
    box-shadow: inset 0 0 0 1.5px transparent;
    content: "";
    opacity: 0;
    scale: 0.82 0.7;
    transition:
      inset 460ms var(--pn-ease-spring),
      scale 460ms var(--pn-ease-spring),
      opacity 240ms var(--pn-ease-soft),
      background-color 240ms var(--pn-ease-soft),
      box-shadow 240ms var(--pn-ease-soft);
  }

  .field:hover::before {
    opacity: 1;
    scale: 1;
  }

  .field:focus-within::before {
    inset: 0 -5px;
    background: var(--note-pressed);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--pn-accent) 45%, transparent);
    opacity: 1;
    scale: 1;
  }

  .sizer {
    display: block;
    overflow: hidden;
    min-width: 28px;
    padding: 0 9px;
    visibility: hidden;
    white-space: pre;
  }

  input {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    width: 100%;
    padding: 0 8px;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    letter-spacing: inherit;
    text-align: center;
    text-overflow: ellipsis;
    cursor: default;
  }

  input:focus {
    cursor: text;
  }

  input::placeholder {
    color: var(--pn-text-secondary);
    font-weight: 600;
  }
</style>
