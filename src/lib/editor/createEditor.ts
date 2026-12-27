import { Editor, Extension, type JSONContent } from "@tiptap/core";
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ReplaceStep } from "@tiptap/pm/transform";
import UniqueID from "@tiptap/extension-unique-id";
import StarterKit from "@tiptap/starter-kit";

import { drawLine, eraseLine, slideFrom, type LineBox } from "../motion/transitions";
import { Arrow } from "./arrow";
import { BlockMeta } from "./blockMeta";
import { CaretGlide } from "./caretGlide";
import { ChipToCode } from "./chipToCode";
import { CopyChip, CopyChipKeys, type CopyChipOptions } from "./copyChip";
import { FindInNote } from "./findInNote";
import { FollowScroll } from "./followScroll";
import { FileLink, type FileLinkOptions } from "./fileLink";
import { Image, type ImageOptions } from "./image";
import { PointerSelection } from "./pointerSelection";
import { KeepIndent, TabIndent } from "./tabIndent";
import { WebLink, type WebLinkOptions } from "./webLink";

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
      // 제목이나 코드 블록의 맨 앞에서 아래 블록까지 고르고 Enter를 누르면 먼저 지운 뒤에 나눈다.
      // 기본 동작은 지우기 전의 위치로 첫 줄을 본문으로 바꾸려다 아래가 목록이나 인용문이면 예외를 낸다.
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection) || selection.$from.sameParent(selection.$to)) return false;
        const { parent, parentOffset } = selection.$from;
        if (parent.type.name === "paragraph" || parentOffset !== 0) return false;
        return editor.chain().deleteSelection().splitBlock().run();
      },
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
      // 구분선 바로 앞 줄의 맨 끝에서 Delete를 누르면 구분선을 지운다. 뒤 줄의 맨 앞에서 Backspace를 누르는 것과 짝이다.
      Delete: ({ editor }) => {
        const { selection, doc } = editor.state;
        if (!(selection instanceof TextSelection) || !selection.empty) return false;
        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parentOffset !== $from.parent.content.size) return false;
        const after = $from.after();
        const next = doc.resolve(after).nodeAfter;
        if (next?.type.name !== "horizontalRule") return false;
        return editor.commands.command(({ tr }) => {
          tr.delete(after, after + next.nodeSize);
          return true;
        });
      },
    };
  },
});

const DIVIDER = "horizontalRule";
/** 한 번에 미끄러지게 하는 블록 수의 한도다. 화면에 보이는 블록만 움직이므로 보통 이보다 적다. */
export const SLIDE_LIMIT = 40;
/** 한 번에 사라지는 선을 그리는 한도다. 구분선 여러 개를 한꺼번에 지울 때 그림을 많이 만들지 않는다. */
const ERASE_LIMIT = 3;
/** 아래 글이 미끄러지는 시간이다. */
export const SLIDE_MILLISECONDS = 320;
/** 아래 글이 자리를 비켜 준 뒤에 선을 긋기 시작하는 지연이다. */
const DRAW_DELAY_MILLISECONDS = 90;

/** 구분선을 넣거나 지우기 직전에 재어 둔 화면 상태다. */
interface DividerSnapshot {
  /** 내용의 아래 끝이다. 변경 뒤의 값과의 차이가 아래 글이 밀린 거리다. */
  bottom: number;
  /** 지워질 구분선의 문서 위치(변경 전), 화면 위치, 색이다. */
  removed: { pos: number; box: LineBox; color: string }[];
}

/**
 * 내용의 아래 끝이다. 마지막 블록의 배치 위치로 잰다. 본문 영역은 화면을 채우도록 최소 높이가 있어 영역의 높이로는 알 수 없다.
 * 배치 값(offsetTop)은 진행 중인 애니메이션의 transform에 영향받지 않는다.
 */
export function contentBottom(root: HTMLElement): number {
  const last = root.lastElementChild;
  return last instanceof HTMLElement ? last.offsetTop + last.offsetHeight : 0;
}

/** 선의 제 크기와 화면 위치다. 그어지는 중이라 줄어 보여도 제 크기로 잰다. */
function lineBox(line: HTMLElement): LineBox {
  const rect = line.getBoundingClientRect();
  return {
    left: rect.left + rect.width / 2 - line.offsetWidth / 2,
    top: rect.top + rect.height / 2 - line.offsetHeight / 2,
    width: line.offsetWidth,
    height: line.offsetHeight,
  };
}

