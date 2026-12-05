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
  orderedValues,
  PAPERS,
  PRINTERS,
  type PrinterBasis,
  searchPapers,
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

  it("출처의 id가 겹치지 않고 주소가 https다", () => {
    const ids = SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const source of SOURCES) expect(source.url, source.name).toMatch(/^https:\/\//);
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

  it("값마다 확인한 주소가 있다", () => {
    for (const item of PAPERS) {
      for (const entry of item.weights) {
        for (const one of entry.values) expect(valueUrl(one), `${item.name} ${entry.gsm}g`).toMatch(/^https:\/\//);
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

  it("두께를 확인하지 못한 평량은 기본값이 없다", () => {
    expect(standard("newplus-white", 70)).toBeNull();
    expect(standard("newplus-white", 90)).toBeNull();
    expect(standard("newplus-cream", 120)).toBeNull();
    expect(standard("hiplus", 100)).toBeNull();
    expect(standard("matt-premium", 132)).toBeNull();
  });

  it("의심스러운 값만 있으면 기본값으로 쓰지 않는다", () => {
    const item = findWeight(paper("arte"), 310);
    expect(item?.values).toHaveLength(1);
    expect(item && defaultValue(item)).toBeNull();
    expect(item && weightStatus(item)).toBe("doubt");
    expect(item && thicknessRange(item)).toBeNull();
  });

  it("출처마다 다른 값을 모두 남긴다", () => {
    const item = findWeight(paper("newplus-white"), 100);
    expect(item && orderedValues(item).map((one) => [one.source, one.um])).toEqual([
      ["pfa", 101],
      ["sodaSpine", 95],
      ["printallday", 100],
    ]);
    expect(item && thicknessRange(item)).toEqual({ min: 95, max: 101 });
  });

  it("고른 까닭과 확인 상태를 알려 준다", () => {
    const art = findWeight(paper("art"), 100);
    const nouveau = findWeight(paper("vent-nouveau"), 122);
    const mojo = findWeight(paper("mojo-white"), 80);
    const empty = findWeight(paper("hiplus"), 90);
    expect(art && weightStatus(art)).toBe("official");
    expect(nouveau && weightStatus(nouveau)).toBe("official");
    expect(mojo && weightStatus(mojo)).toBe("printer");
    expect(empty && weightStatus(empty)).toBe("none");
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
        "empty": 11,
        "unverified": [
          "뉴백상지",
          "하이플러스",
          "듀오매트",
          "매트프리미엄",
          "랑데뷰 엑스화이트",
          "르느와르",
          "이매진",
          "빌리지",
          "아이리스",
          "하이벌크 매트지",
          "크라프트지",
        ],
        "values": 228,
        "weights": 130,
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
    expect(under("pfa", "arte", 310)).toBeNull();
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
