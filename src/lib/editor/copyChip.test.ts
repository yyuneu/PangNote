import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { previewBlocks } from "../ui/docPreview";
import { removedChips } from "./chipLeave";
import { COPIED_MILLISECONDS, COPY_TEXT_LIMIT, copyChipsIn, toggleCopyChip, type CopyChipOptions } from "./copyChip";
import { createNoteEditor } from "./createEditor";

describe("클릭 복사", () => {
  let editor: Editor;
  let element: HTMLElement;

  function setup(content: object[], copyChip: Partial<CopyChipOptions> = {}): void {
    element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({
      element,
      content: { type: "doc", content },
      onUpdate: () => {},
      onRequestDueDate: () => {},
      copyChip,
    });
  }

  const line = (...content: object[]) => ({ type: "paragraph", content });
  const text = (value: string, marks?: object[]) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
  const chip = (value: string) => ({ type: "copyChip", attrs: { text: value } });
  const inline = () => {
    const values: string[] = [];
    editor.state.doc.firstChild?.forEach((node) => values.push(node.text ?? String(node.attrs.text)));
    return values;
  };

  afterEach(() => {
    editor.destroy();
    element.remove();
    vi.useRealTimers();
  });

  it("고른 글자를 바꾸고 앞뒤 공백은 밖에 남긴다", () => {
    setup([line(text("코드: PANG-2026 확인"))]);
    editor.commands.setTextSelection({ from: 4, to: 15 });
    expect(toggleCopyChip(editor)).toBeNull();
    expect(inline()).toEqual(["코드: ", "PANG-2026", " 확인"]);
    expect(editor.getText()).toBe("코드: PANG-2026 확인");
  });

  it("문단의 끝이면 공백을 두어 바로 이어 쓸 수 있다", () => {
    setup([line(text("코드: A1"))]);
    editor.commands.setTextSelection({ from: 5, to: 7 });
    toggleCopyChip(editor);
    editor.commands.insertContent("끝");
    expect(inline()).toEqual(["코드: ", "A1", " 끝"]);
  });

  it("서식은 남기고 웹 링크는 이어받지 않는다", () => {
    setup([line(text("A1", [{ type: "bold" }, { type: "link", attrs: { href: "https://example.com" } }]))]);
    editor.commands.setTextSelection({ from: 1, to: 3 });
    toggleCopyChip(editor);
    expect(editor.state.doc.nodeAt(1)?.marks.map((mark) => mark.type.name)).toEqual(["bold"]);
  });

  it("다시 누르면 글자로 되돌리고, 실행 취소로 되살린다", () => {
    setup([line(text("가 "), chip("A1"), text(" 나"))]);
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(toggleCopyChip(editor)).toBeNull();
    expect(inline()).toEqual(["가 A1 나"]);
    editor.commands.undo();
    expect(inline()).toEqual(["가 ", "A1", " 나"]);
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)));
    toggleCopyChip(editor);
    expect(inline()).toEqual(["가 A1 나"]);
  });

  it("고른 글자가 없으면 커서가 놓인 낱말을 바꾸고, 바로 다시 누르면 되돌린다", () => {
    setup([line(text("메일: (a.b@c.com), 확인"))]);
    editor.commands.setTextSelection(8);
    expect(toggleCopyChip(editor)).toBeNull();
    expect(inline()).toEqual(["메일: (", "a.b@c.com", "), 확인"]);
    toggleCopyChip(editor);
    expect(inline()).toEqual(["메일: (a.b@c.com), 확인"]);
    // 다음 낱말이 이어져도 방금 만든 것을 되돌린다.
    editor.commands.setTextSelection(2);
    toggleCopyChip(editor);
    expect(inline()).toEqual(["메일", ": (a.b@c.com), 확인"]);
    toggleCopyChip(editor);
    // 문단의 끝에서는 공백 다음에 커서가 있다.
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize - 1);
    toggleCopyChip(editor);
    expect(inline()).toEqual(["메일: (a.b@c.com), ", "확인", " "]);
    expect(copyChipsIn(editor.state)).toHaveLength(1);
    toggleCopyChip(editor);
    expect(inline()).toEqual(["메일: (a.b@c.com), 확인 "]);
  });

  it("부호로 끝나거나 시작하는 값은 부호까지 바꾸고, 낱말을 감싼 괄호와 끝의 쉼표와 쌍점은 뺀다", () => {
    const cases: [line: string, value: string][] = [
      ["test1value!", "test1value!"],
      ["test1value?!", "test1value?!"],
      ["!@test#1$", "!@test#1$"],
      ["v1.2.", "v1.2."],
      ["a(b)", "a(b)"],
      ["(a)b)", "a)b"],
      ["(a)(b)", "a)(b"],
      ['"test!",', "test!"],
      ["[(test!)].", "test!"],
      ["(test", "(test"],
      ["test)", "test)"],
      ["test!,", "test!"],
    ];
    for (const [value, chip] of cases) {
      setup([line(text(value))]);
      // 낱말의 앞, 안, 끝 어디에 커서가 있어도 같다.
      for (const at of [1, 3, value.length + 1]) {
        editor.commands.setTextSelection(at);
        expect(toggleCopyChip(editor)).toBeNull();
        expect(editor.state.doc.firstChild!.textContent.length).toBeLessThan(value.length);
        expect(inline()).toContain(chip);
        toggleCopyChip(editor);
      }
      editor.destroy();
    }
  });

  it("커서 옆에 낱말이 없으면 바꾸지 않는다", () => {
    setup([line(text("가  나 ...")), line(text(" "))]);
    for (const at of [3, 8, 11, 12]) {
      editor.commands.setTextSelection(at);
      expect(toggleCopyChip(editor)).toBe("empty");
    }
  });

  it("바꿀 수 없는 범위는 문서를 바꾸지 않고 이유를 알린다", () => {
    const long = "가".repeat(COPY_TEXT_LIMIT + 1);
    setup([line(text("첫"), { type: "hardBreak" }, text("둘")), line(text("셋  ")), line(text(long)), { type: "codeBlock", content: [text("code")] }]);
    // 첫 변경 때 문서 끝에 빈 문단이 붙으므로 그 뒤의 문서와 비교한다.
    editor.commands.setTextSelection(1);
    const before = JSON.stringify(editor.getJSON());
    const pick = (from: number, to: number) => {
      editor.commands.setTextSelection({ from, to });
      return toggleCopyChip(editor);
    };
    expect(pick(7, 9)).toBe("empty");
    expect(pick(1, 4)).toBe("line");
    expect(pick(1, 7)).toBe("line");
    expect(pick(11, 11 + long.length)).toBe("long");
    const code = 11 + long.length + 2;
    expect(editor.state.doc.resolve(code).parent.type.name).toBe("codeBlock");
    expect(pick(code, code + 4)).toBe("line");
    expect(JSON.stringify(editor.getJSON())).toBe(before);
  });

  it("누르면 복사하고, 복사했을 때만 잠깐 체크로 바뀐다", async () => {
    vi.useFakeTimers();
    const onCopy = vi.fn<(value: string) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
    setup([line(chip("A1"))], { onCopy });
    const dom = element.querySelector<HTMLElement>(".pn-copychip")!;
    dom.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(onCopy).toHaveBeenCalledWith("A1");
    expect(dom.classList.contains("copied")).toBe(false);
    dom.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(dom.classList.contains("copied")).toBe(true);
    await vi.advanceTimersByTimeAsync(COPIED_MILLISECONDS);
    expect(dom.classList.contains("copied")).toBe(false);
  });

  it("HTML로 복사하고 붙여넣어도 그대로이고, 글자가 없는 것은 받지 않는다", () => {
    setup([line(chip('A"1<b>'))]);
    const html = editor.getHTML();
    editor.commands.setContent(html);
    expect(inline()).toEqual(['A"1<b>']);
    editor.commands.selectAll();
    editor.view.pasteHTML('<p>가<span data-copy-chip data-text=" ">나</span></p>', new Event("paste") as ClipboardEvent);
    expect(inline()).toEqual(["가나"]);
  });

  it("값 안의 연속된 공백과 탭을 그대로 두고, 되돌리거나 HTML로 옮겨도 남는다", () => {
    const value = "A  B\tC\u00a0D";
    setup([line(text(value))]);
    editor.commands.setTextSelection({ from: 1, to: 1 + value.length });
    expect(toggleCopyChip(editor)).toBeNull();
    expect(inline()).toEqual([value, " "]);
    editor.commands.setContent(editor.getHTML());
    expect(editor.state.doc.nodeAt(1)?.attrs.text).toBe(value);
    editor.commands.setTextSelection(2);
    toggleCopyChip(editor);
    expect(editor.state.doc.firstChild?.textContent.startsWith(value)).toBe(true);
    // 여러 줄인 값은 한 줄로 만든다.
    editor.commands.selectAll();
    editor.view.pasteHTML('<p><span data-copy-chip data-text="가\r\n나">가</span></p>', new Event("paste") as ClipboardEvent);
    expect(inline()).toEqual(["가 나"]);
  });

  describe("지우는 키", () => {
    const press = (key: string): void => {
      editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    };

    it("뒤에서 Backspace를 누르면 먼저 글자로 되돌리고 커서를 글자 뒤에 둔다", () => {
      setup([line(text("값 "), chip("A1!"), text(" 끝"))]);
      editor.commands.setTextSelection(4);
      press("Backspace");
      expect(inline()).toEqual(["값 A1! 끝"]);
      expect(editor.state.selection.empty).toBe(true);
      expect(editor.state.selection.from).toBe(6);
      expect(removedChips(editor.state.tr)).toEqual([]);
    });

    it("앞에서 Delete를 누르면 먼저 글자로 되돌리고 커서를 글자 앞에 둔다", () => {
      setup([line(text("값 "), chip("A1"), text(" 끝"))]);
      editor.commands.setTextSelection(3);
      press("Delete");
      expect(inline()).toEqual(["값 A1 끝"]);
      expect(editor.state.selection.from).toBe(3);
    });

    it("고른 클릭 복사도 먼저 글자로 되돌린다", () => {
      setup([line(text("값 "), chip("A1"))]);
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)));
      press("Backspace");
      expect(inline()).toEqual(["값 A1"]);
    });

    it("떨어져 있으면 관여하지 않고, 되돌리기 한 번에 알약으로 돌아온다", () => {
      setup([line(text("값 "), chip("A1"), text(" 끝"))]);
      editor.commands.setTextSelection(7);
      press("Backspace");
      expect(inline()).toEqual(["값 ", "A1", " 끝"]);
      editor.commands.setTextSelection(4);
      press("Backspace");
      editor.commands.undo();
      expect(inline()).toEqual(["값 ", "A1", " 끝"]);
    });
  });

  it("지운 것으로 세고, 읽기 전용 미리보기에는 글자로 보인다", () => {
    setup([line(text("가"), chip("A1"))]);
    expect(removedChips(editor.state.tr.delete(2, 3))).toEqual([2]);
    expect(previewBlocks(JSON.stringify(editor.getJSON()))[0].text).toBe("가A1");
  });
});