interface DividerMotionStorage {
  snapshot: DividerSnapshot | null;
  before: ((props: { transaction: Transaction }) => void) | null;
}

function hasDivider(content: Fragment): boolean {
  let found = false;
  content.descendants((node) => {
    if (node.type.name === DIVIDER) found = true;
    return !found;
  });
  return found;
}

/**
 * 지우는 입력이 구분선을 지우게 되는지 본다. 고른 범위 안에 구분선이 있거나, 입력 막대가 줄의 처음(끝)에 있고
 * 그 바로 앞(뒤)이 구분선일 때다.
 */
export function deletionMeetsDivider(state: EditorState, backward: boolean): boolean {
  const { selection, doc } = state;
  if (!selection.empty) {
    let found = false;
    doc.nodesBetween(selection.from, selection.to, (node) => {
      if (node.type.name === DIVIDER) found = true;
      return !found;
    });
    return found;
  }
  const { $from } = selection;
  if ($from.depth === 0 || !$from.parent.isTextblock) return false;
  if (backward) {
    return $from.parentOffset === 0 && doc.resolve($from.before()).nodeBefore?.type.name === DIVIDER;
  }
  return $from.parentOffset === $from.parent.content.size && doc.resolve($from.after()).nodeAfter?.type.name === DIVIDER;
}

/** `start` 뒤에 오는 요소를 문서 순서대로 준다. 같은 부모의 뒤 형제, 그다음 부모의 뒤 형제 순서로 `root`까지 올라간다. */
export function* followers(start: Element, root: Element): Generator<Element> {
  for (let node: Element | null = start; node && node !== root; node = node.parentElement) {
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) yield next;
  }
}

/**
 * 구분선을 넣고 지울 때의 움직임이다. 문서를 열 때는 움직이지 않는다.
 *
 * - 넣으면 아래 글이 이전 자리에서 미끄러져 내려가 자리를 비켜 주고, 선이 가운데에서 양옆으로 그어진다.
 * - 지우면 선이 가운데로 줄어들며 사라지고, 아래 글이 이전 자리에서 미끄러져 올라온다.
 * - 입력 막대(캐럿)는 자기 문단과 함께 그려지므로 문단을 따라 미끄러진다. 한 번에 건너뛰지 않는다.
 *
 * 변경 직전에 내용의 아래 끝을 한 번, 직후에 한 번 재어 그 차이만큼 움직인다. 구분선을 넣거나 지우는 변경에서만 재므로
 * 글자 입력에는 비용이 없다. 움직임은 transform과 opacity만 쓰고 화면에 보이는 블록만 움직인다.
 */
