import { describe, expect, it } from "vitest";

import { groupByScroll, packEvenPages, packPages } from "./pages";

const always = (): boolean => true;

describe("사용법 장 나누기", () => {
  it("한 장의 개수를 넘으면 다음 장으로 넘긴다", () => {
    expect(packPages([1, 2, 3, 4, 5], 2, always)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("함께 놓이지 않는 항목은 들어갈 수 있는 가장 앞의 장에 놓는다", () => {
    // 홀수끼리, 짝수끼리만 함께 놓인다.
    const sameParity = (page: number[]): boolean => page.every((value) => value % 2 === page[0] % 2);
    expect(packPages([1, 2, 3, 4], 4, sameParity)).toEqual([
      [1, 3],
      [2, 4],
    ]);
  });

  it("혼자서도 놓이지 않는 항목도 빼지 않고 한 장을 준다", () => {
    expect(packPages([1, 2], 4, () => false)).toEqual([[1], [2]]);
  });

  it("마지막 장에 하나만 남지 않도록 고르게 나눈다", () => {
    expect(packEvenPages([1, 2, 3, 4, 5], 4, always)).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
    expect(packEvenPages([], 4, always)).toEqual([]);
  });

  describe("창보다 긴 화면", () => {
    const at = (top: number) => ({ top, bottom: top + 30 });
    const view = { height: 300, max: 500, lead: 70, margin: 8 };
    const group = (tops: number[], size = view) => groupByScroll(tops, at, size);

    it("맨 위에서 다 보이면 넘기지 않는다", () => {
      expect(group([10, 200])).toEqual([{ scroll: 0, items: [10, 200] }]);
      expect(group([])).toEqual([{ scroll: 0, items: [] }]);
    });

    it("보이지 않는 항목이 나오면 그 항목 위에 자리를 두고 넘긴다", () => {
      expect(group([290, 10, 400])).toEqual([
        { scroll: 0, items: [10] },
        { scroll: 220, items: [290, 400] },
      ]);
    });

    it("끝까지 넘긴 뒤에는 남은 항목을 모두 함께 둔다", () => {
      expect(group([10, 600, 790])).toEqual([
        { scroll: 0, items: [10] },
        { scroll: 500, items: [600, 790] },
      ]);
    });
  });
});
