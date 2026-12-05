import { describe, expect, it } from "vitest";

import {
  basisCoverage,
  basisValue,
  CATALOG_CHECKED,
  CATALOG_VERSION,
  CATEGORIES,
  type CatalogPaper,
  defaultReason,
  defaultValue,
  findPaper,
  findPrinter,
  findWeight,
  isEstimate,
  orderedValues,
  PAPERS,
  PRINTERS,
  type PrinterBasis,
  searchPapers,
  sourcedValues,
  SOURCES,
  sourceOf,
  thicknessRange,
  valueUrl,
  weightStatus,
} from "./catalog";

function paper(id: string): CatalogPaper {
  const found = findPaper(id);
  if (!found) throw new Error(`용지 없음: ${id}`);
  return found;
}

/** 용지와 평량의 기본 두께다. 없으면 `null`이다. */
function standard(id: string, gsm: number): number | null {
  const item = findWeight(paper(id), gsm);
  if (!item) throw new Error(`평량 없음: ${id} ${gsm}`);
  return defaultValue(item)?.um ?? null;
}

describe("카탈로그의 짜임", () => {
  it("버전과 확인한 날이 있다", () => {
    expect(CATALOG_VERSION).toBeGreaterThanOrEqual(1);
    expect(CATALOG_CHECKED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("용지의 id가 겹치지 않는다", () => {
    const ids = PAPERS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("용지의 이름이 겹치지 않는다", () => {
    const names = PAPERS.map((item) => item.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("분류가 정해진 다섯 가지 안에 있다", () => {
    const known = new Set(CATEGORIES.map((category) => category.value));
    for (const item of PAPERS) expect(known.has(item.category), item.name).toBe(true);
  });

  it("출처의 id가 겹치지 않고 주소가 https다. 추정값만 주소가 없다", () => {
    const ids = SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const source of SOURCES) {
      if (source.kind === "estimate") expect(source.url).toBeNull();
      else expect(source.url, source.name).toMatch(/^https:\/\//);
    }
    expect(SOURCES.filter((source) => source.kind === "estimate").map((source) => source.id)).toEqual(["estimate"]);
  });

  it("평량이 가벼운 것부터 놓이고 겹치지 않는다", () => {
    for (const item of PAPERS) {
      const weights = item.weights.map((entry) => entry.gsm);
      expect([...weights].sort((a, b) => a - b), item.name).toEqual(weights);
      expect(new Set(weights).size, item.name).toBe(weights.length);
    }
  });

  it("한 평량에 같은 출처가 두 번 나오지 않는다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        const sources = entry.values.map((one) => one.source);
        expect(new Set(sources).size, `${item.name} ${entry.gsm}g`).toBe(sources.length);
      }
    }
  });

  it("출처의 값마다 확인한 주소가 있고, 추정값마다 추정한 방법이 있다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        for (const one of entry.values) {
          const where = `${item.name} ${entry.gsm}g`;
          if (isEstimate(one)) {
            expect(valueUrl(one), where).toBeNull();
            expect(one.method, where).toMatch(/값이에요\.$/);
          } else {
            expect(valueUrl(one), where).toMatch(/^https:\/\//);
            expect(one.method, where).toBeUndefined();
          }
        }
      }
    }
  });
});

describe("값의 범위", () => {
  it("두께가 평량에 견주어 있을 수 있는 범위다", () => {
    // 인쇄용지의 두께(μm)는 평량(g/m²)의 0.7배에서 1.8배 사이다. 의심스럽다고 표시한 값은 보지 않는다.
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        for (const one of entry.values) {
          if (one.doubt) continue;
          const ratio = one.um / entry.gsm;
          expect(ratio, `${item.name} ${entry.gsm}g ${one.source} ${one.um}`).toBeGreaterThan(0.7);
          expect(ratio, `${item.name} ${entry.gsm}g ${one.source} ${one.um}`).toBeLessThan(1.8);
        }
      }
    }
  });

  it("같은 출처에서 평량이 무거워지면 두께가 얇아지지 않는다", () => {
    for (const item of PAPERS) {
      const last = new Map<string, number>();
      for (const entry of item.weights) {
        for (const one of entry.values) {
          if (one.doubt) continue;
          const before = last.get(one.source);
          if (before !== undefined) {
            expect(one.um, `${item.name} ${entry.gsm}g ${one.source}`).toBeGreaterThanOrEqual(before);
          }
          last.set(one.source, one.um);
        }
      }
    }
  });

  it("두께와 허용 오차가 양의 정수다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        for (const one of entry.values) {
          expect(Number.isInteger(one.um) && one.um > 0, `${item.name} ${entry.gsm}g`).toBe(true);
          if (one.tolerance !== undefined) expect(Number.isInteger(one.tolerance) && one.tolerance > 0).toBe(true);
        }
      }
    }
  });

  it("허용 오차는 제지사 값에만 있다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        for (const one of entry.values) {
          if (one.tolerance !== undefined) expect(sourceOf(one.source).kind).toBe("manufacturer");
        }
      }
    }
  });
});

