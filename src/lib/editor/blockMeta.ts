import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView, NodeView, ViewMutationRecord } from "@tiptap/pm/view";

import {
  dueState,
  formatDday,
  formatDueDate,
  isValidDateString,
  todayLocal,
  type DateString,
} from "./dday";

/** 체크박스와 마감일을 가질 수 있는 노드 유형이다. */
const META_NODE = "paragraph";

/**
 * 문단의 체크박스 상태다.
 * `null`은 일반 문단, `false`는 미완료 체크박스, `true`는 완료된 체크박스다.
 */
export type CheckedState = boolean | null;

export interface BlockMetaOptions {
  /** 마감일 표시를 클릭했거나 단축키를 눌렀을 때 호출된다. `pos`는 대상 문단의 위치다. */
  onRequestDueDate: ((pos: number) => void) | null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    blockMeta: {
      /** 선택 범위의 문단을 체크박스 문단으로 바꾸거나, 모두 체크박스이면 일반 문단으로 되돌린다. */
      toggleCheckbox: () => ReturnType;
      /** 선택 범위에 있는 체크박스 문단의 완료 여부를 전환한다. */
      toggleChecked: () => ReturnType;
      /** 선택 범위의 문단에 마감일을 설정한다. `null`이면 삭제한다. */
      setDueDate: (due: DateString | null) => ReturnType;
      /** 마감일 표시를 현재 날짜 기준으로 다시 계산한다. 문서는 변경하지 않는다. */
      refreshDueLabels: () => ReturnType;
    };
  }
}

interface MetaParagraph {
  node: ProseMirrorNode;
  pos: number;
}

/** 선택 범위에 걸친 문단을 문서 순서대로 반환한다. */
function paragraphsInSelection(tr: Transaction): MetaParagraph[] {
  const { from, to } = tr.selection;
  const found: MetaParagraph[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === META_NODE) {
      found.push({ node, pos });
      return false;
    }
    return true;
  });
  return found;
}

function hasMeta(node: ProseMirrorNode): boolean {
  return node.attrs.checked !== null || node.attrs.due !== null;
}

/**
 * 체크박스 또는 마감일이 있는 문단의 화면 표현이다.
 *
 * 체크박스와 마감일 표시는 본문 `<p>`의 형제 요소로 두고 편집할 수 없게 한다.
 * 본문 안에 편집 불가능한 요소를 넣지 않으므로 커서와 IME 조합은 `<p>` 안에서만 일어난다.
 */
class MetaParagraphView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private readonly gutter: HTMLElement | null = null;
  private checkbox: HTMLButtonElement | null = null;
  private dueChip: HTMLButtonElement | null = null;
  private dueDate: HTMLElement | null = null;
  private dueDday: HTMLElement | null = null;
  private readonly withMeta: boolean;

  constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    private readonly options: BlockMetaOptions,
    private readonly registry: Set<MetaParagraphView>,
  ) {
    this.withMeta = hasMeta(node);
    this.contentDOM = document.createElement("p");

    if (!this.withMeta) {
      this.dom = this.contentDOM;
      return;
    }

    this.dom = document.createElement("div");
    this.dom.className = "pn-block";
    this.gutter = document.createElement("span");
    this.gutter.className = "pn-gutter";
    this.gutter.contentEditable = "false";
    this.contentDOM.className = "pn-content";
    this.dom.append(this.gutter, this.contentDOM);
    this.render();
    this.registry.add(this);
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    // 메타데이터의 유무가 바뀌면 DOM 구조가 달라지므로 다시 생성한다.
    if (hasMeta(node) !== this.withMeta) return false;
    this.node = node;
    if (this.withMeta) this.render();
    return true;
  }

  /** 마감일 표시를 현재 날짜 기준으로 다시 그린다. */
  refresh(): void {
    this.render();
  }

  stopEvent(event: Event): boolean {
    return this.gutter !== null && this.gutter.contains(event.target as Node);
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return this.gutter !== null && this.gutter.contains(mutation.target);
  }

  destroy(): void {
    this.registry.delete(this);
  }

  private render(): void {
    if (!this.gutter) return;
    const checked = this.node.attrs.checked as CheckedState;
    const due = this.node.attrs.due as DateString | null;

    if (checked === null) {
      this.dom.removeAttribute("data-checked");
      this.checkbox?.remove();
      this.checkbox = null;
    } else {
      this.dom.setAttribute("data-checked", String(checked));
      if (!this.checkbox) {
        this.checkbox = this.createButton("pn-check", () => this.setChecked());
        this.checkbox.setAttribute("role", "checkbox");
        this.gutter.prepend(this.checkbox);
      }
      this.checkbox.setAttribute("aria-checked", String(checked));
      this.checkbox.setAttribute("aria-label", checked ? "완료 해제" : "완료");
    }

    if (due === null) {
      this.dueChip?.remove();
      this.dueChip = null;
      this.dueDate = null;
      this.dueDday = null;
    } else {
      if (!this.dueChip || !this.dueDate || !this.dueDday) {
        this.dueChip = this.createButton("pn-due", () => {
          const pos = this.getPos();
          if (pos !== undefined) this.options.onRequestDueDate?.(pos);
        });
        this.dueDate = document.createElement("span");
        this.dueDate.className = "pn-due-date";
        this.dueDday = document.createElement("span");
        this.dueDday.className = "pn-dday";
        this.dueChip.append(this.dueDate, this.dueDday);
        this.gutter.append(this.dueChip);
      }
      const today = todayLocal();
      this.dueDate.textContent = formatDueDate(due, today);
      this.dueDday.textContent = formatDday(due, today);
      this.dueChip.dataset.state = dueState(due, today);
      this.dueChip.setAttribute("aria-label", `마감일 ${due}`);
    }
  }

  private createButton(className: string, onActivate: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    // 버튼을 눌러도 편집기의 선택 영역과 포커스가 유지되도록 한다.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", onActivate);
    return button;
  }

  private setChecked(): void {
    // 편집이 막힌 상태에서는 완료 여부도 바꾸지 않는다.
    if (!this.view.editable) return;
    const pos = this.getPos();
    if (pos === undefined) return;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current || current.type.name !== META_NODE || current.attrs.checked === null) return;
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, "checked", !current.attrs.checked));
  }
}


