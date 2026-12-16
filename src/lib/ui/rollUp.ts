/** 접고 펴는 시간이다. Rust(`note_roll.rs`)가 창 크기를 바꾸는 시간과 같다. 단위는 밀리초다. */
export const ROLL_MILLISECONDS = 280;

/** 제목 왼쪽의 여백과 메모 아이콘, 아이콘과 제목 사이의 간격이다. */
const LEAD = 37;
/** 제목 뒤에 나오는 핀, 더보기, 닫기, 구분선과 펼치기 단추의 자리다. 마우스를 올려도 제목을 가리지 않게 비워 둔다. */
const TRAIL = 142;
const MIN_WIDTH = 210;
const MAX_WIDTH = 380;

/** 접은 창의 너비다. 제목의 글자 너비에 맞추고, 너무 길면 제목을 줄임표로 줄인다. */
export function rolledWidth(label: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.ceil(LEAD + label + TRAIL)));
}
