<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  import ImageViewer from "../ui/ImageViewer.svelte";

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
    // 포커스가 그림 밖에 있어도 Esc로 닫는다.
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeydown);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      void stop.then((unlisten) => unlisten());
    };
  });
</script>

<div class="window">
  {#if id !== null}
    {#key id}
      <ImageViewer {id} standalone onready={reveal} onclose={close} />
    {/key}
  {:else}
    <p>이미지를 찾을 수 없어요.</p>
  {/if}
</div>

<style>
  .window {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #15131c;
    color: #cfcbd8;
    font-size: 13px;
  }
</style>
