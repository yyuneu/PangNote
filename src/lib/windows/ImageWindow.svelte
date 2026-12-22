<script lang="ts">
  import Copy from "@lucide/svelte/icons/copy";
  import Minus from "@lucide/svelte/icons/minus";
  import Square from "@lucide/svelte/icons/square";
  import X from "@lucide/svelte/icons/x";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { followLanguage, reloadWindow } from "../i18n/reload";
  import { getImageWindowTarget } from "../ipc/images";
  import { dragRegion } from "../ui/dragRegion";
  import ImageViewer from "../ui/ImageViewer.svelte";
  import ResizeGrips from "../ui/ResizeGrips.svelte";

  interface Props {
    /** 처음 보여 줄 이미지의 식별자다. */
    imageId: string;
  }

  let { imageId }: Props = $props();

  /** 창이 이미 열려 있을 때 다른 이미지를 보여 달라는 이벤트다. */
  const IMAGE_VIEW = "image-view";
  const ID_PATTERN = /^[0-9a-f]{64}$/;

  // svelte-ignore state_referenced_locally
  let id = $state(ID_PATTERN.test(imageId) ? imageId : null);
  let shown = false;
  const appWindow = getCurrentWindow();
  let maximized = $state(false);

  async function refreshMaximized(): Promise<void> {
    maximized = await appWindow.isMaximized().catch(() => false);
  }

  /** 창은 숨긴 채 만들어진다. 그림을 읽으면 보이게 한다. 보이게 하지 못해도 Rust가 잠시 뒤 보이게 한다. */
  function reveal(): void {
    if (shown) return;
    shown = true;
    void getCurrentWindow()
      .show()
      .catch(() => {});
  }

  function close(): void {
    void getCurrentWindow()
      .close()
      .catch(() => {});
  }

  onMount(() => {
    if (id === null) reveal();
    const stop = listen<string>(IMAGE_VIEW, (event) => {
      if (ID_PATTERN.test(event.payload)) id = event.payload;
    });
    // 창이 뜨는 사이에 다른 이미지를 열었으면 알림을 놓쳤을 수 있다. 알림을 받기 시작한 뒤에 한 번 맞춘다.
    void stop
      .then(() => getImageWindowTarget())
      .then((target) => {
        if (ID_PATTERN.test(target)) id = target;
      })
      .catch(() => {});
    const stopLanguage = followLanguage(async () => "ready");
    // 백업을 되돌리면 언어가 달라졌을 수 있다.
    const stopRestored = listen("data-restored", () => void reloadWindow());
    // 포커스가 그림 밖에 있어도 Esc로 닫는다.
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeydown);
    // 창을 끌어 최대화하거나 되돌린 경우에도 단추의 모양을 맞춘다.
    void refreshMaximized();
    const stopResized = appWindow.onResized(refreshMaximized);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      void stop.then((unlisten) => unlisten());
      void stopLanguage.then((unlisten) => unlisten());
      void stopRestored.then((unlisten) => unlisten());
      void stopResized.then((unlisten) => unlisten());
    };
  });
</script>

<!-- 메모 창처럼 창 틀이 없다. 위의 막대를 끌어 창을 옮기고 두 번 누르면 최대화한다. -->
<div class="window">
  <header class="bar" use:dragRegion={{ maximizeOnDoubleClick: true }}>
    <span class="name">{t("이미지")}</span>
    <div class="controls">
      <button type="button" aria-label={t("최소화")} title={t("최소화")} onclick={() => void appWindow.minimize()}>
        <Minus size={15} />
      </button>
      <button
        type="button"
        aria-label={maximized ? t("이전 크기로") : t("최대화")}
        title={maximized ? t("이전 크기로") : t("최대화")}
        onclick={() => void appWindow.toggleMaximize()}
      >
        {#if maximized}<Copy size={13} />{:else}<Square size={12} />{/if}
      </button>
      <button type="button" class="close" aria-label={t("닫기")} title={t("닫기 (Esc)")} onclick={close}>
        <X size={16} />
      </button>
    </div>
  </header>
  <div class="stage">
    {#if id !== null}
      {#key id}
        <ImageViewer {id} standalone onready={reveal} onclose={close} />
      {/key}
    {:else}
      <p>{t("이미지를 찾을 수 없어요.")}</p>
    {/if}
  </div>
</div>
{#if !maximized}
  <ResizeGrips edges={false} corner={12} />
{/if}

<style>
  .window {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: #15131c;
    color: #cfcbd8;
    font-size: 13px;
  }

  /* 높이는 Rust의 IMAGE_WINDOW_BAR와 같다. */
  .bar {
    display: flex;
    flex: none;
    align-items: center;
    height: 36px;
    padding-left: 14px;
    background: #1d1a26;
    user-select: none;
  }

  /* 이름을 끌어도 창이 움직이도록 포인터 입력을 막대로 넘긴다. */
  .name {
    font-size: 12.5px;
    font-weight: 600;
    pointer-events: none;
  }

  .controls {
    display: flex;
    align-self: stretch;
    margin-left: auto;
  }

  .controls button {
    display: grid;
    place-items: center;
    width: 42px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: default;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .controls button:hover {
    background: color-mix(in srgb, #fff 12%, transparent);
    color: #fff;
  }

  .controls .close:hover {
    background: var(--pn-close, #e5484d);
    color: #fff;
  }

  .controls button:focus-visible {
    outline-offset: -3px;
  }

  .stage {
    position: relative;
    display: grid;
    flex: 1;
    place-items: center;
    min-height: 0;
  }
</style>
