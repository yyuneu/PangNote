import { describe, expect, it } from "vitest";

import {
  calculateSpine,
  coverSize,
  formatMm,
  formatInput,
  formatUm,
  type InteriorGroup,
  MAX_PAGES,
  parseNumber,
  roundTo,
  sheetsForPages,
  toInput,
} from "./engine";

function pages(count: number | null, thicknessUm: number | null, mode: "double" | "single" = "double"): InteriorGroup {
  return { mode, unit: "pages", count, thicknessUm };
}

function sheets(count: number | null, thicknessUm: number | null): InteriorGroup {
  return { mode: "double", unit: "sheets", count, thicknessUm };
}

function spine(groups: InteriorGroup[], allowance: number | null = 0) {
  const outcome = calculateSpine(groups, allowance);
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.issues));
  return outcome.result;
}

describe("장수", () => {
  it("양면은 쪽수의 절반이고 홀수면 한 장을 더 쓴다", () => {
    expect(sheetsForPages(240, "double")).toBe(120);
    expect(sheetsForPages(241, "double")).toBe(121);
    expect(sheetsForPages(1, "double")).toBe(1);
  });

  it("단면은 쪽수와 같다", () => {
    expect(sheetsForPages(240, "single")).toBe(240);
    expect(sheetsForPages(1, "single")).toBe(1);
  });
});

