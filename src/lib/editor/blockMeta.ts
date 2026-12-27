import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Selection, type Transaction } from "@tiptap/pm/state";
import { ReplaceAroundStep } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView, type NodeView, type ViewMutationRecord } from "@tiptap/pm/view";

import { t } from "../i18n";
import {
  dueState,
  formatDday,
  formatDueDate,
  isValidDateString,
  todayLocal,
  type DateString,
} from "./dday";
import { slideFrom, springPop } from "../motion/transitions";
import { onlySpace } from "./tabIndent";

/** 체크박스와 마감일을 가질 수 있는 노드 유형이다. */
const META_NODE = "paragraph";
/** 체크박스나 마감일이 있는 문단의 바깥 요소에 붙는 클래스다. */
export const META_BLOCK_CLASS = "pn-block";

/**
 * 메타 없는 빈 문단인지 확인한다. 체크박스나 마감일이 있으면 글자가 없어도 비어 있지 않다.
 * 저장소(Rust)의 빈 문서 판정과 같은 규칙이므로, 정의가 바뀌면 저장소도 함께 고친다.
 */
export function isBlankParagraph(node: ProseMirrorNode | null | undefined): boolean {
  return (
    node != null &&
    node.type.name === "paragraph" &&
    node.content.size === 0 &&
    node.attrs.checked == null &&
    node.attrs.due == null
  );
}
/** Backspace를 누르면 마감일이 지워지는 상태의 문단에 붙는 클래스다. 마감일 알약에 테를 두른다. */
export const DUE_ARMED_CLASS = "pn-due-armed";
/** 그 문단에서 본문이 들어가는 요소에 붙는 클래스다. */
export const META_CONTENT_CLASS = "pn-content";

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

/**
 * 본문 애니메이션의 상태다. 편집기 하나에 하나씩 있다.
 *
 * 체크박스가 처음 생기거나 모두 사라지면 문단의 화면이 새로 만들어진다. 새 화면은 이전 화면을 모르므로
 * 사라지는 화면이 문단 식별자별로 본문의 왼쪽 위치를 남기고, 새 화면이 그 차이만큼 글자를 미끄러지게 한다.
 */
interface MotionState {
  /** 편집기가 처음 문서를 그린 뒤인지 여부다. 처음 열 때와 닫을 때는 애니메이션을 만들지 않는다. */
  ready: boolean;
  /** 이번 변경에서 사라진 문단 화면의 본문 위치다. 문단 식별자별로 둔다. 변경이 끝나면 비운다. */
  replaced: Map<string, number>;
  /** 이번 변경에서 만든 애니메이션 수다. 체크박스 문단 여러 개를 붙여 넣을 때 한꺼번에 만들지 않는다. */
  burst: number;
}

/** 한 번의 변경에서 애니메이션을 주는 최대 문단 수다. */
const MOTION_BURST_LIMIT = 12;
/** 체크박스 하나와 본문 사이의 폭이다. 화면을 잴 수 없을 때 쓴다. CSS의 18px 체크박스와 10px 간격이다. */
const CHECKBOX_SHIFT = 28;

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

/** 커서가 마감일이 있는 문단의 맨 끝에 있으면 그 문단의 위치, 아니면 `null`이다. */
export function dueParagraphAtEnd(selection: Selection): number | null {
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  const paragraph = $from.parent;
  if (paragraph.type.name !== META_NODE || paragraph.attrs.due === null) return null;
  if ($from.parentOffset !== paragraph.content.size) return null;
  return $from.before();
}

/**
 * 마감일을 Backspace로 지울 수 있는 상태인지 정한다. 마감일 알약은 줄 끝에 붙어 있다.
 * 커서를 눌러서나 방향키로 줄 끝에 옮기면 알약을 지울 수 있게 되고, 글자를 치거나 다른 곳으로 옮기면 풀린다.
 * 줄 끝에서 글자를 치다가 Backspace로 고칠 때 마감일이 지워지지 않게 하려는 것이다.
 */
export function nextDueArmed(tr: Transaction, previous: number | null): number | null {
  if (tr.docChanged) return null;
  if (!tr.selectionSet) return previous;
  if (tr.getMeta(KEEP_DUE) === true) return null;
  return dueParagraphAtEnd(tr.selection);
}

/**
 * 이 메타를 단 선택 변경은 마감일을 지울 수 있게 하지 않는다. 메모를 열며 커서를 본문 끝에 둘 때 쓴다.
 * 사용자가 옮긴 커서가 아니므로, 열자마자 누른 Backspace가 마감일을 지우지 않게 한다.
 */
export const KEEP_DUE = "pangnoteKeepDue";

