import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor, JSONContent } from "@tiptap/core";

import { createNoteEditor, plainText } from "./createEditor";

const line = (text?: string): JSONContent => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });

// jsdom에는 ClipboardEvent가 없다.
const pasteEvent = (): ClipboardEvent => new Event("paste") as ClipboardEvent;

describe("글로 복사하고 붙여넣기", () => {
  let editor: Editor;

  function make(content: JSONContent[]): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({ element, content: { type: "doc", content }, onUpdate: () => {}, onRequestDueDate: () => {} });
    vi.runOnlyPendingTimers();
    return editor;
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    editor.destroy();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  const copied = (): string => {
    editor.commands.selectAll();
    return plainText(editor.state.selection.content());
  };

  it("줄 사이에 빈 줄을 더 넣지 않고 원래 있던 빈 줄만 남긴다", () => {
    const item = (text: string): JSONContent => ({ type: "listItem", content: [line(text)] });
    make([line("A"), line("B"), line(), { type: "bulletList", content: [item("x"), item("y")] }]);
    expect(copied().trimEnd()).toBe("A\nB\n\nx\ny");
  });

  it("복사 칩은 글자로 나온다", () => {
    make([
      { type: "paragraph", content: [{ type: "text", text: "코드 " }, { type: "copyChip", attrs: { text: "abc" } }] },
      line("끝"),
    ]);
    expect(copied().trimEnd()).toBe("코드 abc\n끝");
  });

  it("붙여넣은 글의 빈 줄을 남긴다", () => {
    make([line()]);
    editor.commands.setTextSelection(1);
    editor.view.pasteText("하나\r\n\r\n둘", pasteEvent());
    expect(editor.state.doc.content.content.map((node) => node.textContent)).toEqual(["하나", "", "둘"]);
  });

  it("한 줄은 문단을 나누지 않고 그 자리에 넣는다", () => {
    make([line("앞뒤")]);
    editor.commands.setTextSelection(2);
    editor.view.pasteText("가운데", pasteEvent());
    expect(editor.getText()).toBe("앞가운데뒤");
    expect(editor.state.doc.childCount).toBe(1);
  });
});
