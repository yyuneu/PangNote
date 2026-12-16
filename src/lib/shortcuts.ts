/** 창 전체에 적용되는 단축키의 동작이다. 편집기 안의 서식 단축키는 편집기 확장이 처리한다. */
export type AppAction = "new-note" | "save" | "close-window" | "help" | "search" | "find";

type KeyInfo = Pick<
  KeyboardEvent,
  "code" | "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

/** 물리 키 정보가 없는 입력에서 글자 값으로 키를 판별할 때 사용한다. */
const CODE_BY_KEY: Record<string, string> = {
  n: "KeyN",
  s: "KeyS",
  w: "KeyW",
  k: "KeyK",
  f: "KeyF",
  "/": "Slash",
  f1: "F1",
};

/**
 * 키 입력에 해당하는 동작을 반환한다.
 *
 * 한글 입력 상태에서는 `key`가 한글 자모로 전달되므로 물리 키를 나타내는 `code`로 판별한다.
 * 원격 데스크톱이나 화상 키보드처럼 `code`가 비어 있는 입력은 `key`로 판별한다.
 */
export function resolveAppShortcut(event: KeyInfo): AppAction | null {
  const code = event.code || CODE_BY_KEY[event.key.toLowerCase()];
  const mod = event.ctrlKey || event.metaKey;

  if (!mod && !event.shiftKey && !event.altKey && code === "F1") return "help";
  if (!mod || event.shiftKey || event.altKey) return null;

  switch (code) {
    case "KeyN":
      return "new-note";
    case "KeyS":
      return "save";
    case "KeyW":
      return "close-window";
    case "KeyK":
      return "search";
    case "KeyF":
      return "find";
    case "Slash":
      return "help";
    default:
      return null;
  }
}
