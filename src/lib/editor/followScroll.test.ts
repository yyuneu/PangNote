import { describe, expect, it } from "vitest";

import { shouldGlide, sideAt } from "./caretGlide";
import { followStep, glideStart } from "./followScroll";

describe("글을 따라 넘기기", () => {
  it("가까우면 넘어가기 전의 자리에서, 멀면 한도만큼 떨어진 자리에서 시작한다", () => {
    expect(glideStart(100, 124, 500)).toBe(100);
    expect(glideStart(124, 100, 500)).toBe(124);
    expect(glideStart(0, 5000, 500)).toBe(4700);
    expect(glideStart(5000, 0, 500)).toBe(300);
  });

  it("남은 거리가 줄어들며 목표를 넘지 않는다", () => {
    let position = 0;
    const seen: number[] = [];
    for (let frame = 0; frame < 40; frame += 1) {
      position = followStep(position, 100, 1 / 60);
      seen.push(position);
    }
    expect(seen.every((value, index) => value <= 100 && (index === 0 || value > seen[index - 1]))).toBe(true);
    expect(100 - seen[seen.length - 1]).toBeLessThan(0.5);
    // 위로 갈 때도 같다.
    expect(followStep(100, 0, 0.07)).toBeCloseTo(100 / Math.E, 5);
    expect(followStep(50, 50, 1)).toBe(50);
  });
});

describe("입력 막대가 미끄러질지", () => {
  const frame = { top: 100, bottom: 500 };
  const to = { left: 200, top: 300, height: 20 };

  it("이전 자리가 보이고 가까우면 미끄러진다", () => {
    expect(shouldGlide({ left: 120, top: 200, height: 20 }, to, frame)).toBe(true);
  });

  it("이전 자리가 없거나 화면 밖이거나 멀면 새 자리에서 자라난다", () => {
    expect(shouldGlide(null, to, frame)).toBe(false);
    expect(shouldGlide({ left: 120, top: 40, height: 20 }, to, frame)).toBe(false);
    expect(shouldGlide({ left: 120, top: 520, height: 20 }, to, frame)).toBe(false);
    expect(shouldGlide({ left: 900, top: 300, height: 20 }, to, frame)).toBe(false);
  });
});

describe("줄이 넘어가는 자리의 입력 막대", () => {
  const before = { left: 398, top: 80, height: 18 };
  const after = { left: 20, top: 105, height: 18 };

  it("앞줄을 누르면 앞줄의 끝이다", () => {
    expect(sideAt(before, after, 88)).toBe(-1);
    expect(sideAt(before, after, 70)).toBe(-1);
  });

  it("뒷줄이나 줄 사이를 누르면 뒷줄의 처음이다", () => {
    expect(sideAt(before, after, 110)).toBe(1);
    expect(sideAt(before, after, 101)).toBe(1);
  });

  it("두 자리가 같은 줄이거나 누른 높이를 모르면 뒤쪽이다", () => {
    expect(sideAt({ left: 60, top: 80, height: 18 }, { left: 60, top: 80, height: 18 }, 88)).toBe(1);
    expect(sideAt(before, after, null)).toBe(1);
  });
});
