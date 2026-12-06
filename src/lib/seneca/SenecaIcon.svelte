<script lang="ts">
  import { ART_SIZE, SENECA } from "../theme/iconArt";

  let { size }: { size: number } = $props();
</script>

<!--
  계산기 아이콘이다. 창 아이콘과 같은 경로를 쓰고 색은 테마 변수에서 받는다.
  계산기 창에 따로 정한 색도 같은 변수로 내려오므로 색마다 그림을 따로 두지 않는다.
-->
<svg width={size} height={size} viewBox="0 0 {ART_SIZE} {ART_SIZE}" aria-hidden="true">
  <path class="background" d={SENECA.background} />
  <path class="signs" d={SENECA.signs} stroke-width={SENECA.stroke} />
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }

  .background {
    fill: var(--pn-accent);
  }

  .signs {
    fill: none;
    stroke: var(--pn-on-accent);
    stroke-linecap: round;
  }
</style>
