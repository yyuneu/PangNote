import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KEEP_DUE } from "./blockMeta";
import { createNoteEditor } from "./createEditor";

interface ParagraphInfo {
  id: string | null;
  checked: boolean | null;
  due: string | null;
  text: string;
}

let editor: Editor;
let dueRequests: number[];

function setup(content: JSONContent[]): Editor {
  const element = document.createElement("div");
  document.body.append(element);
  dueRequests = [];
  editor = createNoteEditor({
    element,
    content: { type: "doc", content },
    onUpdate: () => {},
    onRequestDueDate: (pos) => dueRequests.push(pos),
  });
  // 편집기는 생성 이벤트를 타이머로 예약하고, 그 시점에 식별자가 없는 블록에 식별자를 부여한다.
  vi.runOnlyPendingTimers();
  return editor;
}

function paragraph(text: string, attrs: Record<string, unknown> = {}): JSONContent {
  return {
    type: "paragraph",
    attrs,
    content: text ? [{ type: "text", text }] : undefined,
  };
}

function paragraphs(): ParagraphInfo[] {
  const result: ParagraphInfo[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "paragraph") {
      result.push({
        id: node.attrs.id,
        checked: node.attrs.checked,
        due: node.attrs.due,
        text: node.textContent,
      });
    }
  });
  return result;
}

/** n번째 문단의 본문에서 offset 위치에 커서를 둔다. */
function placeCursor(index: number, offset: number): void {
  let seen = 0;
  let target = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "paragraph") {
      if (seen === index) target = pos + 1 + offset;
      seen += 1;
    }
  });
  editor.commands.setTextSelection(target);
}

function press(key: string): void {
  editor.commands.keyboardShortcut(key);
}

/** 편집기의 키 처리기가 키를 처리했는지 돌려준다. 처리하지 않으면 브라우저 기본 동작에 넘어간다. */
function handles(key: string): boolean {
  const event = new KeyboardEvent("keydown", { key, cancelable: true });
  return editor.view.someProp("handleKeyDown", (handler) => handler(editor.view, event)) === true;
}

function ids(): (string | null)[] {
  return paragraphs().map((p) => p.id);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 29, 12, 0, 0));
});

afterEach(() => {
  editor?.destroy();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("문단 식별자", () => {
  it("모든 문단에 서로 다른 식별자를 부여한다", () => {
    setup([paragraph("하나"), paragraph("둘"), paragraph("셋")]);
    const all = ids();
    expect(all.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
    expect(new Set(all).size).toBe(3);
  });

  it("문단을 나누면 앞 문단이 기존 식별자를 유지하고 뒤 문단은 새 식별자를 받는다", () => {
    setup([paragraph("앞부분뒷부분")]);
    const [original] = ids();
    placeCursor(0, 3);
    press("Enter");

    const result = paragraphs();
    expect(result.map((p) => p.text)).toEqual(["앞부분", "뒷부분"]);
    expect(result[0].id).toBe(original);
    expect(result[1].id).not.toBe(original);
    expect(result[1].id).toBeTruthy();
  });

  it("문단 분리를 Undo하면 식별자가 원래대로 돌아가고 Redo하면 다시 나뉜다", () => {
    setup([paragraph("앞부분뒷부분", { due: "2026-12-06", checked: true })]);
    const before = paragraphs();
    placeCursor(0, 3);
    press("Enter");
    const split = paragraphs();

    editor.commands.undo();
    expect(paragraphs()).toEqual(before);

    editor.commands.redo();
    expect(paragraphs()).toEqual(split);
    expect(new Set(ids()).size).toBe(2);
  });

  it("붙여넣은 문단은 원본과 다른 식별자를 받는다", () => {
    setup([paragraph("원본")]);
    const [original] = ids();
    placeCursor(0, 2);
    // jsdom에는 ClipboardEvent가 없으므로 붙여넣기 이벤트를 직접 만든다.
    const pasteEvent = new Event("paste") as ClipboardEvent;
    editor.view.pasteHTML(
      `<p data-id="${original}">복사본</p><p data-id="${original}">복사본 2</p>`,
      pasteEvent,
    );

    const all = ids();
    expect(all.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
  });

  it("문단을 합치면 앞 문단의 식별자와 메타데이터가 남는다", () => {
    setup([
      paragraph("앞", { checked: false, due: "2026-12-06" }),
      paragraph("뒤", { due: "2026-12-31" }),
    ]);
    const [first] = paragraphs();
    placeCursor(1, 0);
    press("Backspace");

    expect(paragraphs()).toEqual([{ ...first, text: "앞뒤" }]);
  });
});

describe("체크박스 전환", () => {
  it("일반 문단을 체크박스 문단으로 바꾸고 다시 되돌린다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);
    const [before] = paragraphs();
    placeCursor(0, 1);

    editor.commands.toggleCheckbox();
    expect(paragraphs()).toEqual([{ ...before, checked: false }]);

    editor.commands.toggleCheckbox();
    expect(paragraphs()).toEqual([before]);
  });

  it("전환해도 본문의 서식이 유지된다", () => {
    setup([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "굵게", marks: [{ type: "bold" }] },
          { type: "text", text: " 보통 " },
          { type: "text", text: "기울임", marks: [{ type: "italic" }] },
        ],
      },
    ]);
    const before = editor.getJSON().content?.[0].content;
    placeCursor(0, 1);

    editor.commands.toggleCheckbox();
    editor.commands.toggleChecked();

    expect(paragraphs()[0].checked).toBe(true);
    expect(editor.getJSON().content?.[0].content).toEqual(before);
  });

  it("여러 문단을 선택하면 각 문단을 체크박스 문단으로 바꾼다", () => {
    setup([paragraph("하나"), paragraph("둘", { checked: true }), paragraph("셋")]);
    editor.commands.selectAll();

    editor.commands.toggleCheckbox();
    // 이미 체크박스인 문단의 완료 여부는 바뀌지 않는다.
    expect(paragraphs().map((p) => p.checked)).toEqual([false, true, false]);

    editor.commands.toggleCheckbox();
    expect(paragraphs().map((p) => p.checked)).toEqual([null, null, null]);
  });

  it("Ctrl+Shift+C로 전환한다", () => {
    setup([paragraph("할 일")]);
    placeCursor(0, 0);
    press("Mod-Shift-c");
    expect(paragraphs()[0].checked).toBe(false);
  });
});

