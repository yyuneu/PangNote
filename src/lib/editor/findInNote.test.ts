import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNoteEditor } from "./createEditor";
import { FIND_LIMIT, RESCAN_MILLISECONDS, findState, setFindQuery, stepFind } from "./findInNote";

describe("메모 안에서 찾기", () => {
  let editor: Editor;
  let element: HTMLElement;
  const onUpdate = vi.fn();

  const text = (value: string, marks?: object[]) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
  const line = (...content: object[]) => ({ type: "paragraph", content });

  function setup(...content: object[]): void {
    element = document.createElement("div");
    document.body.append(element);
    editor = createNoteEditor({ element, content: { type: "doc", content }, onUpdate, onRequestDueDate: () => {} });
  }

  const found = () => findState(editor.state);
  const words = () => found().matches.map(({ from, to }) => editor.state.doc.textBetween(from, to));

  beforeEach(() => {
    vi.useFakeTimers();
    onUpdate.mockClear();
  });
  afterEach(() => {
    editor.destroy();
    element.remove();
    vi.useRealTimers();
  });

  it("대소문자를 가리지 않고, 서식이 나뉜 글자와 줄바꿈 뒤의 글자도 찾는다", () => {
    setup(line(text("Pang"), text("Note", [{ type: "bold" }]), { type: "hardBreak" }, text("pangnote 끝")));
    setFindQuery(editor.view, "pangNOTE");
    expect(words()).toEqual(["PangNote", "pangnote"]);
    expect(element.querySelector(".pn-find-current")?.textContent).toBe("Pang");
  });

  it("커서 뒤의 첫 결과부터 보고 끝에서 처음으로 돌아간다", () => {
    setup(line(text("회의 하나")), line(text("회의 둘")), line(text("회의 셋")));
    editor.commands.setTextSelection(8);
    setFindQuery(editor.view, "회의");
    expect(found().index).toBe(1);
    stepFind(editor.view, 1);
    stepFind(editor.view, 1);
    expect(found().index).toBe(0);
    stepFind(editor.view, -1);
    expect(found().index).toBe(2);
    expect(element.querySelectorAll(".pn-find")).toHaveLength(3);
    expect(element.querySelectorAll(".pn-find-current")).toHaveLength(1);
  });

  it("클릭 복사와 파일 링크는 덩어리 전체를 표시한다", () => {
    setup(
      line(
        text("코드 "),
        { type: "copyChip", attrs: { text: "PANG-2026" } },
        { type: "fileLink", attrs: { path: "D:\\pang.txt", name: "pang.txt", kind: "file" } },
        text(" pang"),
      ),
    );
    setFindQuery(editor.view, "pang");
    expect(found().matches.map((match) => match.chip)).toEqual([true, true, false]);
    expect(element.querySelector(".pn-copychip")?.classList.contains("pn-find-current")).toBe(true);
    setFindQuery(editor.view, "");
    expect(element.querySelector(".pn-find")).toBeNull();
    expect(element.querySelector(".pn-copychip")).not.toBeNull();
  });

  it("문서를 바꾸지 않고 저장도 부르지 않는다", () => {
    setup(line(text("회의")));
    const before = editor.state.doc;
    setFindQuery(editor.view, "회의");
    stepFind(editor.view, 1);
    setFindQuery(editor.view, "");
    expect(editor.state.doc).toBe(before);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(editor.can().undo()).toBe(false);
  });

  it("글을 고치면 표시를 함께 옮기고, 입력이 멈춘 뒤에 다시 찾는다", () => {
    setup(line(text("회의 회의")));
    setFindQuery(editor.view, "회의");
    stepFind(editor.view, 1);
    editor.commands.insertContentAt(1, "회의 ");
    expect(words()).toEqual(["회의", "회의"]);
    vi.advanceTimersByTime(RESCAN_MILLISECONDS);
    expect(words()).toEqual(["회의", "회의", "회의"]);
    expect(found().index).toBe(2);
    editor.commands.setTextSelection({ from: 4, to: 10 });
    editor.commands.deleteSelection();
    vi.advanceTimersByTime(RESCAN_MILLISECONDS);
    expect(words()).toEqual(["회의"]);
    expect(found().index).toBe(0);
  });

  it("결과는 한도까지만 표시하고, 없는 글자는 결과가 없다", () => {
    setup(line(text("가".repeat(FIND_LIMIT + 5))));
    setFindQuery(editor.view, "가");
    expect(found().matches).toHaveLength(FIND_LIMIT);
    setFindQuery(editor.view, "없음");
    expect(found()).toMatchObject({ matches: [], index: -1 });
    stepFind(editor.view, 1);
    expect(found().index).toBe(-1);
  });
});
