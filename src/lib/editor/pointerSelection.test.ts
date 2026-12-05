import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { Editor } from "@tiptap/core";
import { EditorView } from "@tiptap/pm/view";

import { createNoteEditor } from "./createEditor";
import { autoScrollSpeed, clampInto, clampToVisible } from "./pointerSelection";

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
  return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) };
}

describe("좌표를 상자 안으로 옮기기", () => {
  const box = { left: 100, right: 500, top: 50, bottom: 300 };

  it("안에 있는 점은 그대로다", () => {
    expect(clampInto({ left: 200, top: 120 }, box)).toEqual({ left: 200, top: 120 });
  });

  it("밖에 있는 점은 가장자리에서 1픽셀 안쪽으로 옮긴다", () => {
    expect(clampInto({ left: 40, top: 120 }, box)).toEqual({ left: 101, top: 120 });
    expect(clampInto({ left: 900, top: 120 }, box)).toEqual({ left: 499, top: 120 });
    expect(clampInto({ left: 200, top: -30 }, box)).toEqual({ left: 200, top: 51 });
    expect(clampInto({ left: 200, top: 999 }, box)).toEqual({ left: 200, top: 299 });
  });

  it("너비나 높이가 없는 상자에서는 가운데로 옮긴다", () => {
    expect(clampInto({ left: 40, top: 40 }, { left: 100, right: 101, top: 50, bottom: 50 })).toEqual({
      left: 100.5,
      top: 50,
    });
  });
});

describe("끄는 동안의 좌표를 보이는 부분으로 옮기기", () => {
  const box = { left: 100, right: 500, top: 50, bottom: 300, cutTop: true, cutBottom: true };

  it("보이는 부분 안의 점은 높이를 바꾸지 않는다", () => {
    expect(clampToVisible({ left: 200, top: 51 }, box, 24)).toEqual({ left: 200, top: 51 });
    expect(clampToVisible({ left: 200, top: 299 }, box, 24)).toEqual({ left: 200, top: 299 });
    expect(clampToVisible({ left: 20, top: 120 }, box, 24)).toEqual({ left: 101, top: 120 });
    expect(clampToVisible({ left: 900, top: 120 }, box, 24)).toEqual({ left: 499, top: 120 });
  });

  it("글이 잘린 끝에서 위아래로 벗어난 점은 끝에서 한 줄 안쪽으로 옮긴다", () => {
    expect(clampToVisible({ left: 200, top: 10 }, box, 24)).toEqual({ left: 200, top: 74 });
    expect(clampToVisible({ left: 200, top: 700 }, box, 24)).toEqual({ left: 200, top: 276 });
  });

  it("문서의 처음과 끝이 보이면 첫 줄과 마지막 줄로 옮긴다", () => {
    const whole = { ...box, cutTop: false, cutBottom: false };
    expect(clampToVisible({ left: 200, top: 10 }, whole, 24)).toEqual({ left: 200, top: 51 });
    expect(clampToVisible({ left: 200, top: 700 }, whole, 24)).toEqual({ left: 200, top: 299 });
  });

  it("보이는 부분이 두 줄보다 낮으면 가운데로 옮긴다", () => {
    expect(clampToVisible({ left: 200, top: 700 }, { ...box, bottom: 80 }, 24)).toEqual({ left: 200, top: 65 });
  });
});

describe("본문을 넘기는 속도", () => {
  it("벗어나지 않았으면 넘기지 않는다", () => {
    expect(autoScrollSpeed(0)).toBe(0);
  });

  it("위로 벗어나면 위로, 아래로 벗어나면 아래로 넘긴다", () => {
    expect(autoScrollSpeed(-10)).toBeLessThan(0);
    expect(autoScrollSpeed(10)).toBeGreaterThan(0);
    expect(autoScrollSpeed(-10)).toBe(-autoScrollSpeed(10));
  });

  it("멀수록 빠르고 한도를 넘지 않는다", () => {
    expect(autoScrollSpeed(40)).toBeGreaterThan(autoScrollSpeed(5));
    expect(autoScrollSpeed(100000)).toBe(autoScrollSpeed(10000));
    expect(Number.isFinite(autoScrollSpeed(Number.MAX_VALUE))).toBe(true);
  });
});

