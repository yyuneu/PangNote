<script lang="ts">
  import { onMount, tick } from "svelte";

  import { resolveAppShortcut } from "./lib/shortcuts";
  import HelpOverlay from "./lib/ui/HelpOverlay.svelte";
  import CalendarWidget from "./lib/windows/CalendarWidget.svelte";
  import MainWindow from "./lib/windows/MainWindow.svelte";
  import SenecaWidget from "./lib/windows/SenecaWidget.svelte";
  import StickyWindow from "./lib/windows/StickyWindow.svelte";

  const params = new URLSearchParams(window.location.search);
  // 독립 메모 창은 주소의 note 값으로 표시할 메모를 전달받는다.
  const standaloneNoteId = params.get("note");
  // 위젯 창은 주소의 widget 값으로 구분한다.
  const widget = params.get("widget");

  let helpOpen = $state(false);
  let content = $state<MainWindow | StickyWindow | null>(null);

  function openHelp(): void {
    helpOpen = true;
  }

  async function closeHelp(): Promise<void> {
    helpOpen = false;
    await tick();
    // 안내를 열기 전에 포커스가 있던 곳이 사라졌으면 편집기로 돌려놓는다.
    if (document.activeElement === document.body) content?.focusEditor();
  }

  // 사용법 안내는 모든 창에서 같은 단축키로 여닫는다. 그 밖의 단축키는 각 창이 처리한다.
  function onKeydown(event: KeyboardEvent): void {
    if (resolveAppShortcut(event) !== "help") return;
    event.preventDefault();
    if (event.repeat) return;
    if (helpOpen) void closeHelp();
    else openHelp();
  }

  onMount(() => {
    window.addEventListener("keydown", onKeydown);
    return () => window.removeEventListener("keydown", onKeydown);
  });
</script>

<!-- 사용법 안내가 열려 있는 동안에는 뒤의 화면이 포커스와 입력을 받지 않는다. -->
<main inert={helpOpen}>
  {#if widget === "calendar"}
    <CalendarWidget {helpOpen} onhelp={openHelp} />
  {:else if widget === "seneca"}
    <SenecaWidget {helpOpen} onhelp={openHelp} />
  {:else if standaloneNoteId !== null}
    <StickyWindow bind:this={content} noteId={standaloneNoteId} {helpOpen} onhelp={openHelp} />
  {:else}
    <MainWindow bind:this={content} {helpOpen} onhelp={openHelp} />
  {/if}
</main>

{#if helpOpen}
  <HelpOverlay onclose={closeHelp} />
{/if}

<style>
  main {
    height: 100%;
  }
</style>
