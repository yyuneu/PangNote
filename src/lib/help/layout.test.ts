import { describe, expect, it } from "vitest";

import { findFreeSpot, layoutCoachMarks, leaderPath, type CoachMark, type CoachTarget } from "./layout";

const VIEWPORT = { width: 900, height: 680 };
const LABEL = { labelWidth: 170, labelHeight: 44, nameCenterY: 32 };

function target(id: string, left: number, top: number, width = 32, height = 32): CoachTarget {
  return { id, rect: { left, top, width, height }, ...LABEL };
}

function labelBox(mark: CoachMark) {
  return {
    left: mark.labelLeft,
    right: mark.labelLeft + LABEL.labelWidth,
    top: mark.labelTop,
    bottom: mark.labelTop + LABEL.labelHeight,
  };
}

function overlap(a: ReturnType<typeof labelBox>, b: ReturnType<typeof labelBox>): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** 어떤 연결선의 세로 구간이 다른 요소의 설명 글을 가로지르는 경우를 모은다. */
function crossings(marks: CoachMark[], targets: CoachTarget[]): string[] {
  const found: string[] = [];
  for (const mark of marks) {
    const item = targets.find((entry) => entry.id === mark.id)!;
    const lineX = item.rect.left + item.rect.width / 2;
    const lineTop = Math.min(mark.dotY, item.rect.top);
    const lineBottom = Math.max(mark.dotY, item.rect.top + item.rect.height);
    for (const other of marks) {
      if (other === mark) continue;
      const box = labelBox(other);
      if (lineX > box.left && lineX < box.right && lineTop < box.bottom && lineBottom > box.top) {
        found.push(`${mark.id}의 선이 ${other.id}의 설명을 지남`);
      }
    }
  }
  return found;
}

/** 도구 모음처럼 아래쪽에 붙어 있는 버튼들이다. */
const TOOLBAR = [
  target("checkbox", 29, 621),
  target("due", 63, 621),
  target("format", 111, 621, 134),
  target("lists", 262, 621, 66),
  target("save-status", 810, 623, 60, 28),
];

/** 머리글처럼 위쪽에 있는 버튼들이다. */
const HEADER = [target("new-note", 20, 43, 96, 36), target("detach", 122, 45), target("help", 848, 45)];

/** 독립 메모 창처럼 좁은 창의 도구 모음이다. */
const NARROW_VIEWPORT = { width: 360, height: 480 };
const NARROW_TOOLBAR = [
  target("checkbox", 21, 430),
  target("due", 55, 430),
  target("format", 103, 430, 134),
  target("save-status", 280, 434, 24, 24),
  target("help", 310, 430),
];

