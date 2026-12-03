import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNoteEditor } from "./createEditor";

let editor: Editor;

function setup(texts: string[]): void {
  const element = document.createElement("div");
  document.body.append(element);
  editor = createNoteEditor({
    element,
    content: {
      type: "doc",
      content: texts.map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined })),
    },
    onUpdate: () => {},
    onRequestDueDate: () => {},
  });
  vi.runOnlyPendingTimers();
}

/** 사람이 글자를 치는 것처럼 입력 규칙을 거쳐 넣는다. */
function type(text: string): void {
  for (const char of text) {
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp("handleTextInput", (handler) =>
      handler(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)),
    );
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
  }
}

function blocks(): string[] {
  const out: string[] = [];
  editor.state.doc.forEach((node) => out.push(node.type.name === "horizontalRule" ? "---(구분선)" : node.textContent));
  return out;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  editor?.destroy();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("구분선", () => {
  it("글 사이에서 ---를 치면 구분선이 되고 커서는 다음 줄로 간다", () => {
    setup(["위 글", "", "아래 글"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    type("---");
    expect(blocks()).toEqual(["위 글", "---(구분선)", "", "아래 글"]);
  });

  it("구분선 바로 뒤에서 Backspace를 누르면 구분선이 ---로 돌아가지 않고 지워진다", () => {
    setup(["위 글", "", "아래 글"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    type("---");
    editor.commands.keyboardShortcut("Backspace");
    expect(blocks()).toEqual(["위 글", "", "아래 글"]);
    expect(editor.getText()).not.toContain("---");
  });

  it("나중에 구분선 뒤 줄의 맨 앞에서 Backspace를 눌러도 구분선만 지운다", () => {
    setup(["위 글"]);
    editor.commands.setContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "위 글" }] },
        { type: "horizontalRule" },
        { type: "paragraph", content: [{ type: "text", text: "아래 글" }] },
      ],
    });
    const start = editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize + 1;
    editor.commands.setTextSelection(start);
    editor.commands.keyboardShortcut("Backspace");
    expect(blocks()).toEqual(["위 글", "아래 글"]);
    // 글자는 그대로이고 커서는 아래 글의 맨 앞에 있다
    expect(editor.state.selection.$from.parent.textContent).toBe("아래 글");
    expect(editor.state.selection.$from.parentOffset).toBe(0);
  });

  it("구분선이 아닌 곳의 Backspace는 그대로다", () => {
    setup(["가나", "다라"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    editor.commands.keyboardShortcut("Backspace");
    expect(blocks()).toEqual(["가나다라"]);
  });

  it("체크박스 문단은 구분선보다 체크박스 해제가 먼저다", () => {
    setup(["위 글"]);
    editor.commands.setContent({
      type: "doc",
      content: [
        { type: "horizontalRule" },
        { type: "paragraph", attrs: { checked: false, due: null }, content: [{ type: "text", text: "할 일" }] },
      ],
    });
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    editor.commands.keyboardShortcut("Backspace");
    expect(blocks()).toEqual(["---(구분선)", "할 일"]);
    expect(editor.state.doc.child(1).attrs.checked).toBeNull();
  });
});
