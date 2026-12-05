<script lang="ts">
  import { getCurrentWindow } from "@tauri-apps/api/window";

  type Direction = "North" | "South" | "East" | "West" | "NorthEast" | "NorthWest" | "SouthEast" | "SouthWest";

  let {
    edges = true,
    corner = 18,
  }: {
    /** 네 변에도 손잡이를 둘지 여부다. 창의 테두리가 이미 변을 잡아 주는 창에서는 끈다. */
    edges?: boolean;
    /** 모서리 손잡이의 한 변이다. 단위는 픽셀이다. */
    corner?: number;
  } = $props();

  const CORNERS: Direction[] = ["NorthWest", "NorthEast", "SouthWest", "SouthEast"];
  const EDGES: Direction[] = ["North", "South", "West", "East"];

  function start(event: MouseEvent, direction: Direction): void {
    if (event.button !== 0) return;
    // 누른 자리의 글자가 선택되거나 창 끌기가 함께 시작되지 않게 한다.
    event.preventDefault();
    event.stopPropagation();
    void getCurrentWindow()
      .startResizeDragging(direction)
      .catch(() => {
        // 크기를 바꿀 수 없는 창(최대화한 창)에서는 아무 일도 하지 않는다
      });
  }
</script>

<!--
  테두리가 없는 창의 크기를 바꾸는 손잡이다. 눈에 보이지 않고 마우스 모양만 바뀐다.
  창의 테두리는 몇 픽셀뿐이라 대각선으로 잡기 어렵다. 모서리마다 넉넉한 자리를 두어 대각선으로 끌 수 있게 한다.
  창을 끄는 영역 안에 놓여도 끌기가 시작되지 않도록 끌기에서 제외한다.
-->
<div class="grips" data-no-drag aria-hidden="true" style:--corner={`${corner}px`}>
  {#if edges}
    {#each EDGES as direction (direction)}
      <span class="grip edge" role="presentation" data-direction={direction} onmousedown={(event) => start(event, direction)}></span>
    {/each}
  {/if}
  {#each CORNERS as direction (direction)}
    <span class="grip corner" role="presentation" data-direction={direction} onmousedown={(event) => start(event, direction)}></span>
  {/each}
</div>

<style>
  /* 손잡이만 마우스를 받는다. 묶음 자체는 창 전체를 덮지만 아래의 화면을 가리지 않는다. */
  .grips {
    position: fixed;
    inset: 0;
    z-index: 50;
    pointer-events: none;
  }

  .grip {
    position: absolute;
    pointer-events: auto;
  }

  .edge {
    --edge: 5px;
  }

  .edge[data-direction="North"],
  .edge[data-direction="South"] {
    right: var(--corner);
    left: var(--corner);
    height: var(--edge);
    cursor: ns-resize;
  }

  .edge[data-direction="West"],
  .edge[data-direction="East"] {
    top: var(--corner);
    bottom: var(--corner);
    width: var(--edge);
    cursor: ew-resize;
  }

  .edge[data-direction="North"] {
    top: 0;
  }

  .edge[data-direction="South"] {
    bottom: 0;
  }

  .edge[data-direction="West"] {
    left: 0;
  }

  .edge[data-direction="East"] {
    right: 0;
  }

  .corner {
    width: var(--corner);
    height: var(--corner);
  }

  .corner[data-direction="NorthWest"] {
    top: 0;
    left: 0;
    cursor: nwse-resize;
  }

  .corner[data-direction="SouthEast"] {
    right: 0;
    bottom: 0;
    cursor: nwse-resize;
  }

  .corner[data-direction="NorthEast"] {
    top: 0;
    right: 0;
    cursor: nesw-resize;
  }

  .corner[data-direction="SouthWest"] {
    bottom: 0;
    left: 0;
    cursor: nesw-resize;
  }
</style>
