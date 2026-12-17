/**
 * 캘린더 화면의 배치를 정한다. 월 보기의 칸이 창의 크기를 따라 세로로 길어지거나 납작해지지 않게 한다.
 *
 * 칸의 높이는 폭을 넘지 않는다. 날짜 목록을 옆에 두면 칸이 길어지는 창에서는 목록을 아래로 내리고, 남는 높이는 목록이
 * 받는다. 다만 내렸을 때 칸이 납작해지면 내리지 않는다. 옆에 둔 채 칸을 정사각형에 두고 아래를 조금 비우는 편이 낫다.
 * 칸이 너무 납작해지는 넓은 창에서는 옆의 목록을 넓혀 칸의 폭을 줄인다.
 */

export type BoardLayout = "side" | "stack" | "mini";

export interface BoardSize {
  /** 캘린더 화면 전체의 폭과 높이다. */
  width: number;
  height: number;
  /** 달력과 목록이 놓이는 영역의 폭과 높이다. */
  bodyWidth: number;
  bodyHeight: number;
  /** 요일 줄의 높이다. */
  weekdays: number;
  /** 월 보기인지다. 주 보기의 칸은 길게 쓰는 것이 맞으므로 칸의 비율을 따지지 않는다. */
  month: boolean;
}

export interface BoardPlan {
  layout: BoardLayout;
  /** 옆에 둔 목록의 폭이다. 옆에 두지 않으면 null이다. */
  panelWidth: number | null;
  /** 달력 영역의 가장 큰 높이다. 정하지 않으면 null이다. */
  monthMaxHeight: number | null;
}

/** 이 폭부터 날짜별 목록을 달력 옆에 둘 수 있다. */
export const SIDE_MIN_WIDTH = 640;
/** 목록을 달력 아래에 둘 수 있는 가장 낮은 높이다. 더 낮으면 달력만 보인다. */
export const STACK_MIN_HEIGHT = 460;
/** 칸 사이의 틈과 달력과 목록 사이의 틈이다. CSS와 같은 값이다. */
export const GRID_GAP = 4;
const SIDE_GAP = 14;
/** 목록을 아래에 둘 때의 틈과, 달력과 목록이 높이를 나누는 비율이다. CSS의 flex 값과 같다. */
const STACK_GAP = 10;
const STACK_MONTH_SHARE = 1.35 / 2.35;
const WEEKS = 6;
/** 옆 목록의 폭이다. 가장 좁을 때도 더하기 줄의 "Todo 더하기"가 잘리지 않는다. 칸이 납작하면 넓은 쪽까지 넓힌다. */
const PANEL_MIN = 256;
const PANEL_SHARE = 0.3;
const PANEL_MAX = 300;
const PANEL_WIDE = 380;
/** 칸의 높이를 폭으로 나눈 값의 범위다. */
const TALLEST = 1;
const FLATTEST = 0.55;

const cellOf = (span: number, count: number): number => (span - GRID_GAP * (count - 1)) / count;

export function planBoard(size: BoardSize): BoardPlan {
  const { width, height, bodyWidth, bodyHeight, weekdays, month } = size;
  const cellHeight = cellOf(bodyHeight - weekdays, WEEKS);
  const canStack = height >= STACK_MIN_HEIGHT;
  if (width >= SIDE_MIN_WIDTH) {
    let panel = Math.min(PANEL_MAX, Math.max(PANEL_MIN, bodyWidth * PANEL_SHARE));
    const cellWidth = cellOf(bodyWidth - SIDE_GAP - panel, 7);
    // 옆에 두면 칸이 길어진다. 아래에 둘 수 있고 아래에서 칸이 납작하지 않으면 아래에 둔다.
    const stackCell = cellOf((bodyHeight - STACK_GAP) * STACK_MONTH_SHARE - weekdays, WEEKS);
    const stackFits = stackCell >= cellOf(bodyWidth, 7) * FLATTEST;
    if (!(month && canStack && stackFits && cellHeight > cellWidth * TALLEST)) {
      if (month && cellHeight < cellWidth * FLATTEST) {
        const gridWidth = 7 * (cellHeight / FLATTEST) + GRID_GAP * 6;
        panel = Math.min(PANEL_WIDE, Math.max(panel, bodyWidth - SIDE_GAP - gridWidth));
      }
      return { layout: "side", panelWidth: Math.round(panel), monthMaxHeight: month ? cap(cellOf(bodyWidth - SIDE_GAP - panel, 7), weekdays) : null };
    }
  }
  const layout = canStack ? "stack" : "mini";
  return { layout, panelWidth: null, monthMaxHeight: month ? cap(cellOf(bodyWidth, 7), weekdays) : null };
}

/** 칸의 높이가 폭을 넘지 않는 달력 영역의 높이다. */
function cap(cellWidth: number, weekdays: number): number {
  return Math.floor(weekdays + cellWidth * TALLEST * WEEKS + GRID_GAP * (WEEKS - 1));
}