describe("기본값", () => {
  it("제지사 값이 있으면 그 값을 쓴다", () => {
    expect(standard("art", 100)).toBe(80);
    expect(standard("art", 180)).toBe(152);
    expect(standard("snow", 100)).toBe(91);
    expect(standard("snow", 120)).toBe(108);
    expect(standard("snow-white", 250)).toBe(260);
    expect(standard("green-light", 80)).toBe(120);
    expect(standard("e-light", 70)).toBe(114);
    expect(standard("comic", 80)).toBe(135);
  });

  it("제지사 값이 없으면 유통사 값을 쓴다", () => {
    expect(standard("vent-nouveau", 122)).toBe(170);
    expect(standard("vent-nouveau", 250)).toBe(325);
  });

  it("둘 다 없으면 인쇄소 값을 쓰고 프파를 먼저 본다", () => {
    expect(standard("mojo-white", 80)).toBe(95);
    expect(standard("mojo-white", 100)).toBe(115);
    expect(standard("mojo-white", 120)).toBe(135);
    expect(standard("mojo-cream", 70)).toBe(84);
    expect(standard("newplus-white", 80)).toBe(81);
    expect(standard("newplus-white", 100)).toBe(101);
    expect(standard("newplus-white", 120)).toBe(126);
    expect(standard("newplus-cream", 80)).toBe(84);
    expect(standard("newplus-cream", 100)).toBe(108);
    expect(standard("rendezvous-natural", 105)).toBe(147);
    expect(standard("rendezvous-ultra", 130)).toBe(180);
    expect(standard("rendezvous-natural", 160)).toBe(220);
  });

  it("출처가 한 곳뿐인 평량은 그 값을 쓴다", () => {
    expect(standard("snow", 400)).toBe(430);
    expect(standard("snow", 350)).toBe(380);
  });

  it("의심스러운 값은 기본값으로 쓰지 않고 다른 출처의 값을 쓴다", () => {
    const item = findWeight(paper("arte"), 310);
    expect(item && orderedValues(item).map((one) => [one.source, one.um, one.doubt !== undefined])).toEqual([
      ["whafac", 400, false],
      ["pfa", 340, true],
    ]);
    expect(item && defaultValue(item)?.um).toBe(400);
    expect(item && thicknessRange(item)).toEqual({ min: 400, max: 400 });
    // 의심스러운 값뿐이면 기본값이 없다.
    const doubtful = { gsm: 310, values: item!.values.filter((one) => one.doubt) };
    expect(defaultValue(doubtful)).toBeNull();
    expect(weightStatus(doubtful)).toBe("doubt");
    expect(thicknessRange(doubtful)).toBeNull();
  });

  it("출처마다 다른 값을 모두 남긴다", () => {
    const item = findWeight(paper("newplus-white"), 100);
    expect(item && orderedValues(item).map((one) => [one.source, one.um])).toEqual([
      ["pfa", 101],
      ["sodaSpine", 95],
      ["printallday", 100],
      ["brprint", 101],
    ]);
    expect(item && thicknessRange(item)).toEqual({ min: 95, max: 101 });
  });

  it("용지별 표로 낸 출처의 값을 평량에 붙인다", () => {
    // 바른프린팅연구소의 계수(쪽당 mm)에 2를 곱한 값이다.
    expect(standard("hiplus", 90)).toBe(95);
    expect(standard("hiplus", 100)).toBe(110);
    expect(standard("renoir", 105)).toBe(149);
    // 그 인쇄소에 없는 평량은 와팩의 값이다.
    expect(standard("renoir", 210)).toBe(270);
    expect(standard("rendezvous-x", 105)).toBe(130);
    expect(standard("imagine", 130)).toBe(195);
    expect(standard("village", 150)).toBe(190);
    expect(standard("kraft", 110)).toBe(150);
    // 이미 값이 있던 평량의 기본값은 바뀌지 않는다.
    expect(standard("rendezvous-natural", 105)).toBe(147);
    expect(standard("ensemble", 230)).toBe(318);
    const item = findWeight(paper("rendezvous-natural"), 105);
    expect(item && orderedValues(item).map((one) => [one.source, one.um])).toEqual([
      ["pfa", 147],
      ["sodaSpine", 143],
      ["brprint", 128],
      ["whafac", 130],
    ]);
  });

  it("고른 까닭과 확인 상태를 알려 준다", () => {
    const art = findWeight(paper("art"), 100);
    const nouveau = findWeight(paper("vent-nouveau"), 122);
    const mojo = findWeight(paper("mojo-white"), 80);
    const guessed = findWeight(paper("iris"), 105);
    expect(art && weightStatus(art)).toBe("official");
    expect(nouveau && weightStatus(nouveau)).toBe("official");
    expect(mojo && weightStatus(mojo)).toBe("printer");
    expect(guessed && weightStatus(guessed)).toBe("estimate");
    expect(weightStatus({ gsm: 100, values: [] })).toBe("none");
    const reasons = [art, nouveau, mojo].map((item) => {
      const chosen = item && defaultValue(item);
      return chosen ? defaultReason(chosen) : null;
    });
    expect(new Set(reasons).size).toBe(3);
    expect(reasons.every((reason) => typeof reason === "string" && reason.length > 0)).toBe(true);
  });
});

