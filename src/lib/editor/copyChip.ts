import { Extension, mergeAttributes, Node, type Editor } from "@tiptap/core";
import { NodeSelection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";

import { t } from "../i18n";
import { prefersReducedMotion } from "../motion/prefersReducedMotion";
import { markRestored } from "./chipLeave";
import { EASE_SOFT } from "../motion/ease";

/** 클릭 복사로 만들 수 있는 최대 글자 수다. 한 줄의 값을 복사하는 용도다. */
export const COPY_TEXT_LIMIT = 500;
/** 복사한 뒤 체크 표시를 보이는 시간이다. */
export const COPIED_MILLISECONDS = 1500;

export interface CopyChipOptions {
  /** 눌렀을 때 글자를 복사한다. 복사했으면 `true`다. */
  onCopy: ((text: string) => Promise<boolean>) | null;
  /** 오른쪽 클릭했을 때 메뉴를 연다. 좌표는 화면 기준이다. */
  onMenu: ((pos: number, text: string, x: number, y: number) => void) | null;
}

declare module "@tiptap/core" {
  interface Storage {
    copyChip: { inserted: boolean };
  }
}

/** 클릭 복사로 바꿀 수 없는 이유다. `empty`는 고른 글자가 없음, `line`은 한 줄의 글자가 아님, `long`은 너무 김이다. */
export type CopyChipIssue = "empty" | "line" | "long";

/** 줄바꿈과 제어 문자만 공백으로 바꾼다. 복사할 값이므로 탭과 연속된 공백은 그대로 둔다. 붙여넣은 HTML의 값도 이 규칙으로 정리한다. */
function oneLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  return [...text.replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim()].slice(0, COPY_TEXT_LIMIT).join("");
}

/** 낱말을 감싸는 괄호와 따옴표의 짝이다. */
const PAIRS: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}", "<": ">", '"': '"', "'": "'", "“": "”", "‘": "’", "「": "」" };
/** 낱말이 하나도 없는, 부호만 이어진 글자다. */
const ONLY_SIGNS = /^[\p{P}\p{S}]*$/u;

/**
 * 커서가 놓인 낱말의 범위다. 공백이 아닌 글자가 이어진 만큼이다. 아이디나 코드처럼 부호로 끝나는 값이 많으므로
 * `!`, `?`, `.` 같은 부호도 값에 넣는다. 낱말 전체를 감싼 괄호와 따옴표, 그 뒤에 붙은 부호, 끝의 쉼표와 쌍점만 뺀다.
 */
function wordAt({ selection }: EditorState): { from: number; to: number } | null {
  const { parent, parentOffset, pos } = selection.$from;
  if (!parent.isTextblock) return null;
  // 글자가 아닌 것(줄바꿈, 링크, 클릭 복사)은 한 칸짜리 공백으로 세어 위치가 어긋나지 않게 한다.
  const text = parent.textBetween(0, parent.content.size, "", " ");
  let from = parentOffset;
  let to = parentOffset;
  while (from > 0 && !/\s/.test(text[from - 1])) from -= 1;
  while (to < text.length && !/\s/.test(text[to])) to += 1;
  const word = text.slice(from, to);
  let start = 0;
  let end = word.length;
  for (;;) {
    const close = PAIRS[word[start]];
    const at = close === undefined ? -1 : word.lastIndexOf(close, end - 1);
    // 닫는 짝 뒤에 다른 글자가 있으면 감싼 것이 아니라 값의 일부다.
    if (at <= start || !/^[.,;:!?]*$/.test(word.slice(at + 1, end))) break;
    start += 1;
    end = at;
  }
  while (end > start && ",:;".includes(word[end - 1])) end -= 1;
  if (end <= start || ONLY_SIGNS.test(word.slice(start, end))) return null;
  const base = pos - parentOffset;
  return { from: base + from + start, to: base + from + end };
}

