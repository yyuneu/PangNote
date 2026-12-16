import type { Editor } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

import { slideFrom } from "../motion/transitions";
import { contentBottom, followers, SLIDE_LIMIT, SLIDE_MILLISECONDS } from "./createEditor";
import type { FileLinkAttrs } from "./fileLink";

/** 끌어온 파일의 링크가 들어갈 자리다. */
export interface DropTarget {
  /** 새 줄이 들어갈 문서 위치다. */
  pos: number;
  /** 목록의 항목 사이인지 여부다. 이때는 줄마다 목록 항목으로 넣어 목록이 끊기지 않는다. */
  item: boolean;
}

/** 놓일 자리에 그을 선의 화면 위치다. */
export interface DropLine {
  left: number;
  top: number;
  width: number;
}

/** 빈 문단인지 확인한다. 체크박스나 마감일이 있으면 사용자가 만든 할 일이므로 비어 있어도 채우지 않는다. */
function isBlank(state: EditorState, pos: number): boolean {
  const node = state.doc.nodeAt(pos);
  return (
    node?.type.name === "paragraph" && node.content.size === 0 && node.attrs.checked == null && node.attrs.due == null
  );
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
    if (!edge(at - 1)) return { pos: after ? $pos.after(at) : $pos.before(at), item: true };
    at -= 1;
  }
  return { pos: after ? $pos.after(at) : $pos.before(at), item: false };
}

/** 화면의 점에서 가장 가까운 줄과 줄 사이를 찾는다. 점은 본문 영역 안이어야 한다. */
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
      target: { pos: start, item: false },
      line: { left: box.left, top: box.top + box.height / 2, width: root.right - box.left },
    };
  }

  const after = y > box.top + box.height / 2;
  let target: DropTarget;
  if (depth === -1) {
    target = { pos: after ? start + (state.doc.nodeAt(start)?.nodeSize ?? 1) : start, item: false };
  } else {
    target = climbLists($inside, depth, after);
  }
  return { target, line: { left: box.left, top: after ? box.bottom + 1 : box.top - 1, width: root.right - box.left } };
}

/**
 * 링크를 줄마다 하나씩 넣는 변경을 만든다. 빈 문단에 놓으면 그 문단을 채운다.
 * 놓은 뒤 문서가 바뀌어 그 자리에 넣을 수 없으면 문서의 끝에 넣는다.
 */
export function insertLinkLines(state: EditorState, target: DropTarget, links: FileLinkAttrs[]): Transaction | null {
  const { paragraph, listItem, fileLink } = state.schema.nodes;
  if (links.length === 0) return null;
  // 링크 뒤의 공백은 이어서 쓸 자리다(insertFileLink와 같다).
  const lines = links.map((attrs) => paragraph.create(null, [fileLink.create(attrs), state.schema.text(" ")]));

  const { tr, doc } = state;
  let from = Math.min(target.pos, doc.content.size);
  let to = from;
  let nodes = lines;
  if (!target.item && isBlank(state, from)) {
    to = from + (doc.nodeAt(from)?.nodeSize ?? 0);
  } else {
    const $from = doc.resolve(from);
    const items = target.item ? lines.map((line) => listItem.create(null, line)) : lines;
    if ($from.parent.canReplaceWith($from.index(), $from.index(), items[0].type)) nodes = items;
    else from = to = doc.content.size;
  }
  tr.replaceWith(from, to, nodes);
  const end = from + nodes.reduce((size, node) => size + node.nodeSize, 0);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
}

/** 놓은 자리에 링크를 넣는다. 링크는 튀어나오고 아래 글은 이전 자리에서 미끄러져 내려간다. */
export function dropLinks(editor: Editor, target: DropTarget, links: FileLinkAttrs[]): boolean {
  const { view } = editor;
  const tr = insertLinkLines(editor.state, target, links);
  if (!tr) return false;
  const inserted = editor.storage.fileLink.inserted;
  for (const link of links) inserted.add(link.path);
  const bottom = contentBottom(view.dom);
  view.dispatch(tr);
  inserted.clear();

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
