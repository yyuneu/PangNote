export interface MatchPart {
  text: string;
  match: boolean;
}

/** 영문 대문자만 소문자로 바꾼다. 길이가 바뀌지 않아 원문의 위치와 맞는다. 저장소의 검색과 같은 규칙이다. */
function lowerAscii(text: string): string {
  return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** 검색어를 나눈 낱말의 최대 수와 검색어의 최대 글자 수다. 저장소의 검색과 같은 값이다. */
const MAX_TERMS = 8;
const MAX_QUERY_CHARS = 100;

/**
 * 검색어를 공백으로 나눈 낱말이다. 영문은 소문자로 바꾸고, 같은 낱말은 한 번만 둔다.
 * 저장소는 이 낱말이 모두 들어 있는 메모를 찾는다.
 */
export function searchTerms(needle: string): string[] {
  const limited = [...needle].slice(0, MAX_QUERY_CHARS).join("");
  const terms: string[] = [];
  for (const word of limited.split(/\s+/)) {
    if (terms.length === MAX_TERMS) break;
    const term = lowerAscii(word);
    if (term !== "" && !terms.includes(term)) terms.push(term);
  }
  return terms;
}

/**
 * 글을 검색어의 낱말과 맞는 부분과 나머지로 나눈다. 낱말이 겹치거나 맞닿은 곳은 한 부분으로 합친다.
 * 검색어가 비어 있으면 글 전체를 돌려준다.
 */
export function splitMatches(text: string, needle: string): MatchPart[] {
  const terms = searchTerms(needle);
  if (terms.length === 0 || text === "") return [{ text, match: false }];
  const haystack = lowerAscii(text);
  const ranges: [number, number][] = [];
  for (const term of terms) {
    for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + term.length)) {
      ranges.push([at, at + term.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const parts: MatchPart[] = [];
  let from = 0;
  for (let index = 0; index < ranges.length; ) {
    const start = ranges[index][0];
    let end = ranges[index][1];
    for (index += 1; index < ranges.length && ranges[index][0] <= end; index += 1) end = Math.max(end, ranges[index][1]);
    if (start > from) parts.push({ text: text.slice(from, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    from = end;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}
