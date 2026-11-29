export interface MatchPart {
  text: string;
  match: boolean;
}

/** 영문 대문자만 소문자로 바꾼다. 길이가 바뀌지 않아 원문의 위치와 맞는다. 저장소의 검색과 같은 규칙이다. */
function lowerAscii(text: string): string {
  return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** 글을 검색어와 맞는 부분과 나머지로 나눈다. 검색어가 비어 있으면 글 전체를 돌려준다. */
export function splitMatches(text: string, needle: string): MatchPart[] {
  if (needle === "" || text === "") return [{ text, match: false }];
  const haystack = lowerAscii(text);
  const target = lowerAscii(needle);
  const parts: MatchPart[] = [];
  let from = 0;
  for (let at = haystack.indexOf(target); at !== -1; at = haystack.indexOf(target, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + target.length), match: true });
    from = at + target.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}
