import { Editor, Extension, type JSONContent } from "@tiptap/core";
import UniqueID from "@tiptap/extension-unique-id";
import StarterKit from "@tiptap/starter-kit";

import { BlockMeta } from "./blockMeta";
import { FileLink, type FileLinkOptions } from "./fileLink";

/** 고유 식별자를 부여하는 블록 유형이다. 인용문과 목록 항목은 내부 문단이 식별자를 가진다. */
export const ID_NODE_TYPES = ["paragraph", "heading", "codeBlock"];

/** 기본 확장에 없는 단축키를 추가한다. 취소선의 기본 단축키는 Ctrl+Shift+S다. */
const ExtraShortcuts = Extension.create({
  name: "extraShortcuts",
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
    };
  },
});

export interface NoteEditorConfig {
  element: HTMLElement;
  content: JSONContent;
  onUpdate: () => void;
  onRequestDueDate: (pos: number) => void;
  /** 파일·폴더 링크를 열고, 메뉴를 띄우고, 고르는 화면 쪽 처리다. 없으면 링크는 보이기만 한다. */
  fileLink?: Partial<FileLinkOptions>;
}

export function createNoteEditor(config: NoteEditorConfig): Editor {
  return new Editor({
    element: config.element,
    content: config.content,
    // 스키마에 맞지 않는 문서는 빈 문서로 대체하지 않고 예외를 던진다.
    // 대체된 빈 문서가 원본 위에 저장되는 것을 막는다.
    enableContentCheck: true,
    // 본문의 맞춤법 검사를 끈다. WebView2(Chromium)는 편집 영역에 맞춤법 검사를 켜 두고 오타로 본 단어에
    // 빨간 밑줄을 긋는다. 편집기를 만들 때마다 붙으므로 메모 관리 창과 메모 창, 새 편집기 모두 같다.
    // 사용자가 적용한 밑줄 서식(<u>)과는 관계없다.
    editorProps: {
      attributes: { spellcheck: "false", autocorrect: "off", autocapitalize: "off" },
    },
    extensions: [
      StarterKit.configure({
        // 링크를 클릭해도 WebView가 이동하지 않도록 한다.
        link: { openOnClick: false },
      }),
      UniqueID.configure({ attributeName: "id", types: ID_NODE_TYPES }),
      BlockMeta.configure({ onRequestDueDate: config.onRequestDueDate }),
      ExtraShortcuts,
      FileLink.configure(config.fileLink ?? {}),
    ],
    onUpdate: config.onUpdate,
  });
}
