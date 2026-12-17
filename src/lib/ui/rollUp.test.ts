import { describe, expect, it } from "vitest";

import { rolledWidth } from "./rollUp";

describe("rolledWidth", () => {
  it("제목 길이에 맞추고 가장 좁은 너비와 가장 넓은 너비를 지킨다", () => {
    expect(rolledWidth(10)).toBe(210);
    expect(rolledWidth(90.4)).toBe(270);
    expect(rolledWidth(900)).toBe(380);
  });
});
