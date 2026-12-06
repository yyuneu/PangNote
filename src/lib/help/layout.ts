/** 화면 좌표의 사각형이다. 단위는 CSS 픽셀이다. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 안내할 UI 요소 하나다. */
export interface CoachTarget {
  id: string;
  /** 요소가 화면에서 차지하는 영역이다. */
  rect: Box;
  /** 요소와 테두리 사이의 간격이다. 지정하지 않으면 기본값을 쓴다. */
  padding?: number;
  /** 세로로 긴 요소다. 설명을 위아래가 아니라 옆에 둔다. */
  beside?: boolean;
  /** 설명 글의 크기다. */
  labelWidth: number;
  labelHeight: number;
  /** 설명 글의 위쪽에서 이름 줄의 가운데까지의 거리다. 연결선이 닿는 높이다. */
  nameCenterY: number;
}

/**
 * 설명 글이 연결선의 어느 쪽에 놓이는지다.
 * `center`는 양옆에 자리가 없을 때 연결선의 끝에 가운데 맞춤으로 놓는 경우다.
 */
export type Side = "right" | "left" | "center";

export interface CoachMark {
  id: string;
  /** 요소를 둘러싸는 테두리다. */
  outline: Box;
  /** 설명 글의 왼쪽 위 위치다. */
  labelLeft: number;
  labelTop: number;
  side: Side;
  /** 연결선이 끝나는 점이다. */
  dotX: number;
  dotY: number;
  /** 요소에서 점까지 이어지는 연결선의 SVG 경로다. */
  path: string;
  /** 설명 글이 요소의 위쪽에 있는지 여부다. */
  above: boolean;
}

export interface CoachLayout {
  marks: CoachMark[];
  /** 테두리, 연결선, 설명 글이 차지하는 영역이다. 다른 내용을 놓을 빈자리를 찾을 때 쓴다. */
  obstacles: Box[];
  /** 설명 글이 화면 밖이나 비워 둘 자리로 나가거나, 위쪽 요소와 아래쪽 요소의 설명 글과 연결선이 서로 만나는지 여부다. */
  overflow: boolean;
}

/** 요소와 테두리 사이의 기본 간격이다. */
const OUTLINE_PADDING = 4;
/** 요소에서 가장 가까운 설명 글까지의 거리다. */
const FIRST_ROW_GAP = 26;
/** 층과 층 사이의 간격이다. */
const ROW_GAP = 12;
/** 같은 층에 놓인 설명 글 사이의 최소 가로 간격이다. */
const COLUMN_GAP = 20;
/** 화면 가장자리와의 간격이다. */
const MARGIN = 14;
/** 연결선이 꺾인 뒤 점까지 가로로 뻗는 길이다. */
const RUN = 18;
/** 점과 설명 글 사이의 간격이다. */
const DOT_GAP = 10;
/** 연결선이 꺾이는 부분의 둥글기다. */
const CORNER = 14;
/** 연결선이 다른 설명 글의 옆을 지날 때 띄우는 간격이다. */
const LINE_CLEARANCE = 6;
/** 한쪽에서 시도하는 배치 조합의 최대 개수다. */
const MAX_COMBINATIONS = 1024;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 요소에서 세로로 나와 둥글게 꺾인 뒤 가로로 점에 닿는 연결선을 만든다.
 * 점이 요소의 바로 위나 아래에 있으면 직선으로 잇는다.
 */
export function leaderPath(fromX: number, fromY: number, toX: number, toY: number): string {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (Math.abs(dx) < 1 || Math.abs(dy) < 1) {
    return `M${round(fromX)} ${round(fromY)}L${round(toX)} ${round(toY)}`;
  }
  const radius = Math.min(CORNER, Math.abs(dx), Math.abs(dy));
  const cornerY = toY - Math.sign(dy) * radius;
  const cornerX = fromX + Math.sign(dx) * radius;
  return (
    `M${round(fromX)} ${round(fromY)}` +
    `L${round(fromX)} ${round(cornerY)}` +
    `Q${round(fromX)} ${round(toY)} ${round(cornerX)} ${round(toY)}` +
    `L${round(toX)} ${round(toY)}`
  );
}