/** 고른 글자가 없을 때 되돌릴 클릭 복사의 위치다. 커서에 붙어 있거나, 공백 하나를 사이에 두고 낱말이 아닌 곳에 커서가 있을 때다. */
function copyChipBeside(state: EditorState): number[] {
  const { $from, from } = state.selection;
  if ($from.nodeBefore?.type.name === "copyChip") return [from - 1];
  if ($from.nodeAfter?.type.name === "copyChip") return [from];
  // 문단의 끝에서 만들면 커서가 공백 하나 다음에 있다.
  if ($from.nodeBefore?.text !== " " || $from.parentOffset < 2 || wordAt(state) !== null) return [];
  return state.doc.nodeAt(from - 2)?.type.name === "copyChip" ? [from - 2] : [];
}

/** 단추를 눌렀을 때 글자로 되돌릴 클릭 복사의 위치다. 한 문단 안을 골랐으면 그 안에서, 고른 글자가 없으면 커서 옆에서 찾는다. */
export function copyChipsIn(state: EditorState): number[] {
  const { selection, doc } = state;
  const found: number[] = [];
  if (selection.empty) return copyChipBeside(state);
  if (!selection.$from.parent.isTextblock || !selection.$from.sameParent(selection.$to)) return found;
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === "copyChip") found.push(pos);
  });
  return found;
}

/**
 * `positions`의 클릭 복사를 보통 글자로 되돌리는 변경이다. 글자의 서식은 그대로다.
 * 되돌린 글자를 고르거나(`select`), 커서를 글자의 앞(`start`)이나 뒤(`end`)에 둔다.
 */
export function restoreText(state: EditorState, positions: number[], cursor: "select" | "start" | "end" = "select"): Transaction {
  const { tr } = state;
  const ranges: { from: number; to: number }[] = [];
  for (const pos of positions) {
    const node = state.doc.nodeAt(pos);
    const text = String(node?.attrs.text ?? "");
    if (node?.type.name !== "copyChip" || text === "") continue;
    const from = tr.mapping.map(pos);
    tr.replaceWith(from, from + node.nodeSize, state.schema.text(text, node.marks));
    ranges.push({ from, to: from + text.length });
  }
  if (ranges.length === 0) return tr;
  const first = ranges[0].from;
  const last = ranges[ranges.length - 1].to;
  tr.setSelection(TextSelection.create(tr.doc, cursor === "end" ? last : first, cursor === "start" ? first : last));
  return markRestored(tr, ranges);
}

/** 고른 글자나 커서가 놓인 낱말을 클릭 복사로 바꾸는 변경이다. 바꿀 수 없으면 이유를 돌려준다. */
export function makeCopyChip(state: EditorState): Transaction | CopyChipIssue {
  const { selection, schema, doc } = state;
  const range = selection.empty ? wordAt(state) : selection;
  if (range === null) return "empty";
  const { from, to } = range;
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  const type = schema.nodes.copyChip;
  if (
    selection instanceof NodeSelection ||
    !$from.sameParent($to) ||
    !$from.parent.isTextblock ||
    !$from.parent.canReplaceWith($from.index(), $to.indexAfter(), type)
  ) {
    return "line";
  }
  let plain = true;
  doc.nodesBetween(from, to, (node) => {
    if (node.isInline && !node.isText) plain = false;
  });
  if (!plain) return "line";

  const raw = doc.textBetween(from, to);
  const text = raw.trim();
  if (text === "") return "empty";
  if ([...text].length > COPY_TEXT_LIMIT) return "long";
  // 앞뒤의 공백은 복사할 값이 아니므로 밖에 남긴다.
  const start = from + raw.length - raw.trimStart().length;
  const end = start + text.length;
  // 웹 링크와 코드 서식은 빼고 굵게 같은 서식만 이어받는다. 눌렀을 때 브라우저가 열리지 않게 한다.
  const marks = doc.resolve(start + 1).marks().filter((mark) => mark.type.name !== "link" && mark.type.name !== "code");
  const { tr } = state;
  tr.replaceWith(start, end, type.create({ text: oneLine(text) }, null, marks));
  // 문단의 끝이면 바로 이어 쓸 수 있게 공백을 하나 둔다(insertFileLink와 같다). 글 중간이면 커서를 바로 뒤에 두어
  // 단추를 다시 눌렀을 때 다음 낱말이 아니라 방금 만든 것을 되돌리게 한다.
  const last = end === $from.end();
  if (last) tr.insert(start + 1, schema.text(" "));
  return tr.setSelection(TextSelection.create(tr.doc, last ? start + 2 : start + 1));
}

