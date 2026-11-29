/**
 * 사용법 안내에 표시하는 항목이다.
 *
 * `target`은 화면에서 해당 버튼에 붙인 `data-help` 값이다. 현재 창에 그 버튼이 없으면
 * 안내에서도 표시하지 않는다.
 */
export interface HelpItem {
  target: string;
  name: string;
  description: string;
  keys?: string[];
}

export const HELP_ITEMS: HelpItem[] = [
  {
    target: "new-note",
    name: "새 메모",
    description: "비어 있는 메모를 새로 만들어요.",
    keys: ["Ctrl", "N"],
  },
  {
    target: "detach",
    name: "독립 창으로 열기",
    description: "이 메모를 작은 창으로 따로 띄워요.",
  },
  {
    target: "checkbox",
    name: "체크박스",
    description: "문단을 할 일로 바꿔요. 다시 누르면 되돌려요.",
    keys: ["Ctrl", "Shift", "C"],
  },
  {
    target: "due",
    name: "마감일",
    description: "마감일을 정하면 남은 날이 D-Day로 표시돼요.",
    keys: ["Ctrl", "Shift", "D"],
  },
  { target: "bold", name: "굵게", description: "선택한 글자를 굵게 해요.", keys: ["Ctrl", "B"] },
  {
    target: "italic",
    name: "기울임",
    description: "선택한 글자를 기울여요.",
    keys: ["Ctrl", "I"],
  },
  {
    target: "underline",
    name: "밑줄",
    description: "선택한 글자에 밑줄을 그어요.",
    keys: ["Ctrl", "U"],
  },
  {
    target: "strike",
    name: "취소선",
    description: "선택한 글자에 취소선을 그어요.",
    keys: ["Ctrl", "Shift", "X"],
  },
  {
    target: "bullet-list",
    name: "글머리 기호 목록",
    description: "문단을 점 목록으로 바꿔요.",
    keys: ["Ctrl", "Shift", "8"],
  },
  {
    target: "ordered-list",
    name: "번호 목록",
    description: "문단을 번호 목록으로 바꿔요.",
    keys: ["Ctrl", "Shift", "7"],
  },
  {
    target: "save-status",
    name: "저장 상태",
    description: "입력하는 즉시 자동으로 저장돼요.",
    keys: ["Ctrl", "S"],
  },
];

export interface ShortcutItem {
  name: string;
  keys: string[];
}

/** 화면의 버튼과 연결되지 않은 단축키다. */
export const EXTRA_SHORTCUTS: ShortcutItem[] = [
  { name: "할 일 완료 / 완료 해제", keys: ["Ctrl", "Enter"] },
  { name: "같은 문단 안에서 줄바꿈", keys: ["Shift", "Enter"] },
  { name: "실행 취소", keys: ["Ctrl", "Z"] },
  { name: "다시 실행", keys: ["Ctrl", "Y"] },
  { name: "제목 1 · 2 · 3", keys: ["Ctrl", "Alt", "1~3"] },
  { name: "독립 메모 창 닫기", keys: ["Ctrl", "W"] },
  { name: "사용법 열기", keys: ["F1"] },
];
