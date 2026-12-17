<script lang="ts">
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import Keyboard from "@lucide/svelte/icons/keyboard";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { HELP_ITEMS, shortcutGroupsFor, type HelpItem, type HelpWindow } from "../help/items";
  import { layoutCoachMarks, type CoachLayout, type CoachTarget } from "../help/layout";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";

  let { onclose }: { onclose: () => void } = $props();

  /** 묶음과 큰 버튼을 두르는 테두리의 간격이다. 아이콘 버튼은 붙어 있으므로 버튼에 꼭 맞게 두른다. */
  const GROUP_PADDING = 4;
  /** 열린 뒤 매 프레임 위치를 확인하는 시간이다. 등장 애니메이션이 끝나기에 충분하다. */
  const SETTLE_MILLISECONDS = 1200;
  /** 이름과 단축키 사이의 간격이다. 스타일의 값과 같다. */
  const NAME_GAP = 8;
  /** 설명 카드의 안쪽 여백이다. 스타일의 값과 같다. */
  const LABEL_PAD_X = 11;
  const LABEL_PAD_Y = 7;
  /**
   * 설명 글을 줄이는 단계다. 창이 작아 설명 글이 서로 만나면 다음 단계로 넘어간다.
   * 0은 전부, 1은 이름과 단축키, 2는 이름만 표시한다.
   */
  const DENSITIES = [0, 1, 2] as const;
  type Density = (typeof DENSITIES)[number];
  /** 모서리가 둥글지 않은 요소를 두르는 테두리의 둥글기다. */
  const DEFAULT_RADIUS = 6;
  /** 제목 줄을 찾지 못했을 때 쓰는 제목 줄의 아래 끝이다. 메모 관리 창의 제목 줄 높이와 같다. */
  const FALLBACK_BAR = 44;
  /** 단추 줄과 설명 글 사이에 비워 두는 간격이다. */
  const DOCK_GAP = 8;
  /** 단추 줄과 창의 왼쪽, 오른쪽 끝 사이에 남기는 간격이다. */
  const DOCK_MARGIN = 8;
  /** 요소가 창이나 스크롤 영역의 가장자리를 이만큼 넘어도 보이는 것으로 본다. 소수점 아래의 어긋남을 무시한다. */
  const VISIBLE_SLACK = 2;
  /**
   * 안내가 제목 줄에서 옮겨 받는 색 변수다. 테마가 메모 색과 위젯 색으로 바꾸는 변수 가운데 안내가 쓰는 것이다.
   * `.pn-soft`의 변수는 이 값들로 다시 계산된다.
   */
  const COLOR_TOKENS = [
    "--pn-accent",
    "--pn-accent-line",
    "--pn-accent-soft",
    "--pn-accent-strong",
    "--pn-accent-text",
    "--pn-border",
    "--pn-hover",
    "--pn-on-accent",
    "--pn-surface",
    "--pn-text",
  ];

  interface Bar {
    bottom: number;
    kind: HelpWindow;
    /** 제목 줄에 적용된 색 변수를 `이름:값` 꼴로 이은 것이다. */
    tokens: string;
    /** 위젯의 둥근 틀 밖을 자르는 `clip-path`다. 틀이 없는 창이면 `null`이다. */
    clip: string | null;
  }

  let root: HTMLElement;
  let dock: HTMLElement;
  let closeButton: HTMLButtonElement;
  let views: HTMLElement;
  let viewPick: HTMLElement;
  let guideButton: HTMLButtonElement;
  let viewSlider: SlidingIndicator | undefined;
  /** 설명 글의 크기를 재기 위한 요소다. 항목의 `target`으로 찾는다. */
  const labelElements: Record<string, HTMLElement | null> = {};

  let viewport = $state({ width: 0, height: 0 });
  /** 현재 창에 보이는 항목이다. */
  let visibleItems = $state<HelpItem[]>([]);
  let layout = $state<CoachLayout>({ marks: [], overflow: false });
  let density = $state<Density>(0);
  /** 요소마다 테두리에 적용할 둥글기다. */
  let radii = $state<Record<string, number>>({});
  /**
   * 안내의 단추 줄을 두는 창의 제목 줄이다. 아래 끝의 높이, 창의 종류, 제목 줄에 적용된 색 변수다.
   * 단추 줄은 제목 줄의 가운데에 있다. 설명 글이 단추 줄을 피해 놓이므로 창 크기와 관계없이 자리가 같다.
   */
  let bar = $state<Bar>({ bottom: FALLBACK_BAR, kind: "main", tokens: "", clip: null });
  /** 단추 줄의 가로 가운데다. 재기 전에는 창의 가운데다. */
  let dockCenter = $state<number | null>(null);
  /** 단축키 목록을 펼쳤는지 여부다. 펼치면 버튼 설명은 잠시 감춘다. */
  let sheetOpen = $state(false);
  /** 위치 계산에 사용한 값이다. 달라졌을 때만 화면을 갱신한다. */
  let signature = "";

  const marksById = $derived(new Map(layout.marks.map((mark) => [mark.id, mark])));
  const groups = $derived(shortcutGroupsFor(bar.kind));

  /**
   * 제목 줄을 읽는다. 제목 줄에 적용된 색 변수를 함께 읽어 안내가 그 창의 색을 따르게 한다.
   * 메모 창은 메모 색, 위젯은 위젯 색, 메모 관리 창은 앱 색이다. 안내는 창의 화면 밖에 놓이므로 직접 옮겨 준다.
   */
  function readBar(): Bar {
    const element = document.querySelector<HTMLElement>("[data-help-bar]");
    const rect = element?.getBoundingClientRect();
    const kind = element?.dataset.helpBar;
    const style = element ? getComputedStyle(element) : null;
    // 위젯은 둥근 틀 밖이 투명하다. 막이 틀 밖까지 덮으면 바탕화면에 네모난 어두운 모서리가 보이므로 틀 모양으로 자른다.
    const frame = element?.closest<HTMLElement>("[data-help-frame]");
    let clip: string | null = null;
    if (frame) {
      const box = frame.getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0;
      clip =
        `inset(${Math.round(box.top)}px ${Math.round(window.innerWidth - box.right)}px ` +
        `${Math.round(window.innerHeight - box.bottom)}px ${Math.round(box.left)}px round ${radius}px)`;
    }
    return {
      bottom: rect && rect.height > 0 ? Math.round(rect.bottom) : FALLBACK_BAR,
      kind: kind === "sticky" || kind === "calendar" || kind === "seneca" ? kind : "main",
      tokens: style
        ? COLOR_TOKENS.map((name) => [name, style.getPropertyValue(name).trim()])
            .filter(([, value]) => value !== "")
            .map(([name, value]) => `${name}:${value}`)
            .join(";")
        : "",
      clip,
    };
  }

  /** 요소를 잘라 내는 조상(넘친 부분을 숨기거나 스크롤하는 요소)이다. 조상의 스타일은 거의 바뀌지 않으므로 요소마다 한 번만 찾는다. */
  const clippers = new WeakMap<Element, Element[]>();

  function clippersOf(element: Element): Element[] {
    let list = clippers.get(element);
    if (!list) {
      list = [];
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") list.push(parent);
      }
      clippers.set(element, list);
    }
    return list;
  }

  /** 요소가 창과 자르는 조상 안에 모두 보이는지 여부다. 스크롤에 가려 일부만 보이는 요소는 가리키지 않는다. */
  function fullyVisible(element: Element, rect: DOMRect, size: { width: number; height: number }): boolean {
    const inside = (box: { left: number; top: number; right: number; bottom: number }) =>
      rect.left >= box.left - VISIBLE_SLACK &&
      rect.top >= box.top - VISIBLE_SLACK &&
      rect.right <= box.right + VISIBLE_SLACK &&
      rect.bottom <= box.bottom + VISIBLE_SLACK;
    return (
      inside({ left: 0, top: 0, right: size.width, bottom: size.height }) &&
      clippersOf(element).every((clipper) => inside(clipper.getBoundingClientRect()))
    );
  }

  /**
   * 단추 줄의 가로 가운데를 정한다. 창의 가운데에 두고, 제목 줄 안의 안내 대상과 겹치면 그 대상의 바깥으로 비켜 둔다.
   * 위젯처럼 제목 줄의 가운데 가까이까지 버튼이 있는 좁은 창에서만 비켜 나므로 같은 창에서는 늘 같은 자리다.
   */
  function dockCenterFor(width: number, dockWidth: number, blockers: { left: number; right: number }[]): number {
    const half = dockWidth / 2 + DOCK_GAP;
    let center = width / 2;
    for (let pass = 0; pass <= blockers.length; pass++) {
      const hit = blockers.find((box) => center - half < box.right && center + half > box.left);
      if (!hit) break;
      center = (hit.left + hit.right) / 2 >= center ? hit.left - half : hit.right + half;
    }
    const min = DOCK_MARGIN + dockWidth / 2;
    return Math.min(Math.max(center, min), Math.max(min, width - DOCK_MARGIN - dockWidth / 2));
  }

  /**
   * 버튼의 현재 위치를 읽어 테두리, 연결선, 설명 글의 위치를 다시 계산한다.
   * 화면이 그려질 때마다 호출되므로 값이 달라졌을 때만 상태를 바꾼다.
   */
  function measure(): void {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const nextBar = readBar();
    const found: HelpItem[] = [];
    const measured: {
      id: string;
      rect: DOMRect;
      padding: number;
      beside: boolean;
      /** 한 줄 설명, 이름, 단축키의 크기다. 숨긴 단계에서도 크기는 잴 수 있다. */
      description: { width: number; height: number };
      nameWidth: number;
      keysWidth: number;
      rowHeight: number;
    }[] = [];
    const nextRadii: Record<string, number> = {};
    const barElement = document.querySelector("[data-help-bar]");
    /** 제목 줄 안에 있는 안내 대상의 테두리가 차지하는 가로 범위다. */
    const barBoxes: { left: number; right: number }[] = [];

    for (const item of HELP_ITEMS) {
      const element = document.querySelector<HTMLElement>(`[data-help="${item.target}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || !fullyVisible(element, rect, size)) continue;
      found.push(item);
      const padding = item.group ? GROUP_PADDING : 0;
      if (barElement?.contains(element)) barBoxes.push({ left: rect.left - padding, right: rect.right + padding });
      const ownRadius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      nextRadii[item.target] = (ownRadius || DEFAULT_RADIUS) + padding;

      const label = labelElements[item.target];
      const description = label?.querySelector<HTMLElement>(".description");
      const name = label?.querySelector<HTMLElement>(".name");
      const nameText = label?.querySelector<HTMLElement>(".name-text");
      // 설명 글이 아직 그려지지 않은 항목은 다음 호출에서 계산한다.
      if (!description || !name || !nameText) continue;
      const keys = label?.querySelector<HTMLElement>("kbd");
      measured.push({
        id: item.target,
        rect,
        padding,
        beside: item.side === true,
        description: { width: description.offsetWidth, height: description.offsetHeight },
        nameWidth: nameText.offsetWidth,
        keysWidth: keys ? keys.offsetWidth + NAME_GAP : 0,
        rowHeight: name.offsetHeight,
      });
    }

    // offset 값은 등장 애니메이션의 변형과 가운데 맞춤의 translate를 빼고 잰다.
    const nextDockCenter = dockCenterFor(size.width, dock.offsetWidth, barBoxes);
    const dockBox = {
      left: nextDockCenter - dock.offsetWidth / 2 - DOCK_GAP,
      top: dock.offsetTop - DOCK_GAP,
      width: dock.offsetWidth + DOCK_GAP * 2,
      height: dock.offsetHeight + DOCK_GAP * 2,
    };
    const next = JSON.stringify([size, nextBar, dockBox, found.map((item) => item.target), measured, nextRadii]);
    if (next === signature) return;
    signature = next;

    viewport = size;
    bar = nextBar;
    dockCenter = nextDockCenter;
    visibleItems = found;
    radii = nextRadii;
    // 설명 글의 크기를 모두 잰 뒤에 배치한다. 일부만 놓으면 나중에 자리가 바뀐다.
    if (measured.length !== found.length) return;

    const targetsFor = (step: Density, items: typeof measured): CoachTarget[] =>
      items.map((item) => {
        const { left, top, width, height } = item.rect;
        const rowWidth = item.nameWidth + (step === 2 ? 0 : item.keysWidth);
        const descriptionHeight = step === 0 ? item.description.height : 0;
        const contentWidth = step === 0 ? Math.max(item.description.width, rowWidth) : rowWidth;
        return {
          id: item.id,
          rect: { left, top, width, height },
          padding: item.padding,
          beside: item.beside,
          labelWidth: contentWidth + LABEL_PAD_X * 2,
          labelHeight: descriptionHeight + item.rowHeight + LABEL_PAD_Y * 2,
          nameCenterY: LABEL_PAD_Y + descriptionHeight + item.rowHeight / 2,
        };
      });

    // 설명 글이 서로 만나지 않는 가장 자세한 단계를 고른다.
    for (const step of DENSITIES) {
      layout = layoutCoachMarks(targetsFor(step, measured), size, { reserved: [dockBox] });
      density = step;
      if (!layout.overflow) break;
    }
    // 이름만 보여도 만나면 덜 중요한 항목부터 뺀다. 뺀 항목은 테두리와 설명 없이 막 아래에 남는다.
    // 아주 작은 창에서만 일어나고, 창을 키우면 다시 계산하여 돌아온다.
    let kept = measured;
    while (layout.overflow && kept.length > 1) {
      kept = kept.slice(0, -1);
      layout = layoutCoachMarks(targetsFor(2, kept), size, { reserved: [dockBox] });
    }
  }

  /** 버튼 설명과 단축키 목록 가운데 볼 것을 고른다. 고른 쪽으로 선택 표시가 미끄러진다. */
  function showSheet(open: boolean): void {
    sheetOpen = open;
    viewSlider?.place(`[data-view="${open ? "shortcuts" : "guide"}"]`, "select");
  }

  /** 막을 누르면 펼친 단축키 목록을 먼저 접고, 접혀 있으면 안내를 닫는다. */
  function onScrim(): void {
    if (sheetOpen) showSheet(false);
    else onclose();
  }

  // 포커스가 어디에 있든 동작하도록 창에서 키 입력을 받는다.
  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (sheetOpen) {
        showSheet(false);
        guideButton.focus();
      } else {
        onclose();
      }
    } else if (event.key === "Tab") {
      // 포커스는 안내 안에서만 돈다. 뒤의 화면은 inert라 포커스를 받지 않는다.
      // 단축키 목록은 길면 안에서 굴러가므로 방향키로 굴릴 수 있게 포커스를 받는다.
      event.preventDefault();
      const focusable = [...root.querySelectorAll<HTMLElement>("button, .sheet")];
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const step = event.shiftKey ? -1 : 1;
      focusable[(index + step + focusable.length) % focusable.length]?.focus();
    }
  }

  // 닫은 뒤 포커스를 돌려놓는 일은 안내를 여닫는 쪽(App)이 한다.
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    // 단추 줄은 처음부터 제자리에 있으므로 바로 포커스를 준다.
    closeButton.focus();
    viewSlider = new SlidingIndicator(views, viewPick, "horizontal");
    viewSlider.place('[data-view="guide"]', "instant");

    // 열린 직후에는 등장 애니메이션과 글꼴 적용으로 버튼이 움직이므로 매 프레임 위치를 확인한다.
    // 그 뒤에는 창 크기 변경, 요소 크기 변화, 애니메이션 끝, 글꼴 로드가 있을 때만 확인한다.
    // 저사양 PC에서 안내를 열어 둔 동안 계속 위치를 다시 재지 않기 위함이다.
    const openedAt = performance.now();
    let frame = 0;
    const track = () => {
      measure();
      frame = performance.now() - openedAt < SETTLE_MILLISECONDS ? requestAnimationFrame(track) : 0;
    };
    frame = requestAnimationFrame(track);

    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
      }
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    for (const target of document.querySelectorAll("[data-help]")) observer.observe(target);
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    void document.fonts.ready.then(schedule);

    return () => {
      cancelAnimationFrame(frame);
      viewSlider?.destroy();
      viewSlider = undefined;
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      window.removeEventListener("keydown", onKeydown, true);
    };
  });
</script>

<!-- 색은 모두 테마의 변수에서 만든다. 메모 창은 메모 색, 위젯은 위젯 색, 메모 관리 창은 앱 색을 따른다. -->
<div
  class="overlay pn-soft"
  class:sheet-open={sheetOpen}
  style={bar.tokens}
  style:clip-path={bar.clip}
  role="dialog"
  aria-modal="true"
  aria-label="사용법"
  style:--bar-bottom="{bar.bottom}px"
  bind:this={root}
  out:fadeSoft={{ duration: 200 }}
>
  <!-- 버튼이 있는 자리만 뚫어 둔 반투명 막과 테두리, 연결선이다. 막을 누르면 닫힌다. -->
  <svg class="canvas" width={viewport.width} height={viewport.height} aria-hidden="true" onclick={onScrim}>
    <defs>
      <mask id="help-spotlight">
        <rect width="100%" height="100%" fill="#fff" />
        {#each layout.marks as mark (mark.id)}
          <rect
            class="hole"
            x={mark.outline.left}
            y={mark.outline.top}
            width={mark.outline.width}
            height={mark.outline.height}
            rx={radii[mark.id] ?? DEFAULT_RADIUS}
            fill="#000"
          />
        {/each}
      </mask>
    </defs>
    <rect class="scrim" width="100%" height="100%" mask="url(#help-spotlight)" />

    <g class="marks">
      {#each visibleItems as item, index (item.target)}
        {@const mark = marksById.get(item.target)}
        {#if mark}
          <g style:--delay="{index * 30}ms">
            <rect
              class="halo"
              x={mark.outline.left}
              y={mark.outline.top}
              width={mark.outline.width}
              height={mark.outline.height}
              rx={radii[item.target] ?? DEFAULT_RADIUS}
            />
            <rect
              class="outline"
              class:dashed={item.group}
              x={mark.outline.left}
              y={mark.outline.top}
              width={mark.outline.width}
              height={mark.outline.height}
              rx={radii[item.target] ?? DEFAULT_RADIUS}
            />
            <path class="leader" d={mark.path} pathLength="1" />
            <circle class="dot" cx={mark.dotX} cy={mark.dotY} r="3" />
          </g>
        {/if}
      {/each}
    </g>
  </svg>

  <div class="labels">
    {#each visibleItems as item, index (item.target)}
      {@const mark = marksById.get(item.target)}
      <div
        class="label"
        class:placed={mark !== undefined}
        data-side={mark?.side ?? "right"}
        data-density={density}
        style:left="{mark?.labelLeft ?? 0}px"
        style:top="{mark?.labelTop ?? 0}px"
        style:--delay="{index * 30}ms"
        bind:this={labelElements[item.target]}
      >
        <span class="description">{item.description}</span>
        <span class="name">
          <span class="name-text">{item.name}</span>
          {#if item.keys}<kbd>{item.keys}</kbd>{/if}
        </span>
      </div>
    {/each}
  </div>

  <!-- 단추 줄은 창의 제목 줄 가운데에 있다. 창 크기나 화면 구성이 바뀌어도 닫기 단추의 자리가 같다.
       위젯처럼 제목 줄의 버튼이 가운데 가까이까지 오면 그 버튼을 가리지 않게 옆으로 비켜 난다. -->
  <div
    class="dock"
    role="toolbar"
    aria-label="사용법"
    style:left={dockCenter === null ? null : `${dockCenter}px`}
    bind:this={dock}
  >
    <div class="views" bind:this={views}>
      <span class="view-pick" aria-hidden="true" bind:this={viewPick}></span>
      <button
        type="button"
        class="view"
        data-view="guide"
        aria-label="사용법"
        aria-pressed={!sheetOpen}
        bind:this={guideButton}
        onclick={() => showSheet(false)}
      >
        <span class="view-content"><CircleQuestionMark size={15} /><span class="text">사용법</span></span>
      </button>
      <button
        type="button"
        class="view"
        data-view="shortcuts"
        aria-label="단축키"
        aria-pressed={sheetOpen}
        onclick={() => showSheet(true)}
      >
        <span class="view-content"><Keyboard size={15} /><span class="text">단축키</span></span>
      </button>
    </div>
    <button type="button" class="pn-soft-button primary close" aria-label="닫기" bind:this={closeButton} onclick={onclose}>
      <X size={15} strokeWidth={2.4} />
      <span class="text">닫기</span>
    </button>
  </div>

  {#if sheetOpen}
    <!-- 앱의 단축키 전체다. 설정의 단축키 화면과 같은 목록이다. 길면 안에서 굴린다.
         마우스 없이도 굴릴 수 있게 목록이 포커스를 받는다. 굴러가는 영역은 포커스를 받아야 방향키가 듣는다. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section
      class="sheet"
      id="help-shortcuts"
      aria-label="단축키"
      tabindex="0"
      in:popIn={{ origin: "top center", y: -6, scale: 0.96 }}
      out:popOut={{ origin: "top center", y: -4 }}
    >
      <div class="groups">
        {#each groups as group (group.title)}
          <div class="group">
            <h3>{group.title}</h3>
            <dl>
              {#each group.items as shortcut (shortcut.name)}
                <div class="row">
                  <dt>{shortcut.name}</dt>
                  <dd><kbd>{shortcut.keys}</kbd></dd>
                </div>
              {/each}
            </dl>
          </div>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .overlay {
    /* 막은 어둡게 두고 테마의 강조색을 섞는다. 선은 막 위에서 보이도록 강조색을 밝힌다. */
    --coach-scrim: color-mix(in srgb, var(--pn-accent) 20%, var(--pn-coach-dim));
    --coach-line: color-mix(in srgb, var(--pn-accent) 60%, var(--pn-coach-light));
    /* 카드의 그림자와 가는 테다. 어두운 테마에서도 카드가 막과 구별된다. */
    --coach-shadow:
      0 8px 22px color-mix(in srgb, var(--pn-coach-dim) 55%, transparent),
      0 0 0 1px var(--pn-soft-edge);
    --coach-subtle: color-mix(in srgb, var(--pn-text) 62%, var(--pn-surface));
    position: fixed;
    inset: 0;
    z-index: 100;
    overflow: hidden;
    color: var(--pn-text);
  }

  .canvas {
    position: absolute;
    inset: 0;
  }

  .scrim {
    fill: var(--coach-scrim);
    animation: fade 200ms var(--pn-ease-out) backwards;
  }

  /* 단축키 목록을 펼치면 버튼 설명과 뚫어 둔 자리를 감춘다. 목록을 접으면 그대로 돌아온다. */
  .hole,
  .marks,
  .labels {
    transition: opacity 200ms var(--pn-ease-soft);
  }

  .sheet-open .hole,
  .sheet-open .marks,
  .sheet-open .labels {
    opacity: 0;
  }

  /* 버튼을 두르는 테는 날짜 알약의 테처럼 가는 선과 옅은 번짐이다. */
  .halo {
    fill: none;
    stroke: var(--coach-line);
    stroke-width: 6;
    stroke-opacity: 0.22;
    animation: fade 260ms var(--pn-ease-out) backwards;
    animation-delay: var(--delay);
  }

  .outline {
    fill: none;
    stroke: var(--coach-line);
    stroke-width: 1.75;
    animation: fade 260ms var(--pn-ease-out) backwards;
    animation-delay: var(--delay);
  }

  .outline.dashed {
    stroke-dasharray: 5 4;
  }

  .leader {
    fill: none;
    stroke: var(--coach-line);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-dasharray: 1;
    animation: draw 420ms var(--pn-ease-out) backwards;
    animation-delay: calc(var(--delay) + 80ms);
  }

  .dot {
    fill: var(--coach-line);
    animation: fade 200ms var(--pn-ease-out) backwards;
    animation-delay: calc(var(--delay) + 380ms);
  }

  /* 설명은 날짜 선택기와 같은 부드러운 카드다. 여백은 스크립트의 LABEL_PAD 값과 같다. */
  .label {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    box-sizing: border-box;
    width: max-content;
    padding: 7px 11px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-soft-card);
    box-shadow: var(--coach-shadow);
    /* 위치가 계산되기 전에는 크기만 재고 보이지 않게 둔다. */
    visibility: hidden;
    pointer-events: none;
  }

  .label[data-side="left"] {
    align-items: flex-end;
    text-align: right;
  }

  .label[data-side="center"] {
    align-items: center;
    text-align: center;
  }

  /* 창이 작으면 한 줄 설명을, 더 작으면 단축키도 숨긴다. 크기는 계속 잴 수 있게 흐름에서만 뺀다. */
  .label:not([data-density="0"]) .description,
  .label[data-density="2"] kbd {
    position: absolute;
    visibility: hidden;
  }

  .label.placed {
    visibility: visible;
    animation: label-in 360ms var(--pn-ease-spring) backwards;
    animation-delay: calc(var(--delay) + 300ms);
  }

  .description {
    color: var(--coach-subtle);
    font-size: 12px;
    line-height: 1.5;
    white-space: nowrap;
  }

  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--pn-text);
    font-size: 14px;
    font-weight: 700;
    line-height: 1.45;
    white-space: nowrap;
  }

  /* 단축키는 날짜 선택기의 칩처럼 옅은 강조색 바탕의 글자다. */
  kbd {
    padding: 1px 7px;
    border-radius: 7px;
    background: var(--pn-soft-tint);
    color: var(--pn-accent-text);
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
  }

  /* 제목 줄의 가운데에 붙은 알약 모양의 단추 줄이다. 높이는 30px이고 제목 줄 안에서 위아래 가운데다. */
  .dock {
    position: absolute;
    top: max(4px, calc((var(--bar-bottom) - 30px) / 2));
    left: 50%;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 3px;
    box-sizing: border-box;
    height: 30px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--pn-soft-card);
    box-shadow: var(--coach-shadow);
    translate: -50% 0;
    animation: pop-pill 460ms var(--pn-ease-spring) backwards;
  }

  /* 버튼 설명과 단축키 목록을 고르는 탭이다. 고른 탭으로 선택 표시가 미끄러진다. */
  .views {
    position: relative;
    display: flex;
    gap: 2px;
  }

  .view-pick {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    border-radius: 999px;
    background: var(--pn-soft-badge);
    opacity: 0;
    pointer-events: none;
  }

  .view {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    height: 24px;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--pn-accent-text);
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .view:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: 1px;
  }

  .view-content {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .view-content > :global(svg) {
    color: var(--pn-accent);
  }

  .view[aria-pressed="false"]:hover .view-content {
    scale: 1.06;
  }

  .view:active .view-content {
    scale: 0.92;
  }

  .dock .pn-soft-button {
    height: 24px;
    padding: 0 11px 0 9px;
    border-radius: 999px;
    font-size: 12.5px;
    gap: 5px;
  }

  /* 좁은 창에서는 탭의 글자를, 아주 좁으면 닫기의 글자도 뺀다. 머리띠의 버튼과 겹치지 않게 한다. */
  @media (max-width: 420px) {
    .view {
      padding: 0 9px;
    }

    .view .text {
      display: none;
    }
  }

  @media (max-width: 300px) {
    .close .text {
      display: none;
    }

    .dock .close {
      padding: 0 9px;
    }
  }

  /* 단추 줄 바로 아래로 펼쳐지는 단축키 목록이다. 넓은 창에서는 두 단으로 놓는다. */
  .sheet {
    position: absolute;
    top: calc(var(--bar-bottom) + 6px);
    left: 50%;
    z-index: 1;
    box-sizing: border-box;
    width: min(600px, calc(100vw - 24px));
    max-height: calc(100vh - var(--bar-bottom) - 18px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 14px 18px 4px;
    border-radius: 18px;
    background: var(--pn-soft-card);
    box-shadow: var(--coach-shadow);
    translate: -50% 0;
  }

  /* 키보드로 들어오면 방향키로 굴릴 수 있다는 것을 테로 알린다. */
  .sheet:focus-visible {
    outline: 2px solid var(--pn-accent);
    outline-offset: -2px;
  }

  .groups {
    columns: 240px 2;
    column-gap: 28px;
  }

  .group {
    break-inside: avoid;
    padding-bottom: 12px;
  }

  h3 {
    margin: 0 0 4px;
    color: var(--pn-accent-text);
    font-size: 12px;
    font-weight: 700;
  }

  dl {
    margin: 0;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    min-height: 28px;
  }

  .row + .row {
    border-top: 1px solid var(--pn-soft-divider);
  }

  dt {
    font-size: 13px;
  }

  dd {
    margin: 0;
  }

  /* 움직임을 줄이는 설정에서는 차례로 나타나는 지연도 없앤다. */
  @media (prefers-reduced-motion: reduce) {
    .halo,
    .outline,
    .leader,
    .dot,
    .label.placed {
      animation-delay: 0s;
    }
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }

  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
  }

  @keyframes label-in {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.96);
    }
  }
</style>
