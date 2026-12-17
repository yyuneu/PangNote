/**
 * 수면에서 솟아올라 알약으로 퍼졌다가 다시 흘러내리는 물의 움직임이다.
 *
 * 정해진 모양을 늘이고 줄이지 않는다. 알약을 따라 놓인 점들이 저마다 조금씩 늦게 움직이고, 그 점들을 이은 덩어리와
 * 수면과 튄 물방울을 매끄럽게 합친 윤곽을 매번 새로 구한다. 그래서 목이 가늘어지다 끊기고, 가운데부터 처지며 흐른다.
 *
 * 좌표는 알약의 가운데가 (0, 0)이고 아래가 양수다. 단위는 픽셀과 초다.
 */

/** 알약의 높이의 절반이다. */
export const DROP_RADIUS = 15
/** 알약의 가운데에서 수면까지의 거리다. */
export const SURFACE = 41
/** 그리는 영역이다. 튀는 물방울과 출렁임이 잘리지 않는 크기다. */
export const DROP_TOP = -50
export const DROP_BOTTOM = SURFACE + 12
export const DROP_SIDE = 56

const NODE_COUNT = 9
/** 한 번에 계산하는 시간이다. 화면의 주사율과 관계없이 같은 움직임이 된다. */
const STEP = 1 / 240
/** 창이 바빠 화면을 늦게 그렸을 때 한 번에 따라잡는 한도다. 한꺼번에 건너뛰어 보이지 않게 한다. */
const MAX_CATCH_UP = 0.034
/** 시간이 흐르는 빠르기다. 실제 물보다 조금 느려야 모양의 변화가 눈에 보인다. */
const PACE = 0.8
/** 물에 잠긴 점의 깊이다. */
const SUNK = SURFACE + 26

interface Node {
  /** 알약에서의 자리다. 왼쪽 끝이 -1, 가운데가 0, 오른쪽 끝이 1이다. */
  side: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
}

interface Bead {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
}

export type FluidPhase = 'rising' | 'resting' | 'falling' | 'gone'

export interface Fluid {
  phase: FluidPhase
  /** 알약의 양 끝 원의 가운데가 가운데에서 떨어진 거리다. 문구가 바뀌면 함께 바뀐다(reshape). */
  half: number
  readonly nodes: Node[]
  beads: Bead[]
  /** 지금 움직임이 시작된 뒤의 시간이다. */
  time: number
  /** 덩어리가 물 밖으로 나온 비율이다. */
  volume: number
  /** 양 끝이 가운데보다 가는 정도다. */
  taper: number
  /** 수면이 부푼 높이와 그 속도다. */
  swell: number
  swellSpeed: number
  /** 수면이 드러난 정도다. 멈춰 있을 때는 그리지 않는다. */
  pool: number
  splashed: boolean
  /** 알약의 아래로 흘러내리는 줄기의 끝이다. */
  stream: number
  streamSpeed: number
  /** 계산하지 못하고 남은 시간이다. */
  rest: number
}

/** 폭이 `width`인 알약이 될 물이다. 처음에는 모두 수면 아래에 있다. */
export function createFluid(width: number): Fluid {
  const half = Math.max(1, width / 2 - DROP_RADIUS)
  const nodes = Array.from({ length: NODE_COUNT }, (_, index): Node => {
    const side = (index / (NODE_COUNT - 1)) * 2 - 1
    return { side, x: side * 3, y: SUNK - 4, vx: 0, vy: 0, radius: 6 }
  })
  const fluid: Fluid = {
    phase: 'gone', half, nodes, beads: [], time: 0, volume: 0.35, taper: 0.7,
    swell: 0, swellSpeed: 0, pool: 0, splashed: false, stream: 0, streamSpeed: 0, rest: 0,
  }
  rise(fluid)
  return fluid
}

/** 솟아오르게 한다. 떨어지던 중이면 그 자리와 속도에서 이어서 올라온다. */
export function rise(fluid: Fluid): void {
  fluid.phase = 'rising'
  fluid.time = 0
  fluid.splashed = false
}

/** 흘러내리게 한다. 아직 올라오는 중이어도 그 자리에서 흐른다. */
export function fall(fluid: Fluid): void {
  if (fluid.phase === 'falling' || fluid.phase === 'gone') return
  fluid.phase = 'falling'
  fluid.time = 0
  fluid.splashed = false
}

