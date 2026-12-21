<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Repeat from "@lucide/svelte/icons/repeat";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import type { DateString } from "../editor/dday";
  import { MAX_REPEAT_COUNT } from "../ipc/calendar";
  import { expand, fadeSoft, popIn, popOut } from "../motion/transitions";
  import { trapFocus } from "../ui/focusTrap";
  import Segmented from "../ui/Segmented.svelte";
  import SelectMenu from "../ui/SelectMenu.svelte";
  import DateField from "./DateField.svelte";
  import {
    clampsToMonthEnd,
    FREQ_OPTIONS,
    intervalLabel,
    WEEKDAY_BITS,
    weekdayBit,
    type RepeatForm,
  } from "./repeat";

  let {
    form,
    ruleDate,
    minUntil,
    today,
    onchange,
    onclose,
  }: {
    form: RepeatForm;
    /** 반복 규칙의 기준 날짜다. 이 날의 요일은 늘 반복하는 날이다. */
    ruleDate: DateString;
    /** 반복을 끝내는 날짜로 고를 수 있는 가장 이른 날이다. */
    minUntil: DateString;
    today: DateString;
    /** 값을 바꿀 때마다 부른다. 바꾼 값은 바로 일정 창에 반영된다. */
    onchange: (change: Partial<RepeatForm>) => void;
    onclose: () => void;
  } = $props();

  /** 간격 목록에 놓는 값의 수다. 이미 더 큰 값이 정해져 있으면 그 값도 함께 놓는다. */
  const INTERVAL_CHOICES = 30;
  const ENDS: { value: RepeatForm["end"]; label: string }[] = [
    { value: "never", label: t("계속 반복") },
    { value: "until", label: t("특정 날짜까지") },
    { value: "count", label: t("정해진 횟수만큼") },
  ];

  let dialog: HTMLElement;

  const intervals = $derived.by(() => {
    const list = Array.from({ length: INTERVAL_CHOICES }, (_, index) => index + 1);
    if (Number.isInteger(form.interval) && form.interval > INTERVAL_CHOICES) list.push(form.interval);
    return list;
  });

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    // 펼쳐 둔 목록과 달력은 Esc로 그것만 닫는다. 이 창까지 함께 닫지 않는다.
    if (event.target instanceof Element && event.target.closest("[data-popover]")) return;
    event.preventDefault();
    event.stopPropagation();
    onclose();
  }

  onMount(() => {
    dialog.querySelector<HTMLButtonElement>('.segment[aria-pressed="true"]')?.focus();
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<!-- 시안의 "반복 규칙" 창이다. 일정 창 위에 뜨며, 닫으면 고른 규칙이 일정 창의 반복 줄에 보인다. -->
<div
  class="backdrop"
  role="presentation"
  in:fadeSoft={{ duration: 200 }}
  out:fadeSoft
  onpointerdown={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="repeat-dialog-title"
    bind:this={dialog}
    use:trapFocus
    in:popIn={{ y: 12, scale: 0.94, duration: 340 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header class="head">
      <span class="head-icon" aria-hidden="true"><Repeat size={17} /></span>
      <h2 id="repeat-dialog-title">{t("반복 규칙")}</h2>
      <button type="button" class="pn-icon-button close" aria-label={t("닫기")} onclick={onclose}>
        <X size={18} />
      </button>
    </header>

    <div class="body">
      <Segmented
        options={FREQ_OPTIONS}
        value={form.freq}
        label={t("반복 주기")}
        stretch
        onchange={(freq) => onchange({ freq })}
      />

      {#if form.freq !== "none"}
        {@const freq = form.freq}
        <div class="rules" transition:expand>
          {#if freq === "weekly"}
            <div class="group" transition:expand>
              <span class="group-label" id="repeat-weekdays">{t("반복 요일")}</span>
              <div class="weekdays" role="group" aria-labelledby="repeat-weekdays">
                {#each WEEKDAY_BITS as day (day.bit)}
                  {@const start = day.bit === weekdayBit(ruleDate)}
                  <!-- 시작일의 요일은 늘 반복하는 날이다. -->
                  <button
                    type="button"
                    class="weekday"
                    aria-label={t("{0}요일", day.label)}
                    aria-pressed={start || (form.weekdays & day.bit) !== 0}
                    disabled={start}
                    title={start ? t("일정이 있는 날의 요일이에요") : undefined}
                    onclick={() => onchange({ weekdays: form.weekdays ^ day.bit })}
                  >
                    {day.label}
                  </button>
                {/each}
              </div>
            </div>
          {/if}

          <div class="row">
            <span class="group-label" id="repeat-interval">{t("반복 간격")}</span>
            <SelectMenu
              options={intervals.map((count) => ({ value: count, label: intervalLabel(freq, count) }))}
              value={form.interval}
              labelledby="repeat-interval"
              onchange={(interval) => onchange({ interval })}
            />
          </div>

          <div class="group">
            <span class="group-label" id="repeat-end">{t("종료 조건")}</span>
            <div class="ends" role="radiogroup" aria-labelledby="repeat-end">
              {#each ENDS as option (option.value)}
                {@const chosen = form.end === option.value}
                <div class="end">
                  <label class="end-label">
                    <input
                      type="radio"
                      name="repeat-end"
                      checked={chosen}
                      onchange={() => onchange({ end: option.value })}
                    />
                    <span class="radio" aria-hidden="true">
                      {#if chosen}
                        <span class="radio-tick" in:popIn={{ y: 0, scale: 0.3, duration: 320 }}>
                          <Check size={12} strokeWidth={3.5} />
                        </span>
                      {/if}
                    </span>
                    <span>{option.label}</span>
                  </label>
                  <!-- 고르지 않은 조건의 칸도 자리를 지킨다. 조건을 바꿔도 줄이 움직이지 않는다. -->
                  {#if option.value === "until"}
                    <div class="end-value" class:idle={!chosen}>
                      <DateField
                        value={form.until}
                        {today}
                        label={t("반복을 끝내는 날짜")}
                        disabled={!chosen}
                        onchange={(next) => onchange({ until: next < minUntil ? minUntil : next })}
                      />
                    </div>
                  {:else if option.value === "count"}
                    <span class="count" class:idle={!chosen}>
                      <input
                        type="number"
                        class="input"
                        aria-label={t("반복 횟수")}
                        min="1"
                        max={MAX_REPEAT_COUNT}
                        inputmode="numeric"
                        disabled={!chosen}
                        value={form.count}
                        oninput={(event) => onchange({ count: event.currentTarget.valueAsNumber })}
                      />
                      <span>{t("회")}</span>
                    </span>
                  {/if}
                </div>
              {/each}
            </div>
          </div>

          {#if clampsToMonthEnd(freq, ruleDate)}
            <p class="hint">{t("그 날이 없는 달에는 그 달의 마지막 날에 보여요.")}</p>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    /* 일정 창(80)의 위, 범위를 묻는 창과 확인 창(90)의 아래에 둔다. */
    z-index: 86;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--pn-scrim);
  }

  .dialog {
    display: flex;
    flex-direction: column;
    width: min(380px, 100%);
    max-height: calc(100vh - 32px);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
  }

  .head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 16px 12px 10px 20px;
  }

  .head-icon {
    display: inline-flex;
    color: var(--pn-accent-text);
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 4px 20px 20px;
    overflow-y: auto;
  }

  .rules {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 14px;
  }

  /* 다섯 칸이 창의 폭에 들어가도록 칸의 여백과 최소 폭을 없앤다. */
  .body > :global(.segmented .segment) {
    min-width: 0;
    height: 30px;
    padding: 0;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .group-label {
    flex: none;
    color: var(--pn-text);
    font-size: 13px;
    font-weight: 700;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .weekdays {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
    justify-items: center;
  }

  /* 요일 버튼의 크기는 늘 같다. 고르면 색만 바뀐다. */
  .weekday {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--pn-app-pane);
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .weekday:hover:not(:disabled) {
    scale: 1.1;
  }

  .weekday:active:not(:disabled) {
    scale: 0.92;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). */
  .weekday:active:not(:disabled)::after {
    position: absolute;
    inset: -14%;
    content: "";
  }

  .weekday:hover:not(:disabled):not([aria-pressed="true"]) {
    background: var(--pn-hover);
  }

  .weekday[aria-pressed="true"] {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .weekday:disabled {
    cursor: default;
  }

  .ends {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .end {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 38px;
    font-size: 13.5px;
  }

  .end-label {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    font-weight: 600;
    cursor: pointer;
  }

  /* 실제 라디오 버튼은 보이지 않게 두고 시안의 동그라미를 그린다. 키보드와 화면 읽기 프로그램은 라디오 버튼을 쓴다. */
  .end-label input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    opacity: 0;
  }

  .radio {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 999px;
    background: var(--pn-surface);
    color: var(--pn-on-accent);
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .end-label:hover .radio {
    border-color: var(--pn-accent);
    scale: 1.1;
  }

  .end-label:active .radio {
    scale: 0.92;
  }

  .radio-tick {
    display: grid;
    place-items: center;
  }

  .end-label input:checked + .radio {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
  }

  .end-label input:focus-visible + .radio {
    outline: 2px solid var(--pn-accent);
    outline-offset: 2px;
  }

  .end-value {
    flex: 1;
    min-width: 0;
    max-width: 196px;
  }

  .count {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 8px;
    font-weight: 600;
  }

  .idle {
    opacity: 0.55;
  }

  .input {
    box-sizing: border-box;
    width: 84px;
    height: 38px;
    padding: 0 8px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    outline: 0;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
    text-align: center;
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .input:focus-visible {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .hint {
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-wrap: pretty;
  }
</style>