const DividerMotion = Extension.create<Record<string, never>, DividerMotionStorage>({
  name: "dividerMotion",
  addStorage() {
    return { snapshot: null, before: null };
  },
  onCreate() {
    const { editor, storage } = this;
    storage.before = ({ transaction }) => {
      storage.snapshot = null;
      const { view } = editor;
      // 애니메이션을 지원하지 않는 환경(테스트의 jsdom)에서는 재지 않는다
      if (!transaction.docChanged || typeof view.dom.animate !== "function") return;
      let touched = false;
      const removed: DividerSnapshot["removed"] = [];
      transaction.steps.forEach((step, index) => {
        if (!(step instanceof ReplaceStep)) return;
        const before = transaction.docs[index];
        // 문서 전체를 갈아 끼우는 변경(내용 다시 불러오기)은 편집이 아니므로 움직이지 않는다
        if (step.from === 0 && step.to === before.content.size) return;
        if (step.slice.size > 0 && hasDivider(step.slice.content)) touched = true;
        if (step.to <= step.from) return;
        // 이 단계 앞의 단계가 옮긴 위치를 화면에 그려진 문서의 위치로 되돌린다
        const back = transaction.mapping.slice(0, index).invert();
        before.nodesBetween(step.from, step.to, (node, pos) => {
          if (node.type.name === DIVIDER && pos >= step.from && pos + node.nodeSize <= step.to) {
            touched = true;
            const drawnPos = back.map(pos);
            const dom = removed.length < ERASE_LIMIT ? view.nodeDOM(drawnPos) : null;
            if (dom instanceof HTMLElement && dom.nodeName === "HR") {
              removed.push({ pos: drawnPos, box: lineBox(dom), color: getComputedStyle(dom).backgroundColor });
            }
          }
          return !node.isAtom;
        });
      });
      if (touched) storage.snapshot = { bottom: contentBottom(view.dom), removed };
    };
    editor.on("beforeTransaction", storage.before);
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            // 한글 입력기를 거친 Backspace와 Delete는 키 입력으로 오지 않고 브라우저가 화면에서 먼저 지운다.
            // 그러면 선의 자리를 잴 수 없어 움직임 없이 사라진다. 구분선을 지우는 입력이면 키 입력과 같은 길로 보낸다.
            beforeinput: (view, event) => {
              const type = (event as InputEvent).inputType;
              if (view.composing || (type !== "deleteContentBackward" && type !== "deleteContentForward")) return false;
              const backward = type === "deleteContentBackward";
              if (!deletionMeetsDivider(view.state, backward)) return false;
              const key = backward ? "Backspace" : "Delete";
              const press = new KeyboardEvent("keydown", { key, code: key, keyCode: backward ? 8 : 46, cancelable: true });
              const handled = view.someProp("handleKeyDown", (handle) => handle(view, press)) === true;
              if (handled) event.preventDefault();
              return handled;
            },
          },
        },
      }),
    ];
  },
  onDestroy() {
    if (this.storage.before) this.editor.off("beforeTransaction", this.storage.before);
    this.storage.before = null;
    this.storage.snapshot = null;
  },
  onTransaction({ transaction }) {
    const snapshot = this.storage.snapshot;
    this.storage.snapshot = null;
    if (!snapshot || !transaction.docChanged) return;
    const { view } = this.editor;
    const root = view.dom;

    const inserted: HTMLElement[] = [];
    transaction.steps.forEach((step, index) => {
      if (!(step instanceof ReplaceStep) || step.slice.size === 0 || !hasDivider(step.slice.content)) return;
      const map = transaction.mapping.slice(index + 1);
      const from = map.map(step.from, -1);
      const to = Math.min(map.map(step.from + step.slice.size), transaction.doc.content.size);
      transaction.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === DIVIDER) {
          const dom = view.nodeDOM(pos);
          if (dom instanceof HTMLElement) inserted.push(dom);
        }
        return !node.isAtom;
      });
    });

    const delta = contentBottom(root) - snapshot.bottom;
    for (const dom of inserted) drawLine(dom, delta > 0 ? DRAW_DELAY_MILLISECONDS : 0);
    const host = root.parentElement;
    if (host) for (const item of snapshot.removed) eraseLine(host, item.box, item.color);
    if (Math.abs(delta) < 1) return;

    // 바뀐 자리 뒤의 글을 이전 자리에서 미끄러지게 한다. 넣은 선은 그 뒤부터, 지운 선은 그 자리에 온 블록부터다.
    const starts: { element: Element; inclusive: boolean }[] = inserted.map((element) => ({ element, inclusive: false }));
    for (const item of snapshot.removed) {
      const dom = view.nodeDOM(transaction.mapping.map(item.pos));
      if (dom instanceof Element) starts.push({ element: dom, inclusive: true });
    }
    let first: { element: Element; inclusive: boolean; top: number } | null = null;
    for (const start of starts) {
      const top = start.element.getBoundingClientRect().top;
      if (!first || top < first.top) first = { ...start, top };
    }
    if (!first) return;
    // 화면 아래로 벗어난 블록은 움직이지 않는다. 내려가는 글은 이전 자리가 보였던 것까지 움직인다.
    const bottom = (host ?? root).getBoundingClientRect().bottom + Math.max(delta, 0);
    let count = 0;
    const slide = (element: Element): boolean => {
      if (count >= SLIDE_LIMIT || element.getBoundingClientRect().top > bottom) return false;
      slideFrom(element, 0, -delta, SLIDE_MILLISECONDS);
      count += 1;
      return true;
    };
    if (first.inclusive && !slide(first.element)) return;
    for (const element of followers(first.element, root)) {
      if (!slide(element)) return;
    }
  },
});

/** 본문의 위아래에서 다른 것에 가려지는 높이다. 단위는 픽셀이다. */
export interface ScrollInset {
  top: number;
  bottom: number;
}

const DEFAULT_INSET: ScrollInset = { top: 8, bottom: 8 };

