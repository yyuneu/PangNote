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

  it("구분선 앞 줄의 맨 끝에서 Delete를 누르면 구분선만 지운다", () => {
    setup(["위 글"]);
    editor.commands.setContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "위 글" }] },
        { type: "horizontalRule" },
        { type: "paragraph", content: [{ type: "text", text: "아래 글" }] },
      ],
    });
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 1);
    editor.commands.keyboardShortcut("Delete");
    expect(blocks()).toEqual(["위 글", "아래 글"]);
    expect(editor.state.selection.$from.parent.textContent).toBe("위 글");
    expect(editor.state.selection.$from.parentOffset).toBe(3);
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

describe("구분선의 움직임", () => {
  let animated: { tag: string; from: string }[];
  const saved = new Map<string, PropertyDescriptor | undefined>();

  /** jsdom에는 애니메이션, 배치 값, matchMedia가 없다. 문단은 27px, 구분선은 39px로 쌓인다고 본다. */
  function stub(target: object, name: string, descriptor: PropertyDescriptor): void {
    saved.set(name, Object.getOwnPropertyDescriptor(target, name));
    Object.defineProperty(target, name, { configurable: true, ...descriptor });
  }

  beforeEach(() => {
    animated = [];
    const height = (element: Element) => (element.nodeName === "HR" ? 39 : 27);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    stub(Element.prototype, "animate", {
      value(this: Element, keyframes: Keyframe[]) {
        animated.push({ tag: this.nodeName, from: String(keyframes[0].transform ?? `opacity ${keyframes[0].opacity}`) });
        return { finished: Promise.resolve() };
      },
    });
    stub(HTMLElement.prototype, "offsetHeight", {
      get(this: HTMLElement) {
        return height(this);
      },
    });
    stub(HTMLElement.prototype, "offsetTop", {
      get(this: HTMLElement) {
        let top = 0;
        for (let previous = this.previousElementSibling; previous; previous = previous.previousElementSibling) {
          top += height(previous);
        }
        return top;
      },
    });
  });

  afterEach(() => {
    for (const [name, descriptor] of saved) {
      const target = name === "animate" ? Element.prototype : HTMLElement.prototype;
      if (descriptor) Object.defineProperty(target, name, descriptor);
      else delete (target as unknown as Record<string, unknown>)[name];
    }
    saved.clear();
    vi.unstubAllGlobals();
  });

  const slides = () => animated.filter((item) => item.tag === "P").map((item) => item.from);

  it("넣으면 선이 그어지고 입력 막대가 있는 줄과 아래 글이 이전 자리에서 미끄러져 내려간다", () => {
    setup(["위 글", "", "아래 글"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    animated = [];
    type("---");
    expect(animated.filter((item) => item.tag === "HR").map((item) => item.from)).toEqual(["scaleX(0.08)", "opacity 0"]);
    // 새 빈 줄(입력 막대가 있는 줄)과 "아래 글"이 구분선의 높이만큼 위에서 시작한다
    expect(slides()).toEqual(["translate(0.0px, -39.0px)", "translate(0.0px, -39.0px)"]);
  });

  it("지우면 선이 줄어들며 사라지고 아래 글이 이전 자리에서 미끄러져 올라온다", () => {
    setup(["위 글", "", "아래 글"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    type("---");
    animated = [];
    editor.commands.keyboardShortcut("Backspace");
    expect(animated.filter((item) => item.tag === "DIV")).toHaveLength(1);
    expect(slides()).toEqual(["translate(0.0px, 39.0px)", "translate(0.0px, 39.0px)"]);
  });

  it("글자를 치거나 내용을 통째로 바꿀 때는 움직이지 않는다", () => {
    setup(["위 글", "아래 글"]);
    animated = [];
    type("가나다");
    editor.commands.setContent({
      type: "doc",
      content: [{ type: "horizontalRule" }, { type: "paragraph", content: [{ type: "text", text: "새 글" }] }],
    });
    expect(animated).toEqual([]);
  });
});

describe("입력기를 거친 지우기", () => {
  /** 한글 입력기를 거친 Backspace와 Delete는 키 입력 없이 이 사건만 온다. */
  function nativeDelete(inputType: string): boolean {
    const event = new InputEvent("beforeinput", { inputType, cancelable: true, bubbles: true });
    editor.view.dom.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function withDivider(): void {
    setup(["위"]);
    editor.commands.setContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "위" }] },
        { type: "horizontalRule" },
        { type: "paragraph", content: [{ type: "text", text: "아래" }] },
      ],
    });
  }

  it("구분선 뒤 줄의 맨 앞에서 지우면 키 입력과 같은 길로 구분선만 지운다", () => {
    withDivider();
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize + 1);
    expect(nativeDelete("deleteContentBackward")).toBe(true);
    expect(blocks()).toEqual(["위", "아래"]);
  });

  it("구분선 앞 줄의 맨 끝에서 앞으로 지워도 구분선만 지운다", () => {
    withDivider();
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 1);
    expect(nativeDelete("deleteContentForward")).toBe(true);
    expect(blocks()).toEqual(["위", "아래"]);
  });

  it("구분선과 상관없는 지우기는 브라우저에 맡긴다", () => {
    setup(["위", "아래"]);
    editor.commands.setTextSelection(5);
    expect(nativeDelete("deleteContentBackward")).toBe(false);
    expect(blocks()).toEqual(["위", "아래"]);
  });
});
