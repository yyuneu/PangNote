<script lang="ts">
  import Copy from "@lucide/svelte/icons/copy";
  import Minus from "@lucide/svelte/icons/minus";
  import Square from "@lucide/svelte/icons/square";
  import X from "@lucide/svelte/icons/x";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { mainArt } from "../theme/iconArt";
  import { currentTheme, onThemeChange } from "../theme/store";
  import { dragRegion } from "./dragRegion";
  import IconArt from "./IconArt.svelte";

  const appWindow = getCurrentWindow();
  let maximized = $state(false);
  /** 타이틀바의 아이콘은 작업 표시줄의 앱 아이콘과 같은 색으로 그린다. 앱 색을 바꾸면 함께 바뀐다. */
  let theme = $state.raw(currentTheme());

  async function refreshMaximized(): Promise<void> {
    maximized = await appWindow.isMaximized();
  }

  onMount(() => {
    let stop: (() => void) | undefined;
    let disposed = false;
    void refreshMaximized();
    const stopTheme = onThemeChange((settings) => (theme = settings));
    // 창을 끌어 최대화하거나 복원한 경우에도 버튼의 모양을 맞춘다.
    void appWindow.onResized(refreshMaximized).then((unlisten) => {
      if (disposed) unlisten();
      else stop = unlisten;
    });
    return () => {
      disposed = true;
      stop?.();
      stopTheme();
    };
  });
</script>

<!-- 시안의 타이틀바다. 빈 곳을 끌면 창이 움직이고 두 번 누르면 최대화된다. -->
<header class="titlebar" data-help-bar="main" use:dragRegion={{ maximizeOnDoubleClick: true }}>
  <span class="icon"><IconArt layers={mainArt(theme)} size={22} /></span>
  <span class="name">pangnote</span>
  <div class="controls">
    <button type="button" aria-label={t("최소화")} title={t("최소화")} onclick={() => void appWindow.minimize()}>
      <Minus size={16} />
    </button>
    <button
      type="button"
      aria-label={maximized ? t("이전 크기로") : t("최대화")}
      title={maximized ? t("이전 크기로") : t("최대화")}
      onclick={() => void appWindow.toggleMaximize()}
    >
      {#if maximized}<Copy size={14} />{:else}<Square size={13} />{/if}
    </button>
    <button type="button" class="close" aria-label={t("닫기")} title={t("닫기")} onclick={() => void appWindow.close()}>
      <X size={17} />
    </button>
  </div>
</header>

<style>
  .titlebar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding-left: 16px;
    border-bottom: 1px solid var(--pn-border);
    background: linear-gradient(180deg, var(--pn-app-titlebar-from), var(--pn-app-titlebar-to));
    user-select: none;
  }

  /* 아이콘과 이름을 끌어도 창이 움직이도록 포인터 입력을 타이틀바로 넘긴다. */
  .icon,
  .name {
    pointer-events: none;
  }

  .name {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .controls {
    display: flex;
    align-self: stretch;
    margin-left: auto;
  }

  .controls button {
    display: grid;
    place-items: center;
    width: 46px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--pn-text);
    cursor: default;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  .controls button:hover {
    background: var(--pn-app-titlebar-hover);
  }

  .controls .close:hover {
    background: var(--pn-close);
    color: var(--pn-on-danger);
  }

  .controls button:focus-visible {
    outline-offset: -3px;
  }
</style>
