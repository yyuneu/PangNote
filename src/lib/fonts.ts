/**
 * 메모별 글꼴이다. PC에 설치된 글꼴의 목록을 읽어 두고, 고른 글꼴의 이름을 CSS에 쓸 수 있게 바꾼다.
 *
 * 글꼴은 메모마다 하나이고 본문에만 쓴다. 저장하는 것은 글꼴의 이름뿐이다. 글꼴 파일을 앱에 싣거나 내려받지 않는다.
 * 목록은 창마다 한 번만 읽어 기억하고, 새로 고칠 때만 다시 읽는다.
 */
import { language } from "./i18n";
import { listFonts, type FontFamily } from "./ipc/notes";

/** 글꼴 미리보기에 쓰는 글이다. 한국어 화면에서는 한글, 영문, 숫자를 함께 보인다. */
export const FONT_SAMPLE = language === "en" ? "The quick brown fox 123" : "가나다라마바사 Pangnote 123";

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const collator = new Intl.Collator("ko", { sensitivity: "base", numeric: true });

let cache: FontFamily[] | null = null;
let pending: Promise<FontFamily[]> | null = null;

/** 이미 읽어 둔 목록이다. 아직 읽지 않았으면 `null`이다. */
export function cachedFonts(): FontFamily[] | null {
  return cache;
}

/**
 * 설치된 글꼴의 목록이다. 한 번 읽으면 기억해 둔 목록을 돌려준다.
 * `refresh`가 참이면 다시 읽는다. 앱을 켜 둔 채 글꼴을 설치했을 때 쓴다.
 */
export function loadFonts(refresh = false): Promise<FontFamily[]> {
  if (cache !== null && !refresh) return Promise.resolve(cache);
  pending ??= listFonts()
    .then((fonts) => (cache = sortFonts(fonts)))
    .finally(() => (pending = null));
  return pending;
}

/** 한글 이름의 글꼴을 앞에 두고 이름순으로 늘어놓는다. */
export function sortFonts(fonts: readonly FontFamily[]): FontFamily[] {
  return [...fonts].sort(
    (a, b) => Number(HANGUL.test(b.name)) - Number(HANGUL.test(a.name)) || collator.compare(a.name, b.name),
  );
}

/** 대소문자와 띄어쓰기를 무시하고 비교하기 위한 꼴이다. */
function fold(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

/** 보이는 이름이나 영어 이름에 검색어가 들어 있는 글꼴만 남긴다. 검색어가 비어 있으면 모두 남긴다. */
export function filterFonts(fonts: readonly FontFamily[], query: string): FontFamily[] {
  const needle = fold(query);
  if (needle === "") return [...fonts];
  return fonts.filter((font) => fold(font.name).includes(needle) || fold(font.family).includes(needle));
}

/** 저장된 글꼴 이름에 해당하는 설치된 글꼴이다. 이 PC에 없으면 `undefined`다. */
export function findFont(fonts: readonly FontFamily[], family: string): FontFamily | undefined {
  const needle = fold(family);
  return fonts.find((font) => fold(font.family) === needle || fold(font.name) === needle);
}

/** 글꼴 이름을 CSS `font-family`에 넣을 수 있는 따옴표 문자열로 바꾼다. */
export function cssFontFamily(family: string): string {
  // 제어 문자는 CSS 문자열을 끊으므로 지우고, 역슬래시와 따옴표는 그대로 읽히게 한다.
  const safe = family.replace(/[\u0000-\u001f\u007f]/g, "").replace(/[\\"]/g, "\\$&");
  return `"${safe}"`;
}
