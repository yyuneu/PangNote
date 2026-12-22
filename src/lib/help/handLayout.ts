/**
 * 사용법 안내의 손글씨와 화살표를 놓는다.
 *
 * 글씨는 가리키는 요소의 가까운 빈 곳에 두고, 글씨에서 요소로 짧게 휘는 화살표를 긋는다. 글씨는 다른 글씨, 밝혀 둔 요소,
 * 비워 둘 자리, 이미 그은 화살표와 만나지 않는다. 놓을 곳이 없으면 `overflow`로 알려 다른 장으로 넘기게 한다.
 * 화면을 읽지 않는 순수 계산이다.
 */

/** 화면 좌표의 사각형이다. 단위는 CSS 픽셀이다. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 안내할 UI 요소 하나다. */
export interface HandTarget {
  id: string;
  /** 요소가 화면에서 차지하는 영역이다. */
  rect: Box;
  /** 요소와 밝혀 두는 자리의 가장자리 사이의 간격이다. */
  padding?: number;
  /** 글씨의 크기다. */
  labelWidth: number;
  labelHeight: number;
}

export interface HandMark {
  id: string;
  /** 막에서 뚫어 밝혀 두는 자리다. */
  hole: Box;
  /** 글씨의 왼쪽 위 위치다. */
  labelLeft: number;
  labelTop: number;
  /** 글씨에서 요소로 가는 화살표의 SVG 경로다. 끝이 요소 쪽이다. */
  path: string;
}

export interface HandLayout {
  marks: HandMark[];
  /** 만나지 않게 놓을 자리가 없는 글씨가 있는지 여부다. */
  overflow: boolean;
  /** 비워 둘 자리를 지나는 화살표가 있는지 여부다. */
  crossed: boolean;
}

interface Point {
  x: number;
  y: number;
}

/** 요소와 밝혀 두는 자리 사이의 기본 간격이다. */
const HOLE_PADDING = 3;
/** 화면 가장자리와 글씨 사이의 간격이다. */
const MARGIN = 10;
/** 요소에서 글씨까지의 거리다. 가까운 곳부터 찾는다. */
const GAPS = [46, 64, 88, 118, 152];
/** 글씨와 글씨 사이의 최소 간격이다. */
const LABEL_GAP = 12;
/** 글씨와 밝혀 둔 자리 사이의 최소 간격이다. */
const HOLE_GAP = 8;
/** 화살표의 양 끝을 글씨와 요소에서 띄우는 간격이다. */
const TAIL_GAP = 5;
const HEAD_GAP = 7;
/** 화살표가 이보다 짧으면 화살촉만 남아 어색하므로 쓰지 않는다. */
const MIN_ARROW = 26;
/** 화살표가 휘는 정도다. 길이에 곱한다. */
const BEND = 0.2;
/** 화살표가 다른 것을 지나는지 볼 때 찍어 보는 점의 개수다. */
const SAMPLES = 9;
/** 그은 화살표의 둘레에 글씨를 두지 않는 간격이다. */
const ARROW_CLEARANCE = 6;
/** 화살촉과 화살촉 사이의 최소 거리다. 가까이 모이면 어느 글씨가 어느 요소를 가리키는지 알 수 없다. */
const HEAD_SPACING = 18;
/** 비워 둘 자리를 화살표가 지날 때 더하는 벌점이다. 다른 자리가 없을 때만 고른다. */
const CROSS_PENALTY = 1000;

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function grow(box: Box, by: number): Box {
  return { left: box.left - by, top: box.top - by, width: box.width + by * 2, height: box.height + by * 2 };
}

function meets(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
}

function holds(box: Box, point: Point): boolean {
  return point.x >= box.left && point.x <= box.left + box.width && point.y >= box.top && point.y <= box.top + box.height;
}

/** 사각형 안에서 점에 가장 가까운 점이다. */
function nearest(box: Box, point: Point): Point {
  return {
    x: Math.min(Math.max(point.x, box.left), box.left + box.width),
    y: Math.min(Math.max(point.y, box.top), box.top + box.height),
  };
}

/** 두 선분이 만나는지다. */
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const turn = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

/** 두 화살표가 엇갈리거나 화살촉이 한곳에 모이는지다. */
function tangled(one: Point[], other: Point[]): boolean {
  const head = one[one.length - 1];
  const otherHead = other[other.length - 1];
  if (Math.hypot(head.x - otherHead.x, head.y - otherHead.y) < HEAD_SPACING) return true;
  for (let i = 1; i < one.length; i++) {
    for (let j = 1; j < other.length; j++) {
      if (segmentsCross(one[i - 1], one[i], other[j - 1], other[j])) return true;
    }
  }
  return false;
}

interface Arrow {
  path: string;
  points: Point[];
}

