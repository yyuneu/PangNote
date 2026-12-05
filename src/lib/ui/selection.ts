/**
 * 메모 목록에서 여러 메모를 고르는 규칙이다. 화면 요소와 분리하여 테스트한다.
 */

export interface Selection {
  /** 고른 메모다. 순서는 뜻이 없다. */
  ids: readonly string[];
  /** Shift로 범위를 고를 때의 한쪽 끝이다. 마지막으로 하나씩 고른 메모다. */
  anchor: string | null;
}

export const EMPTY_SELECTION: Selection = { ids: [], anchor: null };

/** 한 메모를 고르거나, 이미 골랐으면 푼다. 그 메모가 다음 범위 선택의 기준이 된다. */
export function toggle(selection: Selection, id: string): Selection {
  const ids = selection.ids.includes(id) ? selection.ids.filter((other) => other !== id) : [...selection.ids, id];
  return { ids, anchor: id };
}

/**
 * 기준 메모부터 `id`까지를 목록의 순서대로 고른다. 이미 고른 메모는 그대로 남는다.
 * 기준 메모가 없거나 목록에서 사라졌으면 `id`만 고르고 그 메모를 기준으로 삼는다.
 */
export function extendTo(selection: Selection, id: string, order: readonly string[]): Selection {
  const to = order.indexOf(id);
  if (to === -1) return selection;
  const from = selection.anchor === null ? -1 : order.indexOf(selection.anchor);
  if (from === -1) return { ids: union(selection.ids, [id]), anchor: id };
  const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return { ids: union(selection.ids, range), anchor: selection.anchor };
}

/** 목록의 메모를 모두 고른다. */
export function selectAll(selection: Selection, order: readonly string[]): Selection {
  return { ids: [...order], anchor: selection.anchor };
}

/** 고른 것을 모두 푼다. 기준 메모는 남긴다. */
export function clear(selection: Selection): Selection {
  return selection.ids.length === 0 ? selection : { ids: [], anchor: selection.anchor };
}

/**
 * 목록에서 사라진 메모를 고른 것에서 뺀다. 바뀐 것이 없으면 받은 값을 그대로 돌려준다.
 * 화면에 없는 메모가 고른 수에 남아 함께 지워지는 일을 막는다.
 */
export function prune(selection: Selection, order: readonly string[]): Selection {
  const present = new Set(order);
  const ids = selection.ids.filter((id) => present.has(id));
  const anchor = selection.anchor !== null && present.has(selection.anchor) ? selection.anchor : null;
  if (ids.length === selection.ids.length && anchor === selection.anchor) return selection;
  return { ids, anchor };
}

/**
 * 메모를 지운 뒤에 편집 화면에 보일 메모다. 보고 있던 메모가 남으면 그 메모이고,
 * 지워지면 목록에서 그 아래의 남는 메모, 없으면 그 위의 남는 메모다. 남는 메모가 없으면 `null`이다.
 */
export function currentAfterRemoval(
  order: readonly string[],
  removed: readonly string[],
  current: string | null,
): string | null {
  const gone = new Set(removed);
  if (current !== null && !gone.has(current)) return current;
  const index = current === null ? -1 : order.indexOf(current);
  const below = order.slice(index + 1).find((id) => !gone.has(id));
  if (below !== undefined) return below;
  for (let i = index - 1; i >= 0; i -= 1) {
    if (!gone.has(order[i])) return order[i];
  }
  return null;
}

function union(ids: readonly string[], more: readonly string[]): string[] {
  return [...ids, ...more.filter((id) => !ids.includes(id))];
}
