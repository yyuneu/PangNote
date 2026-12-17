import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { advanceSpring, dragReorder, dropIndex, moveItem, settleOffset, shiftsFor, type ItemBox, type Spring } from "./dragReorder";

/** 높이 40, 간격 2인 항목 다섯 개다. */
const boxes: ItemBox[] = [0, 1, 2, 3, 4].map((index) => ({ top: index * 42, height: 40 }));
const center = (index: number): number => boxes[index].top + 20;

describe("dropIndex", () => {
  it("움직이지 않으면 제자리다", () => {
    expect(dropIndex(boxes, 2, center(2))).toBe(2);
  });

  it("아래 항목의 가운데를 넘어야 자리를 바꾼다", () => {
    expect(dropIndex(boxes, 1, center(2) - 1)).toBe(1);
    expect(dropIndex(boxes, 1, center(2) + 1)).toBe(2);
    expect(dropIndex(boxes, 1, center(4) + 1)).toBe(4);
  });

  it("위 항목의 가운데를 넘어야 자리를 바꾼다", () => {
    expect(dropIndex(boxes, 3, center(2) + 1)).toBe(3);
    expect(dropIndex(boxes, 3, center(2) - 1)).toBe(2);
    expect(dropIndex(boxes, 3, center(0) - 1)).toBe(0);
  });
});

describe("shiftsFor", () => {
  it("아래로 끌면 지나간 항목이 끄는 항목의 높이와 간격만큼 올라간다", () => {
    expect(shiftsFor(boxes, 1, 3)).toEqual([0, 0, -42, -42, 0]);
  });

  it("위로 끌면 지나간 항목이 내려간다", () => {
    expect(shiftsFor(boxes, 3, 1)).toEqual([0, 42, 42, 0, 0]);
  });

  it("제자리면 아무것도 움직이지 않는다", () => {
    expect(shiftsFor(boxes, 2, 2)).toEqual([0, 0, 0, 0, 0]);
  });

  it("높이가 다른 항목을 끌면 그 항목의 높이만큼 비켜 선다", () => {
    const mixed: ItemBox[] = [
      { top: 0, height: 40 },
      { top: 42, height: 90 },
      { top: 134, height: 40 },
    ];
    expect(shiftsFor(mixed, 1, 2)).toEqual([0, 0, -92]);
    expect(settleOffset(mixed, 1, 2)).toBe(42);
    expect(settleOffset(mixed, 2, 0)).toBe(-134);
  });
});

describe("settleOffset", () => {
  it("놓인 자리는 비켜 선 항목들과 겹치지 않는다", () => {
    // 1번을 3번 자리에 놓으면 2, 3번이 한 칸씩 올라가고 1번은 두 칸 내려간다.
    expect(settleOffset(boxes, 1, 3)).toBe(84);
    expect(settleOffset(boxes, 3, 1)).toBe(-84);
    expect(settleOffset(boxes, 2, 2)).toBe(0);
  });
});

