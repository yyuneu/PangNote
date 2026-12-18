/**
 * 도구 모음에 보일 단추를 정한다. 너비가 모자라면 덜 쓰는 단추부터 하나씩 숨은 도구 메뉴로 보낸다.
 * 묶음째로 숨기지 않으므로 창을 조금 줄였다고 여러 단추가 한꺼번에 사라지지 않는다.
 */

export type ToolId =
  | "style"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "checkbox"
  | "due"
  | "bullet"
  | "ordered"
  | "copy"
  | "link"
  | "image";

/** 도구 모음의 묶음이다. 왼쪽부터 글자, 문단, 넣기 순서다. */
export const TOOL_GROUPS: readonly (readonly ToolId[])[] = [
  ["style", "bold", "italic", "underline", "strike"],
  ["checkbox", "due", "bullet", "ordered"],
  ["copy", "link", "image"],
];

/** 숨기는 순서다. 앞의 것부터 숨긴다. 글자 크기, 체크박스, 마감일은 숨기지 않는다. */
export const HIDE_ORDER: readonly ToolId[] = ["image", "link", "copy", "strike", "underline", "ordered", "bullet", "italic", "bold"];

export interface ToolbarMetrics {
  /** 단추의 폭이다. */
  button: number;
  /** 묶음 안의 단추 사이다. */
  gap: number;
  /** 묶음 사이다. 구분선의 자리를 포함한다. */
  groupGap: number;
}

/** 단추들이 차지하는 폭이다. 빈 묶음은 자리를 차지하지 않는다. */
export function toolsWidth(hidden: ReadonlySet<ToolId>, metrics: ToolbarMetrics, withMore: boolean): number {
  let width = 0;
  let groups = 0;
  for (const group of TOOL_GROUPS) {
    const count = group.filter((tool) => !hidden.has(tool)).length;
    if (count === 0) continue;
    width += count * metrics.button + (count - 1) * metrics.gap;
    groups += 1;
  }
  if (withMore) {
    width += metrics.button;
    groups += 1;
  }
  return width + Math.max(0, groups - 1) * metrics.groupGap;
}

/** `available` 너비에 들어가도록 숨길 단추를 정한다. 다 들어가면 빈 집합이다. */
export function fitTools(available: number, metrics: ToolbarMetrics): Set<ToolId> {
  const hidden = new Set<ToolId>();
  if (toolsWidth(hidden, metrics, false) <= available) return hidden;
  for (const tool of HIDE_ORDER) {
    hidden.add(tool);
    if (toolsWidth(hidden, metrics, true) <= available) break;
  }
  return hidden;
}
