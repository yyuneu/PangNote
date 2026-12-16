import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { previewBlocks } from "../ui/docPreview";
import { createNoteEditor } from "./createEditor";
import type { FileLinkAttrs } from "./fileLink";
import { checkLinkPath, defaultLinkName, guessLinkKind } from "./linkPath";

describe("checkLinkPath", () => {
  it("드라이브, NAS, 네트워크 드라이브, IP 경로를 받는다", () => {
    for (const path of [
      "D:\\Documents\\report.pdf",
      "D:\\Projects\\Pangnote",
      "\\\\NAS\\Shared\\Documents",
      "Z:\\Projects",
      "\\\\192.168.0.10\\Shared",
      "D:\\자료\\인쇄 가이드\\표지 최종.pdf",
    ]) {
      expect(checkLinkPath(path)).toEqual({ ok: true, path });
    }
    expect(checkLinkPath("  D:/자료/a.txt ")).toEqual({ ok: true, path: "D:\\자료\\a.txt" });
  });

  it("URL, 상대 경로, 장치 경로, 명령에 쓰이는 문자는 받지 않는다", () => {
    for (const path of [
      "",
      "report.pdf",
      "D:report.pdf",
      "\\\\NAS",
      "\\\\.\\PhysicalDrive0",
      "\\\\?\\C:\\Windows",
      "https://example.com/a.pdf",
      "shell:startup",
      "C:\\a.txt:stream",
      'C:\\a"b',
      "C:\\a|calc",
      "C:\\a\nb",
      "D:\\설치\\setup.exe\\.",
      "D:\\설치\\setup.exe\\. ",
      "D:\\문서\\..\\setup.exe",
    ]) {
      expect(checkLinkPath(path).ok, path).toBe(false);
    }
  });

  it("종류와 기본 이름을 짐작한다", () => {
    expect(guessLinkKind("\\\\NAS\\Shared")).toBe("network");
    expect(guessLinkKind("\\\\NAS\\Shared\\프로젝트")).toBe("folder");
    expect(guessLinkKind("\\\\NAS\\Shared\\표지.pdf")).toBe("file");
    expect(guessLinkKind("D:\\자료\\")).toBe("folder");
    expect(guessLinkKind("D:\\")).toBe("folder");
    expect(defaultLinkName("D:\\자료\\표지_최종.pdf")).toBe("표지_최종.pdf");
    expect(defaultLinkName("\\\\NAS\\Shared")).toBe("Shared");
    expect(defaultLinkName("D:\\")).toBe("D:");
    expect([...defaultLinkName(`D:\\${"가".repeat(40)}`)].length).toBe(30);
  });
});

