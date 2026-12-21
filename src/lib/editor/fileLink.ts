import { mergeAttributes, Node } from "@tiptap/core";

import { t } from "../i18n";
import { springPop } from "../motion/transitions";
import { chipLeave } from "./chipLeave";
import { checkLinkPath, type LinkKind } from "./linkPath";

/** 메모 안의 파일·폴더·네트워크 경로 링크다. 파일을 복사하지 않고 경로만 기억한다. */
export interface FileLinkAttrs {
  path: string;
  name: string;
  kind: LinkKind;
}

export interface FileLinkOptions {
  /** 링크를 눌렀을 때 연다. 끝날 때까지 링크가 "여는 중"으로 보인다. */
  onOpen: ((attrs: FileLinkAttrs) => Promise<void>) | null;
  /** 링크를 오른쪽 클릭했을 때 메뉴를 연다. 좌표는 화면 기준이다. */
  onMenu: ((pos: number, attrs: FileLinkAttrs, x: number, y: number) => void) | null;
  /** Ctrl+O, Ctrl+Shift+O로 링크 추가 창의 파일이나 폴더 탭을 연다. */
  onPick: ((mode: "file" | "folder") => void) | null;
}

declare module "@tiptap/core" {
  interface Storage {
    fileLink: { inserted: Set<string> };
  }
  interface Commands<ReturnType> {
    fileLink: {
      /** 커서 자리에 링크를 넣고 뒤에 공백을 하나 둔다. 공백이 있어야 링크 뒤에 바로 이어 쓸 수 있다. */
      insertFileLink: (attrs: FileLinkAttrs) => ReturnType;
      /** `pos`의 링크를 바꾼다. 그 자리에 링크가 없으면 바꾸지 않는다. */
      updateFileLink: (pos: number, attrs: FileLinkAttrs) => ReturnType;
      /** `pos`의 링크를 지운다. 경로가 가리키는 파일은 건드리지 않는다. */
      removeFileLink: (pos: number) => ReturnType;
    };
  }
}

const KINDS: LinkKind[] = ["file", "folder", "network"];

function kindOf(value: unknown): LinkKind {
  return KINDS.includes(value as LinkKind) ? (value as LinkKind) : "file";
}

function attrsOf(node: { attrs: Record<string, unknown> }): FileLinkAttrs {
  return { path: String(node.attrs.path ?? ""), name: String(node.attrs.name ?? ""), kind: kindOf(node.attrs.kind) };
}

export const FileLink = Node.create<FileLinkOptions, { inserted: Set<string> }>({
  name: "fileLink",
  group: "inline",
  inline: true,
  // 글자처럼 커서가 드나들지 않는 하나의 덩어리다. 안의 글자는 편집하지 않는다.
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { onOpen: null, onMenu: null, onPick: null };
  },

  addStorage() {
    // 방금 넣은 링크의 경로다. 그 링크만 나타날 때 튀어나온다. 문서를 열 때는 튀지 않는다.
    return { inserted: new Set<string>() };
  },

  addAttributes() {
    return {
      path: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-path") ?? "",
        renderHTML: (attributes) => ({ "data-path": attributes.path }),
      },
      name: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-name") ?? element.textContent ?? "",
        renderHTML: (attributes) => ({ "data-name": attributes.name }),
      },
      kind: {
        default: "file",
        parseHTML: (element) => kindOf(element.getAttribute("data-kind")),
        renderHTML: (attributes) => ({ "data-kind": attributes.kind }),
      },
    };
  },

  parseHTML() {
    // 다른 곳에서 붙여넣은 HTML에도 이 모양이 있을 수 있다. 링크로 쓸 수 없는 경로면 링크로 만들지 않고 글자로 둔다.
    return [
      {
        tag: "span[data-file-link]",
        getAttrs: (element) => (checkLinkPath(element.getAttribute("data-path") ?? "").ok ? null : false),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-file-link": "" }, HTMLAttributes), node.attrs.name || node.attrs.path];
  },

  renderText({ node }) {
    return node.attrs.name || node.attrs.path;
  },

  addCommands() {
    return {
      insertFileLink:
        (attrs) =>
        ({ commands, tr }) => {
          // 코드 블록처럼 링크를 받지 않는 글에 넣으면 그 글이 둘로 나뉜다.
          const { $from } = tr.selection;
          if ($from.parent.isTextblock && !$from.parent.canReplaceWith($from.index(), $from.index(), this.type)) return false;
          this.storage.inserted.clear();
          this.storage.inserted.add(attrs.path);
          return commands.insertContent([
            { type: this.name, attrs },
            { type: "text", text: " " },
          ]);
        },

      updateFileLink:
        (pos, attrs) =>
        ({ tr, state, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
          return true;
        },

      removeFileLink:
        (pos) =>
        ({ tr, state, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) tr.delete(pos, pos + node.nodeSize);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      "Mod-o": () => {
        this.options.onPick?.("file");
        return true;
      },
      "Mod-Shift-o": () => {
        this.options.onPick?.("folder");
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [chipLeave()];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      let current = attrsOf(node);
      let opening = false;

      // 아이콘(종류)과 바깥으로 여는 표시는 CSS가 그린다. 링크 하나에 요소 두 개만 둔다.
      const dom = document.createElement("span");
      dom.className = "pn-filelink";
      dom.contentEditable = "false";
      dom.setAttribute("role", "link");
      dom.tabIndex = -1;
      const label = document.createElement("span");
      label.className = "pn-filelink-name";
      dom.append(label);

      const render = (): void => {
        const text = current.name || current.path;
        dom.dataset.kind = current.kind;
        label.textContent = text;
        // 실제 경로는 마우스를 올리면 볼 수 있다.
        dom.title = current.path;
        dom.setAttribute("aria-label", t("{0} 열기, 경로 {1}", text, current.path));
      };
      render();

      // 누르는 순간 편집기가 커서를 옮기거나 링크를 선택하지 않게 한다.
      dom.addEventListener("mousedown", (event) => {
        if (event.button === 0) event.preventDefault();
      });
      dom.addEventListener("click", (event) => {
        event.preventDefault();
        const open = this.options.onOpen;
        if (opening || !open) return;
        opening = true;
        dom.classList.add("opening");
        void open(current).finally(() => {
          opening = false;
          dom.classList.remove("opening");
        });
      });
      dom.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const pos = getPos();
        if (typeof pos === "number") this.options.onMenu?.(pos, current, event.clientX, event.clientY);
      });

      if (this.storage.inserted.delete(current.path)) queueMicrotask(() => springPop(dom, 0.5));

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false;
          const next = attrsOf(updated);
          if (next.path !== current.path || next.name !== current.name || next.kind !== current.kind) {
            current = next;
            render();
            // 이름이나 경로를 바꾸면 조금 커졌다가 돌아온다
            springPop(dom, 0.85);
          }
          return true;
        },
        stopEvent: (event) => event.type === "mousedown" || event.type === "click" || event.type === "contextmenu",
        ignoreMutation: () => true,
        selectNode: () => dom.classList.add("selected"),
        deselectNode: () => dom.classList.remove("selected"),
      };
    };
  },
});
