import { Extension, InputRule } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { ReplaceStep } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

import { EASE_SOFT } from "../motion/ease";
import { prefersReducedMotion } from "../motion/prefersReducedMotion";

/** 글자로 친 화살표와 바꿔 넣는 화살표다. 문서에는 화살표 글자가 그대로 들어가 검색과 복사가 된다. */
export const ARROW_SOURCE = "->";
export const ARROW = "→";

/** 화살표가 나타나는 애니메이션의 이름과 클래스다. 모양은 편집기의 스타일에 있다. */
const ENTER = "pn-arrow-in";
const LEAVE = "pn-arrow-out";
/** 지운 화살표가 줄어드는 시간이다. */
const LEAVE_MILLISECONDS = 220;
/** 한 번에 움직이는 화살표 수의 한도다. 여러 줄을 한꺼번에 지울 때 움직임을 많이 만들지 않는다. */
const LEAVE_LIMIT = 3;
/** 조합이 끝난 뒤 다 나타난 장식을 치우기까지의 시간이다. 편집기가 조합한 글자를 문서에 옮긴 뒤다. */
const SETTLE_MILLISECONDS = 120;

type ArrowMeta = { enter: number } | { remove: "leaving" | "entered" | "all" } | { removeAt: number };

const arrowKey = new PluginKey<DecorationSet>("arrow");

/** 이 변경이 지우는 화살표의 변경 전 위치다. 한 문단 안에서 글을 넣지 않고 지울 때만 센다. */
export function removedArrows(tr: Transaction): number[] {
  const found: number[] = [];
  tr.steps.forEach((step, index) => {
    if (!(step instanceof ReplaceStep) || step.slice.size > 0 || step.to <= step.from) return;
    const doc = tr.docs[index];
    const $from = doc.resolve(step.from);
    if (!$from.sameParent(doc.resolve(step.to)) || !$from.parent.isTextblock) return;
    const back = tr.mapping.slice(0, index).invert();
    doc.nodesBetween(step.from, step.to, (node, pos) => {
      if (!node.isText || !node.text) return;
      for (let at = node.text.indexOf(ARROW); at !== -1; at = node.text.indexOf(ARROW, at + 1)) {
        if (pos + at >= step.from && pos + at < step.to) found.push(back.map(pos + at));
      }
    });
  });
  return found;
}

/**
 * 화살표를 `->`로 되돌린 변경이면 되돌린 글자의 범위다. 바꾼 직후에 Backspace를 누른 경우다.
 * 입력 규칙 되돌리기는 화살표를 바꾸기 전의 글자로 되돌린 다음 그때 친 글자를 넣는다.
 */
export function restoredSource(tr: Transaction): { from: number; to: number } | null {
  const [step] = tr.steps;
  if (tr.steps.length > 2 || !(step instanceof ReplaceStep) || step.to - step.from !== ARROW.length) return null;
  if (tr.docs[0].textBetween(step.from, step.to) !== ARROW) return null;
  const to = step.from + ARROW_SOURCE.length;
  if (tr.doc.content.size - tr.docs[0].content.size !== ARROW_SOURCE.length - ARROW.length) return null;
  if (to > tr.doc.content.size || tr.doc.textBetween(step.from, to) !== ARROW_SOURCE) return null;
  return { from: step.from, to };
}

/**
 * 지워진 화살표의 그림이다. 폭이 줄어들어 뒤의 글이 빈자리로 미끄러져 온다.
 *
 * 글자를 지우는 Backspace는 브라우저가 화면을 먼저 고치고 편집기가 뒤따라 읽으므로, 지우기 전의 크기를 잴 수 없다.
 * 그림을 같은 서식으로 그 자리에 놓은 뒤에 폭을 잰다. 화면에 그려지기 전이라 깜빡이지 않는다.
 */
function leavingArrow(onEnd: () => void): HTMLElement {
  const ghost = document.createElement("span");
  ghost.className = LEAVE;
  ghost.textContent = ARROW;
  ghost.contentEditable = "false";
  ghost.setAttribute("aria-hidden", "true");
  queueMicrotask(() => {
    if (!ghost.isConnected) return;
    const { width } = ghost.getBoundingClientRect();
    const timing = { duration: LEAVE_MILLISECONDS, easing: EASE_SOFT, fill: "forwards" } as const;
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, duration: LEAVE_MILLISECONDS * 0.7 });
    ghost
      .animate(
        [
          { width: `${width}px`, transform: "none" },
          { width: "0px", transform: "translateX(-40%) scaleX(0.3)" },
        ],
        timing,
      )
      .finished.then(onEnd, () => {});
  });
  return ghost;
}

/**
 * 화살표가 나타나고 사라질 때의 움직임이다. 문서는 바로 바뀌고, 장식으로 움직임만 잠깐 입힌다.
 *
 * - `->`가 화살표로 바뀌면 화살표가 왼쪽에서 뻗어 나온다. 되돌리면 `->`가 같은 움직임으로 돌아온다.
 * - 화살표를 지우면 그림이 제자리에서 줄어들고 뒤의 글이 빈자리로 미끄러져 온다.
 *
 * 한글을 조합하는 동안 커서 옆의 화면이 바뀌면 조합이 끊길 수 있다. 그래서 조합을 시작하는 키를 누르면 커서에 닿은
 * 장식을 먼저 치우고, 조합하는 동안에는 장식을 치우지 않고 끝난 뒤에 치운다. 다음 키를 누르면 지운 그림은 바로 치운다.
 */