describe("파일 링크 노드", () => {
  let editor: Editor;
  const opened: FileLinkAttrs[] = [];
  const picks: string[] = [];
  const link: FileLinkAttrs = { path: "\\\\NAS\\Shared\\프로젝트", name: "프로젝트 폴더", kind: "folder" };

  function setup(content: object[] = [{ type: "paragraph", content: [{ type: "text", text: "작업 폴더: " }] }]): void {
    const element = document.createElement("div");
    document.body.append(element);
    opened.length = 0;
    picks.length = 0;
    editor = createNoteEditor({
      element,
      content: { type: "doc", content },
      onUpdate: () => {},
      onRequestDueDate: () => {},
      fileLink: {
        onOpen: async (attrs) => {
          opened.push(attrs);
        },
        onPick: (mode) => picks.push(mode),
      },
    });
    vi.runOnlyPendingTimers();
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    editor?.destroy();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("커서 자리에 링크와 공백을 넣고 문서에 경로를 저장한다", () => {
    setup();
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(editor.commands.insertFileLink(link)).toBe(true);

    const paragraph = editor.getJSON().content?.[0].content ?? [];
    expect(paragraph[1]).toEqual({ type: "fileLink", attrs: link });
    expect(paragraph[2]).toEqual({ type: "text", text: " " });
    // 화면에는 이름이 보이고 실제 경로는 툴팁으로 확인한다
    const chip = document.querySelector<HTMLElement>(".pn-filelink");
    expect(chip?.textContent).toBe("프로젝트 폴더");
    expect(chip?.title).toBe(link.path);
    expect(chip?.dataset.kind).toBe("folder");
    expect(chip?.contentEditable).toBe("false");
  });

  it("누르면 연다", async () => {
    setup([{ type: "paragraph", content: [{ type: "fileLink", attrs: link }] }]);
    document.querySelector<HTMLElement>(".pn-filelink")?.click();
    await Promise.resolve();
    expect(opened).toEqual([link]);
  });

  it("링크를 고치고 지울 수 있다", () => {
    setup([{ type: "paragraph", content: [{ type: "text", text: "가" }, { type: "fileLink", attrs: link }] }]);
    const pos = 2;
    expect(editor.state.doc.nodeAt(pos)?.type.name).toBe("fileLink");

    const next: FileLinkAttrs = { path: "D:\\자료\\인쇄가이드", name: "인쇄 가이드", kind: "folder" };
    expect(editor.commands.updateFileLink(pos, next)).toBe(true);
    expect(editor.state.doc.nodeAt(pos)?.attrs).toEqual(next);
    expect(document.querySelector(".pn-filelink")?.textContent).toBe("인쇄 가이드");

    // 링크가 아닌 자리는 바꾸지 않는다
    expect(editor.commands.updateFileLink(1, next)).toBe(false);
    expect(editor.commands.removeFileLink(pos)).toBe(true);
    expect(editor.getJSON().content?.[0].content).toEqual([{ type: "text", text: "가" }]);
  });

  it("HTML로 내보내고 다시 읽어도 경로, 이름, 종류가 남는다", () => {
    setup([{ type: "paragraph", content: [{ type: "fileLink", attrs: link }] }]);
    const html = editor.getHTML();
    expect(html).toContain('data-file-link=""');
    editor.commands.setContent(html);
    expect(editor.getJSON().content?.[0].content?.[0]).toEqual({ type: "fileLink", attrs: link });
    expect(editor.getText()).toBe("프로젝트 폴더");
  });

  it("붙여넣은 HTML의 링크 경로가 올바르지 않으면 글자로 둔다", () => {
    setup([{ type: "paragraph" }]);
    const pill = (path: string) =>
      `<span data-file-link="" data-path="${path}" data-name="회의록.pdf" data-kind="file">회의록.pdf</span>`;
    // jsdom에는 ClipboardEvent가 없어 일반 이벤트를 넘긴다
    const event = new Event("paste") as ClipboardEvent;
    editor.view.pasteHTML(`<p>${pill("shell:startup")} ${pill("D:\\자료\\회의록.pdf")}</p>`, event);
    const content = editor.getJSON().content?.[0].content ?? [];
    expect(content[0]).toEqual({ type: "text", text: "회의록.pdf " });
    expect(content[1]).toEqual({
      type: "fileLink",
      attrs: { path: "D:\\자료\\회의록.pdf", name: "회의록.pdf", kind: "file" },
    });
  });

  it("Ctrl+O는 파일, Ctrl+Shift+O는 폴더로 링크 추가를 시작한다", () => {
    setup();
    editor.commands.keyboardShortcut("Mod-o");
    editor.commands.keyboardShortcut("Mod-Shift-o");
    expect(picks).toEqual(["file", "folder"]);
  });

  it("링크가 없던 기존 메모도 그대로 연다", () => {
    setup([{ type: "paragraph", attrs: { checked: false, due: null }, content: [{ type: "text", text: "할 일" }] }]);
    expect(editor.getText()).toBe("할 일");
  });

  it("버전 기록의 미리보기에는 이름이 보인다", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "자료: " }, { type: "fileLink", attrs: link }] }],
    });
    expect(previewBlocks(doc)[0].text).toBe("자료: [프로젝트 폴더]");
  });
});
