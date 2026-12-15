import { describe, expect, it } from "vitest";

import { previewBlocks } from "./docPreview";
import { searchTerms, splitMatches } from "./highlight";

describe("splitMatches", () => {
  it("검색어와 맞는 부분을 모두 나눈다", () => {
    expect(splitMatches("포스터 인쇄, 인쇄소", "인쇄")).toEqual([
      { text: "포스터 ", match: false },
      { text: "인쇄", match: true },
      { text: ", ", match: false },
      { text: "인쇄", match: true },
      { text: "소", match: false },
    ]);
  });

  it("영문은 대소문자를 가리지 않고 원문 글자를 그대로 둔다", () => {
    expect(splitMatches("Sign up in February", "FEB")).toEqual([
      { text: "Sign up in ", match: false },
      { text: "Feb", match: true },
      { text: "ruary", match: false },
    ]);
  });

  it("검색어가 비어 있으면 나누지 않는다", () => {
    expect(splitMatches("메모", "")).toEqual([{ text: "메모", match: false }]);
    expect(splitMatches("메모", "   ")).toEqual([{ text: "메모", match: false }]);
  });

  it("낱말이 여럿이면 낱말마다 찾는다", () => {
    expect(splitMatches("포스터 20부 인쇄", "인쇄  포스터")).toEqual([
      { text: "포스터", match: true },
      { text: " 20부 ", match: false },
      { text: "인쇄", match: true },
    ]);
  });

  it("겹치거나 맞닿은 낱말은 한 부분으로 합친다", () => {
    expect(splitMatches("인쇄소 견적", "인쇄 쇄소")).toEqual([
      { text: "인쇄소", match: true },
      { text: " 견적", match: false },
    ]);
    expect(splitMatches("abcd", "ab cd")).toEqual([{ text: "abcd", match: true }]);
  });

  it("글에 없는 낱말이 섞여 있어도 있는 낱말은 찾는다", () => {
    expect(splitMatches("표지 견적 받기", "인쇄소 견적")).toEqual([
      { text: "표지 ", match: false },
      { text: "견적", match: true },
      { text: " 받기", match: false },
    ]);
  });
});

describe("searchTerms", () => {
  it("공백으로 나누고 영문은 소문자로 바꾼다", () => {
    expect(searchTerms("  Print\t인쇄 ")).toEqual(["print", "인쇄"]);
    expect(searchTerms("")).toEqual([]);
  });

  it("같은 낱말은 한 번만 두고 낱말 수를 제한한다", () => {
    expect(searchTerms("Print print 인쇄 인쇄")).toEqual(["print", "인쇄"]);
    const many = Array.from({ length: 20 }, (_, index) => `낱말${index}`).join(" ");
    expect(searchTerms(many)).toHaveLength(8);
  });

  it("검색어의 길이를 제한한다", () => {
    expect(searchTerms("가".repeat(150))[0]).toHaveLength(100);
  });
});

describe("previewBlocks", () => {
  it("문단, 체크박스, 목록, 제목을 읽기 전용 문단으로 바꾼다", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "제목" }] },
        {
          type: "paragraph",
          attrs: { checked: true, due: "2026-02-26" },
          content: [{ type: "text", text: "가" }, { type: "hardBreak" }, { type: "text", text: "나" }],
        },
        {
          type: "orderedList",
          attrs: { start: 3 },
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "셋" }] }] }],
        },
      ],
    });
    expect(previewBlocks(doc)).toEqual([
      { kind: "heading", level: 2, text: "제목", checked: null, due: null, depth: 0, marker: null },
      { kind: "paragraph", level: 0, text: "가\n나", checked: true, due: "2026-02-26", depth: 0, marker: null },
      { kind: "paragraph", level: 0, text: "셋", checked: null, due: null, depth: 1, marker: "3." },
    ]);
  });

  it("읽을 수 없는 문서는 빈 목록이다", () => {
    expect(previewBlocks("{")).toEqual([]);
  });
});
