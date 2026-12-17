import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

import { prefersReducedMotion } from "../motion/prefersReducedMotion";
import { EASE_SOFT } from "../motion/ease";

/** 링크가 줄어드는 시간이다. */
const LEAVE_MILLISECONDS = 240;
/** 한 번에 움직이는 링크 수의 한도다. 여러 개를 한꺼번에 지울 때 움직임을 많이 만들지 않는다. */
const LEAVE_LIMIT = 3;

/** 글자 사이에 놓이는 덩어리다. 파일 링크와 클릭 복사가 같은 움직임을 쓴다. */
const CHIP_NODES = new Set(["fileLink", "copyChip"]);
/** 클릭 복사를 글자로 되돌렸을 때 바탕이 옅어지는 애니메이션의 이름과 클래스다. 모양은 편집기의 스타일에 있다. */
const RESTORED = "pn-chip-restored";

const leaveKey = new PluginKey<DecorationSet>("chipLeave");

/** 지워진 링크의 그림이다. 폭이 줄어들어 뒤의 글이 빈자리로 미끄러져 온다. */
function leavingChip(chip: HTMLElement, width: number, onEnd: () => void): HTMLElement {
  const ghost = chip.cloneNode(true) as HTMLElement;
  ghost.classList.remove("selected", "opening", "copied", "wrapping");
  ghost.classList.add("leaving");
  ghost.removeAttribute("title");
  ghost.removeAttribute("role");
  ghost.setAttribute("aria-hidden", "true");
  const { marginLeft, marginRight, paddingLeft, paddingRight } = getComputedStyle(chip);
  const easing = EASE_SOFT;
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MILLISECONDS * 0.6, easing, fill: "forwards" });
  const shrink = ghost.animate(
    [
      { width: `${width}px`, marginLeft, marginRight, paddingLeft, paddingRight, transform: "none" },
      { width: "0px", marginLeft: "0px", marginRight: "0px", paddingLeft: "0px", paddingRight: "0px", transform: "scale(0.7)" },
    ],
    { duration: LEAVE_MILLISECONDS, easing, fill: "forwards" },
  );
  shrink.finished.then(onEnd, () => {});
  return ghost;
}

/** 이 변경이 지우는 링크의 변경 전 위치다. 한 문단 안에서 지울 때만 센다. 링크를 고치는 변경은 지우는 것이 아니다. */
export function removedChips(tr: Transaction): number[] {
  const found: number[] = [];
  tr.steps.forEach((step, index) => {
    const doc = tr.docs[index];
    const back = tr.mapping.slice(0, index).invert();
    step.getMap().forEach((from, to, newFrom, newTo) => {
      if (to <= from || !doc.resolve(from).sameParent(doc.resolve(to)) || !doc.resolve(from).parent.isTextblock) return;
      const after = tr.docs[index + 1] ?? tr.doc;
      let replaced = false;
      after.nodesBetween(newFrom, newTo, (node) => {
        if (CHIP_NODES.has(node.type.name)) replaced = true;
      });
      if (replaced) return;
      doc.nodesBetween(from, to, (node, pos) => {
        if (CHIP_NODES.has(node.type.name)) found.push(back.map(pos));
      });
    });
  });
  return found;
}

/** 덩어리를 글자로 되돌린 변경임을 표시한다. 줄어드는 그림 대신 되돌린 글자의 바탕이 옅어지며 사라진다. */
export function markRestored(tr: Transaction, ranges: { from: number; to: number }[]): Transaction {
  return tr.setMeta(leaveKey, ranges);
}

/**
 * 링크를 지우면 제자리에서 줄어들며 사라지게 한다. 문서에서는 바로 지워지고, 같은 자리에 장식으로 그림만 잠깐 남긴다.
 *
 * 다음 키를 누르면 그림을 바로 치운다. 이어서 한글을 조합하는 동안 커서 옆의 화면이 바뀌면 조합이 끊길 수 있기 때문이다.
 */
export function chipLeave(): Plugin<DecorationSet> {
  let view: EditorView | null = null;

  const clear = (): void => {
    if (!view || view.isDestroyed || leaveKey.getState(view.state) === DecorationSet.empty) return;
    view.dispatch(view.state.tr.setMeta(leaveKey, "clear").setMeta("addToHistory", false));
  };

  return new Plugin<DecorationSet>({
    key: leaveKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, current) {
        const meta: unknown = tr.getMeta(leaveKey);
        if (meta === "clear") return DecorationSet.empty;
        if (Array.isArray(meta)) {
          return DecorationSet.create(
            tr.doc,
            (meta as { from: number; to: number }[]).map(({ from, to }) => Decoration.inline(from, to, { class: RESTORED })),
          );
        }
        if (!tr.docChanged) return current;
        // 글이 바뀌면 앞선 그림은 치운다. 화면은 아직 변경 전이므로 지워질 링크의 크기를 잴 수 있다.
        if (!view || typeof view.dom.animate !== "function" || prefersReducedMotion()) return DecorationSet.empty;
        const chips: Decoration[] = [];
        for (const pos of removedChips(tr)) {
          if (chips.length >= LEAVE_LIMIT) break;
          const dom = view.nodeDOM(pos);
          const at = tr.mapping.map(pos);
          if (!(dom instanceof HTMLElement) || dom.offsetWidth === 0 || !tr.doc.resolve(at).parent.isTextblock) continue;
          const width = dom.offsetWidth;
          chips.push(Decoration.widget(at, () => leavingChip(dom, width, clear), { side: -1, ignoreSelection: true }));
        }
        return chips.length > 0 ? DecorationSet.create(tr.doc, chips) : DecorationSet.empty;
      },
    },
    props: {
      decorations: (state) => leaveKey.getState(state),
      handleDOMEvents: {
        keydown() {
          clear();
          return false;
        },
        animationend(_, event) {
          if (event.animationName === RESTORED) clear();
          return false;
        },
      },
    },
    view(created) {
      view = created;
      return {
        destroy() {
          view = null;
        },
      };
    },
  });
}