describe("moveItem", () => {
  it("항목 하나를 옮기고 나머지의 순서는 그대로 둔다", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});

describe("advanceSpring", () => {
  it("갈 곳에서 멈추고 조금만 넘는다", () => {
    const spring: Spring = { offset: 0, speed: 0, target: 42 };
    let highest = 0;
    let frames = 0;
    while (!advanceSpring(spring, 1 / 60) && frames < 200) {
      highest = Math.max(highest, spring.offset);
      frames += 1;
    }
    expect(spring).toEqual({ offset: 42, speed: 0, target: 42 });
    expect(highest).toBeLessThan(44);
    expect(frames / 60).toBeLessThan(0.6);
  });

  it("도중에 갈 곳이 바뀌어도 속도가 이어진다", () => {
    const spring: Spring = { offset: 0, speed: 0, target: 42 };
    for (let i = 0; i < 5; i += 1) advanceSpring(spring, 1 / 60);
    const { offset, speed } = spring;
    spring.target = 0;
    advanceSpring(spring, 1 / 240);
    expect(spring.offset).toBeGreaterThan(offset);
    expect(spring.speed).toBeLessThan(speed);
    expect(spring.speed).toBeGreaterThan(speed / 2);
  });

  it("화면의 주사율이 달라도 같은 자리를 지난다", () => {
    const at = (rate: number): number => {
      const spring: Spring = { offset: 0, speed: 0, target: 42 };
      for (let i = 0; i < rate / 10; i += 1) advanceSpring(spring, 1 / rate);
      return spring.offset;
    };
    expect(at(120)).toBeCloseTo(at(60), 0);
  });
});

describe("끌어 놓기", () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  let list: HTMLElement;
  let action: ReturnType<typeof dragReorder>;
  let commits: string[][] = [];

  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>("[data-reorder-id]")];
  const row = (id: string): HTMLElement => list.querySelector<HTMLElement>(`[data-reorder-id="${id}"]`)!;
  const offset = (element: HTMLElement): number => Number.parseFloat(element.style.translate.split(" ")[1] ?? "0");
  /** 화면에 보이는 자리다. 높이 40, 간격 2인 목록이다. */
  const seen = (id: string): number => rows().indexOf(row(id)) * 42 + offset(row(id));
  const pointer = (type: string, target: EventTarget, clientY: number): void => {
    const event = new MouseEvent(type, { bubbles: true, clientY, button: 0 });
    Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
    target.dispatchEvent(event);
  };
  function play(count: number): void {
    for (let i = 0; i < count && frames.length > 0; i += 1) {
      now += 16;
      const current = frames;
      frames = [];
      for (const frame of current) frame(now);
    }
  }

  beforeEach(() => {
    now = 0;
    frames = [];
    commits = [];
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
    list = document.createElement("ul");
    for (const id of ["a", "b", "c", "d"]) {
      const item = document.createElement("li");
      item.dataset.reorderId = id;
      Object.defineProperty(item, "offsetHeight", { value: 40 });
      item.getBoundingClientRect = () => ({ top: rows().indexOf(item) * 42 + offset(item), height: 40 }) as DOMRect;
      list.append(item);
    }
    list.getBoundingClientRect = () => ({ top: -500, bottom: 1000 }) as DOMRect;
    list.setPointerCapture = () => {};
    list.hasPointerCapture = () => false;
    document.body.append(list);
    action = dragReorder(list, {
      item: "li",
      oncommit: (ids) => {
        commits.push(ids);
        list.append(...ids.map(row));
      },
    });
  });

  afterEach(() => {
    action.destroy();
    list.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("잡는 순간 건너뛰지 않고 포인터를 따라잡는다", () => {
    pointer("pointerdown", row("a"), 20);
    pointer("pointermove", window, 32);
    play(1);
    expect(seen("a")).toBeGreaterThan(0);
    expect(seen("a")).toBeLessThan(8);
    play(20);
    expect(seen("a")).toBeCloseTo(12, 0);
  });

  it("놓은 순서를 알린 뒤에도 보이는 자리가 이어지고, 다 들어가면 흔적이 남지 않는다", async () => {
    pointer("pointerdown", row("a"), 20);
    pointer("pointermove", window, 30);
    play(1);
    pointer("pointermove", window, 110);
    play(3);
    const before = ["a", "b", "c", "d"].map(seen);
    pointer("pointerup", window, 110);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commits).toEqual([["b", "c", "a", "d"]]);
    ["a", "b", "c", "d"].forEach((id, index) => expect(Math.abs(seen(id) - before[index])).toBeLessThan(id === "a" ? 12 : 1));
    expect(list.hasAttribute("data-reordering")).toBe(true);
    play(80);
    expect(frames).toHaveLength(0);
    expect(list.hasAttribute("data-reordering")).toBe(false);
    for (const item of rows()) expect(item.getAttribute("style") ?? "").toBe("");
    expect(list.querySelectorAll("[data-settling], [data-dragging]")).toHaveLength(0);
  });

  it("들어가는 중에 바로 다시 잡을 수 있다", async () => {
    pointer("pointerdown", row("a"), 20);
    pointer("pointermove", window, 110);
    play(4);
    pointer("pointerup", window, 110);
    await new Promise((resolve) => setTimeout(resolve, 0));
    play(2);
    const held = seen("a");
    pointer("pointerdown", row("a"), 100);
    pointer("pointermove", window, 94);
    play(1);
    expect(Math.abs(seen("a") - held)).toBeLessThan(6);
    pointer("pointermove", window, 10);
    play(30);
    pointer("pointerup", window, 10);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commits[1]).toEqual(["a", "b", "c", "d"]);
    play(80);
    expect(frames).toHaveLength(0);
  });

  it("Esc를 누르면 원래 자리로 돌아간다", () => {
    pointer("pointerdown", row("b"), 60);
    pointer("pointermove", window, 120);
    play(5);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    play(80);
    expect(commits).toHaveLength(0);
    expect(["a", "b", "c", "d"].map(seen)).toEqual([0, 42, 84, 126]);
    expect(list.hasAttribute("data-reordering")).toBe(false);
  });
});
