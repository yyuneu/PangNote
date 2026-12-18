import { describe, expect, it } from "vitest";

import { parsePatchNotes, parseSpans } from "./patchNotes";

describe("패치노트 읽기", () => {
  it("제목, 목록, 구분선, 문단을 나눈다", () => {
    const blocks = parsePatchNotes("# pangnote v1\n\n**요약**이다.\n이어진 줄\n\n## 개선\n\n- 하나\n- 둘\n\n---\n\n### 안내");
    expect(blocks.map((block) => block.kind)).toEqual(["heading", "paragraph", "heading", "item", "item", "rule", "heading"]);
    expect(blocks[0]).toMatchObject({ level: 1, spans: [{ text: "pangnote v1", kind: "plain" }] });
    expect(blocks[1]).toMatchObject({
      spans: [
        { text: "요약", kind: "bold" },
        { text: "이다. 이어진 줄", kind: "plain" },
      ],
    });
    expect(blocks[6]).toMatchObject({ level: 3 });
  });

  it("굵은 글씨와 코드를 나누고 짝이 없는 표시는 글자로 둔다", () => {
    expect(parseSpans("**일반 → 업데이트**에서 `->`를 친다")).toEqual([
      { text: "일반 → 업데이트", kind: "bold" },
      { text: "에서 ", kind: "plain" },
      { text: "->", kind: "code" },
      { text: "를 친다", kind: "plain" },
    ]);
    expect(parseSpans("별표 ** 하나")).toEqual([{ text: "별표 ** 하나", kind: "plain" }]);
  });

  it("HTML은 글자로 남는다", () => {
    expect(parsePatchNotes("<img src=x onerror=alert(1)>")).toEqual([
      { kind: "paragraph", spans: [{ text: "<img src=x onerror=alert(1)>", kind: "plain" }] },
    ]);
  });
});