describe("책등 두께", () => {
  it("장수에 한 장의 두께를 곱하고 제본 보정값을 더한다", () => {
    const result = spine([pages(240, 100)], 0.5);
    expect(result.sheets).toBe(120);
    expect(result.interiorMm).toBe(12);
    expect(result.allowanceMm).toBe(0.5);
    expect(result.spineMm).toBe(12.5);
  });

  it("제본 보정값의 기본인 0에서는 내지의 두께와 같다", () => {
    const result = spine([pages(200, 95)]);
    expect(result.spineMm).toBe(9.5);
    expect(result.spineMm).toBe(result.interiorMm);
  });

  it("단면 인쇄는 쪽수만큼 장수를 쓴다", () => {
    const result = spine([pages(100, 100, "single")]);
    expect(result.sheets).toBe(100);
    expect(result.spineMm).toBe(10);
  });

  it("혼합 내지는 묶음마다 구한 두께를 더한다", () => {
    const result = spine([pages(200, 95), pages(16, 147), sheets(2, 130)], 0.5);
    expect(result.groups).toEqual([
      { sheets: 100, thicknessMm: 9.5 },
      { sheets: 8, thicknessMm: 1.176 },
      { sheets: 2, thicknessMm: 0.26 },
    ]);
    expect(result.sheets).toBe(110);
    expect(formatMm(result.interiorMm)).toBe("10.94");
    expect(formatMm(result.spineMm)).toBe("11.44");
  });

  it("중간에 반올림하지 않는다", () => {
    // 한 장이 0.0954mm인 종이 333장이다. 장마다 반올림하면 0.1mm × 333 = 33.3mm가 된다.
    const result = spine([sheets(333, 95.4)]);
    expect(result.interiorMm).toBeCloseTo(31.7682, 10);
    expect(formatMm(result.spineMm)).toBe("31.77");
  });

  it("소수인 두께도 받는다", () => {
    expect(formatMm(spine([pages(200, 112.3)]).spineMm)).toBe("11.23");
  });

  it("보정을 더해도 2진 소수의 오차로 내려가지 않는다", () => {
    // 45장 × 83 μm + 0.5 = 4.235 mm다.
    const result = spine([pages(90, 83)], 0.5);
    expect(result.spineMm).toBe(4.235);
    expect(formatMm(result.spineMm)).toBe("4.24");
  });

  it("흔한 두께와 보정에서 정확한 십진 계산과 같다", () => {
    const wrong: string[] = [];
    for (const um of [81, 83, 91, 95, 97, 101, 115, 125, 135, 143, 145, 155, 165, 175, 185, 195]) {
      for (let count = 1; count <= 500; count++) {
        for (const hundredths of [0, 10, 20, 30, 50, 100]) {
          // 정수 μm로 더한 뒤 반올림한다.
          const exactUm = count * um + hundredths * 10;
          const expected = (Math.floor((exactUm + 5) / 10) / 100).toFixed(2);
          const actual = formatMm(spine([sheets(count, um)], hundredths / 100).spineMm);
          if (actual !== expected) wrong.push(`${count}장 ${um} μm +${hundredths / 100}: ${actual} != ${expected}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("보정이 없으면 두께가 소수여도 내지와 책등이 같다", () => {
    for (let count = 1; count <= 500; count++) {
      const result = spine([sheets(count, 112.3), sheets(3, 95.4)]);
      expect(result.spineMm).toBe(result.interiorMm);
      expect(result.interiorMm).toBe((count * 1123 + 3 * 954) / 10000);
    }
  });
});

describe("인쇄소의 계산 예와 같은 값", () => {
  it("디북: 백색 모조 80g 200쪽, 장당 0.09mm, 여유 0.5mm는 9.5mm다", () => {
    expect(formatMm(spine([pages(200, 90)], 0.5).spineMm)).toBe("9.50");
  });

  it("디북: 미색 모조 100g 160쪽, 장당 0.114mm, 여유 0.5mm는 9.62mm다", () => {
    expect(formatMm(spine([pages(160, 114)], 0.5).spineMm)).toBe("9.62");
  });

  it("디북: 뉴플러스 80g 240쪽, 장당 0.08mm, 여유 0.5mm는 10.1mm다", () => {
    expect(formatMm(spine([pages(240, 80)], 0.5).spineMm)).toBe("10.10");
  });

  it("디북: 랑데뷰 105g 120쪽, 장당 0.143mm, 여유 0.5mm는 9.08mm다", () => {
    expect(formatMm(spine([pages(120, 143)], 0.5).spineMm)).toBe("9.08");
  });

  it("디북: 아트지 150g 64쪽, 장당 0.123mm, 여유 0.5mm는 4.44mm다", () => {
    expect(formatMm(spine([pages(64, 123)], 0.5).spineMm)).toBe("4.44");
  });

  it("소다프린트: 백색 모조 80g 300쪽에 면지를 앞뒤 한 장씩 더하면 14.18mm다", () => {
    // (300 + 1 × 4) ÷ 2 × 0.09 + 0.5. 면지 두 장은 장수로 직접 넣는다.
    expect(formatMm(spine([pages(300, 90), sheets(2, 90)], 0.5).spineMm)).toBe("14.18");
  });

  it("패스트북: 모조 80g 200쪽, 장당 0.09mm는 9mm다", () => {
    expect(formatMm(spine([pages(200, 90)]).spineMm)).toBe("9.00");
  });
});

describe("잘못된 값", () => {
  it("쪽수가 비었으면 결과를 내지 않는다", () => {
    expect(calculateSpine([pages(null, 100)], 0)).toEqual({
      ok: false,
      issues: [{ field: "count", group: 0, reason: "empty" }],
    });
  });

  it("쪽수가 0, 음수, 소수, 수가 아니면 잘못된 값이다", () => {
    for (const bad of [0, -10, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(calculateSpine([pages(bad, 100)], 0)).toEqual({
        ok: false,
        issues: [{ field: "count", group: 0, reason: "invalid" }],
      });
    }
  });

  it("쪽수가 한도를 넘으면 받지 않는다", () => {
    expect(calculateSpine([pages(MAX_PAGES + 1, 100)], 0)).toEqual({
      ok: false,
      issues: [{ field: "count", group: 0, reason: "tooLarge" }],
    });
    expect(calculateSpine([pages(MAX_PAGES, 100)], 0).ok).toBe(true);
  });

  it("두께를 정하지 못한 용지는 결과를 내지 않는다", () => {
    expect(calculateSpine([pages(200, null)], 0)).toEqual({
      ok: false,
      issues: [{ field: "thickness", group: 0, reason: "empty" }],
    });
  });

  it("두께가 0이거나 음수면 잘못된 값이다", () => {
    for (const bad of [0, -95, Number.NaN]) {
      const outcome = calculateSpine([pages(200, bad)], 0);
      expect(outcome).toEqual({ ok: false, issues: [{ field: "thickness", group: 0, reason: "invalid" }] });
    }
  });

  it("제본 보정값이 비었거나 음수면 결과를 내지 않는다", () => {
    expect(calculateSpine([pages(200, 95)], null)).toEqual({
      ok: false,
      issues: [{ field: "allowance", reason: "empty" }],
    });
    expect(calculateSpine([pages(200, 95)], -0.5)).toEqual({
      ok: false,
      issues: [{ field: "allowance", reason: "invalid" }],
    });
  });

  it("직접 넣은 장수도 1 이상의 정수여야 한다", () => {
    expect(calculateSpine([sheets(0, 95)], 0)).toEqual({
      ok: false,
      issues: [{ field: "count", group: 0, reason: "invalid" }],
    });
  });

  it("잘못된 칸을 모두 알려 준다", () => {
    const outcome = calculateSpine([pages(200, 95), pages(-1, null)], Number.NaN);
    expect(outcome).toEqual({
      ok: false,
      issues: [
        { field: "count", group: 1, reason: "invalid" },
        { field: "thickness", group: 1, reason: "empty" },
        { field: "allowance", reason: "invalid" },
      ],
    });
  });

  it("묶음이 없으면 결과를 내지 않는다", () => {
    expect(calculateSpine([], 0)).toEqual({ ok: false, issues: [{ field: "groups", reason: "empty" }] });
  });

  it("결과에 NaN이나 Infinity가 들어가지 않는다", () => {
    const result = spine([pages(MAX_PAGES, 5000, "single")], 100);
    for (const value of [result.interiorMm, result.spineMm, result.sheets]) expect(Number.isFinite(value)).toBe(true);
  });
});

describe("표지 작업 크기", () => {
  const A5 = {
    spineMm: 12.5,
    trimWidth: 148,
    trimHeight: 210,
    flapFront: 0,
    flapBack: 0,
    bleedLeft: 3,
    bleedRight: 3,
    bleedTop: 3,
    bleedBottom: 3,
  };

  it("가로는 앞뒤 표지와 책등과 좌우 도련을 더한 값이다", () => {
    const outcome = coverSize(A5);
    expect(outcome).toEqual({
      ok: true,
      result: { trimmedWidth: 308.5, trimmedHeight: 210, width: 314.5, height: 216 },
    });
  });

  it("날개가 있으면 날개의 폭을 더한다", () => {
    const outcome = coverSize({ ...A5, flapFront: 90, flapBack: 80 });
    expect(outcome.ok && outcome.result.trimmedWidth).toBe(478.5);
    expect(outcome.ok && outcome.result.width).toBe(484.5);
  });

  it("도련을 변마다 다르게 줄 수 있다", () => {
    const outcome = coverSize({ ...A5, bleedLeft: 5, bleedRight: 0, bleedTop: 2, bleedBottom: 4 });
    expect(outcome.ok && outcome.result.width).toBe(313.5);
    expect(outcome.ok && outcome.result.height).toBe(216);
  });

  it("크기를 더해도 2진 소수의 오차가 남지 않는다", () => {
    const wrong: string[] = [];
    for (let um = 1000; um <= 30000; um += 5) {
      const outcome = coverSize({ ...A5, spineMm: um / 1000, trimHeight: 210.1, bleedTop: 0.1, bleedBottom: 0.1 });
      if (!outcome.ok) throw new Error(JSON.stringify(outcome.issues));
      const { trimmedWidth, width, height } = outcome.result;
      if (trimmedWidth !== (296000 + um) / 1000 || width !== (302000 + um) / 1000 || height !== 210.3) wrong.push(String(um));
    }
    expect(wrong).toEqual([]);
  });

  it("책등이 없거나 판형이 잘못되면 결과를 내지 않는다", () => {
    expect(coverSize({ ...A5, spineMm: null })).toEqual({ ok: false, issues: [{ field: "spine", reason: "empty" }] });
    expect(coverSize({ ...A5, trimWidth: 0, bleedTop: -1 })).toEqual({
      ok: false,
      issues: [
        { field: "trimWidth", reason: "invalid" },
        { field: "bleedTop", reason: "invalid" },
      ],
    });
  });
});

describe("입력과 표시", () => {
  it("숫자와 소수점만 받는다", () => {
    expect(parseNumber("240")).toBe(240);
    expect(parseNumber(" 0.5 ")).toBe(0.5);
    expect(parseNumber(".5")).toBe(0.5);
    expect(parseNumber("95.")).toBe(95);
    expect(parseNumber("")).toBe("empty");
    expect(parseNumber("   ")).toBe("empty");
    for (const bad of ["-1", "1,200", "1e3", "12mm", "1.2.3", ".", "Infinity", "NaN"]) {
      expect(parseNumber(bad)).toBe("invalid");
    }
  });

  it("읽지 못한 값은 계산에서 잘못된 값이 된다", () => {
    expect(toInput("empty")).toBeNull();
    expect(Number.isNaN(toInput("invalid"))).toBe(true);
    expect(toInput(12)).toBe(12);
  });

  it("소수 둘째 자리로 반올림해 보인다", () => {
    expect(formatMm(12.5)).toBe("12.50");
    expect(formatMm(1.005)).toBe("1.01");
    expect(formatMm(9.615)).toBe("9.62");
    expect(formatMm(0)).toBe("0.00");
    expect(formatMm(0.1 + 0.2)).toBe("0.30");
    expect(roundTo(31.7682, 2)).toBe(31.77);
  });

  it("두께는 정수면 그대로, 소수면 첫째 자리까지 보인다", () => {
    expect(formatUm(95)).toBe("95");
    expect(formatUm(112.3)).toBe("112.3");
    expect(formatUm(95.04)).toBe("95");
    // 저장해 둔 값을 다시 적을 때는 넣은 값이 바뀌지 않는다.
    expect(formatInput(0.25)).toBe("0.25");
    expect(formatInput(3.175)).toBe("3.175");
    expect(formatInput(97.25)).toBe("97.25");
    expect(formatInput(95)).toBe("95");
    expect(formatInput(0.1 + 0.2)).toBe("0.3");
    expect(formatInput(100000)).toBe("100000");
  });
});