/** 떠 있는 물을 건드려 출렁이게 한다. 누를 때마다 다른 쪽이 먼저 흔들린다. */
export function ripple(fluid: Fluid, towards: 1 | -1): void {
  if (fluid.phase !== 'resting' && fluid.phase !== 'rising') return
  for (const node of fluid.nodes) {
    node.vy += 150 * Math.cos(node.side * 2.6 - towards * 0.9)
    node.vx += node.side * 90
  }
  fluid.phase = 'rising'
  // 다시 솟는 것이 아니므로 처음의 지연과 튀는 물방울은 건너뛴다.
  fluid.time = 1
  fluid.splashed = true
}

/**
 * 떠 있는 물의 폭을 `width`에 맞춘다. 알약을 다시 솟게 하지 않고 지금 자리와 속도에서 양 끝이 새 폭으로 늘거나 줄며,
 * 가운데가 살짝 출렁인다. 흘러내리는 중이면 폭만 바꾼다.
 */
export function reshape(fluid: Fluid, width: number): void {
  const half = Math.max(1, width / 2 - DROP_RADIUS)
  const change = half - fluid.half
  fluid.half = half
  if (fluid.phase !== 'resting' && fluid.phase !== 'rising') return
  for (const node of fluid.nodes) {
    // 넓어지면 가운데가 잠깐 낮아지고, 좁아지면 잠깐 솟는다. 물이 옆으로 옮겨 가는 만큼이다.
    node.vy += Math.max(-60, Math.min(60, change * 1.2)) * (1 - Math.abs(node.side))
  }
  fluid.phase = 'rising'
  // 다시 솟는 것이 아니므로 처음의 지연과 튀는 물방울은 건너뛴다.
  fluid.time = Math.max(fluid.time, 1)
  fluid.splashed = true
}

