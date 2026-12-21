<script lang="ts">
  import { t } from "../i18n";
  import { hexToHsv, hsvToHex, normalizeHex } from "../theme/color";

  let {
    value,
    label,
    onchange,
  }: {
    /** 지금 색이다. `#rrggbb`다. */
    value: string;
    /** 무엇의 색인지다. 화면 읽기 프로그램에 알린다. */
    label: string;
    onchange: (hex: string) => void;
  } = $props();

  // 색상·채도·명도를 따로 들고 있는다. HEX로만 들면 회색이나 검정에서 색상을 잃어 손잡이가 튄다.
  let hue = $state(0);
  let saturation = $state(0);
  let brightness = $state(1);
  /** 마지막으로 내보낸 색이다. 밖에서 같은 값이 돌아오면 다시 읽지 않는다. */
  let emitted = "";
  let dragging = $state<"area" | "hue" | null>(null);

  // 밖에서 색이 바뀌면(HEX 입력, 미리 정한 색) 손잡이를 맞춘다.
  $effect(() => {
    const hex = normalizeHex(value);
    if (!hex || hex === emitted) return;
    emitted = hex;
    const next = hexToHsv(hex);
    if (next.s > 0 && next.v > 0) hue = next.h;
    saturation = next.s;
    brightness = next.v;
  });

  function emit(): void {
    emitted = hsvToHex({ h: hue, s: saturation, v: brightness });
    onchange(emitted);
  }

  const clamp = (number: number) => Math.min(1, Math.max(0, number));

  function moveArea(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    saturation = clamp((event.clientX - rect.left) / rect.width);
    brightness = 1 - clamp((event.clientY - rect.top) / rect.height);
    emit();
  }

  function moveHue(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    hue = clamp((event.clientX - rect.left) / rect.width) * 360;
    emit();
  }

  /** 누른 채 끌면 영역 밖으로 나가도 따라온다. */
  function start(kind: "area" | "hue", event: PointerEvent): void {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragging = kind;
    if (kind === "area") moveArea(event);
    else moveHue(event);
  }

  function move(kind: "area" | "hue", event: PointerEvent): void {
    if (dragging !== kind) return;
    if (kind === "area") moveArea(event);
    else moveHue(event);
  }

  function areaKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 0.1 : 0.02;
    if (event.key === "ArrowLeft") saturation = clamp(saturation - step);
    else if (event.key === "ArrowRight") saturation = clamp(saturation + step);
    else if (event.key === "ArrowUp") brightness = clamp(brightness + step);
    else if (event.key === "ArrowDown") brightness = clamp(brightness - step);
    else return;
    event.preventDefault();
    event.stopPropagation();
    emit();
  }

  function hueKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 20 : 3;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") hue = Math.max(0, hue - step);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") hue = Math.min(360, hue + step);
    else return;
    event.preventDefault();
    event.stopPropagation();
    emit();
  }

  const pure = $derived(hsvToHex({ h: hue, s: 1, v: 1 }));
  const current = $derived(hsvToHex({ h: hue, s: saturation, v: brightness }));
</script>

<!-- 앱의 색 선택기다. Windows 기본 색 선택 창 대신 쓴다. 위의 넓은 칸에서 채도와 밝기를, 아래 띠에서 색상을 고른다. -->
<div class="picker" style:--pure={pure} style:--current={current}>
  <div
    class="area"
    class:dragging={dragging === "area"}
    role="slider"
    tabindex="0"
    aria-label={t("{0} 채도와 밝기", label)}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(saturation * 100)}
    aria-valuetext={t("채도 {0}%, 밝기 {1}%", Math.round(saturation * 100), Math.round(brightness * 100))}
    onpointerdown={(event) => start("area", event)}
    onpointermove={(event) => move("area", event)}
    onpointerup={() => (dragging = null)}
    onpointercancel={() => (dragging = null)}
    onkeydown={areaKey}
  >
    <span class="thumb" style:left="{saturation * 100}%" style:top="{(1 - brightness) * 100}%"></span>
  </div>
  <div
    class="hue"
    class:dragging={dragging === "hue"}
    role="slider"
    tabindex="0"
    aria-label={t("{0} 색상", label)}
    aria-valuemin={0}
    aria-valuemax={360}
    aria-valuenow={Math.round(hue)}
    onpointerdown={(event) => start("hue", event)}
    onpointermove={(event) => move("hue", event)}
    onpointerup={() => (dragging = null)}
    onpointercancel={() => (dragging = null)}
    onkeydown={hueKey}
  >
    <span class="thumb" style:left="{(hue / 360) * 100}%"></span>
  </div>
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 2px 7px 4px;
    user-select: none;
  }

  /* 채도(가로)와 밝기(세로)다. 흰색에서 고른 색상으로, 그 위에 아래로 갈수록 검정을 덮는다. */
  .area {
    position: relative;
    height: 112px;
    border-radius: 10px;
    outline-offset: 2px;
    background:
      linear-gradient(to top, #000000, rgba(0, 0, 0, 0)),
      linear-gradient(to right, #ffffff, var(--pure));
    box-shadow: inset 0 0 0 1px var(--pn-border);
    cursor: crosshair;
    touch-action: none;
  }

  .hue {
    position: relative;
    height: 12px;
    border-radius: 999px;
    outline-offset: 3px;
    background: linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000);
    box-shadow: inset 0 0 0 1px var(--pn-border);
    cursor: pointer;
    touch-action: none;
  }

  /* 손잡이: 지금 색을 담은 흰 테 동그라미다. 올리면 조금, 끌면 더 커진다. 위치에는 전환을 주지 않아 손을 바로 따라온다. */
  .thumb {
    position: absolute;
    width: 16px;
    height: 16px;
    margin: -8px 0 0 -8px;
    border: 2.5px solid #ffffff;
    border-radius: 999px;
    background: var(--current);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .hue .thumb {
    top: 50%;
    background: var(--pure);
  }

  .area:hover .thumb,
  .hue:hover .thumb {
    scale: 1.15;
  }

  .area.dragging .thumb,
  .hue.dragging .thumb {
    scale: 1.35;
  }
</style>
