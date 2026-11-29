import { describe, expect, it } from "vitest";

import { previewBlocks } from "./docPreview";
import { splitMatches } from "./highlight";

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