/** 멈춘 알약의 모양으로 바로 바꾼다. 움직임을 줄일 때 쓴다. */
export function settle(fluid: Fluid): void {
  for (const node of fluid.nodes) {
    node.x = node.side * fluid.half
    node.y = 0
    node.vx = 0
    node.vy = 0
    node.radius = DROP_RADIUS
  }
  fluid.beads = []
  fluid.volume = 1
  fluid.taper = 0
  fluid.swell = 0
  fluid.swellSpeed = 0
  fluid.pool = 0
  fluid.stream = 0
  fluid.streamSpeed = 0
  fluid.phase = 'resting'
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

const approach = (value: number, target: number, rate: number): number => value + (target - value) * Math.min(1, rate * STEP)

/** 물기둥의 밑동에서 조금 떨어진 수면에서 물방울이 튄다. */
function splash(fluid: Fluid, drops: [vx: number, vy: number, radius: number][]): void {
  for (const [vx, vy, radius] of drops) fluid.beads.push({ x: vx * 0.16, y: SURFACE + 4, vx, vy, radius })
}

function stepNodes(fluid: Fluid): void {
  const { nodes, half, time, phase } = fluid
  const falling = phase === 'falling'
  for (const [index, node] of nodes.entries()) {
    const edge = Math.abs(node.side)
    // 이웃한 점이 서로 끌어당긴다. 한쪽의 출렁임이 옆으로 번진다.
    const before = nodes[index - 1] ?? node
    const after = nodes[index + 1] ?? node
    const pull = before.y + after.y - 2 * node.y
    let ax = 0
    let ay = 0
    if (falling) {
      // 아래가 조금 처져 있다가, 줄기가 수면에 닿으면 가운데로 모이며 줄기를 따라 빠져나간다.
      const free = clamp((1 - fluid.volume - edge * 0.06) / 0.3)
      ay = 1300 * free + 520 * pull - 6 * node.vy - (1 - free) * 220 * (node.y - 5 * (1 - edge * edge))
      ax = -(10 + 300 * clamp((fluid.stream - 22) / 26)) * node.x - 19 * node.vx
      if (node.y > SURFACE + 8) ay -= 22 * node.vy
    } else {
      // 가운데가 먼저 솟고 양 끝은 꼬리처럼 뒤따라 올라온 뒤 옆으로 퍼진다.
      if (time > edge * 0.085) ay = 400 * -node.y - (16 + 14 * edge) * node.vy
      ay += 300 * pull
      if (time > 0.13 + edge * 0.03) ax = 330 * (node.side * half - node.x) - 16 * node.vx
    }
    node.vx += ax * STEP
    node.vy += ay * STEP
  }
  for (const node of nodes) {
    node.x += node.vx * STEP
    node.y += node.vy * STEP
    if (node.y > SUNK) {
      node.y = SUNK
      node.vy = Math.min(0, node.vy)
    }
  }
}

/** 덩어리의 넓이가 같도록 굵기를 정한다. 길게 늘어나면 가늘어지고 뭉치면 굵어진다. */
function stepRadius(fluid: Fluid): void {
  const { nodes, half } = fluid
  const falling = fluid.phase === 'falling'
  // 줄기가 수면에 닿으면 몸통의 물이 빠져나가 작아진다.
  fluid.volume = falling ? (fluid.stream > SURFACE ? approach(fluid.volume, 0.12, 8) : fluid.volume) : approach(fluid.volume, 1, 7)
  fluid.taper = falling ? approach(fluid.taper, 0.35, 5) : fluid.time > 0.1 ? approach(fluid.taper, 0, 10) : fluid.taper
  const xs = nodes.map((node) => node.x)
  const ys = nodes.map((node) => node.y)
  const length = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const area = (4 * half * DROP_RADIUS + Math.PI * DROP_RADIUS ** 2) * fluid.volume
  const radius = Math.min(19, (Math.sqrt(length * length + Math.PI * area) - length) / Math.PI)
  const spacing = (2 * half) / (NODE_COUNT - 1)
  for (const [index, node] of nodes.entries()) {
    // 이웃과 멀어져 늘어난 곳은 그만큼 가늘어진다. 물줄기의 목이 된다.
    const before = nodes[index - 1]
    const after = nodes[index + 1]
    const gap = Math.max(before ? Math.hypot(node.x - before.x, node.y - before.y) : 0, after ? Math.hypot(node.x - after.x, node.y - after.y) : 0)
    const thin = Math.min(1, (spacing * 1.15) / Math.max(gap, 0.1)) ** 0.75
    node.radius = approach(node.radius, radius * thin * (1 - fluid.taper * Math.abs(node.side) ** 1.3), 40)
  }
}

/** 흘러내리는 줄기다. 처음에는 천천히 맺히다가 점점 빨라진다. 다시 올라올 때는 몸통으로 거두어들인다. */
function stepStream(fluid: Fluid): void {
  if (fluid.phase === 'falling') {
    fluid.streamSpeed += (fluid.stream < 14 ? 900 : 1700) * STEP
    fluid.stream = Math.min(SURFACE + 20, fluid.stream + fluid.streamSpeed * STEP)
  } else {
    fluid.streamSpeed = 0
    fluid.stream = fluid.stream < 0.5 ? 0 : approach(fluid.stream, 0, 16)
  }
}

function stepSurface(fluid: Fluid): void {
  const { nodes, phase } = fluid
  const middle = nodes[(NODE_COUNT - 1) / 2]
  if (!fluid.splashed && phase === 'rising' && middle.y < SURFACE - 22) {
    fluid.splashed = true
    fluid.swellSpeed += 190
    splash(fluid, [[-150, -315, 3.4], [130, -350, 2.8], [190, -250, 2.3], [6, -235, 4.6]])
  }
  if (!fluid.splashed && phase === 'falling' && middle.y > SURFACE - 4) {
    fluid.splashed = true
    fluid.swellSpeed -= 120
    splash(fluid, [[-96, -235, 2.6], [112, -205, 2.2]])
  }
  fluid.swellSpeed += (-420 * fluid.swell - 11 * fluid.swellSpeed) * STEP
  fluid.swell += fluid.swellSpeed * STEP
  const wet = phase === 'falling' || fluid.beads.length > 0 || (phase === 'rising' && fluid.time < 0.3)
  fluid.pool = approach(fluid.pool, wet ? 1 : 0, wet ? 30 : 8)
  for (const bead of fluid.beads) {
    bead.vy += 1500 * STEP
    bead.x += bead.vx * STEP
    bead.y += bead.vy * STEP
  }
  if (fluid.beads.some((bead) => bead.y > SURFACE + 10)) {
    fluid.swellSpeed += 14
    fluid.beads = fluid.beads.filter((bead) => bead.y <= SURFACE + 10)
  }
}

function finish(fluid: Fluid): void {
  const { nodes, half } = fluid
  if (fluid.phase === 'rising' && fluid.time > 0.4 && fluid.beads.length === 0 && fluid.pool < 0.02) {
    const still = nodes.every(
      (node) => Math.abs(node.vx) + Math.abs(node.vy) < 2.5 && Math.abs(node.y) + Math.abs(node.x - node.side * half) < 0.25,
    )
    if (still && fluid.taper < 0.01) settle(fluid)
  }
  if (fluid.phase === 'falling' && fluid.beads.length === 0 && nodes.every((node) => node.y > SURFACE + 18) && fluid.time > 0.5) {
    fluid.phase = 'gone'
  }
}

/** `seconds`만큼 움직인다. */
export function advance(fluid: Fluid, seconds: number): void {
  fluid.rest += Math.min(seconds, MAX_CATCH_UP) * PACE
  while (fluid.rest >= STEP && fluid.phase !== 'resting' && fluid.phase !== 'gone') {
    fluid.rest -= STEP
    fluid.time += STEP
    stepNodes(fluid)
    stepStream(fluid)
    stepRadius(fluid)
    stepSurface(fluid)
    finish(fluid)
  }
}

/** 알약으로 퍼진 정도다. 글자를 담을 만큼 퍼졌는지 정할 때 쓴다. */
export function spreadOf({ nodes, half, taper }: Fluid): number {
  const level = Math.max(...nodes.map((node) => Math.abs(node.y - nodes[(NODE_COUNT - 1) / 2].y)))
  return Math.max(0, ((nodes[NODE_COUNT - 1].x - nodes[0].x) / (2 * half)) * (1 - taper * 0.5) - level / 60)
}

const smooth = (value: number): number => value * value * (3 - 2 * value)

/** 두 거리를 매끄럽게 잇는다. `reach` 안으로 가까워지면 물이 서로 당겨 붙는다. */
const join = (a: number, b: number, reach: number): number => {
  const near = Math.max(0, reach - Math.abs(a - b)) / reach
  return Math.min(a, b) - near * near * reach * 0.25
}

/** 점 (x, y)에서 물의 표면까지의 거리다. 물 안이면 음수다. */
export function distanceTo(fluid: Fluid, x: number, y: number): number {
  const { nodes, beads, pool, swell, stream, volume } = fluid
  let body = Infinity
  for (let i = 1; i < nodes.length; i += 1) {
    const a = nodes[i - 1]
    const b = nodes[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy + 1e-6)))
    body = Math.min(body, Math.hypot(x - a.x - dx * t, y - a.y - dy * t) - (a.radius + (b.radius - a.radius) * t))
  }
  const middle = nodes[(NODE_COUNT - 1) / 2]
  const length = stream - middle.y
  if (stream > 0 && length > 0) {
    // 줄기는 위가 몸통에 붙고 가운데가 가늘며 끝에 물이 맺힌다. 길어질수록, 몸통이 빌수록 가늘어진다.
    const neck = Math.max(1.6, (9 - 5.5 * clamp(length / SURFACE)) * (0.45 + 0.55 * volume))
    const tip = Math.min(8.5, 4 + length * 0.3)
    const along = clamp((y - middle.y) / length)
    const thick = along < 0.6 ? neck : neck + (tip - neck) * smooth((along - 0.6) / 0.4)
    body = join(body, Math.hypot(x, y - middle.y - length * along) - thick, 22)
  }
  for (const bead of beads) body = join(body, Math.hypot(x - bead.x, y - bead.y) - bead.radius, 7)
  if (pool > 0.01) {
    // 수면은 도구 모음 뒤에 숨은 납작한 물웅덩이다. 가운데가 부풀고 꺼진다.
    const depth = SURFACE + 16 + (1 - pool) * 26
    const across = Math.max(0, Math.abs(x) - 22)
    const bulge = swell * Math.exp(-(x * x) / 260)
    body = join(body, Math.hypot(across, y - depth + bulge) - 12, 18)
  }
  return body
}