/** 글씨에서 밝혀 둔 자리로 휘어 가는 화살표다. 너무 짧으면 `null`이다. `side`는 휘는 쪽이다. */
function arrowBetween(label: Box, hole: Box, side: 1 | -1): Arrow | null {
  const center = { x: label.left + label.width / 2, y: label.top + label.height / 2 };
  const onHole = nearest(hole, center);
  const onLabel = nearest(label, onHole);
  const dx = onHole.x - onLabel.x;
  const dy = onHole.y - onLabel.y;
  const distance = Math.hypot(dx, dy);
  if (distance < MIN_ARROW + TAIL_GAP + HEAD_GAP) return null;
  const ux = dx / distance;
  const uy = dy / distance;
  const start = { x: onLabel.x + ux * TAIL_GAP, y: onLabel.y + uy * TAIL_GAP };
  const end = { x: onHole.x - ux * HEAD_GAP, y: onHole.y - uy * HEAD_GAP };
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const control = {
    x: (start.x + end.x) / 2 - uy * length * BEND * side,
    y: (start.y + end.y) / 2 + ux * length * BEND * side,
  };
  const points: Point[] = [];
  for (let index = 0; index <= SAMPLES; index++) {
    const t = index / SAMPLES;
    const s = 1 - t;
    points.push({
      x: s * s * start.x + 2 * s * t * control.x + t * t * end.x,
      y: s * s * start.y + 2 * s * t * control.y + t * t * end.y,
    });
  }
  return {
    path: `M ${round(start.x)} ${round(start.y)} Q ${round(control.x)} ${round(control.y)} ${round(end.x)} ${round(end.y)}`,
    points,
  };
}

/** 요소의 둘레에서 글씨를 둘 수 있는 자리다. 창의 가운데 쪽을 먼저, 가까운 곳을 먼저 돌려준다. */
function spotsAround(hole: Box, width: number, height: number, viewport: { width: number; height: number }): Box[] {
  const cx = hole.left + hole.width / 2;
  const cy = hole.top + hole.height / 2;
  const towardX = viewport.width / 2 - cx;
  const towardY = viewport.height / 2 - cy;
  const scale = Math.hypot(towardX, towardY) || 1;
  // 방향마다 글씨의 자리를 만든다. 대각선은 요소의 모서리 바깥이다.
  const directions: { x: number; y: number; at: (gap: number) => Point[] }[] = [
    {
      x: 0,
      y: -1,
      at: (gap) => [0, -0.45, 0.45].map((shift) => ({ x: cx - width / 2 + shift * width, y: hole.top - gap - height })),
    },
    {
      x: 0,
      y: 1,
      at: (gap) => [0, -0.45, 0.45].map((shift) => ({ x: cx - width / 2 + shift * width, y: hole.top + hole.height + gap })),
    },
    {
      x: 1,
      y: 0,
      at: (gap) => [0, -1, 1].map((shift) => ({ x: hole.left + hole.width + gap, y: cy - height / 2 + shift * height })),
    },
    {
      x: -1,
      y: 0,
      at: (gap) => [0, -1, 1].map((shift) => ({ x: hole.left - gap - width, y: cy - height / 2 + shift * height })),
    },
    { x: 0.7, y: -0.7, at: (gap) => [{ x: hole.left + hole.width + gap * 0.5, y: hole.top - gap * 0.7 - height }] },
    { x: -0.7, y: -0.7, at: (gap) => [{ x: hole.left - gap * 0.5 - width, y: hole.top - gap * 0.7 - height }] },
    { x: 0.7, y: 0.7, at: (gap) => [{ x: hole.left + hole.width + gap * 0.5, y: hole.top + hole.height + gap * 0.7 }] },
    { x: -0.7, y: 0.7, at: (gap) => [{ x: hole.left - gap * 0.5 - width, y: hole.top + hole.height + gap * 0.7 }] },
  ];
  directions.sort((a, b) => (b.x * towardX + b.y * towardY) / scale - (a.x * towardX + a.y * towardY) / scale);
  const spots: Box[] = [];
  for (const gap of GAPS) {
    for (const direction of directions) {
      for (const point of direction.at(gap)) spots.push({ left: point.x, top: point.y, width, height });
    }
  }
  return spots;
}

/**
 * 글씨와 화살표의 자리를 정한다. 요소는 받은 차례대로 놓는다.
 * `reserved`에는 글씨를 두지 않는다. 안내의 단추 줄과 장을 넘기는 줄의 자리다. 화살표도 되도록 지나지 않는다.
 */