describe("마우스 선택의 좌표 바로잡기", () => {
  const FOUND = { pos: 1, inside: -1, affinity: 0 as const };
  let editor: Editor;
  let element: HTMLElement;
  /** 좌표를 바로잡은 뒤 ProseMirror의 원래 계산에 넘어간 값이다. */
  let asked: MockInstance<EditorView["posAtCoords"]>;
  /** 시험에서 포인터 아래에 있다고 알려 줄 요소다. */
  let under: Element | null;

  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom은 화면을 배치하지 않는다. 원래 계산을 가로채 넘어온 좌표만 본다.
    asked = vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue(FOUND);
    under = null;
    document.elementFromPoint = () => under;
    // jsdom에는 범위의 화면 자리를 구하는 함수가 없다. 선택한 자리로 넘길 때 ProseMirror가 부른다.
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => rect(0, 0, 0, 0);
    element = document.createElement("div");
    element.style.overflowY = "auto";
    document.body.append(element);
    editor = createNoteEditor({
      element,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", attrs: { checked: false }, content: [{ type: "text", text: "여러 줄인 체크 문단" }] },
          { type: "paragraph", content: [{ type: "text", text: "일반 문단" }] },
        ],
      },
      onUpdate: () => {},
      onRequestDueDate: () => {},
    });
    vi.runOnlyPendingTimers();
    // 본문 상자는 가로 100~500, 세로 0~2000이고 보이는 부분은 세로 50~300이다.
    editor.view.dom.getBoundingClientRect = () => rect(100, 0, 500, 2000);
    element.getBoundingClientRect = () => rect(80, 50, 520, 300);
  });

  afterEach(() => {
    editor.destroy();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function mouse(type: string, target: EventTarget, x: number, y: number, buttons = 1): MouseEvent {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons });
    target.dispatchEvent(event);
    return event;
  }

  function lastAsked(): unknown {
    return asked.mock.calls.at(-1)?.[0];
  }

  it("체크 문단에서 본문 옆의 빈 자리를 누르면 같은 높이의 본문 안에서 위치를 구한다", () => {
    const block = editor.view.dom.querySelector(".pn-block") as HTMLElement;
    const content = block.querySelector(".pn-content") as HTMLElement;
    content.getBoundingClientRect = () => rect(128, 60, 500, 140);
    under = block;
    const paragraph = editor.view.dom.querySelector("p") as HTMLElement;
    mouse("mousedown", paragraph, 108, 100);
    expect(lastAsked()).toEqual({ left: 129, top: 100 });
  });

  it("본문 안을 누르면 좌표를 바꾸지 않는다", () => {
    under = editor.view.dom.querySelector(".pn-content");
    mouse("mousedown", under as Element, 200, 100);
    expect(lastAsked()).toEqual({ left: 200, top: 100 });
  });

  it("끄는 동안 포인터가 본문 상자 밖으로 나가면 상자 안의 가장 가까운 자리로 선택한다", () => {
    under = editor.view.dom.lastElementChild;
    const down = mouse("mousedown", under as Element, 200, 100);
    // ProseMirror가 선택을 시작하며 기본 동작을 막는다. 이 누름만 따라간다.
    expect(down.defaultPrevented).toBe(true);
    under = document.body;
    mouse("mousemove", document, 20, 120);
    expect(lastAsked()).toEqual({ left: 101, top: 120 });
    mouse("mousemove", document, 900, 120);
    expect(lastAsked()).toEqual({ left: 499, top: 120 });
  });

  it("끄는 동안 포인터가 본문의 보이는 부분 위아래로 나가면 끝에서 한 줄 안쪽으로 선택한다", () => {
    under = editor.view.dom.lastElementChild;
    mouse("mousedown", under as Element, 200, 100);
    under = document.body;
    const line = Number.parseFloat(getComputedStyle(editor.view.dom).lineHeight) || 24;
    mouse("mousemove", document, 200, 10);
    expect(lastAsked()).toEqual({ left: 200, top: 50 + line });
    mouse("mousemove", document, 200, 700);
    expect(lastAsked()).toEqual({ left: 200, top: 300 - line });
  });

  it("마우스를 떼면 본문 상자 밖의 좌표를 옮기지 않는다", () => {
    under = editor.view.dom.lastElementChild;
    mouse("mousedown", under as Element, 200, 100);
    mouse("mouseup", document, 200, 100, 0);
    under = document.body;
    expect(editor.view.posAtCoords({ left: 20, top: 120 })).toEqual(FOUND);
    expect(lastAsked()).toEqual({ left: 20, top: 120 });
  });

  it("끄는 동안 포인터가 본문 아래에 머물면 본문을 넘기고 선택을 다시 구한다", () => {
    under = editor.view.dom.lastElementChild;
    mouse("mousedown", under as Element, 200, 100);
    under = document.body;
    mouse("mousemove", document, 200, 340);
    const before = asked.mock.calls.length;
    let top = 0;
    Object.defineProperty(element, "scrollTop", { get: () => top, set: (value: number) => (top = value), configurable: true });
    vi.advanceTimersByTime(200);
    expect(top).toBeGreaterThan(0);
    expect(asked.mock.calls.length).toBeGreaterThan(before);
    expect(lastAsked()).toEqual({ left: 200, top: 276 });
    // 마우스를 떼면 더 넘기지 않는다.
    mouse("mouseup", document, 200, 340, 0);
    const stopped = top;
    vi.advanceTimersByTime(200);
    expect(top).toBe(stopped);
  });

  it("체크박스를 누르는 것은 선택을 시작하지 않는다", () => {
    const check = editor.view.dom.querySelector(".pn-check") as HTMLElement;
    under = check;
    mouse("mousedown", check, 108, 70);
    under = document.body;
    const before = asked.mock.calls.length;
    mouse("mousemove", document, 20, 120);
    expect(asked.mock.calls.length).toBe(before);
  });
});
