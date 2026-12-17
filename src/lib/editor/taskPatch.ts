import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";

import type { TaskPatch } from "../ipc/calendar";
import { isValidDateString } from "./dday";

type Found = { node: ProseMirrorNode; pos: number };

/**
 * 식별자가 `id`인 문단을 찾는다. 같은 식별자의 문단이 여럿이면 마감일이 있는 첫 문단을 고른다.
 * 저장소가 캘린더에 올리고 고치는 문단과 같은 문단이어야 한다.
 */
function findParagraph(doc: ProseMirrorNode, id: string): Found | null {
  const matches: Found[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "paragraph" && node.attrs.id === id) matches.push({ node, pos });
    return true;
  });
  return matches.find(({ node }) => isValidDateString(node.attrs.due)) ?? matches[0] ?? null;
}

/** 더할 문단을 만든다. 할 일은 제목 한 줄이고, 글은 줄 사이에 문단 안의 줄바꿈을 둔다. */
function newParagraph(
  schema: Schema,
  id: string,
  change: Extract<TaskPatch["change"], { type: "append" | "text" }>,
): ProseMirrorNode {
  if (change.type === "append") {
    return schema.nodes.paragraph.create({ id, checked: false, due: change.due }, schema.text(change.title));
  }
  const content: ProseMirrorNode[] = [];
  for (const line of change.lines) {
    // 빈 글자 노드는 만들 수 없다. 저장소도 빈 줄을 뺀다.
    if (line === "") continue;
    if (content.length > 0) content.push(schema.nodes.hardBreak.create());
    content.push(schema.text(line));
  }
  return schema.nodes.paragraph.create({ id, checked: null, due: null }, content);
}

/**
 * 캘린더에서 메모의 문단을 바꾼 변경을 편집 중인 문서에도 적용한다. 문서가 바뀌었으면 `true`다.
 *
 * 저장소는 이미 같은 변경을 저장했다. 편집기는 문서 전체를 저장하므로, 이 변경을 편집기의 문서에도 넣지 않으면
 * 다음 저장이 캘린더의 변경을 되돌린다. 같은 변경을 다시 받아도 결과가 같다.
 * 사용자가 한 편집이 아니므로 실행 취소 기록에는 넣지 않는다.
 */
export function applyTaskPatch(editor: Editor, patch: TaskPatch): boolean {
  const { state, view } = editor;
  const { change } = patch;
  const target = findParagraph(state.doc, patch.blockId);

  if (change.type === "append" || change.type === "text") {
    // 이미 받은 변경이다.
    if (target !== null) return false;
    const paragraph = newParagraph(state.schema, patch.blockId, change);
    const first = state.doc.firstChild;
    // 빈 문단 하나뿐인 메모는 그 문단을 더하는 문단으로 바꾼다. 저장소와 같은 규칙이다.
    // 체크박스나 마감일이 있는 문단은 글자가 없어도 비어 있지 않다.
    const onlyEmpty =
      state.doc.childCount === 1 &&
      first !== null &&
      first.type.name === "paragraph" &&
      first.content.size === 0 &&
      first.attrs.checked == null &&
      first.attrs.due == null;
    const tr = onlyEmpty
      ? state.tr.replaceWith(0, state.doc.content.size, paragraph)
      : state.tr.insert(state.doc.content.size, paragraph);
    view.dispatch(tr.setMeta("addToHistory", false));
    return true;
  }

  // 편집기에서 이미 지운 문단이다. 다음 저장이 캘린더에서도 지운다.
  if (target === null) return false;
  const [name, value] = change.type === "done" ? (["checked", change.done] as const) : (["due", change.due] as const);
  if (target.node.attrs[name] === value) return false;
  view.dispatch(state.tr.setNodeAttribute(target.pos, name, value).setMeta("addToHistory", false));
  return true;
}
