import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  it("지운 것으로 세고, 읽기 전용 미리보기에는 글자로 보인다", () => {
    setup([line(text("가"), chip("A1"))]);
    expect(removedChips(editor.state.tr.delete(2, 3))).toEqual([2]);
    expect(previewBlocks(JSON.stringify(editor.getJSON()))[0].text).toBe("가A1");
  });
});
