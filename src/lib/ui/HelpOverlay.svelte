<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { loadHandFont } from "../help/handFont";
  import { layoutHandMarks, type Box, type HandLayout, type HandTarget } from "../help/handLayout";
  import { HELP_ITEMS, shortcutGroupsFor, type HelpItem, type HelpWindow } from "../help/items";
  import { packEvenPages } from "../help/pages";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { fadeSoft, popIn, popOut } from "../motion/transitions";

  let { onclose }: { onclose: () => void } = $props();

  /** 묶음과 큰 버튼을 밝혀 두는 자리의 간격이다. 아이콘 버튼은 붙어 있으므로 버튼에 꼭 맞게 둔다. */
  const GROUP_PADDING = 4;
  /** 열린 뒤 매 프레임 위치를 확인하는 시간이다. 등장 애니메이션이 끝나기에 충분하다. */
  const SETTLE_MILLISECONDS = 1200;
  /** 글씨의 안쪽 여백이다. 스타일의 값과 같다. */
  const LABEL_PAD_X = 4;
  const LABEL_PAD_Y = 2;
  /** 한 장에 놓는 항목의 최대 개수다. 많으면 어지럽다. */
  const PAGE_MAX = 7;
  /** 장을 넘기는 줄과 창의 아래 끝, 안내 대상 사이에 두는 간격이다. */
  const PAGER_MARGIN = 14;
  const PAGER_CLEARANCE = 10;
  /** 아래 도구 모음 위에 글씨와 화살표가 놓일 높이다. 장을 넘기는 줄을 올릴 때 이만큼 더 올려 그 위에 둔다. */
  const LABEL_BAND = 124;
  const NO_LAYOUT: HandLayout = { marks: [], overflow: false, crossed: false };
  /** 모서리가 둥글지 않은 요소를 밝혀 두는 자리의 둥글기다. */
  const DEFAULT_RADIUS = 6;
  /** 제목 줄을 찾지 못했을 때 쓰는 제목 줄의 아래 끝이다. 메모 관리 창의 제목 줄 높이와 같다. */
  const FALLBACK_BAR = 44;
  /** 단추 줄과 글씨 사이에 비워 두는 간격이다. */
  const DOCK_GAP = 8;
  /** 단추 줄의 높이다. 스타일의 값과 같다. */
  const DOCK_HEIGHT = 30;
  /**
   * 제목 줄에 자리가 없을 때 단추 줄을 제목 줄 아래로 내리는 거리다. 제목 줄에 있는 대상의 글씨와 화살표가 놓일
   * 높이만큼 내려, 화살표가 단추 줄을 지나지 않게 한다. 미니 캘린더처럼 제목 줄 바로 아래에도 대상이 있으면 그
   * 글씨가 단추 줄과 만나므로, 화살표가 단추 줄을 지나지 않는 거리를 앞에서부터 찾는다.
   */
  const DOCK_DROPS = [104, 128, 152];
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

  /** 안내의 한 장이다. 한 번에 함께 보이는 항목과 그 배치다. */
  interface Page {
    ids: string[];
    layout: HandLayout;
  }

  let root: HTMLElement;
  let dock: HTMLElement;
  let pager: HTMLElement;
  let views: HTMLElement;
  let viewPick: HTMLElement;
  let guideButton: HTMLButtonElement;
  let viewSlider: SlidingIndicator | undefined;
  /** 글씨의 크기를 재기 위한 요소다. 항목의 `target`으로 찾는다. */
  const labelElements: Record<string, HTMLElement | null> = {};

  let viewport = $state({ width: 0, height: 0 });
  /** 현재 창에 보이는 항목이다. */
  let visibleItems = $state<HelpItem[]>([]);
  /** 항목을 묶음과 자리에 맞춰 나눈 장이다. 창 크기가 바뀌면 다시 나눈다. */
  let pages = $state.raw<Page[]>([]);
  /** 보고 있는 장이다. */
  let page = $state(0);
  /** 장을 넘기는 줄의 위쪽 자리다. 가로로는 늘 창의 가운데다. */
  let pagerTop = $state<number | null>(null);
  const current = $derived<Page | undefined>(pages[Math.min(page, pages.length - 1)]);
  const layout = $derived(current?.layout ?? NO_LAYOUT);
  /** 지금 장에서 항목이 나타나는 차례다. */
  const orderById = $derived(new Map((current?.ids ?? []).map((id, index) => [id, index])));
  /** 요소마다 밝혀 두는 자리에 적용할 둥글기다. */
  let radii = $state<Record<string, number>>({});
  /**
   * 안내의 단추 줄을 두는 창의 제목 줄이다. 아래 끝의 높이, 창의 종류, 제목 줄에 적용된 색 변수다.
   * 단추 줄은 제목 줄의 가운데에 있다. 글씨가 단추 줄을 피해 놓이므로 창 크기와 관계없이 자리가 같다.
   */
  let bar = $state<Bar>({ bottom: FALLBACK_BAR, kind: "main", tokens: "", clip: null });
  /** 단추 줄의 가로 가운데다. 재기 전에는 창의 가운데다. */
  let dockCenter = $state<number | null>(null);
  /** 단추 줄을 제목 줄 아래로 내렸는지 여부다. 제목 줄에 단추 줄을 둘 빈자리가 없을 때다. */
  let dockBelow = $state(false);
  /** 단추 줄을 제목 줄 아래로 내린 거리다. */
  let dockDrop = $state(DOCK_DROPS[0]);
  /** 단추 줄의 글자를 줄였는지 여부다. 제목 줄의 빈자리가 좁을 때다. */
  let dockCompact = $state(false);
  /** 글자를 줄이지 않았을 때의 단추 줄 폭이다. */
  let dockWideWidth = 0;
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
   * 장을 넘기는 줄의 위쪽 자리를 정한다. 어느 창에서나 아래 가운데다. 그 자리에 안내 대상(아래 도구 모음)이 있으면
   * 그 대상의 글씨와 화살표가 놓일 자리까지 비우고 그 위로 올린다. 장마다 자리가 달라지지 않도록 모든 장의 대상을 함께 본다.
   */
  function pagerTopFor(size: { width: number; height: number }, width: number, height: number, boxes: Box[]): number {
    const left = (size.width - width) / 2;
    const bottom = size.height - height - PAGER_MARGIN;
    let top = bottom;
    let raised = false;
    for (let pass = 0; pass < boxes.length; pass++) {
      const hits = boxes.filter(
        (box) =>
          left < box.left + box.width + PAGER_CLEARANCE &&
          left + width > box.left - PAGER_CLEARANCE &&
          top < box.top + box.height + PAGER_CLEARANCE &&
          top + height > box.top - PAGER_CLEARANCE,
      );
      if (hits.length === 0) break;
      top = Math.min(...hits.map((box) => box.top)) - PAGER_CLEARANCE - height - (raised ? 0 : LABEL_BAND);
      raised = true;
      // 창의 위쪽 3분의 1까지 올라가야 하면 올리지 않는다. 아래에 그대로 둔다.
      if (top < size.height / 3) return bottom;
    }
    return Math.round(top);
  }

  /** 장을 넘긴다. 처음과 끝을 넘지 않는다. */
  function turn(step: number): void {
    page = Math.min(Math.max(page + step, 0), Math.max(0, pages.length - 1));
    // 처음 장에서는 이전 단추가 꺼진다. 포커스가 거기 있었으면 다음 단추로 옮긴다.
    queueMicrotask(() => {
      if (document.activeElement instanceof HTMLButtonElement && document.activeElement.disabled) {
        pager.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
      }
    });
  }

  /** 다음 장으로 넘긴다. 마지막 장이면 안내를 닫는다. */
  function advance(): void {
    if (page < pages.length - 1) turn(1);
    else onclose();
  }

  /**
   * 버튼의 현재 위치를 읽어 밝혀 둘 자리, 글씨, 화살표의 위치를 다시 계산한다.
   * 화면이 그려질 때마다 호출되므로 값이 달라졌을 때만 상태를 바꾼다.
   */
  function measure(): void {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const nextBar = readBar();
    const found: HelpItem[] = [];
    const measured: (HandTarget & { topic: number })[] = [];
    const nextRadii: Record<string, number> = {};
    const barElement = document.querySelector("[data-help-bar]");
    /** 제목 줄의 높이에 있는 안내 대상이 차지하는 가로 범위다. */
    const barBoxes: { left: number; right: number }[] = [];

    for (const item of HELP_ITEMS) {
      const element = document.querySelector<HTMLElement>(`[data-help="${item.target}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || !fullyVisible(element, rect, size)) continue;
      found.push(item);
      const padding = item.group ? GROUP_PADDING : 0;
      // 제목 줄 아래에 있어도 제목 줄의 높이까지 올라온 대상은 단추 줄과 겹치므로 함께 피한다.
      if (barElement?.contains(element) || rect.top - padding < nextBar.bottom) {
        barBoxes.push({ left: rect.left - padding, right: rect.right + padding });
      }
      const ownRadius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      nextRadii[item.target] = (ownRadius || DEFAULT_RADIUS) + padding;

      // 글씨가 아직 그려지지 않은 항목은 다음 호출에서 계산한다.
      const name = labelElements[item.target]?.querySelector<HTMLElement>(".name");
      if (!name) continue;
      measured.push({
        id: item.target,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        padding,
        topic: item.topic,
        labelWidth: name.offsetWidth + LABEL_PAD_X * 2,
        labelHeight: name.offsetHeight + LABEL_PAD_Y * 2,
      });
    }

    // offset 값은 등장 애니메이션의 변형과 가운데 맞춤의 translate를 빼고 잰다.
    // 단추 줄은 제목 줄의 가운데에 둔다. 대상과 겹치면 옆으로 비키고, 그래도 겹치면 글자를 줄이고, 그래도 자리가 없으면
    // (메모 창의 가운데 제목) 제목 줄 대상의 글씨 아래 가운데로 내린다. 줄인 폭으로 다시 넓힐지 정하면 오락가락하므로
    // 넓은 폭은 따로 기억해 두고 그 폭으로 정한다.
    if (!dockCompact) dockWideWidth = dock.offsetWidth;
    const seat = (width: number): { center: number; hit: boolean } => {
      const center = dockCenterFor(size.width, width, barBoxes);
      return { center, hit: barBoxes.some((box) => center - width / 2 < box.right && center + width / 2 > box.left) };
    };
    const wide = seat(dockWideWidth);
    const nextDockCompact = wide.hit;
    let nextDockCenter = wide.center;
    let nextDockBelow = false;
    if (nextDockCompact && dockCompact) {
      const narrow = seat(dock.offsetWidth);
      nextDockBelow = narrow.hit;
      nextDockCenter = narrow.hit ? size.width / 2 : narrow.center;
    }
    const dockBoxAt = (drop: number): Box => ({
      left: nextDockCenter - dock.offsetWidth / 2 - DOCK_GAP,
      // 자리는 스타일과 같은 식으로 구한다. 화면에서 읽으면 방금 정한 자리가 아직 반영되지 않은 값이다.
      top: (nextDockBelow ? nextBar.bottom + drop : Math.max(4, (nextBar.bottom - DOCK_HEIGHT) / 2)) - DOCK_GAP,
      width: dock.offsetWidth + DOCK_GAP * 2,
      height: dock.offsetHeight + DOCK_GAP * 2,
    });
    const pagerSize = { width: pager.offsetWidth, height: pager.offsetHeight };
    const next = JSON.stringify([size, nextBar, dockBoxAt(DOCK_DROPS[0]), nextDockCompact, nextDockBelow, pagerSize, found.map((item) => item.target), measured, nextRadii]);
    if (next === signature) return;
    signature = next;
    dockCompact = nextDockCompact;
    dockBelow = nextDockBelow;

    viewport = size;
    bar = nextBar;
    dockCenter = nextDockCenter;
    visibleItems = found;
    radii = nextRadii;
    // 글씨의 크기를 모두 잰 뒤에 배치한다. 일부만 놓으면 나중에 자리가 바뀐다.
    if (measured.length !== found.length) return;

    const nextPagerTop = pagerTopFor(
      size,
      pagerSize.width,
      pagerSize.height,
      measured.map(({ rect, padding = 0 }) => ({
        left: rect.left - padding,
        top: rect.top - padding,
        width: rect.width + padding * 2,
        height: rect.height + padding * 2,
      })),
    );
    const pagerBox = {
      left: (size.width - pagerSize.width) / 2 - PAGER_CLEARANCE,
      top: nextPagerTop - PAGER_CLEARANCE,
      width: pagerSize.width + PAGER_CLEARANCE * 2,
      height: pagerSize.height + PAGER_CLEARANCE * 2,
    };
    // 묶음의 차례대로 장에 놓는다. 항목은 글씨가 서로 만나지 않고 개수를 넘지 않는 가장 앞의 장에 들어간다.
    // 한 번에 보여도 되는 것은 한 장에 모으고, 항목을 빼지 않으므로 창이 작아도 모든 기능을 볼 수 있다.
    const ordered = measured
      .map((item, index) => ({ item, index }))
      .sort((a, b) => a.item.topic - b.item.topic || a.index - b.index)
      .map(({ item }) => item);
    const pagesAt = (drop: number): { ids: string[]; layout: HandLayout }[] => {
      const reserved = [dockBoxAt(drop), pagerBox];
      const place = (items: HandTarget[]): HandLayout => layoutHandMarks(items, size, { reserved });
      return packEvenPages(ordered, PAGE_MAX, (items) => !place(items).overflow).map((items) => ({
        ids: items.map((item) => item.id),
        layout: place(items),
      }));
    };
    let nextDrop = DOCK_DROPS[0];
    let nextPages = pagesAt(nextDrop);
    if (nextDockBelow && nextPages.some(({ layout }) => layout.crossed)) {
      for (const drop of DOCK_DROPS.slice(1)) {
        const box = dockBoxAt(drop);
        if (box.top + box.height > pagerBox.top) break;
        const lowered = pagesAt(drop);
        if (lowered.some(({ layout }) => layout.crossed)) continue;
        nextDrop = drop;
        nextPages = lowered;
        break;
      }
    }
    dockDrop = nextDrop;
    pagerTop = nextPagerTop;
    pages = nextPages;
    if (page > nextPages.length - 1) page = Math.max(0, nextPages.length - 1);
  }

  /** 버튼 설명과 단축키 목록 가운데 볼 것을 고른다. 고른 쪽으로 밑줄이 미끄러진다. */
  function showSheet(open: boolean): void {
    sheetOpen = open;
    viewSlider?.place(`[data-view="${open ? "shortcuts" : "guide"}"]`, "select");
  }

  /** 빈 곳을 누르면 다음 장으로 넘어가고 마지막 장에서는 닫힌다. 펼친 단축키 목록이 있으면 그것을 먼저 접는다. */
  function onScrim(): void {
    if (sheetOpen) showSheet(false);
    else advance();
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
    } else if (
      !sheetOpen &&
      pages.length > 1 &&
      (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "PageDown" || event.key === "PageUp")
    ) {
      // 방향키로도 장을 넘긴다.
      event.preventDefault();
      event.stopPropagation();
      turn(event.key === "ArrowRight" || event.key === "PageDown" ? 1 : -1);
    } else if (event.key === "Tab") {
      // 포커스는 안내 안에서만 돈다. 뒤의 화면은 inert라 포커스를 받지 않는다.
      // 단축키 목록은 길면 안에서 굴러가므로 방향키로 굴릴 수 있게 포커스를 받는다.
      event.preventDefault();
      const focusable = [...root.querySelectorAll<HTMLElement>("button:not(:disabled), .sheet")];
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const step = event.shiftKey ? -1 : 1;
      focusable[(index + step + focusable.length) % focusable.length]?.focus();
    }
  }

  // 닫은 뒤 포커스를 돌려놓는 일은 안내를 여닫는 쪽(App)이 한다.
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    // 안내에 포커스를 둔다. 단추에 바로 주면 키보드로 연 때에 닫기 단추에 테가 둘러져 단추처럼 보이지 않는다.
    root.focus();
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
    // 단추 줄은 글자를 줄인 뒤의 폭으로 자리를 한 번 더 정한다. 폭이 바뀌면 다시 잰다.
    observer.observe(dock);
    for (const target of document.querySelectorAll("[data-help]")) observer.observe(target);
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    void document.fonts.ready.then(schedule);
    // 손글씨 글꼴을 읽으면 글자의 크기가 달라지므로 다시 잰다.
    void loadHandFont().then(schedule);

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

<!-- 색은 테마의 변수에서 만든다. 메모 창은 메모 색, 위젯은 위젯 색, 메모 관리 창은 앱 색을 따른다. -->
<div
  class="overlay pn-soft"
  class:sheet-open={sheetOpen}
  style={bar.tokens}
  style:clip-path={bar.clip}
  role="dialog"
  aria-modal="true"
  aria-label={t("사용법")}
  tabindex="-1"
  style:--bar-bottom="{bar.bottom}px"
  style:--dock-drop="{dockDrop}px"
  bind:this={root}
  out:fadeSoft={{ duration: 200 }}
>
  <!-- 가리키는 버튼의 자리만 뚫어 둔 어두운 막과 손으로 그은 화살표다. 빈 곳을 누르면 다음 장으로 넘어간다. -->
  <svg class="canvas" width={viewport.width} height={viewport.height} aria-hidden="true" onclick={onScrim}>
    <defs>
      <mask id="help-spotlight">
        <rect width="100%" height="100%" fill="#fff" />
        {#each layout.marks as mark (mark.id)}
          <rect
            class="hole"
            x={mark.hole.left}
            y={mark.hole.top}
            width={mark.hole.width}
            height={mark.hole.height}
            rx={radii[mark.id] ?? DEFAULT_RADIUS}
            fill="#000"
          />
        {/each}
      </mask>
      <!-- 화살촉이다. 화살표의 색을 따른다. -->
      <marker id="help-arrow" markerUnits="userSpaceOnUse" markerWidth="24" markerHeight="24" refX="0" refY="0" orient="auto" overflow="visible">
        <path class="arrow-head" d="M -10 -6 L 0 0 L -10 6" stroke="context-stroke" />
      </marker>
    </defs>
    <rect class="scrim" width="100%" height="100%" mask="url(#help-spotlight)" />

    <g class="marks">
      {#each visibleItems as item (item.target)}
        {@const mark = marksById.get(item.target)}
        {#if mark}
          {@const order = orderById.get(item.target) ?? 0}
          <path class="arrow" class:cool={order % 2 === 1} d={mark.path} pathLength="1" marker-end="url(#help-arrow)" style:--delay="{order * 60}ms" />
        {/if}
      {/each}
    </g>
  </svg>

  <!-- 글씨는 바탕 없이 손글씨로 적는다. 지금 장에 없는 항목은 크기만 재고 보이지 않게 둔다. -->
  <div class="labels">
    {#each visibleItems as item (item.target)}
      {@const mark = marksById.get(item.target)}
      <div
        class="label"
        class:placed={mark !== undefined}
        style:left="{mark?.labelLeft ?? 0}px"
        style:top="{mark?.labelTop ?? 0}px"
        style:--delay="{(orderById.get(item.target) ?? 0) * 60}ms"
        bind:this={labelElements[item.target]}
      >
        <span class="name">{item.name}</span>
        <span class="more">{item.description}</span>
      </div>
    {/each}
  </div>

  <!-- 장을 넘기는 줄이다. 어느 창에서나 아래 가운데에 있다. 한 장에 다 들어가면 두지 않는다. 마지막 장에서는 다음 대신 완료다. -->
  <div
    class="pager"
    class:single={pages.length < 2}
    class:waiting={pagerTop === null}
    role="group"
    aria-label={t("사용법 장 넘기기")}
    style:top={pagerTop === null ? null : `${pagerTop}px`}
    bind:this={pager}
  >
    <button type="button" class="turn" disabled={page === 0 || pages.length < 2} onclick={() => turn(-1)}>
      <span aria-hidden="true">‹</span> {t("이전")}
    </button>
    <span class="count" aria-live="polite" aria-label={t("{0}장 가운데 {1}장", pages.length, page + 1)}>{page + 1} / {Math.max(1, pages.length)}</span>
    <!-- 단추 하나가 글자만 바꾼다. 마지막 장으로 넘어가도 포커스가 그대로 있다. -->
    <button type="button" class="turn" disabled={pages.length < 2} onclick={advance}>
      {#if page < pages.length - 1}{t("다음")} <span aria-hidden="true">›</span>{:else}{t("완료")}{/if}
    </button>
  </div>

  <!-- 단추 줄은 창의 제목 줄 가운데에 있다. 바탕 없이 글자만 두고, 고른 쪽에 밑줄을 긋는다.
       위젯처럼 제목 줄의 버튼이 가운데 가까이까지 오면 그 버튼을 가리지 않게 옆으로 비켜 난다. -->
  <div
    class="dock"
    class:below={dockBelow}
    class:compact={dockCompact}
    role="toolbar"
    aria-label={t("사용법")}
    style:left={dockCenter === null ? null : `${dockCenter}px`}
    bind:this={dock}
  >
    <div class="views" bind:this={views}>
      <span class="view-pick" aria-hidden="true" bind:this={viewPick}></span>
      <button type="button" class="view" data-view="guide" aria-pressed={!sheetOpen} bind:this={guideButton} onclick={() => showSheet(false)}>
        {t("사용법")}
      </button>
      <button type="button" class="view" data-view="shortcuts" aria-pressed={sheetOpen} onclick={() => showSheet(true)}>{t("단축키")}</button>
    </div>
    <button type="button" class="view close" onclick={onclose}>
      <X size={15} strokeWidth={2.2} />{t("닫기")}
    </button>
  </div>

  {#if sheetOpen}
    <!-- 앱의 단축키 전체다. 설정의 단축키 화면과 같은 목록이다. 길면 안에서 굴린다.
         마우스 없이도 굴릴 수 있게 목록이 포커스를 받는다. 굴러가는 영역은 포커스를 받아야 방향키가 듣는다. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section
      class="sheet"
      id="help-shortcuts"
      aria-label={t("단축키")}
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
    /* 막은 어둡게 두고 테마의 강조색을 조금 섞는다. 글씨는 크림색, 화살표는 크림색과 옅은 강조색을 번갈아 쓴다. */
    --coach-scrim: color-mix(in srgb, var(--pn-accent) 12%, var(--pn-coach-dim));
    --coach-ink: #fbf2d6;
    --coach-ink-cool: color-mix(in srgb, var(--pn-accent) 42%, var(--pn-coach-light));
    --coach-plain: color-mix(in srgb, var(--pn-coach-light) 94%, transparent);
    --coach-plain-soft: color-mix(in srgb, var(--pn-coach-light) 70%, transparent);
    --coach-glow: 0 1px 5px color-mix(in srgb, var(--pn-coach-dim) 92%, transparent);
    /* 단축키 목록 카드의 그림자와 가는 테다. 어두운 테마에서도 카드가 막과 구별된다. */
    --coach-shadow:
      0 8px 22px color-mix(in srgb, var(--pn-coach-dim) 55%, transparent),
      0 0 0 1px var(--pn-soft-edge);
    --coach-hand: "PangNote Hand", var(--pn-font);
    position: fixed;
    inset: 0;
    z-index: 100;
    overflow: hidden;
    outline: 0;
    color: var(--pn-text);
  }

  .canvas {
    position: absolute;
    inset: 0;
    cursor: pointer;
  }

  .scrim {
    fill: var(--coach-scrim);
    animation: fade 200ms var(--pn-ease-out) backwards;
  }

  /* 단축키 목록을 펼치면 글씨와 화살표, 뚫어 둔 자리, 장 넘기는 줄을 감춘다. 목록을 접으면 그대로 돌아온다. */
  .hole,
  .marks,
  .labels,
  .pager {
    transition: opacity 200ms var(--pn-ease-soft);
  }

  .sheet-open .hole,
  .sheet-open .marks,
  .sheet-open .labels,
  .sheet-open .pager {
    opacity: 0;
  }

  .sheet-open .pager {
    pointer-events: none;
  }

  .marks {
    pointer-events: none;
  }

  /* 화살표는 펜으로 한 번에 그은 굵기의 휜 선이다. 글씨 쪽에서 버튼 쪽으로 그어진다. */
  .arrow {
    fill: none;
    stroke: var(--coach-ink);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-dasharray: 1;
    animation: draw 380ms var(--pn-ease-out) backwards;
    animation-delay: calc(var(--delay) + 160ms);
  }

  .arrow.cool {
    stroke: var(--coach-ink-cool);
  }

  .arrow-head {
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* 글씨는 바탕 없이 손글씨로 적는다. 여백은 스크립트의 LABEL_PAD 값과 같다. */
  .label {
    position: absolute;
    box-sizing: border-box;
    width: max-content;
    padding: 2px 4px;
    color: var(--coach-ink);
    font-family: var(--coach-hand);
    text-shadow: var(--coach-glow);
    /* 위치가 계산되기 전과 다른 장의 항목은 크기만 재고 보이지 않게 둔다. */
    visibility: hidden;
    pointer-events: none;
  }

  .label.placed {
    visibility: visible;
    animation: label-in 360ms var(--pn-ease-spring) backwards;
    animation-delay: var(--delay);
  }

  .name {
    display: block;
    font-size: 29px;
    line-height: 1.05;
    white-space: nowrap;
  }

  /* 한 줄 설명은 화면에 적지 않고 화면 읽기 프로그램에만 알린다. */
  .more {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* 장을 넘기는 줄이다. 어느 창에서나 아래 가운데에 있고 바탕이 없다. 세로 자리는 아래 도구 모음을 가리지 않게 스크립트가 정한다. */
  .pager {
    position: absolute;
    bottom: 14px;
    left: 50%;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--coach-plain);
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    text-shadow: var(--coach-glow);
    translate: -50% 0;
    animation: fade 300ms var(--pn-ease-out) 200ms backwards;
  }

  .pager:not(.waiting) {
    bottom: auto;
  }

  .pager.single {
    visibility: hidden;
  }

  /* 글자가 다음에서 완료로 바뀌어도 줄의 폭이 같도록 단추의 폭을 맞춘다. */
  .turn {
    min-width: 58px;
    padding: 7px 8px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-shadow: inherit;
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      opacity 200ms var(--pn-ease-soft);
  }

  .turn:hover:not(:disabled) {
    scale: 1.08;
  }

  .turn:active:not(:disabled) {
    scale: 0.94;
  }

  .turn:disabled {
    opacity: 0;
    cursor: default;
  }

  .turn:focus-visible,
  .view:focus-visible {
    outline: 2px solid var(--coach-plain);
    outline-offset: 1px;
  }

  .count {
    min-width: 40px;
    color: var(--coach-plain-soft);
    font-variant-numeric: tabular-nums;
    text-align: center;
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

  /* 제목 줄의 가운데에 놓는 단추 줄이다. 바탕 없이 글자만 있다. 높이는 30px이고 제목 줄 안에서 위아래 가운데다. */
  .dock {
    position: absolute;
    top: max(4px, calc((var(--bar-bottom) - 30px) / 2));
    left: 50%;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    height: 30px;
    color: var(--coach-plain);
    text-shadow: var(--coach-glow);
    translate: -50% 0;
    animation: fade 300ms var(--pn-ease-out) backwards;
  }

  /* 제목 줄에 자리가 없으면 제목 줄에 있는 대상의 글씨 아래로 내린다. */
  .dock.below {
    top: calc(var(--bar-bottom) + var(--dock-drop));
  }

  /* 버튼 설명과 단축키 목록을 고르는 탭이다. 고른 탭 아래로 밑줄이 미끄러진다. */
  .views {
    position: relative;
    display: flex;
    gap: 6px;
  }

  .view-pick {
    position: absolute;
    top: auto;
    bottom: 1px;
    left: 0;
    height: 2.5px;
    border-radius: 999px;
    background: var(--coach-ink-cool);
    opacity: 0;
    pointer-events: none;
  }

  .view {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 9px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--coach-plain-soft);
    font: inherit;
    font-size: 14.5px;
    font-weight: 600;
    text-shadow: inherit;
    white-space: nowrap;
    cursor: pointer;
    transition:
      color 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .view[aria-pressed="true"],
  .view.close,
  .view:hover {
    color: var(--coach-plain);
  }

  .view:hover {
    scale: 1.05;
  }

  .view:active {
    scale: 0.94;
  }

  /* 제목 줄의 빈자리가 좁으면 글자와 간격을 줄여 머리띠의 버튼과 겹치지 않게 한다. */
  .dock.compact,
  .dock.compact .views {
    gap: 0;
  }

  .dock.compact .view {
    padding: 0 6px;
    font-size: 13px;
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

  /* 단추 줄이 제목 줄 아래로 내려와 있으면 목록도 그만큼 내린다. */
  .dock.below ~ .sheet {
    top: calc(var(--bar-bottom) + var(--dock-drop) + 36px);
    max-height: calc(100vh - var(--bar-bottom) - var(--dock-drop) - 48px);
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
  :global([data-motion="reduced"]) .arrow,
  :global([data-motion="reduced"]) .label.placed {
    animation-delay: 0s;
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
