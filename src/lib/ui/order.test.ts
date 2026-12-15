import { describe, expect, it } from "vitest";

import { applyOrder, parseNoteOrder } from "./order";

const items = ["a", "b", "c", "d"].map((id) => ({ id }));
const ids = (list: { id: string }[]): string => list.map((item) => item.id).join("");

describe("applyOrder", () => {
  it("받은 순서대로 놓는다", () => {
    expect(ids(applyOrder(items, ["c", "a", "d", "b"]))).toBe("cadb");
  });

  it("받지 않은 항목은 원래 순서대로 뒤에 둔다", () => {
    expect(ids(applyOrder(items, ["c", "a"]))).toBe("cabd");
  });

  it("목록에 없는 ID는 건너뛴다", () => {
    expect(ids(applyOrder(items, ["x", "b", "a"]))).toBe("bacd");
  });
});

describe("parseNoteOrder", () => {
  it("저장된 값이 없거나 알 수 없으면 최근 수정순이다", () => {
    expect(parseNoteOrder(null)).toBe("updated");
    expect(parseNoteOrder("")).toBe("updated");
    expect(parseNoteOrder("position")).toBe("updated");
    expect(parseNoteOrder("manual")).toBe("manual");
  });

  it("만든 날짜순과 제목순도 읽는다", () => {
    expect(parseNoteOrder("created")).toBe("created");
    expect(parseNoteOrder("title")).toBe("title");
  });
});
