import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { createNoteEditor } from "./createEditor";
import { climbLists, dropLinks, insertLinkLines } from "./fileDrop";
import type { FileLinkAttrs } from "./fileLink";

const text = (value: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text: value }] });
const item = (...content: JSONContent[]): JSONContent => ({ type: "listItem", content });
const list = (...content: JSONContent[]): JSONContent => ({ type: "bulletList", content });
const LINKS: FileLinkAttrs[] = [
  { path: "D:\\자료\\회의록.pdf", name: "회의록.pdf", kind: "file" },
  { path: "D:\\자료\\디자인", name: "디자인", kind: "folder" },
];

describe("끌어온 파일의 링크", () => {
  let editor: Editor;

  function setup(...content: JSONContent[]): void {
    const element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({
      element,
      content: { type: "doc", content },
      onUpdate: () => {},
      onRequestDueDate: () => {},
    });
  }

  /** 문서를 블록의 이름과 글자로 줄인다. 링크는 대괄호로 표시한다. */
  function outline(node: JSONContent = editor.getJSON()): string {
    if (node.type === "text") return node.text ?? "";
    if (node.type === "fileLink") return `[${String(node.attrs?.name)}]`;
    const inner = (node.content ?? []).map(outline);
    if (node.type === "paragraph") return inner.join("").trim();
    const name = { bulletList: "ul", listItem: "li" }[node.type ?? ""] ?? "";
    return `${name}(${inner.join(", ")})`;
  }

  /** 글자가 `value`인 문단의 앞이나 뒤에 놓는다. */
  function dropAt(value: string, after: boolean): void {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === value) found = pos;
    });
    const $pos = editor.state.doc.resolve(found + 1);
    expect(dropLinks(editor, climbLists($pos, $pos.depth, after), LINKS)).toBe(true);
  }

  afterEach(() => {
    editor?.destroy();
    document.body.innerHTML = "";
  });

  it("문단 사이에 줄마다 하나씩 넣고 한 번에 되돌린다", () => {
    setup(text("가"), text("나"));
    dropAt("가", true);
    expect(outline()).toBe("(가, [회의록.pdf], [디자인], 나)");
    expect(editor.storage.fileLink.inserted.size).toBe(0);
    // 커서는 마지막 링크 뒤에 있어 이어서 쓸 수 있다
    editor.commands.insertContent("메모");
    expect(outline()).toBe("(가, [회의록.pdf], [디자인] 메모, 나)");
    editor.commands.undo();
    if (outline() !== "(가, 나)") editor.commands.undo();
    expect(outline()).toBe("(가, 나)");
  });

  it("글 옆에는 그 줄에 이어 넣는다", () => {
    setup(text("가나"), { type: "paragraph", attrs: { checked: false, due: null }, content: [{ type: "text", text: "할 일" }] });
    expect(dropLinks(editor, { pos: 2, place: "text" }, LINKS)).toBe(true);
    expect(outline()).toBe("(가[회의록.pdf] [디자인] 나, 할 일)");
    // 이미 공백이 있는 자리에는 공백을 더하지 않는다
    const end = editor.state.doc.content.size;
    dropLinks(editor, { pos: end - 3, place: "text" }, [LINKS[0]]);
    expect(outline()).toBe("(가[회의록.pdf] [디자인] 나, 할[회의록.pdf] 일)");
    expect(editor.getJSON().content?.[1].attrs?.checked).toBe(false);
  });

  it("이미지 파일은 이미지로 넣고 뒤에 공백을 두지 않는다", () => {
    setup(text("가나"));
    const image = { id: "ab".repeat(32), width: 40, height: 30 };
    expect(dropLinks(editor, { pos: 2, place: "text" }, [image, LINKS[0]])).toBe(true);
    const inline = editor.getJSON().content?.[0].content?.map((node) => node.type);
    expect(inline).toEqual(["text", "image", "fileLink", "text"]);
    expect((editor.getJSON().content?.[0].content?.[1] as JSONContent).attrs).toEqual({ ...image, w: null, fold: false });
    // 줄 사이에 놓으면 이미지도 한 줄을 쓴다.
    editor.destroy();
    setup(text("가"), text("나"));
    dropAt("가", true);
    dropLinks(editor, { pos: 3, place: "line" }, [image]);
    expect(editor.getJSON().content?.map((node) => node.content?.[0].type)).toContain("image");
  });

  it("글 옆에 넣을 수 없게 되면 문서의 끝에 넣는다", () => {
    setup({ type: "codeBlock", content: [{ type: "text", text: "code" }] });
    dropLinks(editor, { pos: 2, place: "text" }, [LINKS[0]]);
    expect(editor.getJSON().content?.map((node) => node.type)).toEqual(["codeBlock", "paragraph"]);
  });

  it("빈 문단은 채우고 빈 할 일은 남긴다", () => {
    setup({ type: "paragraph" });
    dropAt("", false);
    expect(outline()).toBe("([회의록.pdf], [디자인])");
    editor.destroy();

    setup({ type: "paragraph", attrs: { checked: false, due: null } });
    dropAt("", true);
    expect(outline()).toBe("(, [회의록.pdf], [디자인])");
    expect(editor.getJSON().content?.[0].attrs?.checked).toBe(false);
  });

  it("목록의 처음과 끝에서는 목록 밖에, 항목 사이에서는 항목으로 넣는다", () => {
    const content = [text("위"), list(item(text("하나")), item(text("둘"))), text("아래")];
    setup(...content);
    dropAt("하나", false);
    expect(outline()).toBe("(위, [회의록.pdf], [디자인], ul(li(하나), li(둘)), 아래)");
    editor.destroy();
    setup(...content);
    dropAt("하나", true);
    expect(outline()).toBe("(위, ul(li(하나), li([회의록.pdf]), li([디자인]), li(둘)), 아래)");
    editor.destroy();
    setup(...content);
    dropAt("둘", true);
    expect(outline()).toBe("(위, ul(li(하나), li(둘)), [회의록.pdf], [디자인], 아래)");
  });

  it("안쪽 목록에서도 문서의 구조를 지킨다", () => {
    setup(list(item(text("바깥"), list(item(text("안")))), item(text("다음"))), text("끝"));
    dropAt("안", false);
    expect(outline()).toBe("(ul(li(바깥, [회의록.pdf], [디자인], ul(li(안))), li(다음)), 끝)");
    editor.state.doc.check();
  });

  it("넣을 수 없는 자리가 되었으면 문서의 끝에 넣는다", () => {
    setup(text("가나다"));
    const tr = insertLinkLines(editor.state, { pos: 2, place: "line" }, LINKS);
    expect(tr).not.toBeNull();
    editor.view.dispatch(tr!);
    expect(outline()).toBe("(가나다, [회의록.pdf], [디자인])");
    expect(insertLinkLines(editor.state, { pos: 0, place: "line" }, [])).toBeNull();
  });
});
