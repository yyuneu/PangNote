import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor, JSONContent } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";

import { createNoteEditor, plainText } from "./createEditor";

const text = (value: string, ...marks: string[]): JSONContent => ({ type: "text", text: value, marks: marks.map((type) => ({ type })) });
const line = (value?: string, attrs?: Record<string, unknown>): JSONContent => ({
  type: "paragraph",
  attrs,
  content: value ? [text(value)] : [],
});
const code = (value: string): JSONContent => ({ type: "codeBlock", content: [text(value)] });
const list = (...items: JSONContent[]): JSONContent => ({
  type: "bulletList",
  content: items.map((item) => ({ type: "listItem", content: [item] })),
});

describe("Tab으로 칸 띄우기", () => {
  let editor: Editor;

  function make(...content: JSONContent[]): void {
    const element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({ element, content: { type: "doc", content }, onUpdate: () => {}, onRequestDueDate: () => {} });
    vi.runOnlyPendingTimers();
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    editor.destroy();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  /** 키를 누른다. 편집기가 받아 브라우저의 기본 동작(포커스 이동)을 막았는지 돌려준다. */
  function press(key: string, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, ...init });
    editor.view.dom.dispatchEvent(event);
    return event.defaultPrevented;
  }
  const tab = (): boolean => press("Tab");
  const back = (): boolean => press("Tab", { shiftKey: true });
  const select = (from: number, to = from): void => void editor.commands.setTextSelection({ from, to });
  /** 글자를 찾아 그 앞에 커서를 둔다. */
  function caretAt(value: string): void {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.text?.includes(value)) found = pos + node.text.indexOf(value);
    });
    expect(found).toBeGreaterThan(0);
    select(found);
  }
  /** 줄마다 나눈 글이다. 문단이 아닌 블록으로 끝나는 메모에 편집기가 붙이는 빈 줄은 뺀다. */
  const lines = (): string[] => {
    const { doc } = editor.state;
    const all = plainText(doc.slice(0, doc.content.size)).split("\n");
    const added = doc.childCount > 1 && doc.child(doc.childCount - 2).type.name !== "paragraph" && all[all.length - 1] === "";
    return added ? all.slice(0, -1) : all;
  };
  const selected = (): string => {
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to, "\n");
  };

  it("커서 자리에 탭을 넣고 커서를 그 뒤에 둔다", () => {
    make(line("가나"));
    select(2);
    expect(tab()).toBe(true);
    expect(lines()).toEqual(["가\t나"]);
    expect(editor.state.selection.from).toBe(3);
  });

  it("빈 메모에서도 칸을 띄우고 Shift+Tab과 실행 취소로 되돌린다", () => {
    make(line());
    select(1);
    tab();
    tab();
    expect(lines()).toEqual(["\t\t"]);
    back();
    expect(lines()).toEqual(["\t"]);
    editor.commands.undo();
    editor.commands.undo();
    expect(lines()).toEqual([""]);
  });

  it("한 줄 안에서 글자를 골랐으면 지우지 않고 그 줄을 들여쓴다", () => {
    make(line("하나 둘"));
    select(4, 5);
    tab();
    expect(lines()).toEqual(["\t하나 둘"]);
    expect(selected()).toBe("둘");
  });

  it("고른 줄을 모두 들여쓰고 줄인다. 빈 줄과 끝만 걸친 줄은 그대로다", () => {
    make(line("하나"), line(), line("둘"), line("셋"));
    // 첫 줄의 맨 앞부터 넷째 줄의 맨 앞까지다.
    select(1, 10);
    tab();
    expect(lines()).toEqual(["\t하나", "", "\t둘", "셋"]);
    expect(selected()).toBe("\t하나\n\n\t둘\n");
    back();
    expect(lines()).toEqual(["하나", "", "둘", "셋"]);
  });

  it("끝에서 앞으로 골라도 고른 방향을 바꾸지 않는다", () => {
    make(line("하나"), line("둘"));
    select(6, 1);
    const { anchor, head } = editor.state.selection;
    tab();
    expect(lines()).toEqual(["\t하나", "\t둘"]);
    expect(Math.sign(editor.state.selection.anchor - editor.state.selection.head)).toBe(Math.sign(anchor - head));
  });

  it("전체를 고른 채로도 모든 줄을 들여쓴다", () => {
    make(line("하나"), list(line("둘")), code("a\nb"));
    editor.commands.selectAll();
    tab();
    expect(lines()).toEqual(["\t하나", "\t둘", "\ta", "\tb"]);
    back();
    expect(lines()).toEqual(["하나", "둘", "a", "b"]);
  });

  it("Shift+Tab은 커서가 줄 가운데 있어도 줄 앞의 빈칸을 한 칸 줄인다", () => {
    for (const [before, after] of [
      ["\t\t글", "\t글"],
      ["      글", "  글"],
      ["  글", "글"],
      ["  \t글", "글"],
      ["글\t끝", "글\t끝"],
    ]) {
      make(line(before));
      select(editor.state.doc.content.size - 1);
      expect(back()).toBe(true);
      expect(lines()).toEqual([after]);
      editor.destroy();
    }
    make(line());
  });

  it("코드 블록과 문단 안의 줄바꿈에서는 커서가 있는 줄만 줄인다", () => {
    make(code("\ta\n\tb"));
    caretAt("b");
    back();
    expect(lines()).toEqual(["\ta", "b"]);
    editor.destroy();
    make({ type: "paragraph", content: [text("\t하나"), { type: "hardBreak" }, text("\t둘")] });
    caretAt("둘");
    back();
    expect(lines()).toEqual(["\t하나", "둘"]);
  });

  it("줄 앞의 빈칸에는 서식을 넣지 않고, 이어서 치는 글자의 서식은 지킨다", () => {
    make({ type: "paragraph", content: [text("밑줄", "underline")] });
    select(1);
    tab();
    expect(editor.getHTML()).toContain("\t<u>밑줄</u>");
    editor.view.dispatch(editor.state.tr.insertText("글"));
    expect(editor.getHTML()).toContain("\t<u>글밑줄</u>");
  });

  it("체크박스와 마감일, 제목은 그대로 두고 글만 띄운다", () => {
    make(line("할 일", { checked: false, due: "2026-12-31" }), { type: "heading", attrs: { level: 2 }, content: [text("제목")] });
    select(1);
    tab();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ checked: false, due: "2026-12-31" });
    expect(lines()).toEqual(["\t할 일", "제목"]);
    caretAt("제목");
    tab();
    expect(editor.state.doc.child(1).type.name).toBe("heading");
    expect(lines()).toEqual(["\t할 일", "\t제목"]);
  });

  it("목록에서는 항목의 단계를 옮기고, 내릴 수 없는 첫 항목에서는 칸을 띄운다", () => {
    make(list(line("하나"), line("둘")));
    const flat = editor.getHTML();
    caretAt("둘");
    tab();
    expect(editor.state.doc.firstChild?.childCount).toBe(1);
    expect(lines()).toEqual(["하나", "둘"]);
    back();
    expect(editor.getHTML()).toBe(flat);
    caretAt("하나");
    tab();
    expect(lines()).toEqual(["\t하나", "둘"]);
    back();
    expect(editor.getHTML()).toBe(flat);
  });

  it("목록 안의 코드 블록에서는 코드를 들여쓴다", () => {
    make({
      type: "bulletList",
      content: [
        { type: "listItem", content: [line("하나")] },
        { type: "listItem", content: [line("둘"), code("a")] },
      ],
    });
    caretAt("a");
    expect(editor.state.selection.$from.parent.type.name).toBe("codeBlock");
    tab();
    expect(editor.state.doc.firstChild?.childCount).toBe(2);
    expect(lines()).toEqual(["하나", "둘", "\ta"]);
    back();
    back();
    expect(editor.state.doc.firstChild?.childCount).toBe(2);
    expect(lines()).toEqual(["하나", "둘", "a"]);
  });

  it("목록에서 글 앞에 쳐 둔 공백은 두고 단계를 먼저 올린다", () => {
    make(list(line("하나"), line("  둘")));
    const flat = editor.getHTML();
    caretAt("둘");
    tab();
    back();
    expect(editor.getHTML()).toBe(flat);
  });

  it("Shift+Tab을 눌러도 켜 둔 서식이 꺼지지 않는다", () => {
    make(line());
    select(1);
    editor.commands.toggleBold();
    tab();
    back();
    editor.view.dispatch(editor.state.tr.insertText("글"));
    expect(editor.getHTML()).toContain("<strong>글</strong>");
  });

  it("코드 블록의 일부를 골라도 고른 줄만 바꾸고 고른 글자를 지킨다", () => {
    make(code("a\n\nbc\n\td\ne"));
    // b의 뒤부터 d의 뒤까지, 그리고 그 반대 방향이다.
    for (const [anchor, head] of [[5, 9], [9, 5]]) {
      select(anchor, head);
      const before = selected();
      expect(before).toBe("c\n\td");
      tab();
      expect(lines()).toEqual(["a", "", "\tbc", "\t\td", "e"]);
      expect(selected()).toBe("c\n\t\td");
      back();
      expect(lines()).toEqual(["a", "", "bc", "\td", "e"]);
      expect(selected()).toBe(before);
    }
    editor.destroy();
    make(code("\t"));
    select(2);
    back();
    expect(editor.state.doc.firstChild?.type.name).toBe("codeBlock");
    expect(editor.state.doc.firstChild?.textContent).toBe("");
    expect(editor.state.selection.from).toBe(1);
  });

  it("코드 블록은 줄이 많아도 한 번에 바꾸고 한 번에 되돌린다", () => {
    const source = Array.from({ length: 3000 }, (_, index) => `line ${index}`).join("\n");
    make(code(source));
    editor.commands.selectAll();
    let steps = 0;
    editor.on("transaction", ({ transaction }) => (steps += transaction.steps.length));
    tab();
    expect(steps).toBe(1);
    expect(editor.state.doc.firstChild?.textContent).toBe(source.replace(/^/gm, "\t"));
    editor.commands.undo();
    expect(editor.state.doc.firstChild?.textContent).toBe(source);
  });

  it("구분선을 고른 채로 누르면 아무것도 바꾸지 않고 포커스도 옮기지 않는다", () => {
    make(line("위"), { type: "horizontalRule" }, line("아래"));
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)));
    const before = editor.getHTML();
    expect(tab()).toBe(true);
    expect(back()).toBe(true);
    expect(editor.getHTML()).toBe(before);
  });

  it("Esc 다음의 Tab은 포커스를 옮기게 두고, 다른 키를 누르거나 시간이 지나면 다시 칸을 띄운다", () => {
    make(line("글"));
    select(1);
    press("Escape");
    expect(tab()).toBe(false);
    expect(lines()).toEqual(["글"]);
    press("Escape");
    press("a");
    expect(tab()).toBe(true);
    press("Escape");
    vi.advanceTimersByTime(3000);
    expect(tab()).toBe(true);
    expect(lines()).toEqual(["\t\t글"]);
  });

  it("읽기 전용 메모에서는 Tab을 받지 않는다", () => {
    make(line("글"));
    select(1);
    editor.setEditable(false);
    expect(tab()).toBe(false);
    expect(lines()).toEqual(["글"]);
  });

  it("띄운 칸은 저장한 내용을 다시 열어도, 복사해 붙여도 남는다", () => {
    make(line("하나"));
    select(1);
    tab();
    const saved = JSON.parse(JSON.stringify(editor.getJSON())) as JSONContent;
    editor.commands.selectAll();
    const { dom, text: copied } = editor.view.serializeForClipboard(editor.state.selection.content());
    expect(copied).toBe("\t하나");
    editor.destroy();
    make(...(saved.content ?? []), line());
    expect(lines()).toEqual(["\t하나", ""]);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.view.pasteHTML(dom.innerHTML, new Event("paste") as ClipboardEvent);
    expect(lines()).toEqual(["\t하나", "\t하나"]);
  });
});
