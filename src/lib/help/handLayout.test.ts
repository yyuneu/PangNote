import { describe, expect, it } from "vitest";

import { layoutHandMarks, type Box, type HandTarget } from "./handLayout";

const VIEWPORT = { width: 800, height: 600 };

function target(id: string, left: number, top: number, width = 32, height = 32): HandTarget {
  return { id, rect: { left, top, width, height }, labelWidth: 110, labelHeight: 34 };
}

function labelBox(mark: { labelLeft: number; labelTop: number }, item: HandTarget): Box {
  return { left: mark.labelLeft, top: mark.labelTop, width: item.labelWidth, height: item.labelHeight };
}

function meets(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
}

/** 경로의 시작점과 끝점이다. */
function ends(path: string): { start: [number, number]; end: [number, number] } {
  const numbers = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
  return { start: [numbers[0], numbers[1]], end: [numbers[4], numbers[5]] };
}

/** 두 화살표의 시작점과 끝점을 이은 직선이 만나는지다. */
function crosses(one: ReturnType<typeof ends>, other: ReturnType<typeof ends>): boolean {
  const turn = (p: number[], q: number[], r: number[]): number =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return (
    turn(one.start, one.end, other.start) * turn(one.start, one.end, other.end) < 0 &&
    turn(other.start, other.end, one.start) * turn(other.start, other.end, one.end) < 0
  );
}

describe("손글씨 안내 배치", () => {
  it("글씨는 창 안에 있고 가리키는 요소와 만나지 않는다", () => {
    const items = [target("a", 20, 20), target("b", 740, 20), target("c", 380, 540), target("d", 20, 540)];
    const layout = layoutHandMarks(items, VIEWPORT);
    expect(layout.overflow).toBe(false);
    expect(layout.marks.map((mark) => mark.id)).toEqual(["a", "b", "c", "d"]);
    layout.marks.forEach((mark, index) => {
      const box = labelBox(mark, items[index]);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(VIEWPORT.width);
      expect(box.top + box.height).toBeLessThanOrEqual(VIEWPORT.height);
      for (const other of layout.marks) expect(meets(box, other.hole)).toBe(false);
    });
  });

  it("나란히 붙은 요소의 글씨는 서로 만나지 않는다", () => {
    const items = [0, 1, 2, 3, 4].map((index) => target(`t${index}`, 300 + index * 40, 550));
    const layout = layoutHandMarks(items, VIEWPORT);
    expect(layout.overflow).toBe(false);
    const boxes = layout.marks.map((mark, index) => labelBox(mark, items[index]));
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) expect(meets(boxes[a], boxes[b])).toBe(false);
    }
  });

  it("화살촉이 한곳에 모이거나 화살표가 엇갈리지 않는다", () => {
    for (const count of [2, 3, 4, 5]) {
      for (const step of [36, 40, 50, 60]) {
        for (const top of [20, 550]) {
          const items = Array.from({ length: count }, (_, index) => target(`t${index}`, 300 + index * step, top));
          const layout = layoutHandMarks(items, VIEWPORT);
          if (layout.overflow) continue;
          const arrows = layout.marks.map((mark) => ends(mark.path));
          for (let a = 0; a < arrows.length; a++) {
            for (let b = a + 1; b < arrows.length; b++) {
              const [one, other] = [arrows[a], arrows[b]];
              expect(Math.hypot(one.end[0] - other.end[0], one.end[1] - other.end[1])).toBeGreaterThanOrEqual(17.9);
              expect(crosses(one, other)).toBe(false);
            }
          }
        }
      }
    }
  });

  it("화살표는 글씨 쪽에서 시작해 요소의 가장자리 가까이에서 끝난다", () => {
    const item = target("a", 384, 540);
    const [mark] = layoutHandMarks([item], VIEWPORT).marks;
    const { start, end } = ends(mark.path);
    const box = labelBox(mark, item);
    const distance = (point: [number, number], to: Box): number =>
      Math.hypot(
        point[0] - Math.min(Math.max(point[0], to.left), to.left + to.width),
        point[1] - Math.min(Math.max(point[1], to.top), to.top + to.height),
      );
    expect(distance(start, box)).toBeLessThan(8);
    expect(distance(end, mark.hole)).toBeLessThan(10);
    expect(distance(end, mark.hole)).toBeGreaterThan(0);
  });

  it("비워 둘 자리에는 글씨를 두지 않는다", () => {
    const item = target("a", 384, 540);
    const reserved = { left: 250, top: 440, width: 300, height: 90 };
    const [mark] = layoutHandMarks([item], VIEWPORT, { reserved: [reserved] }).marks;
    expect(meets(labelBox(mark, item), reserved)).toBe(false);
  });

  it("놓을 자리가 없으면 넘친다고 알린다", () => {
    const items = [0, 1, 2, 3, 4, 5].map((index) => target(`t${index}`, 10 + index * 34, 10));
    const layout = layoutHandMarks(items, { width: 220, height: 90 });
    expect(layout.overflow).toBe(true);
  });
});