/** 한 요소의 설명 글을 놓는 방법 하나다. */
interface Option {
  side: Side;
  labelLeft: number;
  /** 연결선의 가로 구간과 설명 글이 함께 차지하는 가로 범위다. */
  spanLeft: number;
  spanRight: number;
}

/** 요소의 설명 글을 놓을 수 있는 방법을 선호하는 순서로 구한다. */
function optionsFor(target: CoachTarget, viewportWidth: number): Option[] {
  const centerX = target.rect.left + target.rect.width / 2;
  const options: Option[] = [];

  const rightLeft = centerX + RUN + DOT_GAP;
  if (rightLeft + target.labelWidth <= viewportWidth - MARGIN) {
    options.push({
      side: "right",
      labelLeft: rightLeft,
      spanLeft: centerX,
      spanRight: rightLeft + target.labelWidth,
    });
  }
  const leftLeft = centerX - RUN - DOT_GAP - target.labelWidth;
  if (leftLeft >= MARGIN) {
    options.push({ side: "left", labelLeft: leftLeft, spanLeft: leftLeft, spanRight: centerX });
  }
  if (options.length === 0) {
    // 양옆 어디에도 들어가지 않으면 연결선의 끝에 가운데 맞춤으로 놓는다.
    const left = clamp(
      centerX - target.labelWidth / 2,
      MARGIN,
      viewportWidth - MARGIN - target.labelWidth,
    );
    options.push({
      side: "center",
      labelLeft: left,
      spanLeft: Math.min(left, centerX),
      spanRight: Math.max(left + target.labelWidth, centerX),
    });
  }
  return options;
}

interface Leveling {
  levels: number[];
  /** 피하지 못한 교차의 수다. */
  crossings: number;
}

/**
 * 설명 글의 층을 정한다. 층이 높을수록 요소에서 멀다.
 *
 * 연결선은 요소에서 자기 층까지 세로로 뻗는다. 어떤 요소의 연결선이 다른 설명 글의 가로 범위 안에
 * 있으면 그 연결선의 주인이 더 낮은 층에 있어야 글을 가로지르지 않는다. 이 순서 관계에 따라
 * 낮은 층부터 채우고, 같은 층에서는 가로로 겹치지 않게 한다.
 */
function assignLevels(lineXs: number[], options: Option[]): Leveling {
  const count = options.length;
  // nearer[i]는 i보다 낮은 층에 있어야 하는 요소들이다.
  const nearer = options.map((option, i) =>
    lineXs
      .map((x, j) => ({ x, j }))
      .filter(
        ({ x, j }) =>
          j !== i && x > option.spanLeft - LINE_CLEARANCE && x < option.spanRight + LINE_CLEARANCE,
      )
      .map(({ j }) => j),
  );

  const levels = new Array<number>(count).fill(-1);
  let crossings = 0;
  for (let step = 0; step < count; step++) {
    // 먼저 놓여야 하는 요소가 모두 놓인 것을 고른다. 순서 관계가 맞물려 그런 요소가 없으면
    // 남은 관계가 가장 적은 것을 고르고 교차로 센다.
    let pick = -1;
    let pickWaiting = Infinity;
    for (let i = 0; i < count; i++) {
      if (levels[i] !== -1) continue;
      const waiting = nearer[i].filter((j) => levels[j] === -1).length;
      if (waiting < pickWaiting) {
        pick = i;
        pickWaiting = waiting;
      }
    }
    crossings += pickWaiting;

    let level = 0;
    for (const j of nearer[pick]) {
      if (levels[j] !== -1) level = Math.max(level, levels[j] + 1);
    }
    const option = options[pick];
    const collides = (candidate: number): boolean =>
      options.some(
        (other, k) =>
          levels[k] === candidate &&
          option.spanLeft < other.spanRight + COLUMN_GAP &&
          option.spanRight > other.spanLeft - COLUMN_GAP,
      );
    while (collides(level)) level++;
    levels[pick] = level;
  }
  return { levels, crossings };
}

const SIDE_COST: Record<Side, number> = { right: 0, left: 1, center: 2 };

interface Arrangement {
  options: Option[];
  levels: number[];
}

