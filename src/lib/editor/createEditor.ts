import { Editor, Extension, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import UniqueID from "@tiptap/extension-unique-id";
import StarterKit from "@tiptap/starter-kit";

import { BlockMeta } from "./blockMeta";
import { FileLink, type FileLinkOptions } from "./fileLink";

/** 고유 식별자를 부여하는 블록 유형이다. 인용문과 목록 항목은 내부 문단이 식별자를 가진다. */
export const ID_NODE_TYPES = ["paragraph", "heading", "codeBlock"];

/** 기본 확장에 없는 단축키를 추가한다. 취소선의 기본 단축키는 Ctrl+Shift+S다. */
const ExtraShortcuts = Extension.create({
  name: "extraShortcuts",
  // 기본 키맵(Backspace의 입력 규칙 되돌리기)보다 먼저, 체크박스 처리(1000)보다는 나중에 실행한다.
  priority: 500,
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
      // 구분선 바로 뒤 줄의 맨 앞에서 Backspace를 누르면 구분선을 지운다.
      // 기본 동작은 ---를 친 직후라면 입력 규칙을 되돌려 구분선을 --- 글자로 바꾼다.
      Backspace: ({ editor }) => {
        const { selection, doc } = editor.state;
        if (!(selection instanceof TextSelection) || !selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset !== 0 || !$from.parent.isTextblock) return false;
        const before = $from.before();
        const previous = doc.resolve(before).nodeBefore;
        if (previous?.type.name !== "horizontalRule") return false;
        return editor.commands.command(({ tr }) => {
          tr.delete(before - previous.nodeSize, before);
          return true;
        });
      },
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