describe("실은 용지", () => {
  it("요청받은 용지가 모두 있다", () => {
    const names = new Set(PAPERS.map((item) => item.name));
    const wanted = [
      "백색모조지",
      "미색모조지",
      "뉴백상지",
      "뉴플러스 백색",
      "뉴플러스 미색",
      "하이플러스",
      "스노우지",
      "아트지",
      "듀오매트",
      "매트프리미엄",
      "스노우화이트",
      "랑데뷰 내츄럴",
      "랑데뷰 울트라화이트",
      "랑데뷰 엑스화이트",
      "몽블랑",
      "아르떼",
      "앙상블",
      "반누보",
      "르느와르",
      "이매진",
      "빌리지",
      "아이리스",
      "그린라이트",
      "하이벌크 매트지",
      "레자크",
      "크라프트지",
      "매쉬멜로우",
      "띤또레또",
      "스타드림",
      "마제스틱",
      "이라이트",
      "중질만화",
    ];
    for (const name of wanted) expect(names.has(name), name).toBe(true);
    expect(PAPERS).toHaveLength(wanted.length);
  });

  it("두께를 확인하지 못한 용지에는 까닭을 적는다", () => {
    for (const item of PAPERS) {
      const verified = item.weights.some((entry) => defaultValue(entry) !== null);
      if (!verified) expect(item.note, item.name).not.toBeNull();
    }
  });

  it("확인한 값의 수가 기록과 같다", () => {
    // 값을 더하거나 빼면 이 수와 CATALOG_VERSION을 함께 고친다.
    let weights = 0;
    let values = 0;
    let empty = 0;
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        weights += 1;
        values += entry.values.length;
        if (entry.values.length === 0) empty += 1;
      }
    }
    const unverified = PAPERS.filter((item) => item.weights.every((entry) => defaultValue(entry) === null));
    expect({ weights, values, empty, unverified: unverified.map((item) => item.name) }).toMatchInlineSnapshot(`
      {
        "empty": 0,
        "unverified": [
          "하이벌크 매트지",
        ],
        "values": 387,
        "weights": 181,
      }
    `);
  });
});

describe("찾기", () => {
  it("이름의 일부로 찾는다", () => {
    expect(searchPapers(PAPERS, "랑데뷰").map((item) => item.id)).toEqual([
      "rendezvous-natural",
      "rendezvous-ultra",
      "rendezvous-x",
    ]);
  });

  it("빈칸과 대소문자를 가리지 않는다", () => {
    expect(searchPapers(PAPERS, " 뉴 플러스 ").map((item) => item.id)).toEqual(["newplus-white", "newplus-cream"]);
    expect(searchPapers(PAPERS, "E-LIGHT").map((item) => item.id)).toEqual(["e-light"]);
  });

  it("다른 이름과 제지사로도 찾는다", () => {
    expect(searchPapers(PAPERS, "마시멜로").map((item) => item.id)).toEqual(["marshmallow"]);
    expect(searchPapers(PAPERS, "전주페이퍼").map((item) => item.id)).toEqual(["green-light", "e-light", "comic"]);
  });

  it("찾는 말이 비었으면 모두 돌려주고 없으면 빈 목록이다", () => {
    expect(searchPapers(PAPERS, "  ")).toHaveLength(PAPERS.length);
    expect(searchPapers(PAPERS, "없는용지")).toEqual([]);
  });
});

