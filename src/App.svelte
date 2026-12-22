<script lang="ts">
  import { onMount, tick } from "svelte";

  import { resolveAppShortcut } from "./lib/shortcuts";
  import type HelpOverlay from "./lib/ui/HelpOverlay.svelte";
  import { warmGlyphs } from "./lib/ui/warmGlyphs";
  import type MainWindow from "./lib/windows/MainWindow.svelte";
  import type StickyWindow from "./lib/windows/StickyWindow.svelte";

  const params = new URLSearchParams(window.location.search);
  // 독립 메모 창은 주소의 note 값으로 표시할 메모를 전달받는다.
  const standaloneNoteId = params.get("note");
  // 위젯 창은 주소의 widget 값으로 구분한다.
  const widget = params.get("widget");

  /**
   * 창의 종류마다 화면의 코드를 따로 불러온다. 창 하나가 다른 종류의 화면 코드를 읽고 실행하지 않는다.
   * 창들이 화면 프로세스 하나를 함께 쓰므로, 창을 띄울 때 실행하는 코드가 적을수록 다른 창이 멈추는 시간이 짧다.
   */
  const calendarWidget = widget === "calendar" ? import("./lib/windows/CalendarWidget.svelte") : null;
  const senecaWidget = widget === "seneca" ? import("./lib/windows/SenecaWidget.svelte") : null;
  // 이미지를 크게 보는 창이다. 주소의 id 값으로 볼 이미지를 전달받는다.
  const imageWindow = widget === "image" ? import("./lib/windows/ImageWindow.svelte") : null;
  const stickyWindow =
    widget === null && standaloneNoteId !== null ? import("./lib/windows/StickyWindow.svelte") : null;
  const mainWindow = widget === null && standaloneNoteId === null ? import("./lib/windows/MainWindow.svelte") : null;

  let helpOpen = $state(false);
  /** 떠 있는 안내다. 닫힌 뒤 막이 걷히는 동안에도 남아 있다. */
  let helpOverlay = $state.raw<HelpOverlay | null>(null);
  let content = $state<MainWindow | StickyWindow | null>(null);
  /**
   * 안내를 열기 전에 포커스가 있던 곳이다. 열면 뒤의 화면이 inert가 되어 포커스가 빠지므로 열기 전에 기억한다.
   * 안내 안에서 기억하면 이미 포커스가 빠진 뒤라 돌아갈 곳을 잃는다.
   */
  let helpReturn: HTMLElement | null = null;

  function openHelp(): void {
    // 막이 걷히는 짧은 동안에는 다시 열지 않는다. 걷히던 안내가 정리된 채로 되살아난다.
    if (helpOverlay) return;
    const active = document.activeElement;
    helpReturn = active instanceof HTMLElement && active !== document.body ? active : null;
    helpOpen = true;
  }

  async function closeHelp(): Promise<void> {
    if (!helpOpen) return;
    helpOpen = false;
    await tick();
    const target = helpReturn;
    helpReturn = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
    // 돌아갈 곳이 사라졌으면(메뉴의 항목에서 열었을 때) 편집기로 돌려놓는다.
    if (document.activeElement !== target) content?.focusEditor();
  }

  /** 대화 상자나 메뉴가 열려 있는지다. 그 위에 안내를 띄우면 가려진 버튼을 가리키게 된다. */
  function busyWithPopup(): boolean {
    return document.querySelector('main [aria-modal="true"], main [role="menu"]') !== null;
  }

  // 사용법 안내는 모든 창에서 같은 단축키로 여닫는다. 그 밖의 단축키는 각 창이 처리한다.
  function onKeydown(event: KeyboardEvent): void {
    // 이미지 창에는 사용법 안내가 없다.
    if (imageWindow || resolveAppShortcut(event) !== "help") return;
    event.preventDefault();
    if (event.repeat) return;
    if (helpOpen) void closeHelp();
    else if (!busyWithPopup()) openHelp();
  }

  onMount(() => {
    // 처음 펼치거나 여는 화면이 글꼴 조각을 불러오느라 끊기지 않도록 이 창의 글자를 한가할 때 미리 불러 둔다.
    if (!imageWindow) warmGlyphs(calendarWidget ? "calendar" : senecaWidget ? "seneca" : stickyWindow ? "sticky" : "main");
    window.addEventListener("keydown", onKeydown);
    return () => window.removeEventListener("keydown", onKeydown);
  });
</script>

<!-- 사용법 안내가 열려 있는 동안에는 뒤의 화면이 포커스와 입력을 받지 않는다. -->
<main inert={helpOpen}>
  {#if calendarWidget}
    {#await calendarWidget then { default: CalendarWidget }}
      <CalendarWidget {helpOpen} onhelp={openHelp} />
    {/await}
  {:else if senecaWidget}
    {#await senecaWidget then { default: SenecaWidget }}
      <SenecaWidget {helpOpen} onhelp={openHelp} />
    {/await}
  {:else if imageWindow}
    {#await imageWindow then { default: ImageWindow }}
      <ImageWindow imageId={params.get("id") ?? ""} />
    {/await}
  {:else if stickyWindow && standaloneNoteId !== null}
    {#await stickyWindow then { default: StickyWindow }}
      <StickyWindow bind:this={content} noteId={standaloneNoteId} {helpOpen} onhelp={openHelp} />
    {/await}
  {:else if mainWindow}
    {#await mainWindow then { default: MainWindow }}
      <MainWindow bind:this={content} {helpOpen} onhelp={openHelp} />
    {/await}
  {/if}
</main>

<!-- 사용법 안내는 처음 열 때 불러온다. -->
{#if helpOpen}
  {#await import("./lib/ui/HelpOverlay.svelte") then { default: Overlay }}
    <Overlay bind:this={helpOverlay} onclose={closeHelp} />
  {/await}
{/if}

<style>
  main {
    height: 100%;
  }
</style>
