import { describe, expect, it } from "vitest";

import { noteLabel } from "./noteLabel";

describe("noteLabel", () => {
  it("제목이 있으면 제목과 본문 앞부분을 보인다", () => {
    expect(noteLabel({ title: " 장보기 ", preview: "우유\n빵" })).toEqual({ name: "장보기", rest: "우유\n빵", empty: false });
  });

  it("제목이 없으면 본문 첫 줄을 이름으로 쓰고 아래에는 나머지를 보인다", () => {
    expect(noteLabel({ title: "", preview: "우유 사기\n빵 사기" })).toEqual({
      name: "우유 사기",
      rest: "빵 사기",
      empty: false,
    });
    expect(noteLabel({ title: "  ", preview: "한 줄" })).toEqual({ name: "한 줄", rest: "", empty: false });
  });

  it("본문도 비어 있으면 제목 없음이다", () => {
    expect(noteLabel({ title: "", preview: "" })).toEqual({ name: "제목 없음", rest: "", empty: true });
  });
});