const blockMetaKey = new PluginKey("blockMeta");

/**
 * 문단의 체크박스와 마감일을 노드 속성으로 관리한다.
 *
 * 체크박스로 전환해도 노드 유형이 바뀌지 않으므로 본문, 서식, 문단 ID, 마감일이 그대로 유지된다.
 * 완료 표시는 속성에 따라 CSS로 적용하며 본문의 서식을 변경하지 않는다.
 */
export const BlockMeta = Extension.create<BlockMetaOptions, { views: Set<MetaParagraphView> }>({
  name: "blockMeta",

  // 기본 Enter, Backspace, Mod-Enter 키맵보다 먼저 실행되어야 한다.
  priority: 1000,

  addOptions() {
    return { onRequestDueDate: null };
  },

  addStorage() {
    return { views: new Set<MetaParagraphView>() };
  },

  addGlobalAttributes() {
    return [
      {
        types: [META_NODE],
        attributes: {
          checked: {
            default: null,
            // 새로 만들어지는 문단은 완료 여부를 상속하지 않는다.
            keepOnSplit: false,
            parseHTML: (element) => {
              const value = element.getAttribute("data-checked");
              return value === "true" ? true : value === "false" ? false : null;
            },
            renderHTML: (attributes) =>
              attributes.checked === null ? {} : { "data-checked": String(attributes.checked) },
          },
          due: {
            default: null,
            // 새로 만들어지는 문단은 마감일을 상속하지 않는다.
            keepOnSplit: false,
            parseHTML: (element) => {
              const value = element.getAttribute("data-due");
              return isValidDateString(value) ? value : null;
            },
            renderHTML: (attributes) => (attributes.due === null ? {} : { "data-due": attributes.due }),
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      toggleCheckbox:
        () =>
        ({ tr, dispatch }) => {
          const paragraphs = paragraphsInSelection(tr);
          if (paragraphs.length === 0) return false;
          const allCheckboxes = paragraphs.every(({ node }) => node.attrs.checked !== null);
          if (dispatch) {
            for (const { node, pos } of paragraphs) {
              if (allCheckboxes) tr.setNodeAttribute(pos, "checked", null);
              else if (node.attrs.checked === null) tr.setNodeAttribute(pos, "checked", false);
            }
          }
          return true;
        },

      toggleChecked:
        () =>
        ({ tr, dispatch }) => {
          const checkboxes = paragraphsInSelection(tr).filter(({ node }) => node.attrs.checked !== null);
          if (checkboxes.length === 0) return false;
          // 미완료가 하나라도 있으면 모두 완료로, 모두 완료이면 모두 미완료로 바꾼다.
          const next = checkboxes.some(({ node }) => node.attrs.checked === false);
          if (dispatch) {
            for (const { pos } of checkboxes) tr.setNodeAttribute(pos, "checked", next);
          }
          return true;
        },

      setDueDate:
        (due) =>
        ({ tr, dispatch }) => {
          if (due !== null && !isValidDateString(due)) return false;
          const paragraphs = paragraphsInSelection(tr);
          if (paragraphs.length === 0) return false;
          if (dispatch) {
            for (const { pos } of paragraphs) tr.setNodeAttribute(pos, "due", due);
          }
          return true;
        },

      refreshDueLabels: () => () => {
        for (const view of this.storage.views) view.refresh();
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection)) return false;
        // 선택 영역을 지운 뒤 커서가 남는 문단을 기준으로 판단한다.
        const paragraph = selection.$from.parent;
        // 메타데이터가 없는 문단은 기본 동작을 따른다. 식별자는 UniqueID 확장이 관리한다.
        if (paragraph.type.name !== META_NODE || !hasMeta(paragraph)) return false;

        return editor.commands.command(({ tr, state }) => {
          const marks = state.storedMarks ?? state.selection.$to.marks();
          if (!tr.selection.empty) tr.deleteSelection();

          const $cursor = tr.selection.$from;
          const current = $cursor.parent;
          const isCheckbox = current.attrs.checked !== null;
          const newAttrs = { checked: isCheckbox ? false : null };
          // 목록 항목 안에서는 목록 항목도 함께 나누어 새 목록 항목을 만든다.
          // 목록의 기본 분할은 문단의 속성을 그대로 복사하므로 여기에서 직접 처리한다.
          const parent = $cursor.depth > 1 ? $cursor.node(-1) : null;
          const listItem = parent?.type.name === "listItem" ? parent : null;

          if (isCheckbox && current.content.size === 0) {
            // 빈 체크박스 문단에서는 새 문단을 만들지 않고 일반 문단으로 되돌린다.
            tr.setNodeAttribute($cursor.before(), "checked", null);
          } else if ($cursor.parentOffset === 0 && current.content.size > 0) {
            // 문단의 맨 앞에서는 위에 빈 문단을 넣는다. 본문이 있는 기존 문단은 그대로 두므로
            // 식별자, 완료 여부, 마감일이 본문과 함께 유지된다.
            const empty = current.type.create(newAttrs);
            if (listItem && $cursor.index(-1) === 0) {
              tr.insert($cursor.before(-1), listItem.type.create(listItem.attrs, empty));
            } else {
              tr.insert($cursor.before(), empty);
            }
          } else {
            // 뒤쪽 문단은 새 문단이다. 식별자와 마감일을 물려받지 않으며,
            // 체크박스 문단에서 나뉜 경우에는 미완료 체크박스가 된다.
            const newParagraph = { type: current.type, attrs: newAttrs };
            if (listItem) {
              tr.split($cursor.pos, 2, [
                { type: listItem.type, attrs: listItem.attrs },
                newParagraph,
              ]);
            } else {
              tr.split($cursor.pos, 1, [newParagraph]);
            }
            tr.ensureMarks(marks);
          }
          tr.scrollIntoView();
          return true;
        });
      },

      Backspace: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection) || !selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset !== 0) return false;
        const paragraph = $from.parent;
        if (paragraph.type.name !== META_NODE || paragraph.attrs.checked === null) return false;

        // 체크박스 문단의 맨 앞에서는 문단을 합치기 전에 체크박스를 먼저 해제한다.
        return editor.commands.command(({ tr }) => {
          tr.setNodeAttribute($from.before(), "checked", null);
          return true;
        });
      },

      "Mod-Enter": ({ editor }) => {
        // 코드 블록 등 문단이 아닌 곳에서는 기본 동작에 맡긴다.
        if (editor.state.selection.$from.parent.type.name !== META_NODE) return false;
        editor.commands.toggleChecked();
        // 체크박스 문단이 아니어도 줄바꿈이 삽입되지 않도록 키 입력을 소비한다.
        return true;
      },

      "Mod-Shift-c": ({ editor }) => editor.commands.toggleCheckbox(),

      "Mod-Shift-d": ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== META_NODE) return false;
        this.options.onRequestDueDate?.($from.before());
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const { options, storage } = this;
    return [
      new Plugin({
        key: blockMetaKey,
        props: {
          nodeViews: {
            [META_NODE]: (node, view, getPos) =>
              new MetaParagraphView(node, view, getPos, options, storage.views),
          },
        },
      }),
    ];
  },
});
