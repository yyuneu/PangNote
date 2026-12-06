<script lang="ts">
  import { ART_SIZE, type IconLayer } from "../theme/iconArt";

  let { layers, size }: { layers: IconLayer[]; size: number } = $props();

  /** 그러데이션의 식별자가 같은 화면의 다른 아이콘과 겹치지 않게 한다. */
  const id = $props.id();
</script>

<!-- 아이콘을 층의 목록 그대로 그린다. 창 아이콘과 같은 모양과 색이다. -->
<svg width={size} height={size} viewBox="0 0 {ART_SIZE} {ART_SIZE}" aria-hidden="true">
  {#each layers as layer, index (index)}
    {@const paint = typeof layer.paint === "string" ? layer.paint : `url(#${id}-${index})`}
    {#if typeof layer.paint !== "string"}
      <defs>
        <linearGradient id="{id}-{index}" gradientUnits="userSpaceOnUse" x1="16" y1="16" x2="240" y2="240">
          <stop offset="0" stop-color={layer.paint.from} />
          <stop offset="1" stop-color={layer.paint.to} />
        </linearGradient>
      </defs>
    {/if}
    {#if layer.stroke}
      <path d={layer.d} fill="none" stroke={paint} stroke-width={layer.stroke} stroke-linecap="round" />
    {:else}
      <path d={layer.d} fill={paint} fill-rule={layer.rule ?? "nonzero"} />
    {/if}
  {/each}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