/** 고른 글자나 커서가 놓인 낱말을 클릭 복사로 바꾸거나, 고른 범위나 커서 옆에 클릭 복사가 있으면 글자로 되돌린다. 바꿀 수 없으면 이유를 돌려준다. */
export function toggleCopyChip(editor: Editor): CopyChipIssue | null {
  const chips = copyChipsIn(editor.state);
  const result = chips.length > 0 ? restoreText(editor.state, chips) : makeCopyChip(editor.state);
  if (typeof result === "string") return result;
  editor.storage.copyChip.inserted = chips.length === 0;
  editor.view.dispatch(result.scrollIntoView());
  editor.storage.copyChip.inserted = false;
  return null;
}

/**
 * 클릭 복사의 옆에서 지우는 키를 누르면 먼저 글자로 되돌린다. 값을 한 번에 잃지 않게 하려는 것이다. 다음부터는 글자를
 * 하나씩 지운다. 체크박스 문단의 맨 앞에서 Backspace가 체크박스를 먼저 해제하는 것과 같은 규칙이다.
 */
export function unwrapBeside(state: EditorState, key: "Backspace" | "Delete"): Transaction | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    return selection.node.type.name === "copyChip" ? restoreText(state, [selection.from], key === "Backspace" ? "end" : "start") : null;
  }
  if (!selection.empty) return null;
  const { $from, from } = selection;
  if (key === "Backspace") return $from.nodeBefore?.type.name === "copyChip" ? restoreText(state, [from - 1], "end") : null;
  return $from.nodeAfter?.type.name === "copyChip" ? restoreText(state, [from], "start") : null;
}

/** 클릭 복사를 지우는 키다. 마감일과 체크박스를 먼저 지우는 처리(1000)보다는 나중에, 기본 키맵보다는 먼저 실행한다. */
export const CopyChipKeys = Extension.create({
  name: "copyChipKeys",
  priority: 500,
  addKeyboardShortcuts() {
    const unwrap = (key: "Backspace" | "Delete") => ({ editor }: { editor: Editor }): boolean => {
      // 한글을 조합하는 중의 키는 조합을 고치는 키다.
      if (editor.view.composing) return false;
      const tr = unwrapBeside(editor.state, key);
      if (tr === null) return false;
      editor.view.dispatch(tr.scrollIntoView());
      return true;
    };
    return { Backspace: unwrap("Backspace"), Delete: unwrap("Delete") };
  },
});

/**
 * 글자가 있던 자리에서 알약이 글자를 감싸며 자란다. 글자의 폭에서 시작하므로 뒤의 글은 밀려난 만큼만 미끄러진다.
 * 다 감싸면 물방울처럼 한 번 출렁이고 멈춘다.
 */
