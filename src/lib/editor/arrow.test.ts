import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { removedArrows, restoredSource } from "./arrow";
import { createNoteEditor } from "./createEditor";

let editor: Editor;

function setup(content: object[]): void {
  const element = document.createElement("div");
  document.body.append(element);
  editor = createNoteEditor({
    element,
    content: { type: "doc", content },
    onUpdate: () => {},
    onRequestDueDate: () => {},
  });
  vi.runOnlyPendingTimers();
}

const paragraph = (text: string, marks?: object[]): object => ({
  type: "paragraph",
  content: text ? [{ type: "text", text, marks }] : undefined,
});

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

const text = (): string => editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n");

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  editor?.destroy();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("화살표", () => {
  it("->를 치면 화살표로 바뀌고 커서는 그 뒤에 있다", () => {
    setup([paragraph("가 ")]);
    editor.commands.focus("end");
    type("-> 나");
    expect(text()).toBe("가 → 나");
  });

  it("바꾼 직후에 Backspace를 누르면 ->로 돌아가고, 한 번 더 누르면 글자를 지운다", () => {
    setup([paragraph("가 ")]);
    editor.commands.focus("end");
    type("->");
    editor.commands.keyboardShortcut("Backspace");
    expect(text()).toBe("가 ->");
    // 되돌린 글자는 다시 바뀌지 않는다.
    type(" 나");
    expect(text()).toBe("가 -> 나");
  });

  it("실행 취소하면 > 를 치기 전으로 돌아간다", () => {
    setup([paragraph("")]);
    editor.commands.focus("end");
    type("가-");
    type(">");
    expect(text()).toBe("가→");
    editor.commands.undo();
    expect(text()).not.toContain("→");
    editor.commands.redo();
    expect(text()).toBe("가→");
  });

  it("코드와 코드 블록 안에서는 바꾸지 않는다", () => {
    setup([paragraph("코드", [{ type: "code" }]), { type: "codeBlock", content: [{ type: "text", text: "a" }] }]);
    editor.commands.setTextSelection(3);
    type("->");
    // 코드 블록의 끝이다. 문단(4) 다음에 블록이 열리고(1) 글자 하나가 있다.
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 2);
    type("->");
    expect(editor.state.doc.child(0).textContent).toBe("코드->");
    expect(editor.state.doc.child(1).textContent).toBe("a->");
  });

  it("줄의 처음에서도 바뀌고 구분선과 목록의 입력 규칙은 그대로다", () => {
    setup([paragraph(""), paragraph(""), paragraph("")]);
    editor.commands.setTextSelection(1);
    type("->");
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    type("---");
    editor.commands.focus("end");
    type("- 목록");
    const names: string[] = [];
    editor.state.doc.forEach((node) => names.push(node.type.name));
    expect(names.filter((name) => name !== "paragraph")).toEqual(["horizontalRule", "bulletList"]);
    expect(editor.state.doc.child(0).textContent).toBe("→");
  });

  it("글자의 서식을 이어받는다", () => {
    setup([paragraph("굵게 ", [{ type: "bold" }])]);
    editor.commands.focus("end");
    type("->");
    expect(editor.getHTML()).toContain("<strong>굵게 →</strong>");
  });
});

describe("화살표의 움직임에 쓰는 판정", () => {
  it("지운 화살표의 자리를 찾는다. 글을 넣는 변경과 여러 문단을 지우는 변경은 세지 않는다", () => {
    setup([paragraph("가→나→다"), paragraph("라→")]);
    const { state } = editor;
    expect(removedArrows(state.tr.delete(2, 3))).toEqual([2]);
    expect(removedArrows(state.tr.delete(1, 6))).toEqual([2, 4]);
    expect(removedArrows(state.tr.delete(3, 4))).toEqual([]);
    expect(removedArrows(state.tr.insertText("x", 2, 3))).toEqual([]);
    expect(removedArrows(state.tr.delete(2, 9))).toEqual([]);
  });

  it("->로 되돌린 변경만 알아본다", () => {
    setup([paragraph("가 ")]);
    editor.commands.focus("end");
    type("->");
    const seen: ({ from: number; to: number } | null)[] = [];
    editor.on("transaction", ({ transaction }) => seen.push(restoredSource(transaction)));
    editor.commands.keyboardShortcut("Backspace");
    expect(seen).toEqual([{ from: 3, to: 5 }]);
    expect(restoredSource(editor.state.tr.insertText("x", 3, 4))).toBeNull();
    expect(restoredSource(editor.state.tr.delete(3, 4))).toBeNull();
  });
});

describe("조합이 끝난 뒤", () => {
  it("커서 앞에 이미 있던 ->는 바꾸지 않는다", () => {
    setup([paragraph("a->")]);
    editor.commands.setTextSelection(4);
    editor.view.dom.dispatchEvent(new Event("compositionend"));
    vi.runOnlyPendingTimers();
    expect(text()).toBe("a->");
  });
});