describe("layoutCoachMarks", () => {
  it("아래쪽 요소의 설명은 위에, 위쪽 요소의 설명은 아래에 둔다", () => {
    const { marks } = layoutCoachMarks([...HEADER, ...TOOLBAR], VIEWPORT);
    const byId = new Map(marks.map((mark) => [mark.id, mark]));

    for (const item of TOOLBAR) {
      const mark = byId.get(item.id)!;
      expect(mark.above).toBe(true);
      expect(mark.labelTop + LABEL.labelHeight).toBeLessThan(item.rect.top);
    }
    for (const item of HEADER) {
      const mark = byId.get(item.id)!;
      expect(mark.above).toBe(false);
      expect(mark.labelTop).toBeGreaterThan(item.rect.top + item.rect.height);
    }
  });

  it("테두리는 요소를 일정한 간격으로 둘러싼다", () => {
    const { marks } = layoutCoachMarks([target("due", 63, 621)], VIEWPORT);
    expect(marks[0].outline).toEqual({ left: 59, top: 617, width: 40, height: 40 });
  });

  it("붙어 있는 요소의 설명이 서로 겹치지 않는다", () => {
    for (const [targets, viewport] of [
      [[...HEADER, ...TOOLBAR], VIEWPORT],
      [NARROW_TOOLBAR, NARROW_VIEWPORT],
    ] as const) {
      const { marks } = layoutCoachMarks([...targets], viewport);
      const boxes = marks.map(labelBox);
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlap(boxes[i], boxes[j]), `${marks[i].id} 와 ${marks[j].id}`).toBe(false);
        }
      }
    }
  });

  it("설명이 화면 밖으로 나가지 않는다", () => {
    for (const [targets, viewport] of [
      [[...HEADER, ...TOOLBAR], VIEWPORT],
      [NARROW_TOOLBAR, NARROW_VIEWPORT],
    ] as const) {
      const { marks } = layoutCoachMarks([...targets], viewport);
      for (const mark of marks) {
        const box = labelBox(mark);
        expect(box.left, mark.id).toBeGreaterThanOrEqual(0);
        expect(box.right, mark.id).toBeLessThanOrEqual(viewport.width);
        expect(box.top, mark.id).toBeGreaterThanOrEqual(0);
        expect(box.bottom, mark.id).toBeLessThanOrEqual(viewport.height);
      }
    }
  });

  it("왼쪽에 모여 있는 요소는 왼쪽일수록 설명을 멀리 둔다", () => {
    const { marks } = layoutCoachMarks(TOOLBAR, VIEWPORT);
    const byId = new Map(marks.map((mark) => [mark.id, mark]));
    expect(byId.get("checkbox")!.labelTop).toBeLessThan(byId.get("due")!.labelTop);
    expect(byId.get("due")!.labelTop).toBeLessThan(byId.get("format")!.labelTop);
    expect(byId.get("format")!.labelTop).toBeLessThan(byId.get("lists")!.labelTop);
  });

  it("연결선이 다른 요소의 설명을 가로지르지 않는다", () => {
    const wide = [...HEADER, ...TOOLBAR];
    expect(crossings(layoutCoachMarks(wide, VIEWPORT).marks, wide)).toEqual([]);
    expect(crossings(layoutCoachMarks(NARROW_TOOLBAR, NARROW_VIEWPORT).marks, NARROW_TOOLBAR)).toEqual([]);
  });

  it("연결선은 테두리에서 시작해 옆으로 꺾여 이름 줄의 왼쪽 점에서 끝난다", () => {
    const { marks } = layoutCoachMarks([target("due", 63, 621)], VIEWPORT);
    const [mark] = marks;

    expect(mark.side).toBe("right");
    expect(mark.dotX).toBe(79 + 18);
    expect(mark.labelLeft).toBe(mark.dotX + 10);
    expect(mark.dotY).toBe(mark.labelTop + LABEL.nameCenterY);
    // 요소의 가운데 위, 테두리의 위쪽 변에서 출발한다.
    expect(mark.path.startsWith("M79 617")).toBe(true);
    expect(mark.path.endsWith(`${mark.dotX} ${mark.dotY}`)).toBe(true);
  });

  it("오른쪽에 자리가 없으면 설명을 연결선의 왼쪽에 둔다", () => {
    const { marks } = layoutCoachMarks([target("help", 848, 45)], VIEWPORT);
    const [mark] = marks;
    expect(mark.side).toBe("left");
    expect(mark.dotX).toBe(864 - 18);
    // 설명 글의 오른쪽 끝이 점의 왼쪽에 온다.
    expect(mark.labelLeft + LABEL.labelWidth).toBe(mark.dotX - 10);
  });

  it("양옆에 자리가 없으면 연결선의 끝에 가운데로 둔다", () => {
    const viewport = { width: 200, height: 400 };
    const { marks } = layoutCoachMarks([target("format", 84, 350)], viewport);
    const [mark] = marks;
    expect(mark.side).toBe("center");
    expect(mark.labelLeft).toBeGreaterThanOrEqual(14);
    expect(mark.labelLeft + LABEL.labelWidth).toBeLessThanOrEqual(viewport.width - 14);
    // 연결선은 요소에서 설명 글의 바로 아래까지 곧게 올라간다.
    expect(mark.dotX).toBe(100);
    expect(mark.dotY).toBe(mark.labelTop + LABEL.labelHeight + 10);
    expect(mark.path).toBe(`M100 346L100 ${mark.dotY}`);
  });

  it("높이가 다른 요소도 같은 층의 설명은 같은 높이에 둔다", () => {
    const { marks } = layoutCoachMarks(TOOLBAR, VIEWPORT);
    const byId = new Map(marks.map((mark) => [mark.id, mark]));
    // 가장 오른쪽의 두 요소는 서로 멀리 떨어져 있어 둘 다 가장 가까운 층에 놓인다.
    expect(byId.get("save-status")!.labelTop).toBe(byId.get("lists")!.labelTop);
  });

  it("세로로 긴 요소는 설명을 옆에 두고 가로 선으로 잇는다", () => {
    const views = { ...target("views", 12, 110, 184, 200), beside: true };
    const { marks } = layoutCoachMarks([views, HEADER[0], HEADER[2]], VIEWPORT);
    const mark = marks.find((entry) => entry.id === "views")!;

    // 테두리의 오른쪽 변, 요소의 가운데 높이에서 가로로 나간다.
    expect(mark.path).toBe("M200 210L226 210");
    expect(mark.dotX).toBe(226);
    expect(mark.labelLeft).toBe(236);
    expect(mark.labelTop).toBe(210 - LABEL.nameCenterY);
    // 다른 요소의 설명은 이 요소의 높이에 영향을 받지 않는다.
    const help = marks.find((entry) => entry.id === "help")!;
    expect(help.labelTop).toBeLessThan(200);
  });

  it("옆 설명의 자리에 다른 설명이나 테두리가 있으면 비켜 놓고 선을 꺾어 잇는다", () => {
    // 옆 설명이 놓일 높이에 다른 요소(검색 칸)가 있다.
    const newNote = { ...target("new-note", 12, 40, 184, 40), beside: true };
    const search = target("search", 236, 40, 190, 36);
    const { marks } = layoutCoachMarks([newNote, search], VIEWPORT);
    const mark = marks.find((entry) => entry.id === "new-note")!;
    const other = marks.find((entry) => entry.id === "search")!;

    const box = labelBox(mark);
    const outline = other.outline;
    expect(box.top >= outline.top + outline.height || box.bottom <= outline.top).toBe(true);
    expect(overlap(box, labelBox(other))).toBe(false);
    // 테두리에서 가로로 나온 뒤 꺾인다.
    expect(mark.path.startsWith("M200 60L213 60")).toBe(true);
    expect(mark.dotY).toBe(mark.labelTop + LABEL.nameCenterY);
  });

  it("요소가 없으면 아무것도 표시하지 않는다", () => {
    expect(layoutCoachMarks([], VIEWPORT)).toEqual({ marks: [], obstacles: [], overflow: false });
  });

  it("비워 둔 자리에는 설명 글을 두지 않는다", () => {
    // 아래쪽 요소의 설명 글이 층을 쌓아 올라가다 비워 둔 자리에 닿으면 넘친 것으로 본다.
    const low = { width: 900, height: 300 };
    const stacked = [target("a", 100, 250), target("b", 110, 250), target("c", 120, 250)];
    const dock = { left: 80, top: 0, width: 300, height: 120 };
    expect(layoutCoachMarks(stacked, low).overflow).toBe(false);
    expect(layoutCoachMarks(stacked, low, { reserved: [dock] }).overflow).toBe(true);
    // 가로로 떨어진 자리는 막지 않는다.
    expect(layoutCoachMarks(stacked, low, { reserved: [{ ...dock, left: 600 }] }).overflow).toBe(false);

    // 옆 설명 글은 비워 둔 자리를 피해 옮겨 놓는다.
    const newNote = { ...target("new-note", 12, 40, 184, 40), beside: true };
    const [mark] = layoutCoachMarks([newNote], VIEWPORT, {
      reserved: [{ left: 200, top: 0, width: 300, height: 90 }],
    }).marks;
    expect(mark.labelTop).toBeGreaterThanOrEqual(90);
  });

  it("위쪽과 아래쪽의 설명 글이 같은 높이에 있어도 가로로 떨어져 있으면 넘치지 않는다", () => {
    const low = { width: 900, height: 200 };
    const left = target("left", 40, 20);
    const right = target("right", 700, 150);
    const { marks, overflow } = layoutCoachMarks([left, right], low);
    expect(overflow).toBe(false);
    // 설명 글이 서로 겹치는 높이에 있다.
    const [a, b] = marks.map(labelBox);
    expect(a.bottom > b.top).toBe(true);
  });

  it("요소마다 테두리의 간격을 다르게 줄 수 있다", () => {
    const tight = { ...target("due", 63, 621), padding: 0 };
    const { marks } = layoutCoachMarks([tight], VIEWPORT);
    expect(marks[0].outline).toEqual({ left: 63, top: 621, width: 32, height: 32 });
    expect(marks[0].path.startsWith("M79 621")).toBe(true);
  });

  it("설명 글을 놓을 높이가 모자라면 알려 준다", () => {
    const targets = [...HEADER, ...TOOLBAR];
    expect(layoutCoachMarks(targets, VIEWPORT).overflow).toBe(false);

    // 창이 낮으면 위쪽 요소의 설명과 아래쪽 요소의 설명이 만난다.
    const low = { width: 900, height: 360 };
    const squeezed = [...HEADER, ...TOOLBAR.map((item) => ({ ...item, rect: { ...item.rect, top: 300 } }))];
    expect(layoutCoachMarks(squeezed, low).overflow).toBe(true);

    // 설명 글이 낮아지면 다시 들어간다.
    const short = squeezed.map((item) => ({ ...item, labelHeight: 22, nameCenterY: 11 }));
    expect(layoutCoachMarks(short, { width: 900, height: 420 }).overflow).toBe(true);
    const shortRoomy = short.map((item) =>
      item.rect.top === 300 ? { ...item, rect: { ...item.rect, top: 360 } } : item,
    );
    expect(layoutCoachMarks(shortRoomy, { width: 900, height: 420 }).overflow).toBe(false);
  });
});

