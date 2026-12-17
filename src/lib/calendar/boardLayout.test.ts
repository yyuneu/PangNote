import { describe, expect, it } from "vitest";

import { GRID_GAP, planBoard, type BoardSize } from "./boardLayout";

/** 캘린더 화면의 안쪽 여백과 위의 제목, 도구 줄을 뺀 크기다. */
function size(width: number, height: number, month = true): BoardSize {
  return { width, height, bodyWidth: width - 40, bodyHeight: height - 120, weekdays: 29, month };
}

/** 배치대로 놓았을 때 월 보기 칸의 폭과 높이다. */
function cell(board: BoardSize): { width: number; height: number; layout: string } {
  const plan = planBoard(board);
  const gridWidth = plan.panelWidth === null ? board.bodyWidth : board.bodyWidth - 14 - plan.panelWidth;
  const share = plan.layout === "stack" ? ((board.bodyHeight - 10) * 1.35) / 2.35 : board.bodyHeight;
  const paneHeight = Math.min(share, plan.monthMaxHeight ?? Infinity);
  return {
    width: (gridWidth - GRID_GAP * 6) / 7,
    height: (paneHeight - board.weekdays - GRID_GAP * 5) / 6,
    layout: plan.layout,
  };
}

describe("planBoard", () => {
  it("넓고 알맞은 창은 목록을 옆에 둔다", () => {
    expect(planBoard(size(1100, 760)).layout).toBe("side");
  });

  it("어느 크기의 창에서도 월 보기의 칸은 폭보다 길지 않다", () => {
    for (let width = 560; width <= 2400; width += 40) {
      for (let height = 420; height <= 1600; height += 40) {
        const { width: w, height: h } = cell(size(width, height));
        expect(h, `${width}×${height}`).toBeLessThanOrEqual(w + 0.5);
      }
    }
  });

  it("옆에 두면 칸이 길어지는 창은 목록을 아래로 내린다", () => {
    expect(planBoard(size(700, 1000)).layout).toBe("stack");
  });

  it("아래에 두면 칸이 납작해지는 창은 목록을 옆에 둔다", () => {
    // 메인 창 1100×720의 캘린더 화면과 같은 크기다.
    const board = { width: 867, height: 675, bodyWidth: 827, bodyHeight: 560, weekdays: 29, month: true };
    const { width, height, layout } = cell(board);
    expect(layout).toBe("side");
    expect(height / width).toBeGreaterThan(0.9);
  });

  it("목록을 아래에 둔 월 보기의 칸은 납작하지 않다", () => {
    for (let width = 640; width <= 2400; width += 40) {
      for (let height = 460; height <= 1600; height += 40) {
        const board = size(width, height);
        const { width: w, height: h, layout } = cell(board);
        if (layout === "stack") expect(h / w, `${width}×${height}`).toBeGreaterThanOrEqual(0.55 - 0.01);
      }
    }
  });

  it("넓고 낮은 창은 목록을 넓혀 칸이 덜 납작하다", () => {
    const plan = planBoard(size(1500, 560));
    expect(plan.layout).toBe("side");
    expect(plan.panelWidth).toBeGreaterThan(300);
    expect(plan.panelWidth).toBeLessThanOrEqual(380);
  });

  it("주 보기는 칸의 비율을 따지지 않는다", () => {
    const plan = planBoard(size(700, 1000, false));
    expect(plan).toEqual({ layout: "side", panelWidth: 256, monthMaxHeight: null });
  });

  it("낮고 좁은 창은 달력만 보인다", () => {
    expect(planBoard(size(600, 440)).layout).toBe("mini");
  });
});
