import type { Editor } from "@tiptap/core";
import { DOMParser } from "@tiptap/pm/model";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ipc/images", () => ({
  imageUrl: (id: string) => `http://pnimg.localhost/${id}`,
  storeImage: vi.fn(),
  importImageFile: vi.fn(),
  getImageMeta: vi.fn(async () => null),
}));

import { createNoteEditor } from "./createEditor";
import { imageAttrs, pastedImages, selectedImage } from "./image";

let editor: Editor;
const errors: string[] = [];

const ID = "ab".repeat(32);
const OTHER = "cd".repeat(32);

function setup(content: object[]): void {
  const element = document.createElement("div");
  document.body.append(element);
  errors.length = 0;
  editor = createNoteEditor({
    element,
    content: { type: "doc", content },
    onUpdate: () => {},
    onRequestDueDate: () => {},
    image: { onError: (message) => errors.push(message) },
  });
}

const text = (value: string): object => ({ type: "text", text: value });
const image = (id = ID, extra: object = {}): object => ({ type: "image", attrs: { id, width: 400, height: 300, ...extra } });
const paragraph = (...content: object[]): object => ({ type: "paragraph", content: content.length > 0 ? content : undefined });

/** 문서의 인라인 노드를 순서대로 적는다. 이미지는 `<>`로 적는다. */
function shape(): string {
  const lines: string[] = [];
  editor.state.doc.descendants((node) => {
    if (!node.isTextblock) return true;
    let line = node.type.name === "codeBlock" ? "code:" : "";
    node.forEach((child) => {
      line += child.type.name === "image" ? "<>" : (child.text ?? "");
    });
    lines.push(line);
    return false;
  });
  return lines.join("|");
}

function data(files: File[], plain = ""): DataTransfer {
  return { files, getData: (type: string) => (type === "text/plain" ? plain : "") } as unknown as DataTransfer;
}

afterEach(() => {
  editor?.destroy();
  document.body.innerHTML = "";
});

describe("이미지 넣기", () => {
  it("커서 자리에 글자처럼 넣고 커서를 뒤에 둔다", () => {
    setup([paragraph(text("앞뒤"))]);
    editor.commands.setTextSelection(2);
    expect(editor.commands.insertImage({ id: ID, width: 400, height: 300 })).toBe(true);
    expect(shape()).toBe("앞<>뒤");
    expect(editor.state.selection.from).toBe(3);
    editor.commands.insertContent("가");
    expect(shape()).toBe("앞<>가뒤");
  });

  it("목록 항목 안에도 넣는다", () => {
    setup([{ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("항목"))] }] }]);
    editor.commands.setTextSelection(5);
    editor.commands.insertImage({ id: ID, width: 10, height: 10 });
    expect(shape()).toBe("항목<>|");
  });

  it("코드 블록에서는 그 뒤의 새 문단에 넣고 코드를 나누지 않는다", () => {
    setup([{ type: "codeBlock", content: [text("let a = 1;")] }, paragraph(text("끝"))]);
    editor.commands.setTextSelection(4);
    editor.commands.insertImage({ id: ID, width: 10, height: 10 });
    expect(shape()).toBe("code:let a = 1;|<>|끝");
  });

  it("실행 취소로 빼고 다시 실행으로 되돌린다", () => {
    setup([paragraph(text("글"))]);
    editor.commands.setTextSelection(2);
    editor.commands.insertImage({ id: ID, width: 10, height: 10 });
    editor.commands.undo();
    expect(shape()).toBe("글");
    editor.commands.redo();
    expect(shape()).toBe("글<>");
  });
});

describe("이미지 지우기", () => {
  it("뒤에서 Backspace, 앞에서 Delete 한 번으로 지운다", () => {
    setup([paragraph(text("가"), image(), text("나"))]);
    editor.commands.setTextSelection(3);
    editor.commands.keyboardShortcut("Backspace");
    expect(shape()).toBe("가나");
    editor.commands.undo();
    editor.commands.setTextSelection(2);
    editor.commands.keyboardShortcut("Delete");
    expect(shape()).toBe("가나");
  });

  it("옆이 이미지가 아니면 이미지를 지우지 않는다", () => {
    setup([paragraph(text("가나"), image())]);
    editor.commands.setTextSelection(3);
    editor.commands.keyboardShortcut("Backspace");
    expect(shape()).toContain("<>");
    editor.commands.setTextSelection(1);
    editor.commands.keyboardShortcut("Delete");
    expect(shape()).toContain("<>");
  });
});