describe("코드 블록이 되는 문단의 클릭 복사와 파일 링크", () => {
  let editor: Editor;

  const text = (value: string) => ({ type: "text", text: value });
  const chip = (value: string) => ({ type: "copyChip", attrs: { text: value } });
  const file = { type: "fileLink", attrs: { path: "C:\\문서\\견적서.pdf", name: "견적서", kind: "file" } };
  const line = (...content: object[]) => ({ type: "paragraph", content });
  const code = (value: string) => ({ type: "codeBlock", content: [text(value)] });

  function setup(content: object[], at: number | { from: number; to: number }): void {
    const element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({ element, content: { type: "doc", content }, onUpdate: () => {}, onRequestDueDate: () => {} });
    vi.runOnlyPendingTimers();
    editor.commands.setTextSelection(at);
  }

  /** 블록마다 종류와 글자다. 클릭 복사와 파일 링크는 괄호로 감싼다. */
  function blocks(): string[] {
    const found: string[] = [];
    editor.state.doc.descendants((node) => {
      if (!node.isTextblock) return;
      let value = "";
      node.forEach((child) => (value += child.text ?? `[${String(child.attrs.text ?? child.attrs.path ?? "")}]`));
      if (value !== "") found.push(`${node.type.name}:${value}`);
    });
    return found;
  }

  function press(key: string, init: KeyboardEventInit = {}): void {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, ...init });
    editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event));
  }

  function type(value: string): void {
    for (const char of value) {
      const { from, to } = editor.state.selection;
      const insert = () => editor.state.tr.insertText(char, from, to);
      if (!editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, char, insert))) {
        editor.view.dispatch(insert());
      }
    }
  }

  /** 커서의 앞에 있는 글자다. */
  function beforeCursor(): string {
    const { parent, parentOffset } = editor.state.selection.$head;
    return parent.textBetween(0, parentOffset);
  }

  /** 실행 취소 한 번으로 `before`로 돌아가고, 다시 실행해도 글자가 겹치지 않는지 확인한다. */
  function undoRedo(before: string[]): void {
    const after = blocks();
    editor.commands.undo();
    expect(blocks()).toEqual(before);
    editor.commands.redo();
    expect(blocks()).toEqual(after);
    editor.commands.undo();
    expect(blocks()).toEqual(before);
    editor.commands.redo();
  }

  const mixed = [text("계좌 "), chip("110-123"), chip("A1"), text(" 농협 "), file];
  const PLAIN = "계좌 110-123A1 농협 C:\\문서\\견적서.pdf";

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    editor.destroy();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("단축키로 바꾸면 값과 경로가 글자로 남는다", () => {
    for (const block of [line(...mixed), { type: "heading", attrs: { level: 1 }, content: mixed }]) {
      setup([block], 5);
      const before = blocks();
      press("c", { ctrlKey: true, altKey: true });
      expect(blocks()).toEqual([`codeBlock:${PLAIN}`]);
      // 두 값의 사이에 있던 커서는 그 사이에 남는다.
      expect(beforeCursor()).toBe("계좌 110-123");
      undoRedo(before);
      editor.destroy();
    }
  });

  it("여러 문단을 골라 바꿔도 값이 제자리에 남는다", () => {
    setup([line(chip("A"), chip("B")), line(chip("C"), text("끝"), chip("D"))], { from: 1, to: 8 });
    const before = blocks();
    press("c", { ctrlKey: true, altKey: true });
    expect(blocks()).toEqual(["codeBlock:AB", "codeBlock:C끝D"]);
    undoRedo(before);
  });

  it("```를 쳐서 바꿔도 값이 남고 커서는 값의 앞에 있다", () => {
    for (const finish of [() => type(" "), () => press("Enter")]) {
      setup([line(chip("110"), text(" 농협 "), file)], 1);
      type("```");
      finish();
      expect(blocks()).toEqual(["codeBlock:110 농협 C:\\문서\\견적서.pdf"]);
      expect(beforeCursor()).toBe("");
      editor.commands.undo();
      expect(blocks()[0]).toContain("[110] 농협 [C:\\문서\\견적서.pdf]");
      editor.destroy();
    }
  });

  it("코드 블록과 맞닿은 줄을 Backspace나 Delete로 합쳐도 값이 남는다", () => {
    for (const [key, at] of [["Backspace", 5], ["Delete", 3]] as const) {
      for (const content of [mixed, mixed.slice(1)]) {
        setup([code("ab"), line(...content), line(text("끝"))], at);
        const before = blocks();
        press(key);
        const joined = content === mixed ? PLAIN : PLAIN.slice(3);
        expect(blocks()).toEqual([`codeBlock:ab${joined}`, "paragraph:끝"]);
        expect(beforeCursor()).toBe("ab");
        undoRedo(before);
        editor.destroy();
      }
    }
  });

  it("체크박스나 마감일이 있는 문단은 바꾸지 않고 값도 그대로다", () => {
    setup([{ ...line(...mixed), attrs: { checked: false } }], 1);
    const before = blocks();
    press("c", { ctrlKey: true, altKey: true });
    expect(blocks()).toEqual(before);
  });

  it("고른 범위를 지우거나 붙여넣어 코드 블록과 맞닿아도 고르지 않은 값은 남는다", () => {
    const paste = (html: string) => editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
    const actions = [
      () => press("Backspace"),
      () => type("x"),
      () => paste("<p>x</p>"),
      () => paste("<pre><code>x</code></pre>"),
      () => paste("<pre><code>x</code></pre><p>y</p>"),
    ];
    for (const [index, run] of actions.entries()) {
      setup([code("ab"), line(chip("지움"), text("가"), chip("남음"), file)], { from: 2, to: 6 });
      run();
      const after = blocks().join("\n");
      expect(after.split("남음"), `${index}`).toHaveLength(2);
      expect(after, `${index}`).toContain("견적서.pdf");
      expect(after, `${index}`).not.toContain("지움");
      editor.destroy();
      // 코드 블록을 값이 있는 문단에 붙여넣는다.
      for (const at of [1, 2, 3]) {
        setup([line(chip("남음"), text("가"), file)], at);
        run();
        if (index > 0) expect(blocks().join("\n"), `${index} ${at}`).toContain("남음");
        expect(blocks().join("\n"), `${index} ${at}`).toContain("견적서.pdf");
        editor.destroy();
      }
    }
    setup([code("ab")], 2);
    paste('<p>가<span data-copy-chip data-text="남음">남음</span>나</p>');
    expect(blocks().join("\n")).toContain("남음");
  });

  it("문단에서 지운 값은 되살리지 않는다", () => {
    setup([line(text("가"), chip("A1")), code("ab")], 3);
    press("Backspace");
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 2)).deleteSelection());
    expect(blocks()).toEqual(["paragraph:가", "codeBlock:ab"]);
  });
});
