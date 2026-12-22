<!-- 설정의 "업데이트" 줄이다. 새 버전을 확인하고, 받아 설치하는 것까지 한 단추에서 한다. -->
<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { describeError } from "../ipc/notes";
  import {
    availableUpdate,
    checkUpdate,
    INSTALLING,
    installUpdate,
    openUpdate,
    type Update,
    UPDATE_PROGRESS,
    updateProgress,
  } from "../ipc/update";
  import { popIn } from "../motion/transitions";
  import PatchNotes from "./PatchNotes.svelte";

  let { version }: { /** 지금 쓰는 버전이다. */ version: string } = $props();
  /** 지금 버전의 패치노트를 보이는지다. */
  let notesOpen = $state(false);

  let update = $state.raw<Update | null>(null);
  let checking = $state(false);
  /** 방금 확인했고 새 버전이 없었다. */
  let latest = $state(false);
  /** 받거나 설치하는 중이면 0에서 100이다. 다른 창에서 시작한 것도 함께 보인다. */
  let progress = $state<number | null>(null);
  let error = $state<string | null>(null);
  /** 앱 안에서 설치하지 못했다. 직접 받는 길을 함께 보인다. */
  let failed = $state(false);
  let labelWidth = $state(0);

  const installing = $derived(progress !== null && progress >= INSTALLING);
  const busy = $derived(checking || progress !== null);

  const label = $derived(
    progress !== null
      ? installing
        ? t("설치하는 중")
        : t("받는 중 {0}%", progress)
      : checking
        ? t("확인하는 중")
        : failed
          ? t("다시 시도")
          : update
            ? t("업데이트")
            : latest
              ? t("최신이에요")
              : t("확인하기"),
  );
  /** 단추의 모습이다. 진행률의 숫자가 바뀔 때는 글자를 다시 등장시키지 않는다. */
  const step = $derived(progress !== null && !installing ? "download" : label);

  const description = $derived(
    installing
      ? t("다 받았어요. 저장을 마치고 잠시 닫혔다가 다시 열려요.")
      : progress !== null
        ? t("새 버전을 받고 있어요. 다 받으면 잠시 닫혔다가 다시 열려요.")
        : update
          ? t("{0} 메모와 설정은 그대로 이어져요.", update.version ? t("{0} 버전이 나왔어요.", update.version) : t("새 버전이 나왔어요."))
          : version
            ? t("지금 {0} 버전을 쓰고 있어요.", version)
            : t("새 버전이 있는지 확인해요."),
  );

  async function press(): Promise<void> {
    if (busy) return;
    error = null;
    if (update) await start();
    else await check();
  }

  async function check(): Promise<void> {
    checking = true;
    latest = false;
    try {
      update = await checkUpdate();
      latest = update === null;
    } catch (cause) {
      error = describeError(cause);
    } finally {
      checking = false;
    }
  }

  /** 설치를 시작하면 앱이 닫혔다가 다시 열린다. 돌아왔으면 설치하지 못했거나 사용자가 취소한 것이다. */
  async function start(): Promise<void> {
    if (!update?.installable) {
      await openPage();
      return;
    }
    failed = false;
    try {
      await installUpdate();
    } catch (cause) {
      error = describeError(cause);
      failed = true;
    }
  }

  async function openPage(): Promise<void> {
    error = null;
    try {
      await openUpdate();
    } catch (cause) {
      error = describeError(cause);
    }
  }

  onMount(() => {
    void availableUpdate()
      .then((found) => (update ??= found))
      .catch(() => {});
    const unlisten = listen<number | null>(UPDATE_PROGRESS, ({ payload }) => (progress = payload));
    // 듣기 시작한 뒤에 읽어야 그사이 바뀐 값을 놓치지 않는다.
    void unlisten
      .then(() => updateProgress())
      .then((now) => (progress ??= now))
      .catch(() => {});
    return () => void unlisten.then((stop) => stop());
  });
</script>

