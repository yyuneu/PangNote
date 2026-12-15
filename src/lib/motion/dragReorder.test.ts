import { describe, expect, it } from "vitest";

import { dropIndex, moveItem, settleOffset, shiftsFor, type ItemBox } from "./dragReorder";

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
