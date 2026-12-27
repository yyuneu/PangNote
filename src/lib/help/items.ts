import { t } from "../i18n";

/**
 * 사용법 안내에서 가리키는 화면 요소다.
 *
 * `target`은 화면에서 해당 요소에 붙인 `data-help` 값이다. 현재 창에 그 요소가 없거나
 * 숨겨져 있으면 안내에서도 표시하지 않는다.
 */
export interface HelpItem {
  target: string;
  /** 화면에 손글씨로 적는 이름이다. 무엇을 하는지 알 수 있는 짧은 말로 쓴다. */
  name: string;
  /** 한 장에 함께 보이는 묶음이다. 1은 메모와 창 다루기, 2는 글쓰기, 3은 그 밖이다. 묶음의 차례대로 장을 나눈다. */
  topic: 1 | 2 | 3;
  /** 한 줄 설명이다. 화면에는 적지 않고 화면 읽기 프로그램에만 알린다. */
  description: string;
  /** 이 기능의 단축키다. 단축키 목록에 있는지 테스트로 확인한다. 안내에는 적지 않는다. */
  keys?: string;
  /** 버튼 하나가 아니라 여러 버튼의 묶음이면 밝혀 두는 자리를 조금 넓힌다. */
  group?: boolean;
}

/**
 * 안내 항목이다. 같은 묶음 안에서는 이 차례대로 장에 놓인다. 설명 글이 차례로 나타나는 순서도 이 차례다.
 */