<div class="label" aria-live="polite">
  <strong>{t("업데이트")}</strong>
  {#if error}
    <span class="failed" role="alert" in:popIn={{ y: -4 }}>{error}</span>
  {:else}
    {#key description}
      <span in:popIn={{ y: 4 }}>{description}</span>
    {/key}
  {/if}
</div>

<!-- 실패하면 이유와 "직접 받기"가 들어갈 자리를 비워 준다. -->
{#if version && !busy && !failed}
  <button type="button" class="pn-button" onclick={() => (notesOpen = true)}>{t("패치노트")}</button>
{/if}
{#if notesOpen}
  <PatchNotes version={version} onclose={() => (notesOpen = false)} />
{/if}
{#if failed && !busy}
  <button type="button" class="pn-button" in:popIn onclick={() => void openPage()}>{t("직접 받기")}</button>
{/if}
<button
  type="button"
  class="pn-button action"
  class:ready={update !== null && !busy}
  class:busy
  class:installing
  aria-disabled={busy}
  style:width={labelWidth ? `${labelWidth + 30}px` : undefined}
  onclick={() => void press()}
>
  {#if progress !== null}
    <!-- 물이 왼쪽부터 차오른다. 앞쪽 가장자리는 물결치며, 다 차면 물결이 단추 밖으로 나간다.
         진행률은 단추의 글자로 읽히므로 그림은 읽지 않는다. -->
    <span
      class="water"
      aria-hidden="true"
      style:--level={installing ? 12 : progress - 100}
    >
      <svg class="wave back" viewBox="0 0 10 72" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H5Q10 9 5 18T5 36T5 54T5 72H0Z" />
      </svg>
      <svg class="wave" viewBox="0 0 10 72" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H5Q10 9 5 18T5 36T5 54T5 72H0Z" />
      </svg>
    </span>
  {/if}
  <span class="text" bind:offsetWidth={labelWidth}>
    {#key step}
      <span class="words" in:popIn={{ y: 8 }}>
        {#if checking || installing}
          <span class="drops" aria-hidden="true"><i></i><i></i><i></i></span>
        {:else if latest && !update}
          <svg class="check" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" pathLength="1" />
          </svg>
        {/if}
        {label}
      </span>
    {/key}
  </span>
</button>

<style>
  .label {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .label strong {
    font-size: 14px;
    font-weight: 600;
  }

  .label span {
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-wrap: pretty;
  }

  .label .failed {
    color: var(--pn-danger);
  }

  .pn-button {
    flex: none;
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
  }

  .action {
    position: relative;
    isolation: isolate;
    padding: 0;
    /* 글자가 바뀌면 단추의 폭이 스프링처럼 늘고 준다. 이 단추 하나만 다시 배치한다. */
    transition:
      width 420ms var(--pn-ease-spring),
      color 200ms var(--pn-ease-soft),
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .action.ready {
    border-color: transparent;
    background: var(--pn-accent-strong);
    color: var(--pn-on-accent);
  }

  .action.ready:hover {
    background: var(--pn-accent);
  }

  .action.busy {
    overflow: hidden;
    border-color: var(--pn-accent-line);
    background: var(--pn-surface);
    color: var(--pn-accent-text);
    cursor: default;
  }

  .action.busy:hover,
  .action.busy:active {
    background: var(--pn-surface);
    scale: 1;
  }

  .text {
    display: inline-block;
    white-space: nowrap;
  }

  .words {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-variant-numeric: tabular-nums;
  }

  .water {
    position: absolute;
    z-index: -1;
    /* 물결이 오른쪽 밖으로 나가도 왼쪽이 비지 않게 왼쪽으로 넉넉히 둔다. 폭이 단추의 1.2배이므로 움직일 거리를 나눈다. */
    inset: 0 0 0 -20%;
    --water: color-mix(in srgb, var(--pn-accent-soft) 70%, var(--pn-accent-line));
    background: var(--water);
    translate: calc(var(--level) * 1% / 1.2) 0;
    transition: translate 600ms var(--pn-ease-soft);
  }

  .water .wave {
    position: absolute;
    top: 0;
    left: calc(100% - 1px);
    width: 8px;
    height: 72px;
    animation: flow 1.5s linear infinite;
  }

  .water .back {
    left: calc(100% + 1px);
    opacity: 0.5;
    animation-duration: 2.3s;
    animation-direction: reverse;
  }

  .wave path {
    fill: var(--water);
  }

  /* 물결 한 주기(36px)만큼 움직여 이어지는 곳이 보이지 않는다. */
  @keyframes flow {
    to {
      transform: translateY(-36px);
    }
  }

  .drops {
    display: inline-flex;
    gap: 3px;
  }

  .drops i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentcolor;
    animation: bob 1s var(--pn-ease-soft) infinite;
  }

  .drops i:nth-child(2) {
    animation-delay: 120ms;
  }

  .drops i:nth-child(3) {
    animation-delay: 240ms;
  }

  @keyframes bob {
    0%,
    60%,
    100% {
      transform: none;
    }

    30% {
      transform: translateY(-5px) scale(0.9, 1.12);
    }
  }

  .check path {
    fill: none;
    stroke: var(--pn-accent);
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 3;
    stroke-dasharray: 1;
    animation: draw 420ms var(--pn-ease-soft) 120ms backwards;
  }

  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
  }

  :global([data-motion="reduced"]) .water .wave,
  :global([data-motion="reduced"]) .drops i {
    animation: none;
  }
</style>