function dueArmed(state: EditorState): number | null {
  return (blockMetaKey.getState(state) as number | null | undefined) ?? null;
}

function removeDue(state: EditorState, pos: number): Transaction {
  return state.tr.setNodeAttribute(pos, "due", null);
}

/**
 * 체크박스나 마감일이 있는 문단을 제목, 코드 블록 등 다른 유형으로 바꾸거나 속성 없이 다시 만드는 변경인지 확인한다.
 * 제목에는 이 속성이 없어 바꾸면 체크박스와 마감일이 사라진다. 단축키, 메뉴, 입력 규칙(`# `) 모두 여기에서 막는다.
 *
 * 단계의 모양만 보므로 문서 전체를 살피지 않는다. 글자 입력에는 비용이 들지 않는다.
 */
export function dropsMeta(tr: Transaction): boolean {
  for (let index = 0; index < tr.steps.length; index++) {
    const step = tr.steps[index];
    if (!(step instanceof ReplaceAroundStep)) continue;
    // 블록 하나의 여닫는 자리만 새 블록으로 바꾸고 본문은 그대로 두는 단계가 유형 바꾸기(setBlockType)다.
    // 문단을 합치거나 목록으로 감싸는 단계, 실행 취소는 이 모양이 아니다.
    const replacement = step.slice.content.firstChild;
    if (
      step.gapFrom !== step.from + 1 ||
      step.gapTo !== step.to - 1 ||
      step.insert !== 1 ||
      step.slice.content.childCount !== 1 ||
      !replacement?.isTextblock
    ) {
      continue;
    }
    const before = tr.docs[index].nodeAt(step.from);
    if (
      before?.type.name === META_NODE &&
      hasMeta(before) &&
      (replacement.type !== before.type ||
        replacement.attrs.checked !== before.attrs.checked ||
        replacement.attrs.due !== before.attrs.due)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 체크박스 또는 마감일이 있는 문단의 화면 표현이다.
 *
 * 체크박스는 본문 앞(`pn-gutter`), 마감일은 본문 뒤(`pn-trail`)에 본문 `<p>`의 형제 요소로 두고 편집할 수 없게 한다.
 * 본문 안에 편집 불가능한 요소를 넣지 않으므로 커서와 IME 조합은 `<p>` 안에서만 일어난다.
 * 마감일이 본문 뒤에 있으므로 마감일을 붙이거나 떼도 본문 글자의 자리는 바뀌지 않는다.
 */
class MetaParagraphView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private readonly gutter: HTMLElement | null = null;
  private readonly trail: HTMLElement | null = null;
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
    private readonly motion: MotionState,
  ) {
    this.withMeta = hasMeta(node);
    this.contentDOM = document.createElement("p");

    if (!this.withMeta) {
      this.dom = this.contentDOM;
      this.animateReplacement();
      return;
    }

    this.dom = document.createElement("div");
    this.dom.className = META_BLOCK_CLASS;
    this.gutter = document.createElement("span");
    this.gutter.className = "pn-gutter";
    this.gutter.contentEditable = "false";
    this.trail = document.createElement("span");
    this.trail.className = "pn-trail";
    this.trail.contentEditable = "false";
    this.contentDOM.className = META_CONTENT_CLASS;
    this.dom.append(this.gutter, this.contentDOM, this.trail);
    this.render();
    this.registry.add(this);
    this.animateReplacement();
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

  /** 체크박스나 마감일 표시 안의 요소인지 여부다. */
  private isDecoration(target: Node): boolean {
    return (this.gutter?.contains(target) ?? false) || (this.trail?.contains(target) ?? false);
  }

  stopEvent(event: Event): boolean {
    return this.isDecoration(event.target as Node);
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return this.isDecoration(mutation.target);
  }

  destroy(): void {
    this.registry.delete(this);
    // 같은 문단의 새 화면이 글자를 이전 자리에서 미끄러지게 할 수 있도록 본문 위치를 남긴다.
    const id = this.node.attrs.id;
    // 문단을 한꺼번에 많이 지울 때 화면을 문단마다 재지 않도록 애니메이션 한도까지만 남긴다.
    if (this.motion.ready && typeof id === "string" && this.motion.replaced.size < MOTION_BURST_LIMIT) {
      this.motion.replaced.set(id, this.withMeta ? this.measureShift(true) : 0);
    }
  }

  /**
   * 본문이 문단의 왼쪽 끝에서 떨어진 거리다. 체크박스의 폭이다.
   * 화면에서 떨어져 나가 잴 수 없으면 체크박스의 폭을 쓴다.
   */
  private measureShift(allowEstimate: boolean): number {
    if (!this.gutter) return 0;
    if (this.dom.isConnected) {
      return this.contentDOM.getBoundingClientRect().left - this.dom.getBoundingClientRect().left;
    }
    if (!allowEstimate) return Number.NaN;
    return this.checkbox ? CHECKBOX_SHIFT : 0;
  }

  /**
   * 편집 중에 새로 만들어진 문단 화면의 등장이다. 체크박스와 칩은 튀어나오고, 같은 문단이 다시 만들어진
   * 경우에는 본문이 이전 자리에서 미끄러진다. 문서를 처음 열 때는 아무것도 하지 않는다.
   * 화면의 크기를 읽는 일은 변경이 끝난 뒤 한 번만 한다.
   */
  private animateReplacement(): void {
    const { motion } = this;
    if (!motion.ready || motion.burst >= MOTION_BURST_LIMIT) return;
    motion.burst += 1;
    queueMicrotask(() => {
      motion.burst = 0;
      const id = this.node.attrs.id;
      const previous = typeof id === "string" ? motion.replaced.get(id) : undefined;
      // 같은 변경의 다른 문단이 읽을 수 있도록 다음 작업에서 비운다
      setTimeout(() => motion.replaced.clear(), 0);
      if (!this.dom.isConnected) return;
      if (this.checkbox) springPop(this.checkbox, 0.4, "::before");
      if (this.dueChip) springPop(this.dueChip, 0.6);
      if (previous !== undefined && Number.isFinite(previous)) {
        slideFrom(this.contentDOM, previous - this.measureShift(false));
      }
    });
  }

  /** 처음 그린 뒤인지 여부다. 처음 그릴 때는 애니메이션을 주지 않는다. 문서를 열 때 모든 체크박스가 튀지 않게 한다. */
  private rendered = false;

  private render(): void {
    if (!this.gutter || !this.trail) return;
    const checked = this.node.attrs.checked as CheckedState;
    const due = this.node.attrs.due as DateString | null;
    const wasChecked = this.checkbox?.getAttribute("aria-checked") === "true";
    const hadCheckbox = this.checkbox !== null;
    const hadDue = this.dueChip !== null;
    // 체크박스가 생기거나 사라지면 본문이 옆으로 밀린다. 그때만 이전 위치를 잰다. 마감일은 본문 뒤에 있어 밀지 않는다.
    const structureChanges = this.rendered && this.motion.ready && (checked === null) === hadCheckbox;
    const shiftBefore = structureChanges ? this.measureShift(false) : Number.NaN;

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
      this.checkbox.setAttribute("aria-label", checked ? t("완료 해제") : t("완료"));
    }

    if (due === null) {
      this.dueChip?.remove();
      this.dueChip = null;
      this.dueDate = null;
      this.dueDday = null;
    } else {
      if (!this.dueChip || !this.dueDate || !this.dueDday) {
        const request = (): void => {
          const pos = this.getPos();
          if (pos !== undefined) this.options.onRequestDueDate?.(pos);
        };
        this.dueChip = this.createButton("pn-due", request);
        // 링크 알약처럼 오른쪽 클릭으로도 다룰 수 있다. 달력에 바꾸기와 삭제가 있다.
        this.dueChip.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          request();
        });
        this.dueDate = document.createElement("span");
        this.dueDate.className = "pn-due-date";
        this.dueDday = document.createElement("span");
        this.dueDday.className = "pn-dday";
        this.dueChip.append(this.dueDate, this.dueDday);
        this.trail.append(this.dueChip);
      }
      const today = todayLocal();
      this.dueDate.textContent = formatDueDate(due, today);
      this.dueDday.textContent = formatDday(due, today);
      this.dueChip.dataset.state = dueState(due, today);
      this.dueChip.setAttribute("aria-label", t("마감일 {0}, {1}. 눌러서 바꾸기", formatDueDate(due, today), formatDday(due, today)));
    }

    if (this.rendered) {
      // 체크박스가 새로 생기거나 완료로 바뀌면 스프링 곡선으로 커졌다가 돌아온다. 마감일이 새로 붙으면 커지며 나타난다.
      if (this.checkbox && (!hadCheckbox || (checked === true && !wasChecked))) {
        springPop(this.checkbox, hadCheckbox ? 0.7 : 0.4, "::before");
      }
      if (this.dueChip && !hadDue) springPop(this.dueChip, 0.6);
      if (Number.isFinite(shiftBefore)) slideFrom(this.contentDOM, shiftBefore - this.measureShift(false));
    }
    this.rendered = true;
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


const blockMetaKey = new PluginKey<number | null>("blockMeta");

/**
 * 문단의 체크박스와 마감일을 노드 속성으로 관리한다.
 *
 * 체크박스로 전환해도 노드 유형이 바뀌지 않으므로 본문, 서식, 문단 ID, 마감일이 그대로 유지된다.
 * 완료 표시는 속성에 따라 CSS로 적용하며 본문의 서식을 변경하지 않는다.
 */
export const BlockMeta = Extension.create<
  BlockMetaOptions,
  { views: Set<MetaParagraphView>; motion: MotionState }
>({
  name: "blockMeta",

  // 기본 Enter, Backspace, Mod-Enter 키맵보다 먼저 실행되어야 한다.
  priority: 1000,

  addOptions() {
    return { onRequestDueDate: null };
  },

  addStorage() {
    return {
      views: new Set<MetaParagraphView>(),
      motion: { ready: false, replaced: new Map<string, number>(), burst: 0 },
    };
  },

  // 문서를 처음 그린 뒤부터 본문 애니메이션을 만든다. 닫을 때는 다시 멈춘다.
  onCreate() {
    this.storage.motion.ready = true;
  },

  onDestroy() {
    this.storage.motion.ready = false;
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
          // 웹 링크처럼 다음 줄로 이어지지 않는 서식은 뺀다. 기본 분할과 같다.
          const { splittableMarks } = editor.extensionManager;
          const marks = (state.storedMarks ?? state.selection.$to.marks()).filter((mark) =>
            splittableMarks.includes(mark.type.name),
          );
          if (!tr.selection.empty) tr.deleteSelection();

          const $cursor = tr.selection.$from;
          const current = $cursor.parent;
          const isCheckbox = current.attrs.checked !== null;
          const newAttrs = { checked: isCheckbox ? false : null };
          // 목록 항목 안에서는 목록 항목도 함께 나누어 새 목록 항목을 만든다.
          // 목록의 기본 분할은 문단의 속성을 그대로 복사하므로 여기에서 직접 처리한다.
          const parent = $cursor.depth > 1 ? $cursor.node(-1) : null;
          const listItem = parent?.type.name === "listItem" ? parent : null;
          // 앞에 띄운 칸만 있으면 문단의 맨 앞으로 본다.
          const atFront = current.textBetween(0, $cursor.parentOffset, null, "\ufffc").trim() === "";

          if (isCheckbox && (current.content.size === 0 || onlySpace(current))) {
            // 빈 체크박스 문단에서는 새 문단을 만들지 않고 일반 문단으로 되돌린다. 띄운 칸만 있어도 빈 문단으로 본다.
            tr.delete($cursor.start(), $cursor.end());
            tr.setNodeAttribute($cursor.before(), "checked", null);
          } else if (atFront && $cursor.parentOffset < current.content.size) {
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
        // 줄 끝을 눌러 커서를 둔 상태(알약에 테가 보인다)에서는 줄 끝의 마감일을 먼저 지운다.
        // 줄 맨 앞의 체크박스를 Backspace로 먼저 해제하는 것과 같은 규칙이다.
        const armed = dueArmed(editor.state);
        if (armed !== null && armed === dueParagraphAtEnd(selection) && $from.parent.content.size > 0) {
          editor.view.dispatch(removeDue(editor.state, armed));
          return true;
        }
        if ($from.parentOffset !== 0) return false;
        const paragraph = $from.parent;
        if (paragraph.type.name !== META_NODE || paragraph.attrs.checked === null) return false;

        // 체크박스 문단의 맨 앞에서는 문단을 합치기 전에 체크박스를 먼저 해제한다.
        return editor.commands.command(({ tr }) => {
          tr.setNodeAttribute($from.before(), "checked", null);
          return true;
        });
      },

      // 줄 끝에서 Delete를 누르면 커서 바로 뒤에 있는 마감일을 지운다. 다음 줄과 합치는 것은 그다음이다.
      Delete: ({ editor }) => {
        const pos = dueParagraphAtEnd(editor.state.selection);
        if (pos === null) return false;
        editor.view.dispatch(removeDue(editor.state, pos));
        return true;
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
        filterTransaction: (tr) => !dropsMeta(tr),
        state: {
          init: (): number | null => null,
          apply: (tr, previous: number | null) => nextDueArmed(tr, previous),
        },
        props: {
          // 마감일을 Backspace로 지울 수 있을 때 그 문단에 표시를 붙인다. 문단 하나에만 붙는다.
          decorations: (state) => {
            const pos = dueArmed(state);
            const node = pos === null ? null : state.doc.nodeAt(pos);
            if (pos === null || !node) return null;
            return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: DUE_ARMED_CLASS })]);
          },
          nodeViews: {
            [META_NODE]: (node, view, getPos) =>
              new MetaParagraphView(node, view, getPos, options, storage.views, storage.motion),
          },
        },
      }),
    ];
  },
});
