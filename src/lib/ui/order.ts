import { NOTE_ORDERS, type NoteOrder } from "../ipc/notes";

/** 메모 목록의 순서를 기록하는 설정 키다. */
export const NOTE_ORDER_KEY = "notes.order";

/** 저장된 값을 목록의 순서로 읽는다. 값이 없거나 알 수 없으면 최근 수정순이다. */
export function parseNoteOrder(value: string | null): NoteOrder {
  return NOTE_ORDERS.find((order) => order === value) ?? "updated";
}

/**
 * 항목을 `ids`의 순서대로 놓는다. `ids`에 없는 항목은 원래 순서대로 뒤에 둔다.
 * 끌어서 놓은 순서를 저장소의 답을 기다리지 않고 화면에 먼저 반영하는 데 쓴다.
 */
export function applyOrder<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const listed = new Set(ids);
  const ordered = ids.flatMap((id) => byId.get(id) ?? []);
  return [...ordered, ...items.filter((item) => !listed.has(item.id))];
}
