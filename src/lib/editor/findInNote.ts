import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

/** 한 번에 표시하는 결과의 한도다. 한 글자로 긴 메모를 찾을 때 표시를 지나치게 많이 만들지 않는다. */
export const FIND_LIMIT = 1000;
/** 글을 고친 뒤 다시 찾기까지 기다리는 시간이다. 입력과 한글 조합 중에는 표시를 다시 만들지 않는다. */
export const RESCAN_MILLISECONDS = 250;

export interface FindMatch {
  from: number;
  to: number;
  /** 파일 링크나 클릭 복사처럼 덩어리 전체를 표시하는지 여부다. */
  chip: boolean;
}

export interface FindState {
  query: string;
  matches: FindMatch[];
  /** 지금 보고 있는 결과의 순서다. 결과가 없으면 -1이다. */
  index: number;
  decorations: DecorationSet;
}

type FindMeta = { query: string } | { step: 1 | -1 } | "rescan";

const EMPTY: FindState = { query: "", matches: [], index: -1, decorations: DecorationSet.empty };
const findKey = new PluginKey<FindState>("findInNote");

/** 대소문자를 구분하지 않게 바꾼다. 길이가 달라지는 글자가 있으면 위치가 어긋나므로 그대로 둔다. */
function fold(text: string): string {
  const lower = text.toLowerCase();
  return lower.length === text.length ? lower : text;
}

/** 문서에서 `query`와 같은 글자를 앞에서부터 찾는다. 서식이 중간에 바뀌어도 한 문단 안이면 찾는다. */
export function findMatches(doc: Node, query: string): FindMatch[] {
  const needle = fold(query);
  const found: FindMatch[] = [];
  if (needle === "") return found;
  doc.descendants((block, pos) => {
    if (found.length >= FIND_LIMIT) return false;
    if (!block.isTextblock) return true;
    const start = pos + 1;
    const matches: FindMatch[] = [];
    let text = "";
    block.forEach((node, offset) => {
      if (node.isText) {
        text += node.text;
        return;
      }
      // 글자가 아닌 것은 문서에서 차지하는 크기만큼 채워 글자의 순서와 문서의 위치를 맞춘다.
      text += "\ufffc".repeat(node.nodeSize);
      const label = node.type.name === "fileLink" ? node.attrs.name || node.attrs.path : node.type.name === "copyChip" ? node.attrs.text : "";
      if (fold(String(label)).includes(needle)) {
        matches.push({ from: start + offset, to: start + offset + node.nodeSize, chip: true });
      }
    });
    const hay = fold(text);
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
      matches.push({ from: start + at, to: start + at + needle.length, chip: false });
    }
    found.push(...matches.sort((a, b) => a.from - b.from));
    return false;
  });
  return found.slice(0, FIND_LIMIT);
}

function decorate(doc: Node, matches: FindMatch[], index: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map(({ from, to, chip }, order) => {
      const attrs = { class: order === index ? "pn-find pn-find-current" : "pn-find" };
      return chip ? Decoration.node(from, to, attrs) : Decoration.inline(from, to, attrs);
    }),
  );
}

/** `query`를 찾고 `near`에 있거나 그 뒤에 있는 첫 결과를 고른다. 뒤에 없으면 처음으로 돌아간다. */
function search(doc: Node, query: string, near: number): FindState {
  if (query === "") return EMPTY;
  const matches = findMatches(doc, query);
  const after = matches.findIndex((match) => match.from >= near);
  const index = matches.length === 0 ? -1 : Math.max(0, after);
  return { query, matches, index, decorations: decorate(doc, matches, index) };
}

export function findState(state: EditorState): FindState {
  return findKey.getState(state) ?? EMPTY;
}

function send(view: EditorView, meta: FindMeta): void {
  view.dispatch(view.state.tr.setMeta(findKey, meta).setMeta("addToHistory", false));
}

/** 찾을 글자를 정한다. 빈 글자면 표시를 모두 없앤다. 문서와 선택 영역은 바꾸지 않는다. */
export function setFindQuery(view: EditorView, query: string): void {
  if (query === "" && findState(view.state).query === "") return;
  send(view, { query });
}

/** 다음(1)이나 이전(-1) 결과로 옮긴다. 끝에서는 처음으로, 처음에서는 끝으로 간다. */
export function stepFind(view: EditorView, step: 1 | -1): void {
  if (findState(view.state).matches.length > 0) send(view, { step });
}

/** 메모 안에서 찾기다. 결과는 장식으로만 표시하므로 문서, 저장, 실행 취소 기록에 남지 않는다. */
export const FindInNote = Extension.create({
  name: "findInNote",

  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply(tr, current) {
            const meta = tr.getMeta(findKey) as FindMeta | undefined;
            let next = current;
            if (tr.docChanged && current.query !== "") {
              // 다시 찾기 전까지는 표시를 글과 함께 옮겨 둔다.
              const moved: FindMatch[] = [];
              let index = -1;
              current.matches.forEach((match, order) => {
                const from = tr.mapping.map(match.from, 1);
                const to = tr.mapping.map(match.to, -1);
                if (order === current.index) index = moved.length;
                if (from < to) moved.push({ ...match, from, to });
              });
              next = {
                ...current,
                matches: moved,
                index: Math.min(index, moved.length - 1),
                decorations: current.decorations.map(tr.mapping, tr.doc),
              };
            }
            if (meta === undefined) return next;
            const here = next.matches[next.index]?.from;
            if (meta === "rescan") return search(tr.doc, next.query, here ?? tr.selection.from);
            if ("query" in meta) return search(tr.doc, meta.query, here ?? tr.selection.from);
            const { length } = next.matches;
            if (length === 0) return next;
            const index = (next.index + meta.step + length) % length;
            return { ...next, index, decorations: decorate(tr.doc, next.matches, index) };
          },
        },
        props: { decorations: (state) => findKey.getState(state)?.decorations },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const rescan = (): void => {
            if (view.isDestroyed || findState(view.state).query === "") return;
            if (view.composing) timer = setTimeout(rescan, RESCAN_MILLISECONDS);
            else send(view, "rescan");
          };
          return {
            update(_, before) {
              if (findState(view.state).query === "") clearTimeout(timer);
              else if (view.state.doc !== before.doc) {
                clearTimeout(timer);
                timer = setTimeout(rescan, RESCAN_MILLISECONDS);
              }
            },
            destroy: () => clearTimeout(timer),
          };
        },
      }),
    ];
  },
});
