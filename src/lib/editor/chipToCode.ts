import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Mapping, ReplaceStep } from "@tiptap/pm/transform";

/** 코드 블록에 남길 글자다. 클릭 복사는 값, 파일 링크는 경로다. 다른 노드는 빈 글자다. */
function chipValue(node: Node | null): string {
  if (node?.type.name === "copyChip") return String(node.attrs.text ?? "");
  if (node?.type.name === "fileLink") return String(node.attrs.path ?? "");
  return "";
}

/**
 * 문단이 코드 블록이 되거나 코드 블록에 합쳐질 때 클릭 복사와 파일 링크의 값을 글자로 남긴다.
 *
 * 코드 블록은 글자만 받으므로 ProseMirror가 이 노드들을 하나씩 지운다. 단축키, 입력 규칙, Backspace와 Delete가 모두
 * 같은 단계를 거치므로 그 단계만 보고 지운 자리에 글자를 넣는다. 덧붙인 변경이라 실행 취소 한 번으로 함께 돌아간다.
 * 단계의 모양만 보므로 글자 입력에는 비용이 들지 않는다.
 */
export const ChipToCode = Extension.create({
  name: "chipToCode",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("chipToCode"),
        appendTransaction(transactions, oldState, newState) {
          // 다시 실행은 넣었던 글자까지 되살리므로 또 넣지 않는다.
          if (transactions.some((transaction) => isHistoryTransaction(transaction))) return null;
          const { tr, selection, schema } = newState;
          let { anchor, head } = selection;
          let order = -1;
          for (const transaction of transactions) {
            for (const [index, step] of transaction.steps.entries()) {
              order += 1;
              if (!(step instanceof ReplaceStep) || step.slice.size > 0 || step.to - step.from !== 1) continue;
              const text = chipValue(transaction.docs[index].nodeAt(step.from));
              if (text === "") continue;
              const mapping = new Mapping(transactions.flatMap((each) => each.mapping.maps));
              const at = mapping.slice(order + 1).map(step.from);
              if (!newState.doc.resolve(at).parent.type.spec.code) continue;
              // 뒤의 것부터 지우므로 같은 자리이면 먼저 넣은 글자의 앞에 넣는다.
              const pos = tr.mapping.map(at, -1);
              tr.insert(pos, schema.text(text));
              // 커서가 노드의 앞에 있었으면 글자의 앞에, 뒤에 있었으면 글자의 뒤에 둔다.
              const origin = mapping.slice(0, order).invert().map(step.from);
              const follow = (now: number, before: number): number =>
                now > pos || (now === pos && before > origin) ? now + text.length : now;
              anchor = follow(anchor, oldState.selection.anchor);
              head = follow(head, oldState.selection.head);
            }
          }
          if (!tr.docChanged) return null;
          return selection instanceof TextSelection ? tr.setSelection(TextSelection.create(tr.doc, anchor, head)) : tr;
        },
      }),
    ];
  },
});