describe("완료 처리", () => {
  it("Ctrl+Enter로 완료 여부를 전환한다", () => {
    setup([paragraph("할 일", { checked: false })]);
    placeCursor(0, 1);

    press("Mod-Enter");
    expect(paragraphs()[0].checked).toBe(true);

    press("Mod-Enter");
    expect(paragraphs()[0].checked).toBe(false);
  });

  it("일반 문단에서 Ctrl+Enter를 눌러도 내용이 바뀌지 않는다", () => {
    setup([paragraph("일반 문단")]);
    const before = editor.getJSON();
    placeCursor(0, 2);

    press("Mod-Enter");

    expect(editor.getJSON()).toEqual(before);
  });

  it("Shift+Enter로 나눈 여러 줄이 하나의 문단으로 완료된다", () => {
    setup([paragraph("첫 줄둘째 줄", { checked: false })]);
    placeCursor(0, 3);
    press("Shift-Enter");

    expect(paragraphs()).toHaveLength(1);
    expect(editor.getJSON().content?.[0].content?.map((n) => n.type)).toEqual([
      "text",
      "hardBreak",
      "text",
    ]);

    editor.commands.toggleChecked();
    expect(paragraphs()[0].checked).toBe(true);
  });

  it("미완료가 섞여 있으면 선택한 체크박스를 모두 완료로 바꾼다", () => {
    setup([
      paragraph("하나", { checked: true }),
      paragraph("둘", { checked: false }),
      paragraph("일반"),
    ]);
    editor.commands.selectAll();

    editor.commands.toggleChecked();
    expect(paragraphs().map((p) => p.checked)).toEqual([true, true, null]);

    editor.commands.toggleChecked();
    expect(paragraphs().map((p) => p.checked)).toEqual([false, false, null]);
  });
});