/**
 * 커서가 보이도록 본문을 넘길 때 위아래에서 가려지는 높이만큼 안쪽에 오게 한다. 메모 창의 도구 모음은 본문 위에 겹쳐
 * 있어서, 이 값이 없으면 마지막 줄에서 Enter를 누를 때 새 줄이 도구 모음 뒤에 놓인다.
 * ProseMirror는 속성을 플러그인을 만들 때 한 번만 읽고 각 변의 값은 넘길 때마다 읽는다. 그래서 변마다 읽는 함수를 둔다.
 * 찾기 줄처럼 열고 닫히는 것도 따라간다.
 */
const ScrollInsets = Extension.create<{ inset: (() => ScrollInset) | null }>({
  name: "scrollInsets",
  addOptions() {
    return { inset: null };
  },
  addProseMirrorPlugins() {
    const inset = (): ScrollInset => this.options.inset?.() ?? DEFAULT_INSET;
    const sides = {
      get top() {
        return inset().top;
      },
      get bottom() {
        return inset().bottom;
      },
      left: 0,
      right: 0,
    };
    return [new Plugin({ props: { scrollThreshold: sides, scrollMargin: sides } })];
  },
});

export interface NoteEditorConfig {
  element: HTMLElement;
  content: JSONContent;
  onUpdate: () => void;
  onRequestDueDate: (pos: number) => void;
  /** 파일·폴더 링크를 열고, 메뉴를 띄우고, 고르는 화면 쪽 처리다. 없으면 링크는 보이기만 한다. */
  fileLink?: Partial<FileLinkOptions>;
  copyChip?: Partial<CopyChipOptions>;
  /** 이미지를 넣지 못한 이유를 알리고, 크게 보고, 메뉴를 띄우는 화면 쪽 처리다. */
  image?: Partial<ImageOptions>;
  /** 웹 링크를 열고 주소를 보여 주는 화면 쪽 처리다. 없으면 링크는 보이기만 한다. */
  webLink?: Partial<WebLinkOptions>;
  /** 본문의 위아래에서 가려지는 높이다. 없으면 위아래 8픽셀이다. */
  scrollInset?: () => ScrollInset;
}

/** 고른 내용을 줄마다 줄바꿈 하나로 나눈 글로 만든다. 기본 동작은 문단과 목록을 감싼 블록마다 빈 줄을 더 넣는다. */
export function plainText(slice: Slice): string {
  const leaf = (node: ProseMirrorNode): string => {
    // 칩과 링크처럼 글자가 아닌 노드는 각 확장의 `renderText`가 준 글로 적는다.
    const toText = node.type.spec.toText as ((props: { node: ProseMirrorNode }) => string) | undefined;
    return toText?.({ node }) ?? "";
  };
  return slice.content.textBetween(0, slice.content.size, "\n", leaf);
}

/** 글을 줄마다 문단 하나로 만든다. 기본 동작은 빈 줄을 버린다. */
function parsePlainText(text: string, $context: ResolvedPos, _plain: boolean, view: EditorView): Slice {
  const { schema } = view.state;
  const marks = $context.marks();
  const lines = text.split(/\r\n?|\n/).map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line, marks) : null));
  return new Slice(Fragment.from(lines), 1, 1);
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
      clipboardTextSerializer: plainText,
      clipboardTextParser: parsePlainText,
    },
    extensions: [
      StarterKit.configure({
        // 링크를 클릭해도 WebView가 이동하지 않도록 한다. 여는 일은 WebLink가 맡는다.
        link: { openOnClick: false },
      }),
      UniqueID.configure({ attributeName: "id", types: ID_NODE_TYPES }),
      BlockMeta.configure({ onRequestDueDate: config.onRequestDueDate }),
      ExtraShortcuts,
      TabIndent,
      KeepIndent,
      DividerMotion,
      Arrow,
      PointerSelection,
      CaretGlide,
      FollowScroll,
      ScrollInsets.configure({ inset: config.scrollInset ?? null }),
      FileLink.configure(config.fileLink ?? {}),
      CopyChip.configure(config.copyChip ?? {}),
      Image.configure(config.image ?? {}),
      CopyChipKeys,
      ChipToCode,
      WebLink.configure(config.webLink ?? {}),
      FindInNote,
    ],
    onUpdate: config.onUpdate,
  });
}
