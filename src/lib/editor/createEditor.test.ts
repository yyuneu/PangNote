import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/core";

import { createNoteEditor } from "./createEditor";

describe("맞춤법 검사", () => {
  let editors: Editor[] = [];

  function make(): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = createNoteEditor({
      element,
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Tauri IPC 팡노트" }] }] },
      onUpdate: () => {},
      onRequestDueDate: () => {},
    });
    vi.runOnlyPendingTimers();
    editors.push(editor);
    return editor;
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const editor of editors) editor.destroy();
    editors = [];
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("새로 만드는 편집기마다 맞춤법 검사를 끈다", () => {
    // 메모 관리 창과 메모 창은 같은 함수로 편집기를 만든다
    for (const editor of [make(), make()]) {
      const root = editor.view.dom;
      expect(root.getAttribute("contenteditable")).toBe("true");
      expect(root.getAttribute("spellcheck")).toBe("false");
    }
  });

  it("사용자가 적용한 밑줄 서식은 그대로다", () => {
    const editor = make();
    editor.commands.setTextSelection({ from: 1, to: 6 });
    editor.commands.toggleUnderline();
    expect(editor.getHTML()).toContain("<u>Tauri</u>");
    expect(editor.view.dom.querySelector("u")?.textContent).toBe("Tauri");
  });
});