describe("Enter", () => {
  it("체크박스 문단의 끝에서 누르면 새 미완료 체크박스 문단을 만든다", () => {
    setup([paragraph("완료한 일", { checked: true, due: "2026-12-06" })]);
    const [original] = paragraphs();
    placeCursor(0, 5);
    press("Enter");

    const result = paragraphs();
    expect(result).toHaveLength(2);
    // 기존 문단의 완료 여부와 마감일은 그대로다.
    expect(result[0]).toEqual(original);
    // 새 문단은 완료 여부와 마감일을 상속하지 않는다.
    expect(result[1]).toMatchObject({ checked: false, due: null, text: "" });
    expect(result[1].id).not.toBe(original.id);
  });

  it("체크박스 문단의 중간에서 누르면 뒤쪽이 새 미완료 체크박스 문단이 된다", () => {
    setup([paragraph("앞부분뒷부분", { checked: true, due: "2026-12-06" })]);
    const [original] = paragraphs();
    placeCursor(0, 3);
    press("Enter");

    const result = paragraphs();
    expect(result[0]).toEqual({ ...original, text: "앞부분" });
    expect(result[1]).toMatchObject({ checked: false, due: null, text: "뒷부분" });
  });

  it("빈 체크박스 문단에서 누르면 일반 문단으로 바뀐다", () => {
    setup([paragraph("할 일", { checked: false }), paragraph("", { checked: false })]);
    const before = paragraphs();
    placeCursor(1, 0);
    press("Enter");

    const result = paragraphs();
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual({ ...before[1], checked: null });
  });

  it("문단의 맨 앞에서 누르면 위에 빈 문단을 넣고 기존 문단은 그대로 둔다", () => {
    setup([paragraph("마감이 있는 일", { checked: true, due: "2026-12-06" })]);
    const [original] = paragraphs();
    placeCursor(0, 0);
    press("Enter");

    const result = paragraphs();
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ checked: false, due: null, text: "" });
    expect(result[0].id).not.toBe(original.id);
    expect(result[1]).toEqual(original);
  });

  it("일반 문단을 나누면 새 문단이 마감일을 상속하지 않는다", () => {
    setup([paragraph("앞부분뒷부분", { due: "2026-12-06" })]);
    placeCursor(0, 3);
    press("Enter");

    expect(paragraphs().map((p) => [p.checked, p.due, p.text])).toEqual([
      [null, "2026-12-06", "앞부분"],
      [null, null, "뒷부분"],
    ]);
  });
});

describe("웹 링크로 끝나는 줄의 Enter", () => {
  const bold = { type: "bold" };
  const link = { type: "link", attrs: { href: "https://a.com" } };

  it("새 줄에 굵게는 이어지고 웹 링크는 이어지지 않는다", () => {
    for (const attrs of [{}, { checked: false }, { due: "2026-12-30" }]) {
      setup([{ type: "paragraph", attrs, content: [{ type: "text", text: "https://a.com", marks: [link, bold] }] }]);
      editor.commands.focus("end");
      expect(handles("Enter")).toBe(true);
      editor.view.dispatch(editor.state.tr.insertText("우유"));
      const added = editor.state.doc.child(1).firstChild;
      expect(added?.text).toBe("우유");
      expect(added?.marks.map((mark) => mark.type.name), JSON.stringify(attrs)).toEqual(["bold"]);
      editor.destroy();
    }
  });
});

describe("제목이나 코드 블록에서 아래 블록까지 고르고 누른 Enter", () => {
  const heading: JSONContent = { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "제목" }] };
  const code: JSONContent = { type: "codeBlock", content: [{ type: "text", text: "제목" }] };
  const below: JSONContent[] = [
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph("하나둘")] }] },
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph("하나둘", { checked: false })] }] },
    { type: "blockquote", content: [paragraph("하나둘")] },
    paragraph("하나둘"),
  ];

  it("고른 글을 지우고 줄을 나누며, 실행 취소 한 번으로 돌아간다", () => {
    for (const [first, block] of [heading, code].flatMap((top) => below.map((bottom) => [top, bottom]))) {
      // 첫 글자의 앞이나 뒤에서 "하나" 뒤까지 고른다.
      for (const from of [1, 2]) {
        setup([first, block, paragraph("끝")]);
        let to = 0;
        editor.state.doc.descendants((node, pos) => {
          if (node.text === "하나둘") to = pos + 2;
        });
        editor.commands.setTextSelection({ from, to });
        const before = editor.getJSON();
        expect(handles("Enter")).toBe(true);
        const texts: string[] = [];
        editor.state.doc.descendants((node) => {
          if (node.isTextblock) texts.push(node.textContent);
        });
        expect(texts, `${first.type} ${block.type} ${from}`).toEqual([from === 1 ? "" : "제", "둘", "끝"]);
        expect(editor.state.selection.$from.parentOffset).toBe(0);
        expect(editor.state.selection.$from.parent.textContent).toBe("둘");
        editor.commands.undo();
        expect(editor.getJSON()).toEqual(before);
        editor.destroy();
      }
    }
  });
});

