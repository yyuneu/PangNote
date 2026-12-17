import { describe, expect, it } from "vitest";

import type { CustomColor } from "../ipc/notes";
import { queryColors, usableColors } from "./colorFilter";

/** custom1과 custom3에만 색이 들어 있다. */
const filled = (slot: CustomColor): boolean => slot === "custom1" || slot === "custom3";

describe("usableColors", () => {
  it("색을 지운 내 색 칸을 뺀다", () => {
    expect(usableColors(["rose", "custom1", "custom2"], filled)).toEqual(["rose", "custom1"]);
  });

  it("기본 색은 그대로 둔다", () => {
    expect(usableColors(["lavender", "whiteblue"], filled)).toEqual(["lavender", "whiteblue"]);
    expect(usableColors([], filled)).toEqual([]);
  });
});

describe("queryColors", () => {
  it("라벤더를 고르면 빈 내 색 칸을 쓰는 메모도 찾는다", () => {
    expect(queryColors(["lavender"], filled)).toEqual(["lavender", "custom2", "custom4", "custom5", "custom6"]);
  });

  it("라벤더를 고르지 않으면 고른 색만 찾는다", () => {
    expect(queryColors(["rose", "custom3"], filled)).toEqual(["rose", "custom3"]);
  });

  it("색을 지운 칸만 고른 경우는 조건이 비어 가리지 않는다", () => {
    expect(queryColors(["custom2"], filled)).toEqual([]);
  });
});
