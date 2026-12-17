import { SvelteSet } from "svelte/reactivity";

/**
 * 이 창에 떠 있는 물방울들이다. 복사나 실행 취소처럼 방금 한 일을 알리는 물방울이 먼저이고, 업데이트 알림은
 * 이 물방울들이 모두 사라진 뒤에 솟는다. 같은 자리에 두 물방울이 겹치지 않게 한다.
 */
const shown = new SvelteSet<symbol>();

export function enterDrop(key: symbol): void {
  shown.add(key);
}

export function leaveDrop(key: symbol): void {
  shown.delete(key);
}

/** 먼저 보여야 하는 물방울이 떠 있는지 여부다. */
export function dropBusy(): boolean {
  return shown.size > 0;
}