describe("Backspace", () => {
  it("체크박스 문단의 맨 앞에서 누르면 체크박스만 해제한다", () => {
    setup([paragraph("앞 문단"), paragraph("할 일", { checked: true, due: "2026-12-06" })]);
    const before = paragraphs();
    placeCursor(1, 0);
    press("Backspace");

    expect(paragraphs()).toEqual([before[0], { ...before[1], checked: null }]);
  });

  it("줄 끝에 커서를 옮긴 뒤 누르면 본문은 두고 마감일만 지운다", () => {
    setup([paragraph("할 일", { checked: false, due: "2026-12-06" })]);
    placeCursor(0, 3);
    press("Backspace");

    expect(paragraphs()[0]).toMatchObject({ text: "할 일", checked: false, due: null });
  });

  // 글자 지우기는 브라우저 기본 동작이다. 단축키가 키를 넘기는지(false)와 마감일이 남는지를 본다.
  it("줄 끝에서 글자를 친 뒤에 누르면 마감일은 두고 글자 지우기를 기본 동작에 넘긴다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);
    placeCursor(0, 3);
    editor.commands.insertContent("요");

    expect(handles("Backspace")).toBe(false);
    expect(paragraphs()[0]).toMatchObject({ text: "할 일요", due: "2026-12-06" });
  });

  it("줄 끝이 아니면 마감일을 지우지 않는다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);
    placeCursor(0, 2);

    expect(handles("Backspace")).toBe(false);
    expect(paragraphs()[0].due).toBe("2026-12-06");
  });

  it("메모를 열며 커서를 본문 끝에 두었으면 마감일을 지우지 않는다", () => {
    setup([paragraph("앞 문단"), paragraph("할 일", { due: "2026-12-06" })]);
    editor.chain().focus("end").setMeta(KEEP_DUE, true).run();

    expect(handles("Backspace")).toBe(false);
    expect(paragraphs()[1].due).toBe("2026-12-06");

    // 사용자가 커서를 줄 끝에 옮기면 다시 지울 수 있다
    placeCursor(1, 3);
    press("Backspace");
    expect(paragraphs()[1]).toMatchObject({ text: "할 일", due: null });
  });
});

describe("Delete", () => {
  it("마감일이 있는 줄의 끝에서 누르면 다음 줄과 합치기 전에 마감일을 지운다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" }), paragraph("다음")]);
    placeCursor(0, 3);
    editor.commands.insertContent("요");
    press("Delete");

    expect(paragraphs().map((p) => [p.text, p.due])).toEqual([
      ["할 일요", null],
      ["다음", null],
    ]);
  });

  it("마감일이 없는 줄에서는 기본 동작대로 다음 줄과 합친다", () => {
    setup([paragraph("할 일"), paragraph("다음")]);
    placeCursor(0, 3);
    press("Delete");

    expect(paragraphs().map((p) => p.text)).toEqual(["할 일다음"]);
  });
});

describe("마감일", () => {
  it("일반 문단과 체크박스 문단 모두 마감일을 설정, 변경, 삭제한다", () => {
    setup([paragraph("일반"), paragraph("할 일", { checked: false })]);
    editor.commands.selectAll();

    expect(editor.commands.setDueDate("2026-12-06")).toBe(true);
    expect(paragraphs().map((p) => p.due)).toEqual(["2026-12-06", "2026-12-06"]);

    placeCursor(0, 1);
    editor.commands.setDueDate("2026-12-31");
    expect(paragraphs().map((p) => p.due)).toEqual(["2026-12-31", "2026-12-06"]);

    editor.commands.setDueDate(null);
    expect(paragraphs().map((p) => p.due)).toEqual([null, "2026-12-06"]);
  });

  it("마감일을 바꿔도 본문, 식별자, 완료 여부, 커서 위치가 유지된다", () => {
    setup([paragraph("할 일", { checked: true })]);
    const [before] = paragraphs();
    placeCursor(0, 2);
    const cursor = editor.state.selection.from;

    editor.commands.setDueDate("2026-12-06");

    expect(paragraphs()).toEqual([{ ...before, due: "2026-12-06" }]);
    expect(editor.state.selection.from).toBe(cursor);
  });

  it("달력에 없는 날짜는 설정하지 않는다", () => {
    setup([paragraph("할 일")]);
    placeCursor(0, 0);

    expect(editor.commands.setDueDate("2026-02-30")).toBe(false);
    expect(paragraphs()[0].due).toBeNull();
  });

  it("Ctrl+Shift+D로 마감일 입력을 요청한다", () => {
    setup([paragraph("앞"), paragraph("할 일")]);
    placeCursor(1, 1);
    press("Mod-Shift-d");

    expect(dueRequests).toHaveLength(1);
    expect(editor.state.doc.nodeAt(dueRequests[0])?.textContent).toBe("할 일");
  });
});

