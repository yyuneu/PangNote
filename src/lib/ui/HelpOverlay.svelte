<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { loadHandFont } from "../help/handFont";
  import { layoutHandMarks, type HandLayout, type HandTarget } from "../help/handLayout";
  import { HELP_ITEMS, shortcutGroupsFor, type HelpItem, type HelpWindow } from "../help/items";
  import { groupByScroll, packEvenPages } from "../help/pages";
  import { glideTo } from "../motion/glideScroll";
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
  /** 이만큼만 남은 장은 빈 곳이 많아 다음 장과 합친다. */
  const SPARSE_PAGE = 2;
  /**
   * 창의 위와 아래에 안내의 단추 줄과 장을 넘기는 줄을 두려고 비우는 높이다. app.css의 `--pn-help-band`와 같다.
   * 창의 화면이 이만큼 물러나므로 두 줄은 어느 창에서나 위 가운데와 아래 가운데에 있고 화면의 버튼과 겹치지 않는다.
   */
  const BAND = 40;
  /** 비운 자리 가운데 글씨가 들어와도 두 줄과 만나지 않는 가장자리다. */
  const BAND_EDGE = 5;
  /** 창의 화면이 물러나는 시간이다. 물러나는 동안에는 자리를 재지 않는다. app.css의 `--pn-help-shift`와 같다. */
  const SHIFT_MILLISECONDS = 260;
  /** 아래로 넘겨 보이는 요소의 위에 남기는 높이다. 글씨와 화살표가 놓일 자리다. */
  const SCROLL_LEAD = 72;
  /** 넘긴 화면의 아래 끝과 요소 사이에 남기는 간격이다. */
  const SCROLL_MARGIN = 8;
  /** 화면이 넘어가기를 기다리는 한도다. */
  const SCROLL_WAIT_MILLISECONDS = 900;
  const NO_LAYOUT: HandLayout = { marks: [], overflow: false, crossed: false };
  /** 모서리가 둥글지 않은 요소를 밝혀 두는 자리의 둥글기다. */
  const DEFAULT_RADIUS = 6;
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
    /** 이 장을 볼 때 스크롤 영역의 위치다. 스크롤 영역이 없는 창이면 `null`이다. */
    scroll: number | null;
  }

  /**
   * 안내가 위에서부터 넘겨 가며 보여 줄 스크롤 영역이다. 창보다 긴 화면에만 있다.
   * 안내가 떠 있는 동안에는 바뀌지 않는다. 안내를 닫으면 보던 자리로 되돌린다.
   */
  const scroller = document.querySelector<HTMLElement>("[data-help-scroll]");

  let root: HTMLElement;
  let pager: HTMLElement;
  let views: HTMLElement;
  let viewPick: HTMLElement;
  let guideButton: HTMLButtonElement;
  let viewSlider: SlidingIndicator | undefined;
  /** 글씨의 크기를 재기 위한 요소다. 항목의 `target`으로 찾는다. */
  const labelElements: Record<string, HTMLElement | null> = {};

  /** 현재 창에 보이는 항목이다. */
  let visibleItems = $state<HelpItem[]>([]);
  /** 항목을 묶음과 자리에 맞춰 나눈 장이다. 창 크기가 바뀌면 다시 나눈다. */
  let pages = $state.raw<Page[]>([]);
  /** 보고 있는 장이다. */
  let page = $state(0);
  /** 화면이 넘어가 있는 자리다. 장의 자리와 다르면 넘어가는 중이다. */
  let scrolledTo = $state<number | null>(null);
  const current = $derived<Page | undefined>(pages[Math.min(page, pages.length - 1)]);
  /** 화면이 그 장의 자리까지 넘어간 뒤에 글씨와 화살표를 놓는다. 넘어가는 동안에는 가리킬 자리가 움직인다. */
  const layout = $derived(current && current.scroll === scrolledTo ? current.layout : NO_LAYOUT);
  /** 지금 장에서 항목이 나타나는 차례다. */
  const orderById = $derived(new Map((current?.ids ?? []).map((id, index) => [id, index])));
  /** 요소마다 밝혀 두는 자리에 적용할 둥글기다. */
  let radii = $state<Record<string, number>>({});
  /** 창의 제목 줄에서 읽은 창의 종류와 색이다. */
  let bar = $state<Bar>({ kind: "main", tokens: "", clip: null });
  /** 단축키 목록을 펼쳤는지 여부다. 펼치면 버튼 설명은 잠시 감춘다. */
  let sheetOpen = $state(false);
  /** 위치 계산에 사용한 값이다. 달라졌을 때만 화면을 갱신한다. */
  let signature = "";
  /** 안내가 하던 일을 멈추고 창의 화면을 제자리로 돌린다. 닫히기 시작할 때 한 번 부른다. */
  let leave: (() => void) | undefined;

  const marksById = $derived(new Map(layout.marks.map((mark) => [mark.id, mark])));
  const groups = $derived(shortcutGroupsFor(bar.kind));

  /**
   * 제목 줄을 읽는다. 제목 줄에 적용된 색 변수를 함께 읽어 안내가 그 창의 색을 따르게 한다.
   * 메모 창은 메모 색, 위젯은 위젯 색, 메모 관리 창은 앱 색이다. 안내는 창의 화면 밖에 놓이므로 직접 옮겨 준다.
   */
  function readBar(): Bar {
    const element = document.querySelector<HTMLElement>("[data-help-bar]");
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

  /**
   * 요소가 창과 자르는 조상 안에 모두 보이는지 여부다. 가려 일부만 보이는 요소는 가리키지 않는다.
   * 안내가 넘겨 가며 보여 주는 스크롤 영역(`scroller`) 안의 요소는 그 영역의 위아래에 가려도 보이는 것으로 본다.
   */
  function fullyVisible(
    element: Element,
    rect: DOMRect,
    size: { width: number; height: number },
    scroller: Element | null,
  ): boolean {
    const inside = (box: { left: number; top: number; right: number; bottom: number }, vertical: boolean) =>
      rect.left >= box.left - VISIBLE_SLACK &&
      rect.right <= box.right + VISIBLE_SLACK &&
      (!vertical || (rect.top >= box.top - VISIBLE_SLACK && rect.bottom <= box.bottom + VISIBLE_SLACK));
    // 넘기는 영역을 감싼 조상도 위아래로는 보지 않는다. 그 영역 안에서 넘기면 보인다.
    const free = (clipper: Element) => scroller !== null && clipper.contains(scroller);
    return (
      inside({ left: 0, top: 0, right: size.width, bottom: size.height }, scroller === null) &&
      clippersOf(element).every((clipper) => inside(clipper.getBoundingClientRect(), !free(clipper)))
    );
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

  /** 다음 장으로 넘긴다. 마지막 장이면 안내를 닫는다. 열린 직후 장을 나누기 전에 누른 것은 무시한다. */
  function advance(): void {
    if (page < pages.length - 1) turn(1);
    else if (pages.length > 0) onclose();
  }

  /**
   * 버튼의 현재 위치를 읽어 밝혀 둘 자리, 글씨, 화살표의 위치를 다시 계산한다.
   * 화면이 그려질 때마다 호출되므로 값이 달라졌을 때만 상태를 바꾼다.
   */
  function measure(): void {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const nextBar = readBar();
    const found: HelpItem[] = [];
    const measured: (HandTarget & { topic: number; scrolls: boolean })[] = [];
    const nextRadii: Record<string, number> = {};
    const view = scroller?.getBoundingClientRect();
    const scroll =
      scroller && view
        ? { top: view.top, height: scroller.clientHeight, max: scroller.scrollHeight - scroller.clientHeight }
        : null;

    for (const item of HELP_ITEMS) {
      const element = document.querySelector<HTMLElement>(`[data-help="${item.target}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      const scrolls = scroller !== null && scroller.contains(element);
      if (rect.width === 0 || rect.height === 0 || !fullyVisible(element, rect, size, scrolls ? scroller : null)) continue;
      found.push(item);
      const padding = item.group ? GROUP_PADDING : 0;
      const ownRadius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      // 알약 모양의 버튼은 둥글기가 높이보다 크다. 그대로 쓰면 타원이 되므로 짧은 변의 절반까지만 쓴다.
      nextRadii[item.target] = Math.min(ownRadius || DEFAULT_RADIUS, rect.width / 2, rect.height / 2) + padding;

      // 글씨가 아직 그려지지 않은 항목은 다음 호출에서 계산한다.
      const name = labelElements[item.target]?.querySelector<HTMLElement>(".name");
      if (!name) continue;
      measured.push({
        id: item.target,
        // 스크롤 영역 안의 요소는 맨 위로 넘겼을 때의 자리로 적는다. 넘어가는 동안에도 값이 같다.
        rect: {
          left: rect.left,
          top: scrolls && scroller ? Math.round((rect.top + scroller.scrollTop) * 2) / 2 : rect.top,
          width: rect.width,
          height: rect.height,
        },
        padding,
        topic: item.topic,
        scrolls,
        labelWidth: name.offsetWidth + LABEL_PAD_X * 2,
        labelHeight: name.offsetHeight + LABEL_PAD_Y * 2,
      });
    }

    const next = JSON.stringify([size, nextBar, scroll, found.map((item) => item.target), measured, nextRadii]);
    if (next === signature) return;
    signature = next;

    bar = nextBar;
    visibleItems = found;
    radii = nextRadii;
    // 글씨의 크기를 모두 잰 뒤에 배치한다. 일부만 놓으면 나중에 자리가 바뀐다.
    if (measured.length !== found.length) return;

    // 단추 줄과 장을 넘기는 줄의 자리에는 글씨를 두지 않는다.
    const reserved = [
      { left: 0, top: 0, width: size.width, height: BAND - BAND_EDGE },
      { left: 0, top: size.height - BAND + BAND_EDGE, width: size.width, height: BAND - BAND_EDGE },
    ];
    const place = (items: HandTarget[]): HandLayout => layoutHandMarks(items, size, { reserved });
    // 묶음의 차례대로 장에 놓는다. 항목은 글씨가 서로 만나지 않고 개수를 넘지 않는 가장 앞의 장에 들어간다.
    // 한 번에 보여도 되는 것은 한 장에 모으고, 항목을 빼지 않으므로 창이 작아도 모든 기능을 볼 수 있다.
    const pagesOf = (items: typeof measured, at: number | null): Page[] => {
      const ordered = items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => a.item.topic - b.item.topic || a.index - b.index)
        .map(({ item }) => (item.scrolls ? { ...item, rect: { ...item.rect, top: item.rect.top - (at ?? 0) } } : item));
      return packEvenPages(ordered, PAGE_MAX, (page) => !place(page).overflow).map((page) => ({
        ids: page.map((item) => item.id),
        layout: place(page),
        scroll: at,
      }));
    };
    let nextPages: Page[];
    if (scroll === null) {
      nextPages = pagesOf(measured, null);
    } else {
      // 창보다 긴 화면은 위에서부터 넘겨 가며 보여 준다. 늘 보이는 제목 줄의 버튼은 맨 위의 장에서 함께 알린다.
      const boxOf = (item: (typeof measured)[number]) => ({
        top: item.rect.top - scroll.top,
        bottom: item.rect.top - scroll.top + item.rect.height,
      });
      const groups = groupByScroll(
        measured.filter((item) => item.scrolls),
        boxOf,
        { height: scroll.height, max: scroll.max, lead: SCROLL_LEAD, margin: SCROLL_MARGIN },
      );
      groups[0].items.unshift(...measured.filter((item) => !item.scrolls));
      nextPages = groups.flatMap((group, index) => {
        const own = pagesOf(group.items, group.scroll);
        const following = groups[index + 1];
        const last = own.length > 1 && following ? group.items.filter((item) => own[own.length - 1].ids.includes(item.id)) : [];
        // 한두 개만 남은 장은 따로 두지 않고, 넘긴 자리에서도 보이면 다음 장과 합친다.
        const seen = (item: (typeof measured)[number]): boolean =>
          !item.scrolls ||
          (boxOf(item).top >= following.scroll && boxOf(item).bottom <= following.scroll + scroll.height - SCROLL_MARGIN);
        if (last.length === 0 || last.length > SPARSE_PAGE || !last.every(seen)) return own;
        following.items.unshift(...last);
        return own.slice(0, -1);
      });
    }
    pages = nextPages;
    if (page > nextPages.length - 1) page = Math.max(0, nextPages.length - 1);
  }

  /** 보는 장의 자리까지 화면을 넘긴다. 이미 그 자리면 바로 보인다. */
  $effect(() => {
    const target = current?.scroll ?? null;
    if (target === null || !scroller) {
      scrolledTo = null;
      return;
    }
    const element = scroller;
    const arrived = () => Math.abs(element.scrollTop - target) <= VISIBLE_SLACK;
    if (arrived()) {
      scrolledTo = target;
      return;
    }
    // 넘어가는 도중에 앞의 장으로 돌아가도 닿기 전에는 글씨를 놓지 않는다.
    scrolledTo = null;
    glideTo(element, { top: target });
    const until = performance.now() + SCROLL_WAIT_MILLISECONDS;
    let frame = requestAnimationFrame(function wait() {
      // 닫히는 동안에는 되돌린 자리를 건드리지 않는다.
      if (leave === undefined) return;
      if (!arrived() && performance.now() < until) {
        frame = requestAnimationFrame(wait);
        return;
      }
      // 기다려도 닿지 못했으면 바로 옮긴다. 글씨가 다른 자리를 가리키지 않게 한다.
      element.scrollTop = target;
      scrolledTo = target;
    });
    return () => cancelAnimationFrame(frame);
  });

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
      const focusable = [...root.querySelectorAll<HTMLElement>("button:not(:disabled), .sheet")].filter(
        (element) => element.closest("[inert]") === null,
      );
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const step = event.shiftKey ? -1 : 1;
      focusable[(index + step + focusable.length) % focusable.length]?.focus();
    }
  }

  // 닫은 뒤 포커스를 돌려놓는 일은 안내를 여닫는 쪽(App)이 한다.
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    bar = readBar();
    // 창의 화면을 물려 위와 아래에 안내의 자리를 만든다. 아래로 넘겨 두었으면 맨 위로 올린다.
    const cameFrom = scroller?.scrollTop ?? 0;
    document.documentElement.dataset.helpOpen = "";
    if (scroller) glideTo(scroller, { top: 0 });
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
      if (performance.now() - openedAt >= SHIFT_MILLISECONDS) measure();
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
    // 손글씨 글꼴을 읽으면 글자의 크기가 달라지므로 다시 잰다.
    void loadHandFont().then(schedule);

    leave = () => {
      leave = undefined;
      cancelAnimationFrame(frame);
      // 대기하던 글꼴 읽기가 끝나도 다시 재지 않는다.
      frame = -1;
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      window.removeEventListener("keydown", onKeydown, true);
      // 막이 걷히는 동안 창의 화면을 제자리로 돌린다. 스크롤은 막에 가려 있을 때 바로 옮긴다.
      // 미끄러지게 하면 되돌아가는 도중에 다시 열었을 때 보던 자리를 잃는다.
      delete document.documentElement.dataset.helpOpen;
      if (scroller) scroller.scrollTop = cameFrom;
    };
    return () => {
      leave?.();
      viewSlider?.destroy();
      viewSlider = undefined;
    };
  });
</script>

<!-- 색은 테마의 변수에서 만든다. 메모 창은 메모 색, 위젯은 위젯 색, 메모 관리 창은 앱 색을 따른다. -->
<div
  class="overlay pn-soft"
  class:sheet-open={sheetOpen}
  class:faded={bar.kind === "calendar"}
  style={bar.tokens}
  style:clip-path={bar.clip}
  role="dialog"
  aria-modal="true"
  aria-label={t("사용법")}
  tabindex="-1"
  bind:this={root}
  out:fadeSoft|global={{ duration: 200 }}
  onoutrostart={() => leave?.()}
>
  <!-- 가리키는 버튼의 자리만 뚫어 둔 어두운 막과 손으로 그은 화살표다. 빈 곳을 누르면 다음 장으로 넘어간다. -->
  <svg class="canvas" aria-hidden="true" onclick={onScrim}>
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

  <!-- 장을 넘기는 줄이다. 어느 창에서나 아래 가운데에 있다. 한 장에 다 들어가면 완료만 둔다. 마지막 장에서는 다음 대신 완료다. -->
  <div class="pager" class:waiting={pages.length === 0} inert={sheetOpen} role="group" aria-label={t("사용법 장 넘기기")} bind:this={pager}>
    {#if pages.length > 1}
      <button type="button" class="turn" disabled={page === 0} onclick={() => turn(-1)}>
        <span aria-hidden="true">‹</span> {t("이전")}
      </button>
      <span class="count" aria-live="polite" aria-label={t("{0}장 가운데 {1}장", pages.length, page + 1)}>{page + 1} / {pages.length}</span>
    {/if}
    <!-- 단추 하나가 글자만 바꾼다. 마지막 장으로 넘어가도 포커스가 그대로 있다. -->
    <button type="button" class="turn" onclick={advance}>
      {#if page < pages.length - 1}{t("다음")} <span aria-hidden="true">›</span>{:else}{t("완료")}{/if}
    </button>
  </div>

  <!-- 단추 줄은 어느 창에서나 위 가운데에 있다. 바탕 없이 글자만 두고, 고른 쪽에 밑줄을 긋는다. -->
  <div class="dock" role="toolbar" aria-label={t("사용법")}>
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
    --coach-foot: color-mix(in srgb, var(--pn-accent) 22%, var(--pn-coach-dim));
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
    width: 100%;
    height: 100%;
    cursor: pointer;
  }

  .scrim {
    fill: var(--coach-scrim);
    animation: fade 200ms var(--pn-ease-out) backwards;
  }

  /* 달력처럼 줄이지 못하는 화면은 아래 끝이 넘기는 줄 뒤에 남는다. 글자가 겹쳐 보이지 않게 아래를 더 어둡게 한다. */
  .overlay.faded::after {
    position: absolute;
    inset: auto 0 0;
    z-index: 1;
    height: 60px;
    background: linear-gradient(to top, var(--coach-foot) 45%, transparent);
    content: "";
    pointer-events: none;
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

  /* 장을 넘기는 줄이다. 어느 창에서나 아래 가운데에 있고 바탕이 없다. 창의 화면이 물러나 비운 자리의 가운데다. */
  .pager {
    position: absolute;
    bottom: 5px;
    left: 50%;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
    color: var(--coach-plain);
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    text-shadow: var(--coach-glow);
    translate: -50% 0;
    animation: fade 300ms var(--pn-ease-out) 200ms backwards;
  }

  .pager.waiting {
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

  /* 창의 위 가운데에 놓는 단추 줄이다. 바탕 없이 글자만 있다. 창의 화면이 물러나 비운 자리의 가운데다. */
  .dock {
    position: absolute;
    top: 5px;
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

  /* 좁은 창에서는 글자와 간격을 줄여 한 줄에 들어가게 한다. */
  @media (max-width: 300px) {
    .dock,
    .views {
      gap: 0;
    }

    .view {
      padding: 0 6px;
      font-size: 13px;
    }
  }

  /* 단추 줄 바로 아래로 펼쳐지는 단축키 목록이다. 넓은 창에서는 두 단으로 놓는다. */
  .sheet {
    position: absolute;
    top: 44px;
    left: 50%;
    z-index: 2;
    box-sizing: border-box;
    width: min(600px, calc(100vw - 24px));
    max-height: calc(100vh - 56px);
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
