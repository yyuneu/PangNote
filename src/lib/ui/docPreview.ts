import { t } from "../i18n";

/** 읽기 전용으로 보여 줄 문단 하나다. 편집기를 띄우지 않고 저장된 문서에서 바로 만든다. */
export interface PreviewBlock {
  kind: "paragraph" | "heading";
  /** 제목의 단계다. 문단은 0이다. */
  level: number;
  text: string;
  /** 체크박스 문단의 완료 여부다. 체크박스가 아니면 null이다. */
  checked: boolean | null;
  due: string | null;
  /** 목록 안의 깊이다. */
  depth: number;
  /** 목록 기호다. 글머리 기호는 `•`, 번호 목록은 `1.` 형식이다. */
  marker: string | null;
}

interface DocNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

function textOf(node: DocNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (node.type === "fileLink") return `[${String(node.attrs?.name || node.attrs?.path || "")}]`;
  if (node.type === "copyChip") return String(node.attrs?.text ?? "");
  // 버전 기록의 미리보기는 글자만 보인다. 이미지는 자리만 표시한다.
  if (node.type === "image") return t("[이미지]");
  return (node.content ?? []).map(textOf).join("");
}

function walk(nodes: DocNode[], depth: number, marker: (index: number) => string | null, out: PreviewBlock[]): void {
  nodes.forEach((node, index) => {
    switch (node.type) {
      case "paragraph":
      case "heading": {
        const attrs = node.attrs ?? {};
        const checked = attrs.checked;
        out.push({
          kind: node.type,
          level: node.type === "heading" ? Number(attrs.level) || 1 : 0,
          text: textOf(node),
          checked: typeof checked === "boolean" ? checked : null,
          due: typeof attrs.due === "string" ? attrs.due : null,
          depth,
          marker: marker(index),
        });
        break;
      }
      case "bulletList":
        walk(node.content ?? [], depth + 1, () => "•", out);
        break;
      case "orderedList": {
        const start = Number(node.attrs?.start) || 1;
        walk(node.content ?? [], depth + 1, (item) => `${start + item}.`, out);
        break;
      }
      case "listItem": {
        // 목록 항목의 첫 문단에만 기호를 붙인다.
        const first = marker(index);
        walk(node.content ?? [], depth, (child) => (child === 0 ? first : null), out);
        break;
      }
      default:
        if (node.content) walk(node.content, depth, () => null, out);
    }
  });
}

/** 저장된 문서를 읽기 전용 문단 목록으로 바꾼다. 읽을 수 없는 문서는 빈 목록이다. */
export function previewBlocks(doc: string): PreviewBlock[] {
  let root: DocNode;
  try {
    root = JSON.parse(doc) as DocNode;
  } catch {
    return [];
  }
  const out: PreviewBlock[] = [];
  if (root && Array.isArray(root.content)) walk(root.content, 0, () => null, out);
  return out;
}