describe("화면 표시", () => {
  function block(index: number): HTMLElement {
    return editor.view.dom.querySelectorAll<HTMLElement>(".pn-block")[index];
  }

  it("메타데이터가 없는 문단은 일반 p 요소로 표시한다", () => {
    setup([paragraph("일반 문단")]);
    expect(editor.view.dom.querySelector(".pn-block")).toBeNull();
    expect(editor.view.dom.querySelector("p")?.textContent).toBe("일반 문단");
  });

  it("체크박스와 마감일을 본문 밖의 편집할 수 없는 영역에 표시한다", () => {
    setup([paragraph("할 일", { checked: false, due: "2026-12-06" })]);

    const gutter = block(0).querySelector<HTMLElement>(".pn-gutter");
    expect(gutter?.contentEditable).toBe("false");
    expect(gutter?.querySelector(".pn-check")?.getAttribute("aria-checked")).toBe("false");
    // 마감일은 본문 뒤의 편집할 수 없는 영역에 있다. 본문 앞에는 체크박스만 있다.
    expect(gutter?.querySelector(".pn-due")).toBeNull();
    const trail = block(0).querySelector<HTMLElement>(".pn-trail");
    expect(trail?.contentEditable).toBe("false");
    expect(block(0).lastElementChild).toBe(trail);
    expect(trail?.querySelector(".pn-due-date")?.textContent).toBe("12월 6일 (일)");
    expect(trail?.querySelector(".pn-dday")?.textContent).toBe("D-7");
    expect(trail?.querySelector<HTMLElement>(".pn-due")?.dataset.state).toBe("upcoming");
    // 본문에는 입력한 글자만 있다.
    expect(block(0).querySelector(".pn-content")?.textContent).toBe("할 일");
  });

  it("체크박스를 클릭하면 완료 여부가 바뀌고 표시가 갱신된다", () => {
    setup([paragraph("할 일", { checked: false })]);

    block(0).querySelector<HTMLButtonElement>(".pn-check")?.click();

    expect(paragraphs()[0].checked).toBe(true);
    expect(block(0).getAttribute("data-checked")).toBe("true");
    expect(block(0).querySelector(".pn-check")?.getAttribute("aria-checked")).toBe("true");
  });

  it("마감일 표시를 클릭하면 마감일 입력을 요청한다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);

    block(0).querySelector<HTMLButtonElement>(".pn-due")?.click();

    expect(dueRequests).toEqual([0]);
  });

  it("마감일 표시를 오른쪽 클릭해도 마감일 입력을 요청한다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);

    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    block(0).querySelector<HTMLButtonElement>(".pn-due")?.dispatchEvent(event);

    expect(dueRequests).toEqual([0]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("줄 끝에 커서가 있어 Backspace로 마감일을 지울 수 있을 때만 그 문단에 표시를 붙인다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" }), paragraph("다음", { due: "2026-12-07" })]);
    const armed = (): number => editor.view.dom.querySelectorAll(".pn-due-armed").length;

    placeCursor(0, 3);
    expect(armed()).toBe(1);
    expect(block(0).classList.contains("pn-due-armed")).toBe(true);

    placeCursor(0, 1);
    expect(armed()).toBe(0);

    placeCursor(1, 2);
    expect(armed()).toBe(1);
    expect(block(1).classList.contains("pn-due-armed")).toBe(true);

    editor.commands.insertContent("요");
    expect(armed()).toBe(0);
  });

  it("날짜가 바뀐 뒤 다시 계산하면 문서를 변경하지 않고 표시만 갱신한다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);
    const before = editor.getJSON();

    vi.setSystemTime(new Date(2026, 11, 6, 0, 0, 1));
    editor.commands.refreshDueLabels();
    expect(block(0).querySelector(".pn-dday")?.textContent).toBe("D-Day");
    expect(block(0).querySelector<HTMLElement>(".pn-due")?.dataset.state).toBe("today");

    vi.setSystemTime(new Date(2026, 11, 8, 9, 0, 0));
    editor.commands.refreshDueLabels();
    expect(block(0).querySelector(".pn-dday")?.textContent).toBe("D+2");
    expect(block(0).querySelector<HTMLElement>(".pn-due")?.dataset.state).toBe("overdue");
    expect(block(0).querySelector(".pn-due-date")?.textContent).toBe("12월 6일 (일)");

    expect(editor.getJSON()).toEqual(before);
  });
});