/**
 * 한쪽(위 또는 아래)에 놓이는 설명 글의 방향과 층을 정한다.
 * 가능한 방향의 조합 가운데 교차가 없고, 층이 가장 적고, 오른쪽에 놓이는 글이 많은 것을 고른다.
 */
function arrange(targets: CoachTarget[], viewportWidth: number): Arrangement {
  const lineXs = targets.map((target) => target.rect.left + target.rect.width / 2);
  const choices = targets.map((target) => optionsFor(target, viewportWidth));

  // 첫 조합은 모든 요소가 가장 선호하는 방향에 놓인 경우다.
  let best: Arrangement = { options: [], levels: [] };
  let bestScore: number[] | null = null;
  let tried = 0;
  const current: Option[] = [];

  function visit(index: number): void {
    if (tried >= MAX_COMBINATIONS) return;
    if (index === targets.length) {
      tried++;
      const { levels, crossings } = assignLevels(lineXs, current);
      const score = [
        crossings,
        Math.max(0, ...levels),
        current.reduce((sum, option) => sum + SIDE_COST[option.side], 0),
      ];
      const better =
        bestScore === null ||
        score[0] < bestScore[0] ||
        (score[0] === bestScore[0] &&
          (score[1] < bestScore[1] || (score[1] === bestScore[1] && score[2] < bestScore[2])));
      if (better) {
        best = { options: [...current], levels };
        bestScore = score;
      }
      return;
    }
    for (const option of choices[index]) {
      current[index] = option;
      visit(index + 1);
    }
  }
  visit(0);

  return best;
}

/**
 * UI 요소마다 테두리, 연결선, 설명 글의 위치를 계산한다.
 *
 * 화면의 위쪽 절반에 있는 요소는 설명을 아래에, 아래쪽 절반에 있는 요소는 설명을 위에 둔다.
 * `reserved`에는 설명 글을 두지 않는다. 안내의 단추 줄처럼 다른 것을 둘 자리를 비워 둔다.
 */
