import type { Editor } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

import { slideFrom } from "../motion/transitions";
import { contentBottom, followers, SLIDE_LIMIT, SLIDE_MILLISECONDS } from "./createEditor";
import type { FileLinkAttrs } from "./fileLink";
import { imageRoom, startWidth } from "./imageStart";
import { isBlankParagraph } from "./blockMeta";

/** 끌어온 파일의 링크가 들어갈 자리다. */
export interface DropTarget {
  /** 링크가 들어갈 문서 위치다. */
  pos: number;
  /**
   * 넣는 방식이다. `text`는 글 옆에 이어 넣고, `line`은 줄 사이에 줄마다 하나씩 넣는다.
   * `item`은 목록의 항목 사이다. 이때는 줄마다 목록 항목으로 넣어 목록이 끊기지 않는다.
   */
  place: "text" | "line" | "item";
}

/** 끌어온 이미지 파일이다. 링크가 아니라 이미지로 넣는다. */
export interface DroppedImage {
  id: string;
  width: number;
  height: number;
  /** 보이는 폭이다. 넣을 때 정한다. */
  w?: number | null;
}

/** 끌어와 넣는 것 하나다. 이미지이거나 파일·폴더 링크다. */
export type DropItem = FileLinkAttrs | DroppedImage;

function isImage(item: DropItem): item is DroppedImage {
  return "id" in item;
}

/** 놓일 자리에 그을 선의 화면 위치다. `height`가 있으면 글 옆에 세우는 선이고, 없으면 줄 사이에 눕히는 선이다. */
export interface DropLine {
  left: number;
  top: number;
  width: number;
  height?: number;
}

/** 줄의 위아래 끝에서 이 안을 가리키면 줄 사이에 넣는다. 나머지는 글 옆이다. */
const LINE_EDGE = 7;

/** 빈 문단인지 확인한다. 체크박스나 마감일이 있으면 사용자가 만든 할 일이므로 비어 있어도 채우지 않는다. */
function isBlank(state: EditorState, pos: number): boolean {
  return isBlankParagraph(state.doc.nodeAt(pos));
}

/**
 * 블록의 앞이나 뒤가 목록의 끝이면 목록 밖으로 나온다. 목록 첫 항목의 위는 목록 앞, 마지막 항목의 아래는 목록 뒤다.
 * 항목과 항목 사이면 목록 안에 머문다. `depth`는 블록의 깊이다.
 */
export function climbLists($pos: ResolvedPos, depth: number, after: boolean): DropTarget {
  const edge = (at: number): boolean =>
    after ? $pos.index(at) === $pos.node(at).childCount - 1 : $pos.index(at) === 0;
  let at = depth;
  while (at > 1 && $pos.node(at - 1).type.name === "listItem" && edge(at - 1)) {
    // 이제 목록 항목의 앞이나 뒤다
    at -= 1;
    if (!edge(at - 1)) return { pos: after ? $pos.after(at) : $pos.before(at), place: "item" };
    at -= 1;
  }
  return { pos: after ? $pos.after(at) : $pos.before(at), place: "line" };
}

/** 글자 사이에 세울 선이다. 줄이 꺾이는 자리는 앞줄의 끝과 뒷줄의 처음이 같은 위치이므로 가리킨 줄 쪽을 쓴다. */
function caretLine(view: EditorView, pos: number, y: number): DropLine {
  let box = view.coordsAtPos(pos, -1);
  if (y < box.top || y > box.bottom) {
    const other = view.coordsAtPos(pos, 1);
    if (y >= other.top && y <= other.bottom) box = other;
  }
  return { left: box.left, top: box.top, width: 2, height: box.bottom - box.top };
}

/**
 * 화면의 점에서 가장 가까운 자리를 찾는다. 글 위나 글 옆을 가리키면 그 줄의 글자 사이, 줄의 위아래 끝을 가리키면
 * 줄 사이다. 점은 본문 영역 안이어야 한다.
 */
export function dropTargetAt(view: EditorView, x: number, y: number): { target: DropTarget; line: DropLine } | null {
  const { state } = view;
  const root = view.dom.getBoundingClientRect();
  const hit = view.posAtCoords({ left: Math.min(Math.max(x, root.left + 1), root.right - 1), top: y });
  const $pos = state.doc.resolve(hit ? hit.pos : y < root.top ? 0 : state.doc.content.size);

  // 점이 가리키는 블록이다. 글이 없는 블록(구분선)과 블록 사이를 가리키면 바로 옆의 블록을 쓴다.
  let start: number;
  let $inside = $pos;
  let depth = $pos.depth;
  if ($pos.parent.isTextblock) {
    start = $pos.before();
  } else {
    const side = $pos.nodeAfter ?? $pos.nodeBefore;
    if (!side) return null;
    start = $pos.nodeAfter ? $pos.pos : $pos.pos - side.nodeSize;
    if (!side.isLeaf) $inside = state.doc.resolve(start + 1);
    depth = side.isLeaf ? -1 : $inside.depth;
  }
  const dom = view.nodeDOM(start);
  if (!(dom instanceof HTMLElement)) return null;
  const box = dom.getBoundingClientRect();
  if (isBlank(state, start)) {
    return {
      target: { pos: start, place: "line" },
      line: { left: box.left, top: box.top + box.height / 2, width: root.right - box.left },
    };
  }

  // 코드 블록처럼 링크를 넣을 수 없는 글은 줄 사이에만 넣는다.
  const edge = Math.min(LINE_EDGE, box.height / 4);
  if (
    $pos.parent.isTextblock &&
    y >= box.top + edge &&
    y <= box.bottom - edge &&
    $pos.parent.canReplaceWith($pos.index(), $pos.index(), state.schema.nodes.fileLink)
  ) {
    return { target: { pos: $pos.pos, place: "text" }, line: caretLine(view, $pos.pos, y) };
  }

  const after = y > box.top + box.height / 2;
  let target: DropTarget;
  if (depth === -1) {
    target = { pos: after ? start + (state.doc.nodeAt(start)?.nodeSize ?? 1) : start, place: "line" };
  } else {
    target = climbLists($inside, depth, after);
  }
  return { target, line: { left: box.left, top: after ? box.bottom + 1 : box.top - 1, width: root.right - box.left } };
}

