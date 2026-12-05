import { describe, expect, it } from "vitest";

import { cssFontFamily, filterFonts, findFont, sortFonts } from "./fonts";

const FONTS = [
  { family: "Segoe UI", name: "Segoe UI" },
  { family: "Malgun Gothic", name: "맑은 고딕" },
  { family: "Arial", name: "Arial" },
  { family: "NanumGothic", name: "나눔고딕" },
  { family: "D2Coding", name: "D2Coding" },
];

describe("글꼴 목록", () => {
  it("한글 이름의 글꼴을 앞에 두고 이름순으로 늘어놓는다", () => {
    expect(sortFonts(FONTS).map((font) => font.name)).toEqual(["나눔고딕", "맑은 고딕", "Arial", "D2Coding", "Segoe UI"]);
  });

  it("받은 목록을 바꾸지 않는다", () => {
    const before = FONTS.map((font) => font.family);
    sortFonts(FONTS);
    expect(FONTS.map((font) => font.family)).toEqual(before);
  });

  it("보이는 이름과 영어 이름 어느 쪽으로도 찾는다", () => {
    expect(filterFonts(FONTS, "고딕").map((font) => font.family)).toEqual(["Malgun Gothic", "NanumGothic"]);
    expect(filterFonts(FONTS, "malgun").map((font) => font.name)).toEqual(["맑은 고딕"]);
  });

  it("대소문자와 띄어쓰기를 무시하고 찾는다", () => {
    expect(filterFonts(FONTS, "맑은고딕").map((font) => font.family)).toEqual(["Malgun Gothic"]);
    expect(filterFonts(FONTS, " SEGOEUI ").map((font) => font.family)).toEqual(["Segoe UI"]);
  });

  it("검색어가 비어 있으면 모두 남기고, 맞는 글꼴이 없으면 비어 있다", () => {
    expect(filterFonts(FONTS, "  ")).toHaveLength(FONTS.length);
    expect(filterFonts(FONTS, "없는글꼴")).toEqual([]);
  });

  it("저장된 이름으로 설치된 글꼴을 찾고, 없으면 찾지 못한다", () => {
    expect(findFont(FONTS, "Malgun Gothic")?.name).toBe("맑은 고딕");
    expect(findFont(FONTS, "맑은 고딕")?.family).toBe("Malgun Gothic");
    expect(findFont(FONTS, "malgun gothic")?.family).toBe("Malgun Gothic");
    expect(findFont(FONTS, "다른 PC의 글꼴")).toBeUndefined();
  });
});

describe("글꼴 이름을 CSS에 쓰기", () => {
  it("따옴표로 감싼다", () => {
    expect(cssFontFamily("맑은 고딕")).toBe('"맑은 고딕"');
    expect(cssFontFamily("3270 Narrow")).toBe('"3270 Narrow"');
  });

  it("따옴표와 역슬래시가 문자열을 끊지 못하게 한다", () => {
    expect(cssFontFamily('a"; color: red; "')).toBe('"a\\"; color: red; \\""');
    expect(cssFontFamily("a\\b")).toBe('"a\\\\b"');
  });

  it("제어 문자를 지운다", () => {
    expect(cssFontFamily("Ari\nal\u0000")).toBe('"Arial"');
  });
});