export function layoutCoachMarks(
  targets: CoachTarget[],
  viewport: { width: number; height: number },
  { reserved = [] }: { reserved?: Box[] } = {},
): CoachLayout {
  const marks: CoachMark[] = [];
  /** 테두리, 연결선, 설명 글, 비워 둘 자리다. 옆 설명 글이 겹치지 않을 자리를 찾을 때 쓴다. */
  const obstacles: Box[] = [...reserved];
  /** 아래에 설명을 둔 요소(0)와 위에 설명을 둔 요소(1)의 설명 글과 연결선이 차지하는 영역이다. */
  const sideAreas: [Box[], Box[]] = [[], []];
  let outside = false;

  // 옆에 설명을 두는 요소의 테두리를 먼저 모아 둔다. 옆 설명 글이 다른 요소의 테두리를 피하는 데 쓴다.
  const besideTargets = targets.filter((target) => target.beside);
  for (const target of besideTargets) obstacles.push(outlineOf(target));

  for (const above of [false, true]) {
    const side = targets
      .filter((target) => !target.beside)
      .filter((target) => target.rect.top + target.rect.height / 2 > viewport.height / 2 === above)
      .sort((a, b) => a.rect.left + a.rect.width / 2 - (b.rect.left + b.rect.width / 2));
    if (side.length === 0) continue;

    const { options, levels } = arrange(side, viewport.width);
    const rowHeight = Math.max(...side.map((target) => target.labelHeight));
    // 요소의 높이가 달라도 층이 가지런하도록 가장 바깥쪽 테두리를 기준으로 삼는다.
    const base = above
      ? Math.min(...side.map((target) => target.rect.top - (target.padding ?? OUTLINE_PADDING)))
      : Math.max(
          ...side.map(
            (target) => target.rect.top + target.rect.height + (target.padding ?? OUTLINE_PADDING),
          ),
        );

    side.forEach((target, index) => {
      const padding = target.padding ?? OUTLINE_PADDING;
      const outline: Box = {
        left: target.rect.left - padding,
        top: target.rect.top - padding,
        width: target.rect.width + padding * 2,
        height: target.rect.height + padding * 2,
      };
      const option = options[index];
      const distance = FIRST_ROW_GAP + levels[index] * (rowHeight + ROW_GAP);
      const labelTop = above ? base - distance - target.labelHeight : base + distance;
      const lineX = target.rect.left + target.rect.width / 2;
      const fromY = above ? outline.top : outline.top + outline.height;

      const labelBox: Box = {
        left: option.labelLeft,
        top: labelTop,
        width: target.labelWidth,
        height: target.labelHeight,
      };
      if (
        labelTop < MARGIN ||
        labelTop + target.labelHeight > viewport.height - MARGIN ||
        reserved.some((box) => meets(labelBox, box, 0))
      ) {
        outside = true;
      }

      let dotX = lineX;
      let dotY: number;
      if (option.side === "center") {
        dotY = above ? labelTop + target.labelHeight + DOT_GAP : labelTop - DOT_GAP;
      } else {
        dotX = option.side === "right" ? lineX + RUN : lineX - RUN;
        dotY = labelTop + target.nameCenterY;
      }

      marks.push({
        id: target.id,
        outline,
        labelLeft: option.labelLeft,
        labelTop,
        side: option.side,
        dotX,
        dotY,
        path: leaderPath(lineX, fromY, dotX, dotY),
        above,
      });

      const lineTop = Math.min(fromY, dotY);
      const lineLeft = Math.min(lineX, dotX);
      const lineBox: Box = {
        left: lineLeft,
        top: lineTop,
        width: Math.max(lineX, dotX) - lineLeft,
        height: Math.max(fromY, dotY) - lineTop,
      };
      obstacles.push(outline, labelBox, lineBox);
      sideAreas[above ? 1 : 0].push(labelBox, lineBox);
    });
  }

  // 옆에 설명을 두는 요소는 층을 쓰지 않고 요소의 가운데 높이에 설명을 놓는다.
  // 그 자리에 다른 테두리나 설명 글이 있으면 가까운 높이부터 위아래로 옮겨 빈 곳을 찾고, 선을 꺾어 잇는다.
  for (const target of besideTargets) {
    const outline = outlineOf(target);
    const centerY = target.rect.top + target.rect.height / 2;
    const right = outline.left + outline.width;
    // 오른쪽에 자리가 없으면 왼쪽에 둔다.
    const fitsRight =
      right + FIRST_ROW_GAP + DOT_GAP + target.labelWidth <= viewport.width - MARGIN;
    const fromX = fitsRight ? right : outline.left;
    const dotX = fitsRight ? right + FIRST_ROW_GAP : outline.left - FIRST_ROW_GAP;
    const labelLeft = fitsRight ? dotX + DOT_GAP : dotX - DOT_GAP - target.labelWidth;
    // 자기 테두리는 설명 글보다 안쪽에 있어 겹치지 않는다.
    const labelTop = besideLabelTop(target, labelLeft, centerY, obstacles, viewport);
    const dotY = labelTop + target.nameCenterY;

    let path = leaderPath(fromX, centerY, dotX, dotY);
    if (Math.abs(dotY - centerY) >= 1) {
      // 테두리에서 가로로 조금 나온 뒤 꺾어 내려가거나 올라간다. 테두리의 변을 따라 선이 겹치지 않게 한다.
      const bendX = fromX + (fitsRight ? 1 : -1) * Math.round(FIRST_ROW_GAP / 2);
      path = `M${round(fromX)} ${round(centerY)}L${round(bendX)} ${round(centerY)}` +
        leaderPath(bendX, centerY, dotX, dotY).replace(/^M[^L]*/, "");
    }

    marks.push({
      id: target.id,
      outline,
      labelLeft,
      labelTop,
      side: fitsRight ? "right" : "left",
      dotX,
      dotY,
      path,
      above: false,
    });
    obstacles.push(
      { left: labelLeft, top: labelTop, width: target.labelWidth, height: target.labelHeight },
      {
        left: Math.min(fromX, dotX),
        top: Math.min(centerY, dotY),
        width: Math.abs(dotX - fromX),
        height: Math.abs(dotY - centerY),
      },
    );
    if (labelTop < MARGIN || labelTop + target.labelHeight > viewport.height - MARGIN) {
      outside = true;
    }
  }

  // 위쪽 요소와 아래쪽 요소의 설명이 같은 높이까지 와도 가로로 떨어져 있으면 괜찮다. 실제로 만날 때만 넘친 것으로 본다.
  const sidesMeet = sideAreas[0].some((box) => sideAreas[1].some((other) => meets(box, other, ROW_GAP)));
  return { marks, obstacles, overflow: outside || sidesMeet };
}

