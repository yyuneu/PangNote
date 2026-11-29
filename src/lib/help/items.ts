/**
 * 사용법 안내에서 가리키는 화면 요소다.
 *
 * `target`은 화면에서 해당 요소에 붙인 `data-help` 값이다. 현재 창에 그 요소가 없거나
 * 숨겨져 있으면 안내에서도 표시하지 않는다.
 */
export interface HelpItem {
  target: string;
  name: string;
  /** 이름 위에 작게 표시하는 한 줄 설명이다. */
  description: string;
  /** 함께 표시할 단축키다. */
  keys?: string;
  /** 버튼 하나가 아니라 여러 버튼의 묶음이면 점선 테두리로 표시한다. */
  group?: boolean;
}

export const HELP_ITEMS: HelpItem[] = [
  {
    target: "new-note",
    name: "새 메모",
    description: "빈 메모를 새로 만들어요",
    keys: "Ctrl+N",
    group: true,
  },
  {
    target: "detach",
    name: "독립 창",
    description: "메모를 작은 창으로 따로 띄워요",
  },
  {
    target: "help",
    name: "사용법",
    description: "언제든 다시 볼 수 있어요",
    keys: "F1",
  },
  {
    target: "checkbox",
    name: "체크박스",
    description: "문단을 할 일로 바꿔요",
    keys: "Ctrl+Shift+C",
  },
  {
    target: "due",
    name: "마감일",
    description: "남은 날을 D-Day로 보여줘요",
    keys: "Ctrl+Shift+D",
  },
  {
    target: "format",
    name: "글자 서식",
    description: "굵게 · 기울임 · 밑줄 · 취소선",
    keys: "Ctrl+B / I / U",
    group: true,
  },
  {
    target: "lists",
    name: "목록",
    description: "글머리 기호와 번호 목록",
    group: true,
  },
  {
    target: "save-status",
    name: "자동 저장",
    description: "입력하는 즉시 저장돼요",
    keys: "Ctrl+S",
  },
];

export interface ShortcutItem {
  name: string;
  keys: string;
}

/** 화면의 버튼과 연결되지 않은 단축키다. */
export const EXTRA_SHORTCUTS: ShortcutItem[] = [
  { name: "할 일 완료 / 해제", keys: "Ctrl+Enter" },
  { name: "같은 문단 안에서 줄바꿈", keys: "Shift+Enter" },
  { name: "취소선", keys: "Ctrl+Shift+X" },
  { name: "실행 취소 / 다시 실행", keys: "Ctrl+Z / Ctrl+Y" },
  { name: "제목 1 · 2 · 3", keys: "Ctrl+Alt+1~3" },
  { name: "독립 메모 창 닫기", keys: "Ctrl+W" },
];
