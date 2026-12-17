import { describe, expect, it } from "vitest";

import { liquidKeyframes, springProgress, springScaleKeyframes, type IndicatorBox } from "./liquidMotion";

/** 키프레임의 transform 문자열에서 translate와 scale 값을 읽는다. */
function parse(transform: string) {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((-?[\d.]+), (-?[\d.]+)\)/.exec(transform);
  if (!match) throw new Error(`형식이 다르다: ${transform}`);
  const [, x, y, sx, sy] = match.map(Number);
  return { x, y, sx, sy };
}

const ROW_HEIGHT = 38;
const box = (top: number): IndicatorBox => ({ left: 0, top, width: 184, height: ROW_HEIGHT });

describe("springProgress", () => {
  it("0에서 시작해 끝에서 1에 가깝다", () => {
    expect(springProgress(0, 10, 1)).toBe(0);
    expect(springProgress(0, 6.5, 0.78)).toBeCloseTo(0, 10);
    expect(springProgress(1, 10, 1)).toBeGreaterThan(0.99);
  });

  it("damping이 1 미만이면 1을 넘었다가 돌아온다", () => {
    const values = Array.from({ length: 101 }, (_, i) => springProgress(i / 100, 6.5, 0.78));
    expect(Math.max(...values)).toBeGreaterThan(1);
    // 임계 감쇠는 넘지 않는다
    const critical = Array.from({ length: 101 }, (_, i) => springProgress(i / 100, 10, 1));
    expect(Math.max(...critical)).toBeLessThanOrEqual(1);
  });
});

describe("liquidKeyframes", () => {
  it("24개와 마지막 값, 모두 25개이며 마지막은 도착 위치 그대로다", () => {
    const frames = liquidKeyframes(box(0), box(160));
    expect(frames).toHaveLength(25);
    expect(frames[24].transform).toBe("translate(0.00px, 160.00px) scale(1.0000, 1.0000)");
    // 기준점을 키프레임에 넣으면 합성 스레드에서 실행되지 않는다.
    expect(frames.every((frame) => Object.keys(frame).join() === "transform")).toBe(true);
  });

  it("첫 키프레임은 출발 위치에 있다", () => {
    const { y, sy } = parse(String(liquidKeyframes(box(0), box(160))[0].transform));
    // translate는 그룹 기준 좌표다. indicator는 그룹의 왼쪽 위(0, 0)에 놓여 있다
    expect(y).toBeCloseTo(0, 1);
    expect(sy).toBeCloseTo(1, 3);
  });

  it("이동 중에 늘어나되 1.9배를 넘지 않고, 늘어난 만큼 가로가 얇아진다", () => {
    const frames = liquidKeyframes(box(0), box(160)).map((frame) => parse(String(frame.transform)));
    const tallest = Math.max(...frames.map((frame) => frame.sy));
    expect(tallest).toBeGreaterThan(1.3);
    expect(tallest).toBeLessThanOrEqual(1.9 + 1e-3);
    const atTallest = frames.find((frame) => frame.sy === tallest)!;
    expect(atTallest.sx).toBeLessThan(1);
    // 가로 수축은 최대 14%
    expect(Math.min(...frames.map((frame) => frame.sx))).toBeGreaterThanOrEqual(0.86 - 1e-3);
  });

  it("거꾸로 이동해도 같은 모양으로 늘어난다", () => {
    const down = liquidKeyframes(box(0), box(160)).map((frame) => parse(String(frame.transform)).sy);
    const up = liquidKeyframes(box(160), box(0)).map((frame) => parse(String(frame.transform)).sy);
    down.forEach((value, index) => expect(up[index]).toBeCloseTo(value, 3));
  });
});

describe("springScaleKeyframes", () => {
  it("25개이고 마지막은 목표 값이다", () => {
    const frames = springScaleKeyframes(0.4, 1, 6.5, 0.78);
    expect(frames).toHaveLength(25);
    expect(frames[0].scale).toBe("0.4000");
    expect(frames[24].scale).toBe("1");
  });
});
