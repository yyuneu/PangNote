import { Extension, type Editor } from "@tiptap/core";
import { chainCommands } from "@tiptap/pm/commands";
import type { Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { liftListItem, sinkListItem } from "@tiptap/pm/schema-list";
import { Plugin, TextSelection, type Command, type EditorState, type Selection, type Transaction } from "@tiptap/pm/state";

const TAB = "\t";
/** 줄 앞에서 한 번에 줄이는 칸이다. 탭 하나나 공백 네 개까지다. */
const ONE_STEP = /^(?: {0,3}\t| {1,4})/;
const TAB_FIRST = /^\t/;
const LEADING = /^[ \t]*/;
/** 코드 블록의 끝에 이어진 빈 줄 두 개다. 이 뒤에서 Enter를 누르면 코드 블록에서 나간다. */
const BLANK_TAIL = /\n[ \t]*\n[ \t]*$/;
/** Esc를 누른 뒤 이 시간 안에 누른 Tab은 칸을 띄우지 않고 포커스를 옮긴다. */
const LEAVE_MILLISECONDS = 2000;

interface Line {
  from: number;
  /** 줄의 글이다. 칩과 이미지처럼 글자가 아닌 것은 자리만 표시한다. */
  text: string;
  /** 줄이 든 블록의 위치다. */
  block: number;
  code: boolean;
  /** 목록 항목의 줄인지 여부다. */
  item: boolean;
}

/**
 * 고른 범위에 걸친 줄이다. 문단 안의 줄바꿈과 코드 블록의 줄도 하나씩 센다.
 * 여러 줄을 골랐을 때 끝이 줄의 맨 앞에 있으면 그 줄은 고른 글자가 없으므로 뺀다.
 */
function selectedLines({ doc, selection }: EditorState): Line[] {
  const { from, to } = selection;
  const lines: Line[] = [];
  doc.nodesBetween(from, to, (node, block, parent) => {
    if (!node.isTextblock) return true;
    const code = node.type.spec.code === true;
    const item = !code && parent?.type.name === "listItem";
    const all = node.textBetween(0, node.content.size, undefined, (leaf) => (leaf.type.name === "hardBreak" ? "\n" : "\ufffc"));
    let start = block + 1;
    for (const text of all.split("\n")) {
      if (start <= to && start + text.length >= from) lines.push({ from: start, text, block, code, item });
      start += text.length + 1;
    }
    return false;
  });
  if (lines.length > 1 && lines[lines.length - 1].from === to) lines.pop();
  return lines;
}

/**
 * 고른 줄의 앞 빈칸을 `next`가 준 글에 맞춘다. `next`는 줄 앞에만 넣거나 지운다. 바뀐 줄이 없으면 `null`이다.
 *
 * 코드 블록의 줄은 한 번에 바꾼다. 코드 블록은 글 전체가 노드 하나라 줄마다 바꾸면 그때마다 전체를 복사하여, 수천 줄에서는
 * 앱이 오래 멈춘다. 한 번에 바꾸면 고른 범위가 저절로 옮겨지지 않으므로 직접 센다.
 */
function shiftLines(state: EditorState, next: (line: Line) => string): Transaction | null {
  const { selection, schema, tr } = state;
  const lines = selectedLines(state);
  const shifts = lines.map((line) => next(line).length - line.text.length);
  if (shifts.every((shift) => shift === 0)) return null;

  // 뒤에서부터 바꾸어 앞줄의 위치가 바뀌지 않게 한다.
  for (let last = lines.length - 1; last >= 0; last -= 1) {
    const { from, text, block, code } = lines[last];
    if (code) {
      let first = last;
      while (first > 0 && lines[first - 1].block === block) first -= 1;
      const after = lines.slice(first, last + 1).map(next).join("\n");
      tr.replaceWith(lines[first].from, from + text.length, after === "" ? [] : schema.text(after));
      last = first;
    } else if (shifts[last] > 0) {
      tr.insert(from, schema.text(next(lines[last]).slice(0, shifts[last])));
    } else if (shifts[last] < 0) {
      tr.delete(from, from - shifts[last]);
    }
  }

  if (selection instanceof TextSelection) {
    // 줄의 맨 앞부터 골랐으면 새로 넣은 빈칸도 고른 채로 둔다.
    const moved = (at: number): number =>
      lines.reduce((sum, { from }, index) => (at > from ? sum + Math.max(shifts[index], from - at) : sum), at);
    tr.setSelection(TextSelection.create(tr.doc, moved(selection.anchor), moved(selection.head)));
  }
  return tr.setStoredMarks(state.storedMarks);
}

/** 커서 자리에 탭을 넣는다. 글자를 골랐으면 지우지 않고 고른 줄을 모두 한 칸 들여쓴다. 빈 줄에는 넣지 않는다. */
const indent: Command = (state, dispatch) => {
  const { selection, schema, tr } = state;
  if (!selection.empty) {
    const shifted = shiftLines(state, ({ text }) => (text === "" ? "" : TAB + text));
    if (shifted) dispatch?.(shifted);
    return shifted !== null;
  }
  const [line] = selectedLines(state);
  if (!line) return false;
  const { $from } = selection;
  const before = line.text.slice(0, $from.pos - line.from);
  // 줄 앞의 빈칸에는 밑줄이나 취소선을 긋지 않는다. 이어서 치는 글자의 서식은 그대로다.
  const marks = state.storedMarks ?? $from.marks();
  tr.insert($from.pos, schema.text(TAB, before.trim() === "" ? [] : marks)).ensureMarks(marks);
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** 고른 줄 앞의 빈칸을 한 칸씩 줄인다. 줄일 빈칸이 없으면 `false`다. */
const outdent: Command = (state, dispatch) => {
  // 목록에서는 탭만 줄인다. 글 앞에 쳐 둔 공백 때문에 단계가 올라가지 않는 일이 없게 한다.
  const shifted = shiftLines(state, ({ text, item }) => text.replace(item ? TAB_FIRST : ONE_STEP, ""));
  if (shifted) dispatch?.(state.selection.empty ? shifted.scrollIntoView() : shifted);
  return shifted !== null;
};

interface Carried {
  /** 윗줄의 시작 위치다. */
  from: number;
  /** 다음 줄이 이어받을 앞 빈칸이다. */
  space: string;
}

/** 줄을 나눌 때 다음 줄이 이어받을 앞 빈칸이다. 커서보다 앞에 있는 빈칸만 센다. 목록은 항목의 단계가 이어지므로 뺀다. */
function carriedSpace(state: EditorState): Carried | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return null;
  const [line] = selectedLines(state);
  if (!line || line.item) return null;
  const space = LEADING.exec(line.text.slice(0, selection.from - line.from))?.[0] ?? "";
  return space === "" ? null : { from: line.from, space };
}

/** 이어받은 빈칸만 있는 문단인지 확인한다. */
export function onlySpace(node: ProseMirrorNode): boolean {
  const text = node.textContent;
  return node.type.name === "paragraph" && text !== "" && text.length === node.content.size && LEADING.exec(text)?.[0] === text;
}

/**
 * 이어받은 빈칸만 있는 줄에서 Enter를 누르면 빈 줄에서처럼 인용문이나 코드 블록에서 나간다. 체크박스를 푸는 일은 BlockMeta가 한다.
 * 빈칸을 지우는 일과 나가는 일을 한 변경으로 묶어 실행 취소 한 번에 돌아가게 한다. 그런 자리가 아니면 `false`다.
 */
function leaveBlankLine(editor: Editor): boolean {
  const { selection } = editor.state;
  const { $from } = selection;
  const { parent } = $from;
  if (!(selection instanceof TextSelection) || !selection.empty || !parent.isTextblock) return false;
  const remove = (from: number) =>
    editor.chain().command(({ tr }) => {
      tr.delete(from, $from.end());
      return true;
    });
  if (parent.type.spec.code) {
    const tail = BLANK_TAIL.exec(parent.textContent)?.[0];
    return tail !== undefined && $from.pos === $from.end() && remove($from.pos - tail.length).exitCode().run();
  }
  const { checked, due } = parent.attrs;
  if (!onlySpace(parent) || checked !== null || due !== null || $from.node(-1).type.name !== "blockquote") return false;
  return remove($from.start()).liftEmptyBlock().run();
}

/** 붙여 넣을 내용이 문단이 아닌 블록으로 시작하는지 확인한다. 글자가 없으면 이미지를 붙여 넣는 것일 수 있어 세지 않는다. */
function startsWithBlock(slice: Slice, data: DataTransfer | null): boolean {
  if (!data || data.getData("text/plain").trim() === "") return false;
  const first = slice.content.firstChild;
  // VS Code에서 복사한 코드는 내용이 문단이어도 CodeBlock 확장이 코드 블록으로 바꾼다.
  return (first?.isBlock === true && first.type.name !== "paragraph") || data.getData("vscode-editor-data") !== "";
}

/**
 * 커서가 있는 빈칸뿐인 문단이 붙여 넣은 블록으로 바뀌어도 되는지 확인한다.
 * 마감일이 있으면 마감일이 사라지고, 목록 항목의 첫 문단은 다른 블록으로 바뀔 수 없으므로 뺀다.
 */
function canBecomeBlock({ $from, empty }: Selection): boolean {
  if (!empty || !onlySpace($from.parent) || $from.parent.attrs.due !== null) return false;
  return $from.node(-1).type.name !== "listItem" || $from.index(-1) > 0;
}

/**
 * Enter나 Shift+Enter로 줄을 나누면 다음 줄이 윗줄과 같은 칸에서 시작한다.
 *
 * 줄을 나누는 일은 블록마다 다른 기존 처리에 맡기고, 나눈 변경에 빈칸을 덧붙인다. 그래서 실행 취소 한 번에 함께 돌아간다.
 */
export const KeepIndent = Extension.create<object, { carried: Carried | null }>({
  name: "keepIndent",
  // Enter를 처리하는 모든 키맵(체크박스 1000)보다 먼저 실행한다.
  priority: 1100,

  addStorage() {
    return { carried: null };
  },

  addKeyboardShortcuts() {
    const carry = (): boolean => {
      this.storage.carried = carriedSpace(this.editor.state);
      // 이 키 입력에서 줄이 나뉘지 않았으면 다음 변경에 덧붙이지 않는다.
      queueMicrotask(() => (this.storage.carried = null));
      return false;
    };
    return {
      Enter: () => leaveBlankLine(this.editor) || carry(),
      // 코드 블록의 Shift+Enter는 코드 블록에서 나가는 키다.
      "Shift-Enter": () => (this.editor.state.selection.$from.parent.type.spec.code ? false : carry()),
    };
  },

  addProseMirrorPlugins() {
    const { storage } = this;
    return [
      new Plugin({
        props: {
          // 이어받은 빈칸만 있는 문단에 코드 블록이나 목록을 붙여 넣으면 빈 문단에서처럼 그 블록이 들어가게 빈칸을 먼저 지운다.
          handlePaste(view, { clipboardData }, slice) {
            if (startsWithBlock(slice, clipboardData) && canBecomeBlock(view.state.selection)) {
              const { $from } = view.state.selection;
              view.dispatch(view.state.tr.delete($from.start(), $from.end()));
            }
            return false;
          },
        },
        appendTransaction: (transactions, _before, state) => {
          const { carried } = storage;
          if (!carried || !transactions.some((transaction) => transaction.docChanged)) return null;
          const { doc, selection, schema, tr } = state;
          const end = carried.from + carried.space.length;
          const [line] = selectedLines(state);
          // 고른 글을 먼저 지우고 나중에 나누는 처리도 있으므로, 커서가 새 줄의 맨 앞에 올 때까지 빈칸을 남겨 둔다.
          if (!selection.empty || line?.from !== selection.from) return null;
          // "-"나 ">" 뒤의 Enter처럼 줄을 나누지 않고 블록을 바꾼 변경은 윗줄의 빈칸이 제자리에 없다.
          if (selection.from <= end || doc.textBetween(carried.from, end) !== carried.space) return null;
          storage.carried = null;
          const marks = state.storedMarks ?? selection.$from.marks();
          return tr.insert(selection.from, schema.text(carried.space)).ensureMarks(marks);
        },
      }),
    ];
  },
});

/**
 * Tab으로 칸을 띄우고 Shift+Tab으로 줄인다. 빈칸은 보통 글자인 탭으로 넣는다. 문서의 구조가 그대로라 이전 버전의 앱에서도
 * 열리고, 글로 복사해도 칸이 남는다.
 *
 * 목록에서는 항목의 단계를 옮긴다. 더 내릴 수 없는 첫 항목에서는 칸을 띄운다.
 * Tab은 본문에서 포커스를 옮기지 않는다. 키보드로 도구 모음에 가려면 Esc를 누른 다음 Tab을 누른다.
 */
export const TabIndent = Extension.create({
  name: "tabIndent",
  // 목록의 기본 Tab 처리보다 먼저 실행한다.
  priority: 500,

  addKeyboardShortcuts() {
    const { listItem } = this.editor.schema.nodes;
    /** 목록 안의 코드 블록에서는 항목이 아니라 코드를 들여쓴다. */
    const outsideCode = (command: Command): Command => (state, dispatch) =>
      !state.selection.$from.parent.type.spec.code && command(state, dispatch);
    // 할 일이 없어도 포커스가 본문 밖으로 나가지 않게 키를 받는다.
    const press = (command: Command) => (): boolean => {
      command(this.editor.state, this.editor.view.dispatch);
      return true;
    };
    return {
      Tab: press(chainCommands(outsideCode(sinkListItem(listItem)), indent)),
      "Shift-Tab": press(chainCommands(outdent, outsideCode(liftListItem(listItem)))),
    };
  },

  addProseMirrorPlugins() {
    let escapedAt = -Infinity;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown(_view, event) {
              if (event.key === "Tab") return event.timeStamp - escapedAt < LEAVE_MILLISECONDS;
              if (event.key === "Escape" && !event.isComposing) escapedAt = event.timeStamp;
              else if (event.key !== "Shift") escapedAt = -Infinity;
              return false;
            },
            blur() {
              escapedAt = -Infinity;
              return false;
            },
          },
        },
      }),
    ];
  },
});
