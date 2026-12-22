import { describe, expect, it } from "vitest";

import { parseImage, parsePatchNotes, parseSpans, withoutInstallerGuide } from "./patchNotes";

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
    expect(parsePatchNotes("<b onclick=alert(1)>굵게</b>")).toEqual([
      { kind: "paragraph", spans: [{ text: "<b onclick=alert(1)>굵게</b>", kind: "plain" }] },
    ]);
  });

  it("한 줄을 다 쓰는 이미지를 읽는다", () => {
    const url = "https://github.com/user-attachments/assets/0a1b2c3d";
    expect(parsePatchNotes(`위 글\n![사용법 화면](${url})\n아래 글`)).toEqual([
      { kind: "paragraph", spans: [{ text: "위 글", kind: "plain" }] },
      { kind: "image", url, alt: "사용법 화면" },
      { kind: "paragraph", spans: [{ text: "아래 글", kind: "plain" }] },
    ]);
    expect(parseImage(`<img width="640" height="360" alt="달력" src="${url}" />`)).toEqual({ url, alt: "달력" });
    expect(parseImage(`<img src="${url}">`)).toEqual({ url, alt: "" });
  });

  it("https가 아니거나 읽지 못한 그림은 그리지 않고 글자로도 남기지 않는다", () => {
    expect(parseImage("![x](http://example.com/a.png)")).toBeNull();
    expect(parseImage("![x](javascript:alert(1))")).toBeNull();
    expect(parsePatchNotes("<img src=x onerror=alert(1)>")).toEqual([]);
    // 글 가운데의 이미지 표시는 글자로 둔다.
    expect(parsePatchNotes("글 ![x](https://github.com/a.png) 글")[0]).toMatchObject({ kind: "paragraph" });
  });
});

describe("설치 파일의 안내 빼기", () => {
  const texts = (source: string): string[] =>
    withoutInstallerGuide(parsePatchNotes(source)).map((block) => ("spans" in block ? block.spans.map((span) => span.text).join("") : block.kind));

  it("안내 절과 앞의 구분선을 뺀다", () => {
    expect(texts("## 개선\n\n- 하나\n\n---\n\n## 업데이트 안내\n\n### Windows SmartScreen\n\n경고")).toEqual(["개선", "하나"]);
  });

  it("뒤에 이어지는 절은 남긴다", () => {
    expect(texts("## 업데이트 안내\n\n글\n\n## 알려진 문제\n\n- 둘")).toEqual(["알려진 문제", "둘"]);
  });

  it("안내가 없으면 그대로 둔다", () => {
    const blocks = parsePatchNotes("## 개선\n\n---\n\n업데이트 안내");
    expect(withoutInstallerGuide(blocks)).toBe(blocks);
  });
});
