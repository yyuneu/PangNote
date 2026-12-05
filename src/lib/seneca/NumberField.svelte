<script lang="ts">
  import { parseNumber, roundTo } from "./engine";

  let {
    value,
    label,
    unit = "",
    invalid = false,
    step = 1,
    width,
    placeholder = "",
    describedby,
    oninput,
  }: {
    /** 입력란의 글자다. 수로 읽는 일은 계산이 한다. */
    value: string;
    /** 무엇을 넣는 칸인지다. 화면 읽기 프로그램에 알린다. */
    label: string;
    unit?: string;
    invalid?: boolean;
    /** 위아래 방향키로 바꾸는 크기다. Shift를 누르면 열 배다. */
    step?: number;
    /** 칸의 폭이다. 없으면 놓인 자리를 채운다. 단위는 픽셀이다. */
    width?: number;
    placeholder?: string;
    describedby?: string;
    oninput: (text: string) => void;
  } = $props();

  /** 입력란 하나에 받는 글자 수다. 한도보다 큰 수는 계산이 거른다. */
  const MAX_CHARS = 12;

  /** 방향키로 값을 올리고 내린다. 수로 읽을 수 없는 글자가 있으면 그대로 둔다. 0 아래로는 내려가지 않는다. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const parsed = parseNumber(value);
    if (parsed === "invalid") return;
    event.preventDefault();
    const amount = step * (event.shiftKey ? 10 : 1) * (event.key === "ArrowUp" ? 1 : -1);
    const digits = Number.isInteger(step) ? 0 : 2;
    const next = Math.max(0, roundTo((parsed === "empty" ? 0 : parsed) + amount, digits));
    oninput(digits === 0 ? String(next) : String(roundTo(next, digits)));
  }
</script>

<!-- 수를 넣는 칸이다. 누르면 값 전체가 선택되어 바로 새 값을 칠 수 있다. 숫자 자판이 뜨도록 알린다. -->
<span class="sn-field" class:invalid style:width={width ? `${width}px` : undefined}>
  <input
    type="text"
    inputmode="decimal"
    autocomplete="off"
    spellcheck="false"
    maxlength={MAX_CHARS}
    aria-label={label}
    aria-invalid={invalid}
    aria-describedby={describedby}
    {placeholder}
    {value}
    oninput={(event) => oninput(event.currentTarget.value)}
    onfocus={(event) => event.currentTarget.select()}
    onkeydown={onKeydown}
  />
  {#if unit}<span class="sn-unit" aria-hidden="true">{unit}</span>{/if}
</span>
