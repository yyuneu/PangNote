import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor, JSONContent } from "@tiptap/core";

import { createNoteEditor } from "./createEditor";
import { applyTaskPatch } from "./taskPatch";

describe("캘린더의 변경을 편집 중인 문서에 적용한다", () => {
  let editors: Editor[] = [];
  let updates = 0;

  function make(content: JSONContent[]): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = createNoteEditor({
      element,
      content: { type: "doc", content },
      onUpdate: () => (updates += 1),
      onRequestDueDate: () => {},
    });
    vi.runOnlyPendingTimers();
    editors.push(editor);
    updates = 0;
    return editor;
  }

  function task(id: string, checked: boolean | null, due: string | null, text: string): JSONContent {
    return { type: "paragraph", attrs: { id, checked, due }, content: [{ type: "text", text }] };
  }

  /** 문서의 블록이다. 확인에 필요한 모양만 본다. */
  interface Block {
    attrs?: Record<string, unknown>;
    content?: Block[];
    text?: string;
  }

  function blocks(editor: Editor): Block[] {
    return (editor.getJSON() as Block).content ?? [];
  }

  function attrs(editor: Editor, index: number): Record<string, unknown> {
    return blocks(editor)[index].attrs ?? {};
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const editor of editors) editor.destroy();
    editors = [];
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("완료 여부를 바꾸고 같은 변경을 다시 받으면 그대로 둔다", () => {
    const editor = make([task("a", false, "2026-12-18", "콘텐츠 정리"), task("b", false, "2026-12-20", "교정")]);
    const patch = { noteId: "n", blockId: "a", change: { type: "done", done: true } } as const;

    expect(applyTaskPatch(editor, patch)).toBe(true);
    expect(attrs(editor, 0).checked).toBe(true);
    expect(attrs(editor, 0).due).toBe("2026-12-18");
    expect(attrs(editor, 1).checked).toBe(false);
    expect(updates).toBe(1);

    expect(applyTaskPatch(editor, patch)).toBe(false);
    expect(updates).toBe(1);
  });

  it("마감일을 바꾸거나 지워도 글자와 체크박스는 그대로다", () => {
    const editor = make([task("a", false, "2026-12-18", "콘텐츠 정리")]);

    expect(applyTaskPatch(editor, { noteId: "n", blockId: "a", change: { type: "due", due: "2026-12-24" } })).toBe(true);
    expect(attrs(editor, 0)).toMatchObject({ id: "a", checked: false, due: "2026-12-24" });

    expect(applyTaskPatch(editor, { noteId: "n", blockId: "a", change: { type: "due", due: null } })).toBe(true);
    expect(attrs(editor, 0)).toMatchObject({ id: "a", checked: false, due: null });
    expect(editor.getText()).toBe("콘텐츠 정리");
  });

  it("목록 안의 문단도 찾는다", () => {
    const editor = make([
      { type: "bulletList", content: [{ type: "listItem", content: [task("a", false, "2026-12-18", "목록 안")] }] },
    ]);
    expect(applyTaskPatch(editor, { noteId: "n", blockId: "a", change: { type: "done", done: true } })).toBe(true);
    expect(blocks(editor)[0].content?.[0].content?.[0].attrs?.checked).toBe(true);
  });

  it("편집기에서 지운 문단의 변경은 무시한다", () => {
    const editor = make([task("a", false, "2026-12-18", "콘텐츠 정리")]);
    expect(applyTaskPatch(editor, { noteId: "n", blockId: "없는 문단", change: { type: "done", done: true } })).toBe(false);
    expect(updates).toBe(0);
  });

  it("더한 할 일은 문서의 끝에 넣고 식별자를 그대로 쓴다", () => {
    const editor = make([task("a", null, null, "첫 줄")]);
    const patch = { noteId: "n", blockId: "new", change: { type: "append", title: "발표 준비", due: "2026-12-07" } } as const;

    expect(applyTaskPatch(editor, patch)).toBe(true);
    const content = blocks(editor);
    expect(content).toHaveLength(2);
    expect(content[1].attrs).toMatchObject({ id: "new", checked: false, due: "2026-12-07" });
    expect(content[1].content?.[0].text).toBe("발표 준비");

    // 같은 변경을 다시 받아도 한 번만 들어간다.
    expect(applyTaskPatch(editor, patch)).toBe(false);
    expect(blocks(editor)).toHaveLength(2);
  });

  it("빈 문단 하나뿐인 메모는 그 문단을 할 일로 바꾼다", () => {
    const editor = make([{ type: "paragraph" }]);
    expect(
      applyTaskPatch(editor, { noteId: "n", blockId: "new", change: { type: "append", title: "콘텐츠 정리", due: "2026-12-18" } }),
    ).toBe(true);
    const content = blocks(editor);
    expect(content).toHaveLength(1);
    expect(content[0].attrs).toMatchObject({ id: "new", checked: false, due: "2026-12-18" });
  });

  it("마감일만 있는 빈 문단은 남기고 그 아래에 더한다", () => {
    const changes = [
      { type: "append", title: "할 일", due: "2026-12-20" },
      { type: "text", lines: ["세네카 계산"] },
    ] as const;
    for (const change of changes) {
      const editor = make([{ type: "paragraph", attrs: { id: "a", checked: null, due: "2026-12-18" } }]);
      const copied = change.type === "text" ? { ...change, lines: [...change.lines] } : change;
      expect(applyTaskPatch(editor, { noteId: "n", blockId: "new", change: copied })).toBe(true);
      expect(blocks(editor)).toHaveLength(2);
      expect(attrs(editor, 0)).toMatchObject({ id: "a", checked: null, due: "2026-12-18" });
      expect(attrs(editor, 1).id).toBe("new");
    }
  });

  it("더한 글은 줄바꿈으로 나눈 일반 문단 하나로 끝에 넣는다", () => {
    const editor = make([task("a", null, null, "첫 줄")]);
    const patch = {
      noteId: "n",
      blockId: "calc",
      change: { type: "text", lines: ["세네카 계산", "", "예상 책등 두께: 12.50 mm"] },
    } as const;

    expect(applyTaskPatch(editor, { ...patch, change: { ...patch.change, lines: [...patch.change.lines] } })).toBe(true);
    const content = blocks(editor);
    expect(content).toHaveLength(2);
    expect(content[1].attrs).toMatchObject({ id: "calc", checked: null, due: null });
    expect(content[1].content?.map((node) => node.text ?? "\n").join("")).toBe("세네카 계산\n예상 책등 두께: 12.50 mm");
    expect(updates).toBe(1);

    // 같은 변경을 다시 받아도 한 번만 들어간다.
    expect(applyTaskPatch(editor, { ...patch, change: { ...patch.change, lines: [...patch.change.lines] } })).toBe(false);
    expect(blocks(editor)).toHaveLength(2);
  });

  it("빈 문단 하나뿐인 메모는 그 문단을 더한 글로 바꾼다", () => {
    const editor = make([{ type: "paragraph" }]);
    expect(applyTaskPatch(editor, { noteId: "n", blockId: "calc", change: { type: "text", lines: ["세네카 계산"] } })).toBe(true);
    const content = blocks(editor);
    expect(content).toHaveLength(1);
    expect(content[0].attrs).toMatchObject({ id: "calc", checked: null });
    expect(content[0].content?.[0].text).toBe("세네카 계산");
  });

  it("실행 취소로 캘린더의 변경이 되돌려지지 않는다", () => {
    const editor = make([task("a", false, "2026-12-18", "콘텐츠 정리")]);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " 하기");
    applyTaskPatch(editor, { noteId: "n", blockId: "a", change: { type: "done", done: true } });

    editor.commands.undo();
    expect(editor.getText()).toBe("콘텐츠 정리");
    expect(attrs(editor, 0).checked).toBe(true);
  });
});