function wrapText(dom: HTMLElement, label: HTMLElement): void {
  if (typeof dom.animate !== "function" || !dom.parentElement || prefersReducedMotion()) return;
  const width = dom.offsetWidth;
  // 알약의 글자는 본문보다 조금 작다. 본문의 크기에서 시작해 줄어들게 한다.
  const ratio = parseFloat(getComputedStyle(dom.parentElement).fontSize) / parseFloat(getComputedStyle(dom).fontSize) || 1;
  const timing: KeyframeAnimationOptions = { duration: 380, easing: EASE_SOFT };
  dom.animate(
    [
      {
        width: `${Math.min(width, label.offsetWidth * ratio)}px`,
        gap: "0px",
        marginLeft: "0px",
        marginRight: "0px",
        paddingLeft: "0px",
        paddingRight: "0px",
        backgroundColor: "transparent",
        boxShadow: "inset 0 0 0 1px transparent",
      },
      { width: `${width}px` },
    ],
    timing,
  );
  dom.animate([{ width: "0px", opacity: 0, scale: "0.2" }, {}], { ...timing, pseudoElement: "::before" });
  // 폭이 자라는 동안 소수점 차이로 이름이 줄임표로 바뀌지 않게 한다.
  dom.classList.add("wrapping");
  const done = (): void => dom.classList.remove("wrapping");
  label.style.transformOrigin = "left center";
  label.animate([{ transform: `scale(${ratio.toFixed(4)})` }, { transform: "none" }], timing).finished.then(done, done);
  dom.animate(
    [{ scale: "1 1" }, { scale: "1.06 0.9", offset: 0.3 }, { scale: "0.975 1.05", offset: 0.58 }, { scale: "1.01 0.985", offset: 0.8 }, { scale: "1 1" }],
    { duration: 620, easing: "ease-in-out" },
  );
}

/** 누르면 글자가 복사되는 값이다. 글자처럼 커서가 드나들지 않는 하나의 덩어리다. */
export const CopyChip = Node.create<CopyChipOptions, { inserted: boolean }>({
  name: "copyChip",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { onCopy: null, onMenu: null };
  },

  addStorage() {
    // 방금 만든 것만 움직인다. 문서를 열 때는 움직이지 않는다.
    return { inserted: false };
  },

  addAttributes() {
    return {
      text: {
        default: "",
        parseHTML: (element) => oneLine(element.getAttribute("data-text") ?? ""),
        renderHTML: (attributes) => ({ "data-text": attributes.text }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-copy-chip]",
        getAttrs: (element) => (oneLine(element.getAttribute("data-text") ?? "") === "" ? false : null),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-copy-chip": "" }, HTMLAttributes), node.attrs.text];
  },

  renderText({ node }) {
    return node.attrs.text;
  },

  addNodeView() {
    return ({ node, getPos }) => {
      let text = String(node.attrs.text);
      let timer: ReturnType<typeof setTimeout> | undefined;

      // 복사와 체크 아이콘은 CSS가 그린다.
      const dom = document.createElement("span");
      dom.className = "pn-copychip";
      dom.contentEditable = "false";
      dom.setAttribute("role", "button");
      dom.tabIndex = -1;
      const label = document.createElement("span");
      label.className = "pn-copychip-name";
      dom.append(label);

      const render = (): void => {
        label.textContent = text;
        dom.title = text;
        dom.setAttribute("aria-label", t("{0} 복사", text));
      };
      render();

      // 누르는 순간 편집기가 커서를 옮기거나 선택하지 않게 한다.
      dom.addEventListener("mousedown", (event) => {
        if (event.button === 0) event.preventDefault();
      });
      dom.addEventListener("click", (event) => {
        event.preventDefault();
        void this.options.onCopy?.(text).then((copied) => {
          if (!copied) return;
          clearTimeout(timer);
          dom.classList.add("copied");
          timer = setTimeout(() => dom.classList.remove("copied"), COPIED_MILLISECONDS);
        });
      });
      dom.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const pos = getPos();
        if (typeof pos === "number") this.options.onMenu?.(pos, text, event.clientX, event.clientY);
      });

      if (this.storage.inserted) {
        this.storage.inserted = false;
        queueMicrotask(() => wrapText(dom, label));
      }

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false;
          if (updated.attrs.text !== text) {
            text = String(updated.attrs.text);
            render();
          }
          return true;
        },
        stopEvent: (event) => event.type === "mousedown" || event.type === "click" || event.type === "contextmenu",
        ignoreMutation: () => true,
        selectNode: () => dom.classList.add("selected"),
        deselectNode: () => dom.classList.remove("selected"),
        destroy: () => clearTimeout(timer),
      };
    };
  },
});