describe("다른 블록 안에서의 동작", () => {
  it("인용문 안의 체크박스 문단을 나누어도 규칙이 같다", () => {
    setup([
      {
        type: "blockquote",
        content: [paragraph("앞부분뒷부분", { checked: true, due: "2026-12-06" })],
      },
    ]);
    const [original] = paragraphs();
    placeCursor(0, 3);
    press("Enter");

    const result = paragraphs();
    expect(result[0]).toEqual({ ...original, text: "앞부분" });
    expect(result[1]).toMatchObject({ checked: false, due: null, text: "뒷부분" });
    expect(new Set(ids()).size).toBe(ids().length);
    // 두 문단 모두 인용문 안에 남는다.
    const quote = editor.getJSON().content?.[0];
    expect(quote?.type).toBe("blockquote");
    expect(quote?.content).toHaveLength(2);
  });

  describe("목록 항목 안", () => {
    function listWith(text: string, attrs: Record<string, unknown>): JSONContent[] {
      return [
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [paragraph(text, attrs)] }],
        },
      ];
    }

    function listItemCount(): number {
      return editor.getJSON().content?.[0].content?.length ?? 0;
    }

    it("문단의 중간에서 누르면 새 목록 항목이 생기고 메타데이터를 물려받지 않는다", () => {
      setup(listWith("앞부분뒷부분", { checked: true, due: "2026-12-06" }));
      const [original] = paragraphs();
      placeCursor(0, 3);
      press("Enter");

      const result = paragraphs();
      expect(listItemCount()).toBe(2);
      expect(result[0]).toEqual({ ...original, text: "앞부분" });
      expect(result[1].checked).toBe(false);
      expect(result[1].due).toBeNull();
      expect(result[1].text).toBe("뒷부분");
      expect(result[1].id).not.toBe(original.id);
    });

    it("문단의 끝에서 누르면 새 목록 항목이 미완료 체크박스가 된다", () => {
      setup(listWith("할 일", { checked: true, due: "2026-12-06" }));
      const [original] = paragraphs();
      placeCursor(0, 3);
      press("Enter");

      const result = paragraphs();
      expect(listItemCount()).toBe(2);
      expect(result[0]).toEqual(original);
      expect(result[1].checked).toBe(false);
      expect(result[1].due).toBeNull();
      expect(result[1].text).toBe("");
      expect(result[1].id).not.toBe(original.id);
    });

    it("문단의 맨 앞에서 누르면 위에 빈 목록 항목을 넣고 기존 항목은 그대로 둔다", () => {
      setup(listWith("할 일", { checked: true, due: "2026-12-06" }));
      const [original] = paragraphs();
      placeCursor(0, 0);
      press("Enter");

      const result = paragraphs();
      expect(listItemCount()).toBe(2);
      expect(result[0].checked).toBe(false);
      expect(result[0].due).toBeNull();
      expect(result[0].text).toBe("");
      expect(result[0].id).not.toBe(original.id);
      expect(result[1]).toEqual(original);
    });

    it("빈 체크박스 문단에서 누르면 목록 항목은 그대로 두고 일반 문단으로 바꾼다", () => {
      setup(listWith("", { checked: false }));
      const [original] = paragraphs();
      placeCursor(0, 0);
      press("Enter");

      expect(listItemCount()).toBe(1);
      expect(paragraphs()[0]).toEqual({ ...original, checked: null });
    });

    it("마감일만 있는 일반 문단을 나누면 새 목록 항목은 일반 문단이다", () => {
      setup(listWith("앞부분뒷부분", { due: "2026-12-06" }));
      placeCursor(0, 3);
      press("Enter");

      expect(listItemCount()).toBe(2);
      // 목록 뒤에는 편집기가 붙이는 빈 문단이 있으므로 목록 안의 두 문단만 확인한다.
      const inList = paragraphs().slice(0, 2);
      expect(inList.map((p) => [p.checked, p.due, p.text])).toEqual([
        [null, "2026-12-06", "앞부분"],
        [null, null, "뒷부분"],
      ]);
    });

    it("나눈 것을 Undo하면 한 번에 원래대로 돌아간다", () => {
      setup(listWith("앞부분뒷부분", { checked: true, due: "2026-12-06" }));
      const before = paragraphs();
      placeCursor(0, 3);
      press("Enter");

      editor.commands.undo();

      expect(listItemCount()).toBe(1);
      expect(paragraphs()).toEqual(before);
    });
  });

  it("코드 블록에서 Ctrl+Enter는 코드 블록의 기본 동작을 따른다", () => {
    setup([{ type: "codeBlock", content: [{ type: "text", text: "let a = 1;" }] }]);
    const blocksBefore = editor.getJSON().content?.length ?? 0;
    editor.commands.setTextSelection(11);
    press("Mod-Enter");

    // 코드 블록을 벗어나기 위한 새 문단이 바로 아래에 생긴다. 완료 전환으로 소비되지 않았다는 뜻이다.
    // 테스트의 단축키 실행은 문서 변경만 반영하므로 커서 위치는 여기에서 확인하지 않는다.
    const blocks = editor.getJSON().content ?? [];
    expect(blocks).toHaveLength(blocksBefore + 1);
    expect(blocks.slice(0, 2).map((node) => node.type)).toEqual(["codeBlock", "paragraph"]);
  });
});

