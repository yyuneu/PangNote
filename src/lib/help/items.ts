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
  /** 세로로 긴 요소는 설명을 위아래가 아니라 옆에 둔다. */
  side?: boolean;
}

export const HELP_ITEMS: HelpItem[] = [
  {
    // 메모 관리 창의 버튼이다. 바로 아래에 보기 묶음이 있으므로 설명을 옆에 둔다.
    target: "new-note",
    name: "새 메모",
    description: "빈 메모를 새로 만들어요",
    keys: "Ctrl+N",
    group: true,
    side: true,
  },
  {
    // 독립 메모 창의 머리띠에 있는 버튼이다.
    target: "new-sticky",
    name: "새 메모",
    description: "메모 창을 하나 더 열어요",
    keys: "Ctrl+N",
  },
  {
    target: "views",
    name: "보기",
    description: "할 일, 예정, 캘린더, 즐겨찾기를 골라 봐요",
    group: true,
    side: true,
  },
  {
    target: "folders",
    name: "폴더",
    description: "메모를 묶어 둬요. +로 만들고 …로 바꿔요",
    side: true,
  },
  {
    target: "search",
    name: "검색",
    description: "제목과 본문에서 찾아요",
    keys: "Ctrl+K",
  },
  {
    target: "folder-pick",
    name: "폴더 옮기기",
    description: "메모를 다른 폴더로 옮겨요",
  },
  {
    target: "settings",
    name: "설정",
    description: "자동 실행, 백업과 복원",
  },
  {
    target: "pin",
    name: "항상 위에",
    description: "다른 창 위에 고정해요",
  },
  {
    target: "detach",
    name: "바탕화면에 띄우기",
    description: "메모를 바탕화면에 붙여 둬요",
  },
  {
    target: "favorite",
    name: "즐겨찾기",
    description: "자주 보는 메모에 별을 달아요",
  },
  {
    target: "more",
    name: "더보기",
    description: "메모 색상, 글꼴, 버전 기록, 삭제",
  },
  {
    target: "help",
    name: "사용법",
    description: "언제든 다시 볼 수 있어요",
    keys: "F1",
  },
  {
    target: "text-style",
    name: "글자 크기",
    description: "본문과 제목 1 · 2 · 3",
    keys: "Ctrl+Alt+0~3",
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
    target: "file-link",
    name: "파일/폴더 링크",
    description: "파일, 폴더, NAS 경로를 메모에 연결해요",
    keys: "Ctrl+O",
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
  { name: "메모 창 닫기", keys: "Ctrl+W" },
  { name: "목록에서 고른 메모 지우기", keys: "Delete" },
  { name: "여러 메모 고르기", keys: "Ctrl+클릭 / Shift+클릭" },
  { name: "사용법 다시 보기", keys: "F1" },
];