/** 윤곽을 구하는 격자의 간격이다. */
const CELL = 3

/** 격자 한 칸의 모양마다 윤곽이 지나는 변이다. 변은 위 0, 오른쪽 1, 아래 2, 왼쪽 3이다. 물은 늘 진행 방향의 왼쪽에 있다. */
const CROSSINGS: readonly number[][] = [
  [], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2],
  [2, 3], [2, 0], [0, 1, 2, 3], [2, 1], [1, 3], [1, 0], [0, 3], [],
]

/** 윤곽을 구할 때 쓰는 자리다. 방울 하나가 떠 있는 동안 다시 쓰고, 매번 새로 만들지 않는다. */
export interface Outliner {
  readonly columns: number
  readonly rows: number
  readonly left: number
  readonly values: Float32Array
  readonly next: Int32Array
}

export function createOutliner(width: number): Outliner {
  const left = -(width / 2 + DROP_SIDE)
  const columns = Math.ceil((-2 * left) / CELL) + 1
  const rows = Math.ceil((DROP_BOTTOM - DROP_TOP) / CELL) + 1
  return { columns, rows, left, values: new Float32Array(columns * rows), next: new Int32Array(columns * rows * 2) }
}

/** 물의 윤곽을 닫힌 선들로 구한다. 선은 x와 y가 번갈아 놓인 배열이다. 끊어진 물방울은 따로 나온다. */
export function outline(fluid: Fluid, { columns, rows, left, values, next }: Outliner): number[][] {
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const border = row === 0 || column === 0 || row === rows - 1 || column === columns - 1
      values[row * columns + column] = border ? 1 : distanceTo(fluid, left + column * CELL, DROP_TOP + row * CELL)
    }
  }
  next.fill(-1)
  // 변의 번호다. 짝수는 점에서 오른쪽으로, 홀수는 아래로 가는 변이다.
  const edge = (column: number, row: number, side: number): number => {
    if (side === 0) return (row * columns + column) * 2
    if (side === 1) return (row * columns + column + 1) * 2 + 1
    if (side === 2) return ((row + 1) * columns + column) * 2
    return (row * columns + column) * 2 + 1
  }
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const at = row * columns + column
      const shape =
        (values[at] < 0 ? 1 : 0) + (values[at + 1] < 0 ? 2 : 0) + (values[at + columns + 1] < 0 ? 4 : 0) + (values[at + columns] < 0 ? 8 : 0)
      const crossing = CROSSINGS[shape]
      for (let i = 0; i < crossing.length; i += 2) {
        next[edge(column, row, crossing[i])] = edge(column, row, crossing[i + 1])
      }
    }
  }
  const lines: number[][] = []
  for (let start = 0; start < next.length; start += 1) {
    if (next[start] < 0) continue
    const line: number[] = []
    let current = start
    while (next[current] >= 0) {
      const point = current >> 1
      const other = current % 2 === 0 ? point + 1 : point + columns
      const share = values[point] / (values[point] - values[other])
      const x = point % columns
      const y = Math.floor(point / columns)
      line.push(left + (x + (current % 2 === 0 ? share : 0)) * CELL, DROP_TOP + (y + (current % 2 === 0 ? 0 : share)) * CELL)
      const following = next[current]
      next[current] = -1
      current = following
    }
    lines.push(line)
  }
  return lines
}

/** 윤곽을 매끄러운 곡선으로 잇는다. 격자의 각이 보이지 않게 이웃한 점의 가운데를 지난다. */
export function trace(path: Pick<Path2D, 'moveTo' | 'quadraticCurveTo' | 'closePath'>, lines: number[][]): void {
  for (const line of lines) {
    const count = line.length / 2
    if (count < 3) continue
    const x = (index: number): number => line[(index % count) * 2]
    const y = (index: number): number => line[(index % count) * 2 + 1]
    path.moveTo((x(0) + x(1)) / 2, (y(0) + y(1)) / 2)
    for (let i = 1; i <= count; i += 1) path.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2)
    path.closePath()
  }
}