/**
 * 링크를 넣는 변경을 만든다. 글 옆이면 그 줄에 이어 넣고, 줄 사이면 줄마다 하나씩 넣는다.
 * 빈 문단에 놓으면 그 문단을 채운다.
 * 놓은 뒤 문서가 바뀌어 그 자리에 넣을 수 없으면 문서의 끝에 넣는다.
 */
export function insertLinkLines(state: EditorState, target: DropTarget, links: DropItem[]): Transaction | null {
  const { paragraph, listItem, fileLink, image } = state.schema.nodes;
  if (links.length === 0) return null;
  // 링크 뒤의 공백은 이어서 쓸 자리다(insertFileLink와 같다). 이미지 뒤에는 공백을 두지 않는다.
  const nodesOf = (item: DropItem) =>
    isImage(item) ? [image.create({ w: null, ...item })] : [fileLink.create(item), state.schema.text(" ")];
  if (target.place === "text" && target.pos <= state.doc.content.size) {
    const $at = state.doc.resolve(target.pos);
    if ($at.parent.isTextblock && $at.parent.canReplaceWith($at.index(), $at.index(), fileLink)) {
      const inline = links.flatMap(nodesOf);
      // 뒤에 이미 공백이 있으면 공백을 겹쳐 넣지 않는다.
      if (!isImage(links[links.length - 1]) && $at.nodeAfter?.isText && /^\s/.test($at.nodeAfter.text ?? "")) inline.pop();
      const tr = state.tr.insert(target.pos, inline);
      const size = inline.reduce((sum, node) => sum + node.nodeSize, 0);
      return tr.setSelection(TextSelection.create(tr.doc, target.pos + size));
    }
  }
  const lines = links.map((item) => paragraph.create(null, nodesOf(item)));

  const { tr, doc } = state;
  let from = Math.min(target.pos, doc.content.size);
  let to = from;
  let nodes = lines;
  if (target.place !== "item" && isBlank(state, from)) {
    to = from + (doc.nodeAt(from)?.nodeSize ?? 0);
  } else {
    const $from = doc.resolve(from);
    const items = target.place === "item" ? lines.map((line) => listItem.create(null, line)) : lines;
    if ($from.parent.canReplaceWith($from.index(), $from.index(), items[0].type)) nodes = items;
    else from = to = doc.content.size;
  }
  tr.replaceWith(from, to, nodes);
  const end = from + nodes.reduce((size, node) => size + node.nodeSize, 0);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
}

/** 놓은 자리에 링크를 넣는다. 링크는 튀어나오고 아래 글은 이전 자리에서 미끄러져 내려간다. */
export function dropLinks(editor: Editor, target: DropTarget, links: DropItem[]): boolean {
  const { view } = editor;
  // 이미지는 마지막으로 정한 크기로 넣는다.
  const room = imageRoom(view.dom);
  const sized = links.map((link) => (isImage(link) ? { ...link, w: startWidth(room, link) } : link));
  const tr = insertLinkLines(editor.state, target, sized);
  if (!tr) return false;
  const inserted = editor.storage.fileLink.inserted;
  const images = editor.storage.image.inserted;
  for (const link of links) {
    if (isImage(link)) images.add(link.id);
    else inserted.add(link.path);
  }
  const bottom = contentBottom(view.dom);
  view.dispatch(tr);
  inserted.clear();
  images.clear();

  const delta = contentBottom(view.dom) - bottom;
  const { $from } = editor.state.selection;
  const last = $from.depth > 0 ? view.nodeDOM($from.before()) : null;
  if (Math.abs(delta) < 1 || !(last instanceof HTMLElement)) return true;
  // 보이는 글만 움직인다. 내려가는 글은 이전 자리가 보였던 것까지다.
  const limit = (view.dom.parentElement ?? view.dom).getBoundingClientRect().bottom + Math.max(delta, 0);
  let count = 0;
  for (const element of followers(last, view.dom)) {
    if (count >= SLIDE_LIMIT || element.getBoundingClientRect().top > limit) break;
    slideFrom(element, 0, -delta, SLIDE_MILLISECONDS);
    count += 1;
  }
  return true;
}