export const HELP_ITEMS: HelpItem[] = [
  {
    // 메모 관리 창의 버튼이다. 바로 아래에 보기 묶음이 있으므로 설명을 옆에 둔다.
    target: "new-note",
    topic: 1,
    name: t("새 메모 쓰기"),
    description: t("빈 메모를 새로 만들어요"),
    keys: "Ctrl+N",
    group: true,
  },
  {
    // 독립 메모 창의 머리띠에 있는 버튼이다.
    target: "new-sticky",
    topic: 1,
    name: t("새 메모 쓰기"),
    description: t("메모 창을 하나 더 열어요"),
    keys: "Ctrl+N",
  },
  {
    // 메모 창의 머리띠 가운데에 있는 제목 칸이다.
    target: "title",
    topic: 1,
    name: t("제목 쓰기"),
    description: t("머리띠의 제목을 눌러 쓰거나 고쳐요"),
  },
  {
    target: "checkbox",
    topic: 2,
    name: t("할 일로 만들기"),
    description: t("문단을 할 일로 바꿔요"),
    keys: "Ctrl+Shift+C",
  },
  {
    target: "due",
    topic: 2,
    name: t("마감일 설정"),
    description: t("남은 날을 D-Day로 보여 줘요"),
    keys: "Ctrl+Shift+D",
  },
  {
    target: "views",
    topic: 1,
    name: t("모아 보기"),
    description: t("할 일, 예정, 캘린더, 즐겨찾기를 골라 봐요"),
    group: true,
  },
  {
    // 캘린더 화면과 캘린더 위젯의 버튼이다. 위젯의 오늘 중심형에서는 목록 아래의 글자 버튼이다.
    target: "cal-add",
    topic: 1,
    name: t("일정 추가"),
    description: t("고른 날에 Todo나 일정을 추가해요"),
  },
  {
    target: "cal-nav",
    topic: 1,
    name: t("달 넘기기"),
    description: t("달력을 앞뒤로 넘겨요"),
    group: true,
  },
  {
    target: "cal-day",
    topic: 1,
    name: t("두 번 눌러 추가"),
    description: t("날짜를 한 번 누르면 고르고, 두 번 누르면 Todo나 일정을 추가해요"),
  },
  {
    target: "cal-views",
    topic: 1,
    name: t("보기 바꾸기"),
    description: t("월, 주, 일, 목록으로 바꿔요"),
    group: true,
  },
  {
    target: "cal-quick",
    topic: 1,
    name: t("바로 추가"),
    description: t("종류를 고르고 제목을 쳐요"),
    keys: "Enter",
    group: true,
  },
  {
    target: "cal-widget",
    topic: 3,
    name: t("캘린더 띄우기"),
    description: t("바탕화면에 캘린더를 띄워요"),
  },
  {
    target: "widget-more",
    topic: 1,
    name: t("위젯 모양 바꾸기"),
    description: t("종류, 투명도, 색을 바꿔요"),
  },
  {
    // 여기부터 세네카 계산기다. 화면의 위에서 아래 차례다. 내지가 여럿이면 첫째 내지를 가리킨다.
    target: "seneca-method",
    topic: 1,
    name: t("계산 방법 보기"),
    description: t("계산식과 용지 두께의 출처를 봐요"),
  },
  {
    target: "seneca-copy",
    topic: 1,
    name: t("두께 복사"),
    description: t("책등 두께의 숫자만 복사해요"),
  },
  {
    target: "seneca-basis",
    topic: 1,
    name: t("기준 인쇄소"),
    description: t("맡길 인쇄소의 두께와 보정을 먼저 써요"),
  },
  {
    target: "seneca-mixed",
    topic: 1,
    name: t("혼합 내지"),
    description: t("용지가 다른 내지를 함께 계산해요"),
    group: true,
  },
  {
    target: "seneca-paper",
    topic: 1,
    name: t("용지 고르기"),
    description: t("용지와 평량을 고르면 두께가 채워져요"),
  },
  {
    target: "seneca-weight",
    topic: 1,
    name: t("평량 고르기"),
    description: t("용지의 평량(g/m²)을 골라요"),
  },
  {
    target: "seneca-favorite",
    topic: 1,
    name: t("자주 쓰는 용지"),
    description: t("이 용지와 평량을 즐겨찾기에 넣어요"),
  },
  {
    target: "seneca-thickness",
    topic: 1,
    name: t("두께 고치기"),
    description: t("직접 잰 두께가 있으면 넣어요"),
  },
  {
    target: "seneca-sources",
    topic: 1,
    name: t("출처별 두께 보기"),
    description: t("제지사와 인쇄소가 낸 두께를 견줘 보고 골라요"),
  },
  {
    target: "seneca-mode",
    topic: 1,
    name: t("양면·단면 고르기"),
    description: t("단면이면 한 장을 한 쪽으로 세요"),
  },
  {
    target: "seneca-count",
    topic: 1,
    name: t("페이지 수 넣기"),
    description: t("내지 페이지 수를 넣으면 책등 두께가 나와요"),
  },
  {
    // 혼합 내지에서 수량을 장수로 셀 때 같은 칸에 놓인다.
    target: "seneca-sheets",
    topic: 1,
    name: t("장수 넣기"),
    description: t("내지 장수를 넣으면 책등 두께가 나와요"),
  },
  {
    target: "seneca-allowance",
    topic: 1,
    name: t("제본 보정 넣기"),
    description: t("인쇄소가 책등에 더하라고 한 두께예요"),
  },
  {
    target: "seneca-cover",
    topic: 1,
    name: t("표지 크기 계산"),
    description: t("표지를 펼친 작업 크기를 구해요"),
  },
  {
    target: "seneca-format",
    topic: 1,
    name: t("판형 고르기"),
    description: t("책의 크기를 골라요. 직접 넣을 수도 있어요"),
    group: true,
  },
  {
    target: "seneca-trim",
    topic: 1,
    name: t("도련 정하기"),
    description: t("재단할 때 잘려 나가는 여유의 폭이에요"),
  },
  {
    target: "seneca-flaps",
    topic: 1,
    name: t("날개 넣기"),
    description: t("표지에 날개가 있으면 켜요"),
    group: true,
  },
  {
    target: "seneca-bleed",
    topic: 1,
    name: t("도련 넣고 빼기"),
    description: t("작업 크기에 도련을 더하거나 빼요"),
    group: true,
  },
  {
    target: "seneca-size",
    topic: 1,
    name: t("눌러서 크기 복사"),
    description: t("최종 작업 크기를 복사해요"),
  },
  {
    target: "seneca-memo",
    topic: 1,
    name: t("메모에 남기기"),
    description: t("계산 내역을 메모에 추가해요"),
  },
  {
    target: "seneca-report",
    topic: 1,
    name: t("내역 복사하기"),
    description: t("계산 내역을 글로 복사해요"),
  },
  {
    target: "seneca-more",
    topic: 1,
    name: t("기록·용지·프리셋"),
    description: t("계산 기록, 용지 관리, 프리셋, 색상"),
  },
  {
    target: "search",
    topic: 1,
    name: t("메모 찾기"),
    description: t("제목과 본문에서 찾아요"),
    keys: "Ctrl+K",
  },
  {
    target: "filter",
    topic: 1,
    name: t("색상으로 찾기"),
    description: t("고른 색상의 메모만 보여 줘요"),
  },
  {
    target: "order",
    topic: 3,
    name: t("순서 바꾸기"),
    description: t("목록의 순서를 골라요. 직접 끌어 옮길 수도 있어요"),
  },
  {
    target: "select",
    topic: 3,
    name: t("여러 개 고르기"),
    description: t("메모를 여러 개 골라 한 번에 지워요"),
  },
  {
    target: "text-style",
    topic: 2,
    name: t("글자 크기"),
    description: t("본문과 제목 1 · 2 · 3"),
    keys: "Ctrl+Alt+0~3",
  },
  {
    target: "format",
    topic: 2,
    name: t("글자 꾸미기"),
    description: t("굵게 · 기울임 · 밑줄 · 취소선"),
    keys: "Ctrl+B / I / U",
    group: true,
  },
  {
    target: "file-link",
    topic: 2,
    name: t("파일·폴더 연결"),
    description: t("파일, 폴더, NAS 경로를 메모에 연결해요"),
    keys: "Ctrl+O",
  },
  {
    target: "image",
    topic: 2,
    name: t("이미지 넣기"),
    description: t("캡처한 화면은 Ctrl+V로 붙이고, 이미지 파일은 끌어 놓아요"),
  },
  {
    target: "copy-chip",
    topic: 2,
    name: t("눌러서 복사"),
    description: t("고른 글자나 커서가 있는 낱말을 누르면 복사되게 해요. 비밀번호는 넣지 마세요"),
  },
  {
    target: "pin",
    topic: 1,
    name: t("항상 위에 고정"),
    description: t("다른 창 위에 고정해요"),
  },
  {
    target: "detach",
    topic: 1,
    name: t("바탕화면에 띄우기"),
    description: t("메모를 바탕화면에 붙여 둬요"),
  },
  {
    target: "folders",
    topic: 1,
    name: t("폴더 만들기"),
    description: t("메모를 묶어 둬요. +로 만들고 …로 바꿔요"),
  },
  {
    target: "favorite",
    topic: 1,
    name: t("즐겨찾기"),
    description: t("자주 보는 메모에 별을 달아요"),
  },
  {
    // 메모 관리 창의 더보기다. 독립 메모 창의 더보기는 메뉴가 달라 따로 둔다.
    target: "more",
    topic: 3,
    name: t("색상·글꼴·기록"),
    description: t("메모 색상, 글꼴, 버전 기록, 지우기"),
  },
  {
    target: "sticky-more",
    topic: 3,
    name: t("색상·글꼴·목록"),
    description: t("메모 색상, 글꼴, 메모 목록 열기"),
  },
  {
    target: "help",
    topic: 3,
    name: t("사용법 다시 보기"),
    description: t("언제든 다시 볼 수 있어요"),
    keys: "F1 / Ctrl+/",
  },
  {
    target: "lists",
    topic: 2,
    name: t("목록 만들기"),
    description: t("글머리 기호와 번호 목록"),
    group: true,
  },
  {
    target: "folder-pick",
    topic: 3,
    name: t("폴더로 옮기기"),
    description: t("메모를 다른 폴더로 옮겨요"),
  },
  {
    target: "settings",
    topic: 3,
    name: t("설정"),
    description: t("테마, 작업표시줄, 단축키, 백업"),
  },
  {
    target: "seneca",
    topic: 3,
    name: t("세네카 계산기"),
    description: t("책등 두께를 계산해요"),
  },
  {
    // 창이 좁아 도구를 숨겼을 때만 보인다.
    target: "toolbar-more",
    topic: 2,
    name: t("숨은 도구 열기"),
    description: t("좁아서 숨은 도구를 열어요"),
  },
  {
    target: "save-status",
    topic: 3,
    name: t("저절로 저장돼요"),
    description: t("입력하는 즉시 저장돼요"),
    keys: "Ctrl+S",
  },
];