describe("findFreeSpot", () => {
  it("막는 것이 없으면 화면 가운데에 놓는다", () => {
    const spot = findFreeSpot([], { width: 300, height: 200 }, VIEWPORT)!;
    expect(Math.abs(spot.left - 300)).toBeLessThanOrEqual(8);
    expect(Math.abs(spot.top - 240)).toBeLessThanOrEqual(8);
  });

  it("설명 글과 연결선을 피해 놓는다", () => {
    const { obstacles } = layoutCoachMarks([...HEADER, ...TOOLBAR], VIEWPORT);
    const size = { width: 340, height: 250 };
    const spot = findFreeSpot(obstacles, size, VIEWPORT)!;

    expect(spot).not.toBeNull();
    for (const box of obstacles) {
      const apart =
        spot.left >= box.left + box.width ||
        spot.left + size.width <= box.left ||
        spot.top >= box.top + box.height ||
        spot.top + size.height <= box.top;
      expect(apart).toBe(true);
    }
  });

  it("놓을 자리가 없으면 null을 반환한다", () => {
    const wall = [{ left: 0, top: 0, width: 900, height: 680 }];
    expect(findFreeSpot(wall, { width: 100, height: 40 }, VIEWPORT)).toBeNull();
    expect(findFreeSpot([], { width: 1000, height: 40 }, VIEWPORT)).toBeNull();
  });
});

describe("leaderPath", () => {
  it("세로로 나와 둥글게 꺾인 뒤 가로로 이어진다", () => {
    expect(leaderPath(100, 600, 160, 500)).toBe("M100 600L100 514Q100 500 114 500L160 500");
    // 점이 왼쪽에 있으면 왼쪽으로 꺾인다.
    expect(leaderPath(100, 80, 40, 160)).toBe("M100 80L100 146Q100 160 86 160L40 160");
  });

  it("점이 바로 위나 아래에 있으면 직선으로 잇는다", () => {
    expect(leaderPath(100, 600, 100, 500)).toBe("M100 600L100 500");
  });

  it("거리가 짧으면 꺾이는 부분을 줄인다", () => {
    expect(leaderPath(100, 600, 106, 500)).toBe("M100 600L100 506Q100 500 106 500L106 500");
  });
});