describe("이미지 속성", () => {
  it("보이는 폭을 정하고 되돌린다", () => {
    setup([paragraph(image())]);
    editor.commands.setImageWidth(1, 123.6);
    expect(imageAttrs(editor.state.doc.nodeAt(1)!)).toEqual({ id: ID, width: 400, height: 300, w: 124, fold: false });
    editor.commands.setImageWidth(1, 3);
    expect(editor.state.doc.nodeAt(1)!.attrs.w).toBe(40);
    editor.commands.setImageWidth(1, null);
    expect(editor.state.doc.nodeAt(1)!.attrs.w).toBeNull();
    // 이미지가 아닌 자리는 바꾸지 않는다.
    expect(editor.commands.setImageWidth(0, 100)).toBe(false);
  });

  it("이미지 하나를 선택했을 때만 선택한 이미지를 준다", () => {
    setup([paragraph(text("가"), image(OTHER))]);
    editor.commands.setNodeSelection(2);
    expect(selectedImage(editor.state)).toEqual({ pos: 2, attrs: { id: OTHER, width: 400, height: 300, w: null, fold: false } });
    editor.commands.setTextSelection(1);
    expect(selectedImage(editor.state)).toBeNull();
  });

  it("저장한 문서를 그대로 다시 읽는다", () => {
    setup([paragraph(text("가"), image(ID, { w: 200 }))]);
    const json = editor.getJSON();
    editor.destroy();
    setup(json.content as object[]);
    expect(imageAttrs(editor.state.doc.nodeAt(2)!)).toEqual({ id: ID, width: 400, height: 300, w: 200, fold: false });
  });

  it("접고 편다. 접어도 정한 폭은 남는다", () => {
    setup([paragraph(image(ID, { w: 200 }))]);
    editor.commands.setNodeSelection(1);
    expect(editor.commands.setImageFold(1, true)).toBe(true);
    expect(imageAttrs(editor.state.doc.nodeAt(1)!)).toEqual({ id: ID, width: 400, height: 300, w: 200, fold: true });
    // 고른 이미지를 접어도 고른 채로 둔다.
    expect(selectedImage(editor.state)?.pos).toBe(1);
    const element = editor.view.nodeDOM(1) as HTMLElement;
    expect(element.classList.contains("folded")).toBe(true);
    expect(element.style.height).toBe("44px");
    expect(element.style.width).toBe("59px");

    const json = editor.getJSON();
    editor.destroy();
    setup(json.content as object[]);
    expect(imageAttrs(editor.state.doc.nodeAt(1)!).fold).toBe(true);

    editor.commands.setImageFold(1, false);
    expect(imageAttrs(editor.state.doc.nodeAt(1)!)).toEqual({ id: ID, width: 400, height: 300, w: 200, fold: false });
    expect((editor.view.nodeDOM(1) as HTMLElement).style.width).toBe("200px");
    expect(editor.commands.setImageFold(0, true)).toBe(false);
  });

  it("접은 이미지를 누르면 펴진다", () => {
    setup([paragraph(image(ID, { fold: true }))]);
    (editor.view.nodeDOM(1) as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    expect(imageAttrs(editor.state.doc.nodeAt(1)!).fold).toBe(false);
  });
});

describe("붙여넣기", () => {
  const png = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
  const txt = new File(["a"], "a.txt", { type: "text/plain" });

  it("이미지만 있으면 이미지를 넣는다", () => {
    expect(pastedImages(data([png]))).toEqual([png]);
    expect(pastedImages(data([txt, png]))).toEqual([png]);
  });

  it("글자가 함께 있으면 글자를 붙여 넣는다", () => {
    expect(pastedImages(data([png], "표의 내용"))).toEqual([]);
    expect(pastedImages(data([png], "  \n"))).toEqual([png]);
  });

  it("이미지가 없으면 넣지 않는다", () => {
    expect(pastedImages(data([txt]))).toEqual([]);
    expect(pastedImages(null)).toEqual([]);
  });

  it("이 앱에서 복사한 이미지만 이미지로 받는다", () => {
    setup([paragraph()]);
    const pasted = document.createElement("div");
    pasted.innerHTML = `<p>가<img data-pn-image="${ID}" width="40" height="30">나<img src="https://example.com/a.png" width="40" height="30"><img data-pn-image="../x" width="1" height="1"></p>`;
    const parsed = DOMParser.fromSchema(editor.schema).parse(pasted);
    const kinds: string[] = [];
    parsed.descendants((node) => {
      if (node.isInline) kinds.push(node.type.name === "image" ? "<>" : (node.text ?? ""));
    });
    expect(kinds.join("")).toBe("가<>나");
    expect(imageAttrs(parsed.nodeAt(2)!)).toEqual({ id: ID, width: 40, height: 30, w: null, fold: false });
  });
});
