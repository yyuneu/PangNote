import { t } from "../i18n";

/** 링크의 종류다. 아이콘만 다르고 여는 방법은 같다. */
export type LinkKind = "file" | "folder" | "network";

/** 링크 표시 이름의 최대 글자 수다. */
export const MAX_LINK_NAME = 30;
/** 경로의 최대 글자 수다. Rust의 검사와 같다. */
const MAX_PATH_CHARS = 2048;

export type PathCheck = { ok: true; path: string } | { ok: false; message: string };

/**
 * 링크로 쓸 수 있는 경로인지 검사한다. Rust(`links::validate`)와 같은 규칙이며, 화면에서 바로 알려 주기 위한 것이다.
 * 실제로 열 때는 Rust가 다시 검사한다.
 *
 * 드라이브로 시작하는 절대 경로(`D:\…`)와 네트워크 경로(`\\서버\공유…`)만 받는다. URL, 상대 경로, 장치 경로,
 * 제어 문자와 Windows 경로에 쓸 수 없는 문자, 점과 공백만으로 된 이름(`.`, `..`)은 받지 않는다.
 */
export function checkLinkPath(raw: string): PathCheck {
  const path = raw.trim().replaceAll("/", "\\");
  if (path === "") return { ok: false, message: t("경로를 입력해 주세요.") };
  if (/^[A-Za-z][A-Za-z0-9+.-]+:/.test(path)) {
    return { ok: false, message: t("인터넷 주소나 다른 프로그램의 주소는 연결할 수 없어요. 파일, 폴더, 네트워크 경로를 적어 주세요.") };
  }
  if ([...path].length > MAX_PATH_CHARS) return { ok: false, message: t("경로가 너무 길어요.") };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f<>"|?*]/.test(path)) {
    return { ok: false, message: t("경로에 쓸 수 없는 문자가 있어요.") };
  }
  const driveLetter = /^[A-Za-z]:/.test(path);
  for (let at = path.indexOf(":"); at !== -1; at = path.indexOf(":", at + 1)) {
    if (!(driveLetter && at === 1)) return { ok: false, message: t("경로에 쓸 수 없는 문자가 있어요.") };
  }
  if (driveLetter) {
    return path[2] === "\\" ? withoutDotNames(path) : { ok: false, message: NOT_ABSOLUTE };
  }
  if (path.startsWith("\\\\")) {
    const [server = "", share = ""] = path.slice(2).split("\\");
    if (server !== "" && share !== "" && server !== ".") return withoutDotNames(path);
  }
  return { ok: false, message: NOT_ABSOLUTE };
}

/**
 * 점과 공백만으로 된 이름이 있으면 받지 않는다. Windows는 이름 끝의 점과 공백을 지우고 `..`을 위 폴더로 바꾸므로,
 * `a.exe\.`처럼 적어 실행 파일 검사를 피할 수 있다.
 */
function withoutDotNames(path: string): PathCheck {
  const dotName = path.split("\\").some((name) => name !== "" && name.replace(/[ .]+$/, "") === "");
  return dotName ? { ok: false, message: t("점(.)으로만 된 이름은 경로에 쓸 수 없어요.") } : { ok: true, path };
}

const NOT_ABSOLUTE = t("D:\\폴더\\파일.pdf나 \\\\NAS\\공유 폴더처럼 드라이브나 네트워크 위치부터 적어 주세요.");

function segments(path: string): string[] {
  return path.split("\\").filter((part) => part !== "");
}

/** 경로에서 링크 종류를 짐작한다. 직접 입력한 경로에 쓴다. 파일 시스템에 접근하지 않는다. */
export function guessLinkKind(path: string): LinkKind {
  const parts = segments(path);
  // \\서버\공유 자체는 네트워크 위치다
  if (path.startsWith("\\\\") && parts.length <= 2) return "network";
  if (path.endsWith("\\")) return "folder";
  const last = parts.at(-1) ?? "";
  return /\.[^.\s]{1,8}$/.test(last) && !/^[A-Za-z]:$/.test(last) ? "file" : "folder";
}

/** 링크의 기본 표시 이름이다. 경로의 마지막 이름이며, 드라이브 자체는 `D:`이다. */
export function defaultLinkName(path: string): string {
  const last = segments(path).at(-1) ?? path;
  return [...last].slice(0, MAX_LINK_NAME).join("");
}