describe("선택 영역과 실행 취소", () => {
  it("여러 문단을 선택하고 Enter를 누르면 뒤쪽 문단이 메타데이터를 물려받지 않는다", () => {
    setup([
      paragraph("첫 문단 앞뒤", { checked: true, due: "2026-12-06" }),
      paragraph("둘째 문단", { due: "2026-12-31" }),
    ]);
    const [first] = paragraphs();
    // 첫 문단의 "앞" 뒤부터 둘째 문단의 "둘째" 뒤까지 선택한다.
    editor.commands.setTextSelection({ from: 7, to: 12 });
    press("Enter");

    const result = paragraphs();
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ ...first, text: "첫 문단 앞" });
    expect(result[1]).toMatchObject({ checked: false, due: null, text: " 문단" });
    expect(result[1].id).not.toBe(first.id);
  });

  it("체크박스 전환과 완료 처리를 Undo하면 이전 상태로 돌아간다", () => {
    setup([paragraph("할 일", { due: "2026-12-06" })]);
    const before = paragraphs();
    placeCursor(0, 1);

    editor.commands.toggleCheckbox();
    editor.commands.toggleChecked();
    expect(paragraphs()[0].checked).toBe(true);

    editor.commands.undo();
    editor.commands.undo();
    expect(paragraphs()).toEqual(before);
  });

  it("마감일 설정을 Undo하면 마감일이 사라지고 식별자는 그대로다", () => {
    setup([paragraph("할 일")]);
    const before = paragraphs();
    placeCursor(0, 1);

    editor.commands.setDueDate("2026-12-06");
    editor.commands.undo();

    expect(paragraphs()).toEqual(before);
  });
});

describe("문서 불러오기", () => {
  function create(content: JSONContent): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    return createNoteEditor({
      element,
      content,
      onUpdate: () => {},
      onRequestDueDate: () => {},
    });
  }

  it("새 메모의 본문을 그대로 연다", () => {
    editor = create({ type: "doc", content: [{ type: "paragraph" }] });
    vi.runOnlyPendingTimers();

    expect(paragraphs()).toHaveLength(1);
    expect(paragraphs()[0].text).toBe("");
  });

  it("알 수 없는 노드가 있는 문서는 빈 문서로 바꾸지 않고 오류를 낸다", () => {
    expect(() =>
      create({
        type: "doc",
        content: [paragraph("남아야 하는 내용"), { type: "futureBlock", content: [] }],
      }),
    ).toThrow();
  });

  it("알 수 없는 서식이 있는 문서도 오류를 낸다", () => {
    expect(() =>
      create({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "내용", marks: [{ type: "futureMark" }] }],
          },
        ],
      }),
    ).toThrow();
  });
});

describe("서식 단축키", () => {
  it("Ctrl+Shift+X로 선택한 글자에 취소선을 긋는다", () => {
    setup([paragraph("취소할 내용")]);
    editor.commands.setTextSelection({ from: 1, to: 4 });

    press("Mod-Shift-x");

    const content = editor.getJSON().content?.[0].content;
    expect(content?.[0]).toMatchObject({ text: "취소할", marks: [{ type: "strike" }] });
    expect(content?.[1]).toMatchObject({ text: " 내용" });
    expect(content?.[1].marks).toBeUndefined();
  });
});

