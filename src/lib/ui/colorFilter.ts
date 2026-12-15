import { CUSTOM_COLORS, isCustomColor, type CustomColor, type NoteColor } from "../ipc/notes";

/** 내 색 칸에 색이 들어 있는지 알려 준다. */
export type SlotFilled = (slot: CustomColor) => boolean;

/** 고른 색상에서 색을 지운 내 색 칸을 뺀다. 그 칸은 필터 메뉴에 보이지 않아 끌 수 없다. */
export function usableColors(chosen: readonly NoteColor[], filled: SlotFilled): NoteColor[] {
  return chosen.filter((color) => !isCustomColor(color) || filled(color));
}

/**
 * 고른 색상을 저장소에 보낼 조건으로 바꾼다. 색을 지운 내 색 칸을 쓰는 메모는 라벤더로 보이므로,
 * 라벤더를 고르면 빈 칸을 쓰는 메모도 함께 찾는다.
 */
export function queryColors(chosen: readonly NoteColor[], filled: SlotFilled): NoteColor[] {
  const colors = usableColors(chosen, filled);
  if (colors.includes("lavender")) colors.push(...CUSTOM_COLORS.filter((slot) => !filled(slot)));
  return colors;
}
