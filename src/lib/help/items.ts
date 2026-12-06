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

/**
 * 안내 항목이다. 차례가 중요도다. 창이 작아 이름만 보여도 설명 글이 만나면 뒤의 항목부터 뺀다.
 * 설명 글이 차례로 나타나는 순서도 이 차례다.
 */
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
    target: "views",
    name: "보기",
    description: "할 일, 예정, 캘린더, 즐겨찾기를 골라 봐요",
    group: true,
    side: true,
  },
  {
    target: "search",
    name: "검색",
    description: "제목과 본문에서 찾아요",
    keys: "Ctrl+K",
  },
  {
    target: "text-style",
    name: "글자 크기",
    description: "본문과 제목 1 · 2 · 3",
    keys: "Ctrl+Alt+0~3",
  },
  {
    target: "format",
    name: "글자 서식",
    description: "굵게 · 기울임 · 밑줄 · 취소선",
    keys: "Ctrl+B / I / U",
    group: true,
  },
  {
    target: "file-link",
    name: "파일/폴더 링크",
    description: "파일, 폴더, NAS 경로를 메모에 연결해요",
    keys: "Ctrl+O",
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
    target: "folders",
    name: "폴더",
    description: "메모를 묶어 둬요. +로 만들고 …로 바꿔요",
    side: true,
  },
  {
    target: "favorite",
    name: "즐겨찾기",
    description: "자주 보는 메모에 별을 달아요",
  },
  {
    // 메모 관리 창의 더보기다. 독립 메모 창의 더보기는 메뉴가 달라 따로 둔다.
    target: "more",
    name: "더보기",
    description: "메모 색상, 글꼴, 버전 기록, 삭제",
  },
  {
    target: "sticky-more",
    name: "더보기",
    description: "메모 색상, 글꼴, 메모 목록 열기",
  },
  {
    target: "help",
    name: "사용법",
    description: "언제든 다시 볼 수 있어요",
    keys: "F1",
  },
  {
    target: "lists",
    name: "목록",
    description: "글머리 기호와 번호 목록",
    group: true,
  },
  {
    target: "folder-pick",
    name: "폴더 옮기기",
    description: "메모를 다른 폴더로 옮겨요",
  },
  {
    target: "settings",
    name: "설정",
    description: "테마, 작업표시줄, 단축키, 백업",
  },
  {
    target: "seneca",
    name: "세네카 계산기",
    description: "책등 두께를 계산해요",
  },
  {
    // 창이 좁아 도구를 숨겼을 때만 보인다.
    target: "toolbar-more",
    name: "숨은 도구",
    description: "좁아서 숨은 도구를 열어요",
  },
  {
    target: "save-status",
    name: "자동 저장",
    description: "입력하는 즉시 저장돼요",
    keys: "Ctrl+S",
  },
];

/** 사용법 안내를 띄우는 창의 종류다. */
export type HelpWindow = "main" | "sticky";

export interface ShortcutItem {
  name: string;
  keys: string;
  /** 이 창에서만 쓰는 단축키다. 없으면 두 창 모두에서 쓴다. */
  only?: HelpWindow;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

/**
 * 앱의 단축키 전체다. 사용법 안내의 단축키 목록과 설정의 단축키 화면이 함께 쓴다.
 * 단축키를 더하거나 바꾸면 여기도 고친다.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "메모와 창",
    items: [
      { name: "새 메모", keys: "Ctrl+N" },
      { name: "검색", keys: "Ctrl+K", only: "main" },
      { name: "바로 저장", keys: "Ctrl+S" },
      { name: "메모 창 닫기", keys: "Ctrl+W", only: "sticky" },
      { name: "사용법", keys: "F1" },
    ],
  },
  {
    title: "메모 목록",
    items: [
      { name: "고른 메모 지우기", keys: "Delete", only: "main" },
      { name: "여러 메모 고르기", keys: "Ctrl+클릭 / Shift+클릭", only: "main" },
    ],
  },
  {
    title: "글쓰기",
    items: [
      { name: "글자 크기", keys: "Ctrl+Alt+0~3" },
      { name: "굵게 · 기울임 · 밑줄", keys: "Ctrl+B / I / U" },
      { name: "취소선", keys: "Ctrl+Shift+X" },
      { name: "같은 문단 안에서 줄바꿈", keys: "Shift+Enter" },
      { name: "빈 줄에 쳐서 구분선 넣기", keys: "---" },
      { name: "실행 취소 / 다시 실행", keys: "Ctrl+Z / Ctrl+Y" },
    ],
  },
  {
    title: "할 일과 링크",
    items: [
      { name: "체크박스", keys: "Ctrl+Shift+C" },
      { name: "할 일 완료 / 해제", keys: "Ctrl+Enter" },
      { name: "마감일", keys: "Ctrl+Shift+D" },
      { name: "파일 링크", keys: "Ctrl+O" },
      { name: "폴더 링크", keys: "Ctrl+Shift+O" },
    ],
  },
  {
    // 메모 안 요소는 Backspace가 커서 왼쪽, Delete가 커서 오른쪽을 지운다(D-90).
    title: "지우기",
    items: [
      { name: "줄 맨 앞에서 체크박스 해제", keys: "Backspace" },
      { name: "줄 끝에서 마감일 지우기", keys: "Delete" },
      { name: "아래 줄 맨 앞에서 구분선 지우기", keys: "Backspace" },
    ],
  },
];

/** 창에서 쓰는 단축키만 남긴다. 남는 단축키가 없는 묶음은 뺀다. */
export function shortcutGroupsFor(window: HelpWindow): ShortcutGroup[] {
  return SHORTCUT_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.only || item.only === window),
  })).filter((group) => group.items.length > 0);
}