function arrowMotion(): Plugin<DecorationSet> {
  let view: EditorView | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const send = (meta: ArrowMeta): void => {
    if (!view || view.isDestroyed || arrowKey.getState(view.state) === DecorationSet.empty) return;
    view.dispatch(view.state.tr.setMeta(arrowKey, meta).setMeta("addToHistory", false));
  };

  /** 조합이 끝난 뒤에 남은 장식을 치운다. 조합이 이어지면 다음 끝을 기다린다. */
  const settleLater = (): void => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (view && !view.composing) send({ remove: "entered" });
    }, SETTLE_MILLISECONDS);
  };

  const without = (set: DecorationSet, test: (spec: { kind?: string }) => boolean): DecorationSet =>
    set.remove(set.find(undefined, undefined, test));

  return new Plugin<DecorationSet>({
    key: arrowKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, current) {
        const meta = tr.getMeta(arrowKey) as ArrowMeta | undefined;
        if (meta && "remove" in meta) {
          if (meta.remove === "all") return DecorationSet.empty;
          const kind = meta.remove === "leaving" ? LEAVE : ENTER;
          return without(current, (spec) => spec.kind === kind);
        }
        if (meta && "removeAt" in meta) {
          return current.remove(current.find(meta.removeAt, meta.removeAt + 1, (spec) => spec.kind === ENTER));
        }
        if (!tr.docChanged) return current;
        if (!view || typeof view.dom.animate !== "function" || prefersReducedMotion()) return DecorationSet.empty;

        const leaving: Decoration[] = [];
        for (const pos of removedArrows(tr)) {
          if (leaving.length >= LEAVE_LIMIT) break;
          const at = tr.mapping.map(pos);
          if (!tr.doc.resolve(at).parent.isTextblock) continue;
          leaving.push(
            Decoration.widget(at, () => leavingArrow(() => send({ remove: "leaving" })), {
              side: -1,
              ignoreSelection: true,
              // 굵게나 색 같은 서식을 지운 글자와 같게 입힌다.
              marks: tr.before.nodeAt(pos)?.marks ?? [],
              kind: LEAVE,
            }),
          );
        }

        // 나타나는 중인 장식은 글을 따라 옮기고, 앞선 지운 그림은 치운다.
        let next = without(current, (spec) => spec.kind === LEAVE).map(tr.mapping, tr.doc);
        const entered = meta && "enter" in meta ? { from: meta.enter, to: meta.enter + ARROW.length } : restoredSource(tr);
        if (entered) next = next.add(tr.doc, [Decoration.inline(entered.from, entered.to, { class: ENTER }, { kind: ENTER })]);
        return leaving.length > 0 ? next.add(tr.doc, leaving) : next;
      },
    },
    props: {
      decorations: (state) => arrowKey.getState(state),
      handleDOMEvents: {
        keydown(current, event) {
          send({ remove: "leaving" });
          // 조합을 시작하는 키다. 커서가 장식에 붙어 있으면 조합이 그 안에서 시작되므로 먼저 치운다.
          if (event.isComposing || event.keyCode === 229) {
            const { from } = current.state.selection;
            const touching = arrowKey.getState(current.state)?.find(from, from, (spec) => spec.kind === ENTER) ?? [];
            if (touching.length > 0) send({ remove: "entered" });
          }
          return false;
        },
        animationend(current, event) {
          if (event.animationName !== ENTER || !(event.target instanceof Node)) return false;
          if (current.composing) return false;
          send({ removeAt: current.posAtDOM(event.target, 0) });
          return false;
        },
        compositionend() {
          settleLater();
          return false;
        },
      },
    },
    view(created) {
      view = created;
      return {
        destroy() {
          clearTimeout(settleTimer);
          view = null;
        },
      };
    },
  });
}

/**
 * `->`를 치면 화살표(→)로 바꾼다. 코드와 코드 블록 안, 한글을 조합하는 중에는 바꾸지 않는다(Tiptap의 입력 규칙).
 * 바꾼 직후에 Backspace를 누르면 `->`로 되돌아간다. 붙여 넣은 글은 바꾸지 않는다.
 */
export const Arrow = Extension.create({
  name: "arrow",

  addInputRules() {
    const { editor } = this;
    return [
      new InputRule({
        find: /->$/,
        handler: ({ state, range }) => {
          // 방금 `>`를 친 때에만 바꾼다. 그때는 친 글자가 화면의 문서에 아직 없다. 조합이 끝나면 규칙이 한 번 더
          // 도는데, 그때 커서 앞에 이미 있던 `->`까지 바꾸지 않는다.
          if (state.doc.eq(editor.view.state.doc)) return;
          state.tr.insertText(ARROW, range.from, range.to).setMeta(arrowKey, { enter: range.from } satisfies ArrowMeta);
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [arrowMotion()];
  },
});