/** 사용법 안내를 띄우는 창의 종류다. 메모 관리 창, 독립 메모 창, 캘린더 위젯, 세네카 계산기다. */
export type HelpWindow = "main" | "sticky" | "calendar" | "seneca";

/** 편집기가 있는 두 창이다. 메모의 단축키는 이 창들에서만 쓴다. */
const MEMO_WINDOWS: readonly HelpWindow[] = ["main", "sticky"];

export interface ShortcutItem {
  name: string;
  keys: string;
  /** 묶음의 창 가운데 이 창들에서만 쓰는 단축키다. 없으면 묶음의 창 모두에서 쓴다. */
  only?: readonly HelpWindow[];
}

export interface ShortcutGroup {
  title: string;
  /** 이 묶음을 쓰는 창이다. */
  windows: readonly HelpWindow[];
  items: ShortcutItem[];
}

/**
 * 앱의 단축키 전체다. 사용법 안내의 단축키 목록과 설정의 단축키 화면이 함께 쓴다.
 * 단축키를 더하거나 바꾸면 여기도 고친다. 설정 화면이 이름으로 구분하므로 이름은 모두 달라야 한다.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: t("메모"),
    windows: MEMO_WINDOWS,
    items: [
      { name: t("새 메모"), keys: "Ctrl+N" },
      { name: t("검색"), keys: "Ctrl+K", only: ["main"] },
      { name: t("메모 안에서 찾기"), keys: "Ctrl+F" },
      { name: t("찾은 글자 다음 · 이전"), keys: "Enter / Shift+Enter" },
      { name: t("바로 저장"), keys: "Ctrl+S" },
    ],
  },
  {
    title: t("메모 목록"),
    windows: ["main"],
    items: [
      { name: t("고른 메모 지우기"), keys: "Delete" },
      { name: t("방금 지운 메모 되돌리기"), keys: "Ctrl+Z" },
      { name: t("여러 메모 고르기"), keys: t("Ctrl+클릭 / Shift+클릭") },
      { name: t("모든 메모 고르기"), keys: "Ctrl+A" },
      { name: t("고르기 끝내기"), keys: "Esc" },
      { name: t("메모 · 폴더 순서 옮기기"), keys: t("끌기 / Alt+↑ ↓") },
    ],
  },
  {
    title: t("글쓰기"),
    windows: MEMO_WINDOWS,
    items: [
      { name: t("글자 크기"), keys: "Ctrl+Alt+0~3" },
      { name: t("굵게 · 기울임 · 밑줄"), keys: "Ctrl+B / I / U" },
      { name: t("취소선"), keys: "Ctrl+Shift+X" },
      { name: t("제목과 본문 오가기"), keys: "↑ / ↓", only: ["sticky"] },
      { name: t("칸 띄우기 · 줄이기"), keys: "Tab / Shift+Tab" },
      { name: t("같은 문단 안에서 줄바꿈"), keys: "Shift+Enter" },
      { name: t("빈 줄에 쳐서 구분선 넣기"), keys: "---" },
      { name: t("실행 취소"), keys: "Ctrl+Z" },
      { name: t("다시 실행"), keys: "Ctrl+Y / Ctrl+Shift+Z" },
      { name: t("본문에서 버튼으로 나가기"), keys: t("Esc 다음에 Tab") },
    ],
  },
  {
    title: t("할 일과 링크"),
    windows: MEMO_WINDOWS,
    items: [
      { name: t("체크박스"), keys: "Ctrl+Shift+C" },
      { name: t("할 일 완료 / 해제"), keys: "Ctrl+Enter" },
      { name: t("마감일"), keys: "Ctrl+Shift+D" },
      { name: t("파일 링크"), keys: "Ctrl+O" },
      { name: t("폴더 링크"), keys: "Ctrl+Shift+O" },
      { name: t("파일 · 폴더를 놓아 링크"), keys: t("끌기") },
      { name: t("웹 링크 열기"), keys: t("클릭") },
      { name: t("클릭 복사한 글자 복사"), keys: t("클릭") },
    ],
  },
  {
    // 메모 안 요소는 Backspace가 커서 왼쪽, Delete가 커서 오른쪽을 지운다(D-90).
    title: t("지우기"),
    windows: MEMO_WINDOWS,
    items: [
      { name: t("줄 맨 앞에서 체크박스 해제"), keys: "Backspace" },
      { name: t("줄 끝에서 마감일 지우기"), keys: "Delete" },
      { name: t("아래 줄 맨 앞에서 구분선 지우기"), keys: "Backspace" },
      { name: t("위 줄 끝에서 구분선 지우기"), keys: "Delete" },
    ],
  },
  {
    // 달력의 날짜에 포커스가 있을 때 쓴다. 날짜를 한 번 누르면 포커스가 간다.
    title: t("캘린더"),
    windows: ["main", "calendar"],
    items: [
      { name: t("하루 · 한 주 옮기기"), keys: "← → / ↑ ↓" },
      { name: t("주의 처음 · 끝"), keys: "Home / End" },
      { name: t("이전 · 다음 달"), keys: "PageUp / PageDown" },
      { name: t("이전 · 다음 해"), keys: "Shift+PageUp / PageDown" },
      { name: t("고른 날에 추가"), keys: "Enter" },
    ],
  },
  {
    title: t("세네카 계산기"),
    windows: ["seneca"],
    items: [
      { name: t("계산 기록 저장"), keys: "Ctrl+S" },
      { name: t("수 칸의 값 올리기 · 내리기"), keys: "↑ / ↓" },
      { name: t("열 배씩 올리기 · 내리기"), keys: "Shift+↑ / ↓" },
    ],
  },
  {
    title: t("창"),
    windows: ["main", "sticky", "calendar", "seneca"],
    items: [
      // 메모 관리 창은 실수로 닫히지 않도록 단축키로 닫지 않는다.
      { name: t("머리띠만 남기고 접기 · 펴기"), keys: t("머리띠 더블클릭"), only: ["sticky"] },
      { name: t("메모 창 · 위젯 닫기"), keys: "Ctrl+W", only: ["sticky", "calendar", "seneca"] },
      { name: t("사용법"), keys: "F1 / Ctrl+/" },
    ],
  },
];

/** 창에서 쓰는 단축키만 남긴다. 남는 단축키가 없는 묶음은 뺀다. */
export function shortcutGroupsFor(window: HelpWindow): ShortcutGroup[] {
  return SHORTCUT_GROUPS.filter((group) => group.windows.includes(window))
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.only || item.only.includes(window)),
    }))
    .filter((group) => group.items.length > 0);
}
