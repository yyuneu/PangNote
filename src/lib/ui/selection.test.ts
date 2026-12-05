import { describe, expect, it } from "vitest";

import { clear, currentAfterRemoval, EMPTY_SELECTION, extendTo, prune, selectAll, toggle } from "./selection";

const ORDER = ["a", "b", "c", "d", "e"];

describe("toggle", () => {
  it("고르지 않은 메모는 고르고 고른 메모는 푼다", () => {
    const one = toggle(EMPTY_SELECTION, "b");
    expect(one).toEqual({ ids: ["b"], anchor: "b" });
    const two = toggle(one, "d");
    expect(two.ids).toEqual(["b", "d"]);
    expect(toggle(two, "b")).toEqual({ ids: ["d"], anchor: "b" });
  });
});

describe("extendTo", () => {
  it("기준 메모부터 누른 메모까지를 고른다", () => {
    const start = toggle(EMPTY_SELECTION, "b");
    expect(extendTo(start, "d", ORDER).ids).toEqual(["b", "c", "d"]);
  });

  it("기준 메모보다 위를 눌러도 사이의 메모를 고른다", () => {
    const start = toggle(EMPTY_SELECTION, "d");
    expect([...extendTo(start, "a", ORDER).ids].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("이미 고른 메모는 남기고 기준 메모는 바꾸지 않는다", () => {
    const start = toggle(toggle(EMPTY_SELECTION, "e"), "a");
    const extended = extendTo(start, "b", ORDER);
    expect([...extended.ids].sort()).toEqual(["a", "b", "e"]);
    expect(extended.anchor).toBe("a");
  });

  it("기준 메모가 없거나 목록에서 사라졌으면 누른 메모만 고른다", () => {
    expect(extendTo(EMPTY_SELECTION, "c", ORDER)).toEqual({ ids: ["c"], anchor: "c" });
    expect(extendTo({ ids: ["a"], anchor: "지워진-메모" }, "c", ORDER)).toEqual({ ids: ["a", "c"], anchor: "c" });
  });

  it("목록에 없는 메모를 받으면 바꾸지 않는다", () => {
    const start = toggle(EMPTY_SELECTION, "b");
    expect(extendTo(start, "없는-메모", ORDER)).toBe(start);
  });
});

describe("selectAll, clear", () => {
  it("목록의 메모를 모두 고르고, 모두 푼다", () => {
    const all = selectAll(toggle(EMPTY_SELECTION, "c"), ORDER);
    expect(all.ids).toEqual(ORDER);
    expect(all.anchor).toBe("c");
    expect(clear(all)).toEqual({ ids: [], anchor: "c" });
  });
});

describe("prune", () => {
  it("목록에서 사라진 메모를 고른 것에서 뺀다", () => {
    const selection = { ids: ["a", "x", "c"], anchor: "x" };
    expect(prune(selection, ORDER)).toEqual({ ids: ["a", "c"], anchor: null });
  });

  it("바뀐 것이 없으면 받은 값을 그대로 돌려준다", () => {
    const selection = { ids: ["a", "c"], anchor: "c" };
    expect(prune(selection, ORDER)).toBe(selection);
  });
});

describe("currentAfterRemoval", () => {
  it("보고 있던 메모가 남으면 그 메모다", () => {
    expect(currentAfterRemoval(ORDER, ["a", "b"], "d")).toBe("d");
  });

  it("보고 있던 메모를 지우면 그 아래의 남는 메모다", () => {
    expect(currentAfterRemoval(ORDER, ["b"], "b")).toBe("c");
    expect(currentAfterRemoval(ORDER, ["b", "c"], "b")).toBe("d");
  });

  it("아래에 남는 메모가 없으면 위의 남는 메모다", () => {
    expect(currentAfterRemoval(ORDER, ["d", "e"], "e")).toBe("c");
    expect(currentAfterRemoval(ORDER, ["c", "d", "e"], "d")).toBe("b");
  });

  it("모두 지우면 보일 메모가 없다", () => {
    expect(currentAfterRemoval(ORDER, ORDER, "c")).toBeNull();
  });

  it("보고 있던 메모가 없으면 남는 첫 메모다", () => {
    expect(currentAfterRemoval(ORDER, ["a"], null)).toBe("b");
  });
});