/** 두 영역이 겹치거나 위아래로 `gap`보다 가까운지 여부다. 너비가 0인 세로 연결선도 다룬다. */
function meets(a: Box, b: Box, gap: number): boolean {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height + gap &&
    a.top + a.height + gap > b.top
  );
}

/** 옆 설명을 옮겨 볼 최대 거리다. */
const BESIDE_SHIFT_LIMIT = 240;
/** 옆 설명과 다른 영역 사이에 두는 최소 간격이다. */
const BESIDE_GAP = 8;

function outlineOf(target: CoachTarget): Box {
  const padding = target.padding ?? OUTLINE_PADDING;
  return {
    left: target.rect.left - padding,
    top: target.rect.top - padding,
    width: target.rect.width + padding * 2,
    height: target.rect.height + padding * 2,
  };
}

/**
 * 옆 설명 글의 높이를 정한다. 요소의 가운데 높이가 비어 있으면 그대로 두고, 아니면 가까운 높이부터
 * 아래와 위를 번갈아 살펴 다른 영역과 겹치지 않는 첫 높이를 고른다. 빈 곳이 없으면 가운데 높이에 둔다.
 */
function besideLabelTop(
  target: CoachTarget,
  labelLeft: number,
  centerY: number,
  obstacles: Box[],
  viewport: { width: number; height: number },
): number {
  const preferred = centerY - target.nameCenterY;
  const fits = (top: number): boolean =>
    top >= MARGIN &&
    top + target.labelHeight <= viewport.height - MARGIN &&
    !obstacles.some(
      (box) =>
        labelLeft < box.left + box.width + BESIDE_GAP &&
        labelLeft + target.labelWidth > box.left - BESIDE_GAP &&
        top < box.top + box.height + BESIDE_GAP &&
        top + target.labelHeight > box.top - BESIDE_GAP,
    );
  for (let shift = 0; shift <= BESIDE_SHIFT_LIMIT; shift += SPOT_STEP) {
    if (fits(preferred + shift)) return preferred + shift;
    if (shift > 0 && fits(preferred - shift)) return preferred - shift;
  }
  return preferred;
}

/** 빈자리를 찾을 때 위치를 옮겨 보는 간격이다. */
const SPOT_STEP = 8;

/**
 * 주어진 크기의 상자를 다른 영역과 겹치지 않게 놓을 수 있는 자리를 찾는다.
 * 여러 곳에 놓을 수 있으면 화면 가운데에 가장 가까운 자리를 고른다. 자리가 없으면 `null`이다.
 */
export function findFreeSpot(
  obstacles: Box[],
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 16,
): { left: number; top: number } | null {
  const maxLeft = viewport.width - MARGIN - size.width;
  const maxTop = viewport.height - MARGIN - size.height;
  if (maxLeft < MARGIN || maxTop < MARGIN) return null;

  const idealLeft = (viewport.width - size.width) / 2;
  const idealTop = (viewport.height - size.height) / 2;
  let best: { left: number; top: number } | null = null;
  let bestDistance = Infinity;

  for (let top = MARGIN; top <= maxTop; top += SPOT_STEP) {
    for (let left = MARGIN; left <= maxLeft; left += SPOT_STEP) {
      const distance = (left - idealLeft) ** 2 + (top - idealTop) ** 2;
      if (distance >= bestDistance) continue;
      const blocked = obstacles.some(
        (box) =>
          left < box.left + box.width + gap &&
          left + size.width > box.left - gap &&
          top < box.top + box.height + gap &&
          top + size.height > box.top - gap,
      );
      if (!blocked) {
        best = { left, top };
        bestDistance = distance;
      }
    }
  }
  return best;
}