describe("기준 인쇄소", () => {
  function printer(id: string): PrinterBasis {
    const found = findPrinter(id);
    if (!found) throw new Error(`인쇄소 없음: ${id}`);
    return found;
  }

  /** 기준 인쇄소를 골랐을 때의 기본 두께와 그 출처다. */
  function under(basis: string, id: string, gsm: number): [number, string] | null {
    const item = findWeight(paper(id), gsm);
    if (!item) throw new Error(`평량 없음: ${id} ${gsm}`);
    const chosen = defaultValue(item, printer(basis));
    return chosen ? [chosen.um, chosen.source] : null;
  }

  it("인쇄소마다 식별자가 다르고 출처가 카탈로그에 있다", () => {
    expect(new Set(PRINTERS.map((item) => item.id)).size).toBe(PRINTERS.length);
    const known = new Set<string>(SOURCES.map((source) => source.id));
    for (const item of PRINTERS) {
      expect(item.sources.length).toBeGreaterThan(0);
      for (const source of item.sources) {
        expect(known.has(source)).toBe(true);
        expect(sourceOf(source).kind).toBe("printer");
      }
      // 보정이나 도련을 적었으면 확인한 주소가 있어야 한다.
      if (item.allowanceMm !== null || item.bleedMm !== null) expect(item.guideUrl).toMatch(/^https:\/\//);
    }
    expect(findPrinter("auto")).toBeNull();
    expect(findPrinter(null)).toBeNull();
  });

  it("고른 인쇄소의 값이 제지사 값보다 먼저다", () => {
    expect(standard("mojo-white", 80)).toBe(95);
    expect(under("sodaprint", "mojo-white", 80)).toEqual([90, "sodaSpine"]);
    expect(under("printallday", "mojo-white", 80)).toEqual([90, "printallday"]);
    expect(under("wowpress", "mojo-white", 80)).toEqual([95, "wowpress"]);
    expect(standard("snow", 100)).toBe(91);
    expect(under("pfa", "snow", 100)).toEqual([92, "pfa"]);
    expect(under("sodaprint", "snow", 100)).toEqual([96, "sodaSpine"]);
  });

  it("소다프린트는 책등 표에 없는 평량을 용지 평량 표에서 읽는다", () => {
    expect(under("sodaprint", "mojo-white", 150)).toEqual([175, "sodaWeight"]);
  });

  it("고른 인쇄소에 값이 없으면 원래 순서의 기본값을 쓴다", () => {
    expect(under("sodaprint", "vent-nouveau", 122)).toEqual([170, "doosung"]);
    expect(under("printallday", "snow", 300)).toEqual([320, "moorimSnow"]);
    const item = findWeight(paper("vent-nouveau"), 122)!;
    expect(basisValue(item, printer("sodaprint"))).toBeNull();
    expect(defaultReason(defaultValue(item, printer("sodaprint"))!, printer("sodaprint"))).toContain("소다프린트에는");
    expect(defaultReason(defaultValue(item, printer("pfa"))!, printer("pfa"))).toContain("프파의 값");
  });

  it("의심스러운 값은 고른 인쇄소의 값이어도 기본값으로 쓰지 않는다", () => {
    expect(under("pfa", "arte", 310)).toEqual([400, "whafac"]);
  });

  it("바른프린팅연구소는 계산기가 여유를 더하지 않아 보정이 0이다", () => {
    expect(printer("brprint").allowanceMm).toBe(0);
    expect(under("brprint", "mojo-white", 80)).toEqual([92, "brprint"]);
    expect(under("brprint", "snow", 100)).toEqual([88, "brprint"]);
    expect(under("brprint", "mojo-white", 90)).toEqual([100, "pfa"]);
  });

  it("두께를 낸 평량의 수를 센다", () => {
    expect(basisCoverage(printer("pfa"))).toBe(95);
    expect(basisCoverage(printer("wowpress"))).toBe(24);
    expect(basisCoverage(printer("printallday"))).toBe(11);
    const soda = basisCoverage(printer("sodaprint"));
    expect(soda).toBeGreaterThanOrEqual(27);
    expect(soda).toBeLessThanOrEqual(27 + 24);
  });
});

describe("추정값", () => {
  /** 용지와 평량의 추정값이다. 없으면 `null`이다. */
  function guess(id: string, gsm: number): number | null {
    const item = findWeight(paper(id), gsm);
    if (!item) throw new Error(`평량 없음: ${id} ${gsm}`);
    return item.values.find(isEstimate)?.um ?? null;
  }

  it("믿을 수 있는 출처의 값이 있는 평량에는 추정값을 싣지 않는다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        const guessed = entry.values.filter(isEstimate);
        expect(guessed.length, `${item.name} ${entry.gsm}g`).toBeLessThanOrEqual(1);
        if (guessed.length === 1) {
          expect(sourcedValues(entry).filter((one) => !one.doubt), `${item.name} ${entry.gsm}g`).toEqual([]);
        }
      }
    }
  });

  it("확인한 두 평량 사이는 평량에 맞추어 잇는다", () => {
    // 프파의 80g 81 μm와 100g 101 μm 사이다.
    expect(guess("newplus-white", 90)).toBe(91);
    // 프파의 80g 84 μm와 100g 108 μm 사이다.
    expect(guess("newplus-cream", 90)).toBe(96);
  });

  it("확인한 평량의 바깥은 가장 가까운 평량에 비례해 옮긴다", () => {
    expect(guess("newplus-white", 70)).toBe(Math.round((81 * 70) / 80));
    expect(guess("newplus-cream", 70)).toBe(Math.round((84 * 70) / 80));
    expect(guess("newplus-cream", 120)).toBe(Math.round((108 * 120) / 100));
    expect(guess("hiplus", 120)).toBe(132);
    expect(guess("village", 120)).toBe(152);
  });

  it("추정의 근거로 든 값이 카탈로그에 있다", () => {
    expect(standard("newplus-white", 80)).toBe(81);
    expect(standard("newplus-white", 100)).toBe(101);
    expect(standard("newplus-cream", 80)).toBe(84);
    expect(standard("newplus-cream", 100)).toBe(108);
    expect(standard("hiplus", 100)).toBe(110);
    expect(standard("village", 150)).toBe(190);
    // 아이리스는 평량이 같은 아르떼의 프파 값을 옮긴다.
    for (const gsm of [105, 130, 160, 210, 230]) expect(guess("iris", gsm)).toBe(standard("arte", gsm));
    // 뉴백상지는 백색모조지의 프파 값, 듀오매트는 스노우지의 제지사 값을 옮긴다.
    for (const gsm of [80, 90, 100, 120, 150, 180, 220]) expect(guess("new-baeksang", gsm)).toBe(standard("mojo-white", gsm));
    for (const gsm of [120, 150, 180]) expect(guess("duomatt", gsm)).toBe(standard("snow", gsm));
    // 매트프리미엄은 평량이 약 0.89배인 스노우지의 값을 옮긴다.
    for (const [gsm, like] of [
      [107, 120],
      [132, 150],
      [161, 180],
    ]) {
      expect(guess("matt-premium", gsm)).toBe(standard("snow", like));
      expect(Math.abs(gsm / like - 0.89)).toBeLessThan(0.015);
    }
  });

  it("다른 값이 없을 때만 기본값이 되고 추정값이라고 알린다", () => {
    const item = findWeight(paper("newplus-white"), 90)!;
    const chosen = defaultValue(item)!;
    expect(isEstimate(chosen)).toBe(true);
    expect(sourceOf(chosen.source).name).toBe("추정값");
    expect(defaultReason(chosen)).toContain("추정값");
    expect(defaultReason(chosen, findPrinter("pfa"))).toContain("추정값");
    expect(weightStatus(item)).toBe("estimate");
    expect(thicknessRange(item)).toBeNull();
    expect(sourcedValues(item)).toEqual([]);
    // 추정값은 어느 인쇄소의 값도 아니다.
    for (const one of PRINTERS) expect(basisValue(item, one)).toBeNull();
  });
});