export function layoutHandMarks(
  targets: HandTarget[],
  viewport: { width: number; height: number },
  options: { reserved?: Box[] } = {},
): HandLayout {
  const forward = placeInOrder(targets, viewport, options);
  let best = forward;
  if (best.overflow || best.crossed) {
    // 먼저 놓은 글씨가 뒤의 자리를 막았을 수 있다. 순서를 바꾸어 놓아 보고, 나은 것이 없으면 처음 것을 쓴다.
    for (const order of otherOrders(targets)) {
      const layout = placeInOrder(order, viewport, options);
      if (layout.overflow || (layout.crossed && !best.overflow)) continue;
      best = layout;
      if (!layout.crossed) break;
    }
  }
  const marks = targets.flatMap((target) => best.marks.find((mark) => mark.id === target.id) ?? []);
  return { marks, overflow: best.overflow, crossed: best.crossed };
}

/** 처음 순서로 잘 놓지 못했을 때 놓아 볼 순서다. 거꾸로, 하나씩 건너뛰며, 차례를 하나씩 밀어 가며 놓는다. */
function otherOrders(targets: HandTarget[]): HandTarget[][] {
  const skipping = [0, 1].flatMap((first) => targets.filter((_, index) => index % 2 === first));
  const orders = [[...targets].reverse(), skipping, [...skipping].reverse()];
  for (let shift = 1; shift < targets.length; shift++) {
    const shifted = [...targets.slice(shift), ...targets.slice(0, shift)];
    orders.push(shifted, [...shifted].reverse());
  }
  return orders;
}

function placeInOrder(
  targets: HandTarget[],
  viewport: { width: number; height: number },
  { reserved = [] }: { reserved?: Box[] },
): HandLayout {
  const holes = targets.map((target) => grow(target.rect, target.padding ?? HOLE_PADDING));
  const frame: Box = { left: MARGIN, top: MARGIN, width: viewport.width - MARGIN * 2, height: viewport.height - MARGIN * 2 };
  const labels: Box[] = [];
  const strokes: Box[] = [];
  const arrows: Point[][] = [];
  const marks: HandMark[] = [];
  let overflow = false;
  let crossed = false;

  targets.forEach((target, index) => {
    const hole = holes[index];
    const others = holes.filter((_, at) => at !== index);
    let best: { label: Box; arrow: Arrow; score: number } | null = null;
    let fallback: { label: Box; arrow: Arrow } | null = null;

    const spots = spotsAround(hole, target.labelWidth, target.labelHeight, viewport);
    for (let order = 0; order < spots.length && (!best || best.score >= CROSS_PENALTY); order++) {
      const label = spots[order];
      const inside =
        label.left >= frame.left &&
        label.top >= frame.top &&
        label.left + label.width <= frame.left + frame.width &&
        label.top + label.height <= frame.top + frame.height;
      for (const side of index % 2 === 0 ? ([1, -1] as const) : ([-1, 1] as const)) {
        const arrow = arrowBetween(label, hole, side);
        if (!arrow) continue;
        if (inside) fallback ??= { label, arrow };
        if (
          !inside ||
          holes.some((box) => meets(label, grow(box, HOLE_GAP))) ||
          reserved.some((box) => meets(label, box)) ||
          labels.some((box) => meets(label, grow(box, LABEL_GAP))) ||
          strokes.some((box) => meets(label, box))
        ) {
          break;
        }
        // 화살표가 다른 요소나 다른 글씨를 지나면 어느 것을 가리키는지 알 수 없다.
        const middle = arrow.points.slice(1, -1);
        if (
          middle.some(
            (point) =>
              others.some((box) => holds(grow(box, 2), point)) ||
              labels.some((box) => holds(grow(box, 3), point)) ||
              // 이미 그은 화살표와 엇갈리면 어지럽다.
              strokes.some((box) => holds(box, point)),
          ) ||
          arrows.some((points) => tangled(arrow.points, points))
        ) {
          continue;
        }
        const crossing = arrow.points.some((point) => reserved.some((box) => holds(box, point)));
        const score = order + (crossing ? CROSS_PENALTY : 0);
        if (!best || score < best.score) best = { label, arrow, score };
        if (!crossing) break;
      }
    }

    const chosen = best ?? fallback;
    if (!best) overflow = true;
    else if (best.score >= CROSS_PENALTY) crossed = true;
    if (!chosen) return;
    labels.push(chosen.label);
    arrows.push(chosen.arrow.points);
    for (const point of chosen.arrow.points) {
      strokes.push({
        left: point.x - ARROW_CLEARANCE,
        top: point.y - ARROW_CLEARANCE,
        width: ARROW_CLEARANCE * 2,
        height: ARROW_CLEARANCE * 2,
      });
    }
    marks.push({
      id: target.id,
      hole: { left: round(hole.left), top: round(hole.top), width: round(hole.width), height: round(hole.height) },
      labelLeft: round(chosen.label.left),
      labelTop: round(chosen.label.top),
      path: chosen.arrow.path,
    });
  });

  return { marks, overflow, crossed };
}