describe("제목으로 바꾸기", () => {
  it("일반 문단은 제목으로 바꾸고 다시 본문으로 되돌린다", () => {
    setup([paragraph("제목이 될 문단")]);
    placeCursor(0, 2);
    editor.commands.setHeading({ level: 2 });
    expect(editor.state.doc.firstChild?.type.name).toBe("heading");
    editor.commands.setParagraph();
    expect(editor.state.doc.firstChild?.type.name).toBe("paragraph");
  });

  it("체크박스나 마감일이 있는 문단은 제목으로 바꾸지 않는다", () => {
    setup([paragraph("할 일", { checked: false }), paragraph("마감", { due: "2026-12-04" })]);
    const before = paragraphs();

    placeCursor(0, 1);
    editor.commands.setHeading({ level: 1 });
    press("Mod-Alt-2");
    placeCursor(1, 1);
    editor.commands.setHeading({ level: 3 });
    editor.commands.setCodeBlock();

    expect(paragraphs()).toEqual(before);
    expect(editor.state.doc.childCount).toBe(2);
  });

  it("체크박스 문단에 본문 단축키를 눌러도 체크박스가 사라지지 않는다", () => {
    setup([paragraph("할 일", { checked: true, due: "2026-12-04" })]);
    placeCursor(0, 1);
    press("Mod-Alt-0");
    expect(paragraphs()[0]).toMatchObject({ checked: true, due: "2026-12-04" });
  });

  it("체크박스 문단의 맨 앞에서 # 과 공백을 입력해도 제목으로 바뀌지 않는다", () => {
    setup([paragraph("#할 일", { checked: false }), paragraph("#보통")]);
    const type = (index: number) => {
      placeCursor(index, 1);
      const { from, to } = editor.state.selection;
      const handled = editor.view.someProp("handleTextInput", (handler) =>
        handler(editor.view, from, to, " ", () => editor.state.tr.insertText(" ", from, to)),
      );
      if (!handled) editor.view.dispatch(editor.state.tr.insertText(" ", from, to));
    };
    type(1);
    expect(editor.state.doc.child(1).type.name).toBe("heading");
    type(0);
    expect(editor.state.doc.child(0).type.name).toBe("paragraph");
    // 입력한 공백은 글자로 남는다.
    expect(paragraphs()[0]).toMatchObject({ checked: false, text: "# 할 일" });
  });

  it("체크박스 문단도 목록으로 감싸고 꺼낼 수 있다", () => {
    setup([paragraph("할 일", { checked: false })]);
    placeCursor(0, 1);
    editor.commands.toggleBulletList();
    expect(editor.state.doc.firstChild?.type.name).toBe("bulletList");
    editor.commands.toggleBulletList();
    expect(editor.state.doc.firstChild?.type.name).toBe("paragraph");
    expect(paragraphs()[0]).toMatchObject({ checked: false, text: "할 일" });
  });

  it("여러 문단을 함께 바꿀 때 체크박스 문단이 섞여 있으면 바꾸지 않는다", () => {
    setup([paragraph("보통"), paragraph("할 일", { checked: false })]);
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    editor.commands.setHeading({ level: 1 });
    expect(editor.state.doc.firstChild?.type.name).toBe("paragraph");
    expect(paragraphs()[1].checked).toBe(false);
  });
});

describe("HTML 변환", () => {
  it("체크박스와 마감일이 HTML로 내보내고 다시 읽어도 유지된다", () => {
    setup([paragraph("할 일", { checked: true, due: "2026-12-06" }), paragraph("일반")]);
    const html = editor.getHTML();
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-due="2026-12-06"');

    editor.commands.setContent(html);

    expect(paragraphs().map((p) => [p.checked, p.due, p.text])).toEqual([
      [true, "2026-12-06", "할 일"],
      [null, null, "일반"],
    ]);
  });

  it("HTML의 잘못된 마감일 값은 무시한다", () => {
    setup([paragraph("자리 표시")]);
    editor.commands.setContent('<p data-due="2026-02-30" data-checked="yes">내용</p>');

    expect(paragraphs()[0]).toMatchObject({ checked: null, due: null, text: "내용" });
  });
});
