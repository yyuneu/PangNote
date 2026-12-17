import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { createNoteEditor } from "./createEditor";
import { webUrl } from "./webLink";

describe("webUrl", () => {
  it("http와 https 주소를 표준 형식으로 바꾼다", () => {
    expect(webUrl("https://example.com/docs")).toBe("https://example.com/docs");
    expect(webUrl("http://example.com")).toBe("http://example.com/");
    expect(webUrl("https://example.com/한글 문서")).toBe("https://example.com/%ED%95%9C%EA%B8%80%20%EB%AC%B8%EC%84%9C");
    // 따옴표는 실행 인자를 끝낼 수 있으므로 그대로 넘기지 않는다
    expect(webUrl('https://example.com/"a')).not.toContain('"');
  });

  it("다른 프로그램의 주소와 주소가 아닌 글은 받지 않는다", () => {
    for (const href of ["", "example.com", "file:///C:/a.exe", "javascript:alert(1)", "mailto:a@example.com", "ms-settings:privacy"]) {
      expect(webUrl(href), href).toBeNull();
    }
  });
});

describe("웹 링크", () => {
  let editor: Editor;
  let opened: string[] = [];
  let hovers: (string | null)[] = [];
  let updates = 0;

  function setup(): HTMLAnchorElement {
    const element = document.createElement("div");
    document.body.append(element);
    opened = [];
    hovers = [];
    updates = 0;
    editor = createNoteEditor({
      element,
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "가" },
              { type: "text", text: "문서", marks: [{ type: "link", attrs: { href: "https://example.com/docs" } }] },
            ],
          },
        ],
      },
      onUpdate: () => (updates += 1),
      onRequestDueDate: () => {},
      webLink: {
        onOpen: (href) => opened.push(href),
        onHover: (link) => hovers.push(link?.getAttribute("href") ?? null),
      },
    });
    return document.querySelector<HTMLAnchorElement>(".ProseMirror a")!;
  }

  /** ProseMirror가 클릭을 알릴 때처럼 플러그인의 처리를 차례로 부른다. */
  function click(target: Element, init: MouseEventInit = {}): boolean {
    const event = new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0, ...init });
    target.dispatchEvent(event);
    return editor.view.someProp("handleClick", (handle) => handle(editor.view, 2, event) || undefined) ?? false;
  }

  afterEach(() => {
    editor?.destroy();
    document.body.innerHTML = "";
  });

  it("누르면 주소를 넘기고 문서는 바꾸지 않는다", () => {
    const link = setup();
    const before = editor.getJSON();
    updates = 0;
    expect(click(link)).toBe(true);
    expect(opened).toEqual(["https://example.com/docs"]);
    expect(editor.getJSON()).toEqual(before);
    expect(updates).toBe(0);
  });

  it("편집이 꺼져 있어도 브라우저가 주소로 이동하지 않게 막는다", () => {
    const link = setup();
    const press = (target: Element): boolean => {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    for (const editable of [true, false]) {
      editor.setEditable(editable);
      expect(press(link)).toBe(true);
      expect(press(link.closest("p")!)).toBe(false);
    }
    expect(click(link)).toBe(true);
    expect(opened).toEqual(["https://example.com/docs"]);
  });

  it("링크 밖과 Shift를 누른 클릭은 열지 않는다", () => {
    const link = setup();
    expect(click(link.closest("p")!)).toBe(false);
    expect(click(link, { shiftKey: true })).toBe(false);
    expect(opened).toEqual([]);
  });

  it("올린 링크를 한 번만 알리고 벗어나거나 글이 바뀌면 거둔다", () => {
    const link = setup();
    const over = () => link.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    over();
    over();
    expect(hovers).toEqual(["https://example.com/docs"]);
    editor.view.dom.dispatchEvent(new MouseEvent("mouseleave"));
    expect(hovers).toEqual(["https://example.com/docs", null]);
    over();
    editor.commands.insertContentAt(1, "나");
    expect(hovers.at(-1)).toBeNull();
  });
});
