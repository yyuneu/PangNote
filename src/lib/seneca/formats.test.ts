import { describe, expect, it } from "vitest";

import { CUSTOM_FORMAT, DEFAULT_FORMAT, findFormat, formatLabel, TRIM_FORMATS } from "./formats";

describe("판형", () => {
  it("id가 겹치지 않고 직접 입력의 id와도 겹치지 않는다", () => {
    const ids = TRIM_FORMATS.map((format) => format.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(CUSTOM_FORMAT);
  });

  it("모두 세로로 긴 양의 크기다", () => {
    for (const format of TRIM_FORMATS) {
      expect(format.width, format.label).toBeGreaterThan(0);
      expect(format.height, format.label).toBeGreaterThan(format.width);
    }
  });

  it("A열은 앞 크기를 반으로 접은 크기다", () => {
    const a4 = findFormat("a4");
    const a5 = findFormat("a5");
    const a6 = findFormat("a6");
    expect(a5?.height).toBe(a4?.width);
    expect(a5?.width).toBe(Math.floor((a4?.height ?? 0) / 2));
    expect(a6?.height).toBe(a5?.width);
    expect(a6?.width).toBe(Math.floor((a5?.height ?? 0) / 2));
  });

  it("B5와 B6은 ISO와 JIS의 크기가 다르다", () => {
    expect(findFormat("b5-iso")).toMatchObject({ width: 176, height: 250 });
    expect(findFormat("b5-jis")).toMatchObject({ width: 182, height: 257 });
    expect(findFormat("b6-iso")).toMatchObject({ width: 125, height: 176 });
    expect(findFormat("b6-jis")).toMatchObject({ width: 128, height: 182 });
  });

  it("국내 판형의 크기다", () => {
    expect(findFormat("singukpan")).toMatchObject({ width: 152, height: 225 });
    expect(findFormat("gukpan")).toMatchObject({ width: 148, height: 210 });
    expect(findFormat("46pan")).toMatchObject({ width: 127, height: 188 });
    expect(findFormat("46baepan")).toMatchObject({ width: 188, height: 257 });
  });

  it("기본 판형이 목록에 있고 이름에 크기를 함께 보인다", () => {
    const format = findFormat(DEFAULT_FORMAT);
    expect(format && formatLabel(format)).toBe("A5 (148 × 210 mm)");
    expect(findFormat("none")).toBeNull();
  });
});
