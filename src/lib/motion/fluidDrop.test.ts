import { describe, expect, it } from "vitest";

import { advance, createFluid, createOutliner, DROP_RADIUS, fall, outline, reshape, ripple, rise, spreadOf, SURFACE, type Fluid } from "./fluidDrop";

const WIDTH = 86;
const FRAME = 1 / 60;

/** `done`이 참이 될 때까지 움직이고 화면 수를 돌려준다. */
function run(fluid: Fluid, done: () => boolean, each: () => void = () => {}): number {
  let frames = 0;
  while (!done() && frames < 300) {
    advance(fluid, FRAME);
    each();
    frames += 1;
  }
  return frames;
}

function box(line: number[]) {
  const xs = line.filter((_, index) => index % 2 === 0);
  const ys = line.filter((_, index) => index % 2 === 1);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe("물의 움직임", () => {
  it("솟아올라 글자 폭에 맞는 알약으로 멈춘다", () => {
    const fluid = createFluid(WIDTH);
    const outliner = createOutliner(WIDTH);
    let pieces = 0;
    let readable = 0;
    let frames = 0;
    run(fluid, () => fluid.phase === "resting", () => {
      frames += 1;
      pieces = Math.max(pieces, outline(fluid, outliner).length);
      if (readable === 0 && spreadOf(fluid) > 0.92) readable = frames;
    });
    expect(fluid.phase).toBe("resting");
    // 물방울이 떨어져 나왔다가 합쳐진다.
    expect(pieces).toBeGreaterThan(1);
    expect(readable * FRAME).toBeLessThan(0.5);
    const lines = outline(fluid, outliner);
    expect(lines).toHaveLength(1);
    const { left, right, top, bottom } = box(lines[0]);
    expect(right - left).toBeCloseTo(WIDTH, 0);
    expect(top).toBeCloseTo(-DROP_RADIUS, 0);
    expect(bottom).toBeCloseTo(DROP_RADIUS, 0);
  });

  it("흘러내릴 때 몸통이 떠 있는 채로 줄기가 먼저 수면에 닿고, 다 빠지면 사라진다", () => {
    const fluid = createFluid(WIDTH);
    run(fluid, () => fluid.phase === "resting");
    fall(fluid);
    run(fluid, () => fluid.stream > SURFACE);
    expect(Math.max(...fluid.nodes.map((node) => node.y))).toBeLessThan(DROP_RADIUS);
    expect(run(fluid, () => fluid.phase === "gone") * FRAME).toBeLessThan(1.2);
    expect(fluid.beads).toHaveLength(0);
  });

  it("도중에 누르거나 내려도 이어서 움직이고 항상 끝난다", () => {
    for (const at of [1, 5, 12, 20, 40]) {
      const fluid = createFluid(WIDTH);
      for (let i = 0; i < at; i += 1) advance(fluid, FRAME);
      fall(fluid);
      for (let i = 0; i < at; i += 1) advance(fluid, FRAME);
      if (fluid.phase === "falling") {
        const before = fluid.nodes.map((node) => node.y);
        rise(fluid);
        expect(fluid.nodes.map((node) => node.y)).toEqual(before);
        run(fluid, () => fluid.phase === "resting");
        expect(fluid.phase).toBe("resting");
        ripple(fluid, 1);
        advance(fluid, FRAME * 2);
        expect(Math.max(...fluid.nodes.map((node) => Math.abs(node.y)))).toBeGreaterThan(1);
        fall(fluid);
      }
      run(fluid, () => fluid.phase === "gone");
      expect(fluid.phase).toBe("gone");
    }
  });

  it("창이 오래 멈춰 있어도 한 번에 건너뛰지 않는다", () => {
    const fluid = createFluid(WIDTH);
    advance(fluid, 5);
    expect(fluid.time).toBeLessThan(0.04);
  });
});

describe("문구가 바뀔 때", () => {
  it("다시 솟지 않고 새 폭의 알약으로 늘었다가 멈춘다", () => {
    const fluid = createFluid(WIDTH);
    run(fluid, () => fluid.phase === "resting");
    const wide = 180;
    reshape(fluid, wide);
    let lowest = 0;
    const frames = run(fluid, () => fluid.phase === "resting", () => {
      lowest = Math.max(lowest, ...fluid.nodes.map((node) => node.y));
    });
    expect(frames).toBeLessThan(120);
    expect(lowest).toBeLessThan(DROP_RADIUS);
    expect(fluid.beads).toHaveLength(0);
    const ends = fluid.nodes[fluid.nodes.length - 1].x - fluid.nodes[0].x + DROP_RADIUS * 2;
    expect(ends).toBeCloseTo(wide, 0);
  });

  it("흘러내리는 중이면 폭만 바꾸고 그대로 사라진다", () => {
    const fluid = createFluid(WIDTH);
    run(fluid, () => fluid.phase === "resting");
    fall(fluid);
    reshape(fluid, 160);
    expect(fluid.phase).toBe("falling");
    run(fluid, () => fluid.phase === "gone");
    expect(fluid.phase).toBe("gone");
  });
});
