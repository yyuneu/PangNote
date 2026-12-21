/**
 * 패치노트의 마크다운을 화면에 그릴 조각으로 나눈다. 릴리스에 쓰는 모양만 읽는다: 제목(#, ##, ###), 목록(-), 구분선(---),
 * 문단, 굵은 글씨(**), 코드(`), 한 줄을 다 쓰는 이미지. HTML로 바꾸지 않고 조각으로 넘겨 화면이 글자와 이미지로만 그린다.
 */

export interface NoteSpan {
  text: string;
  kind: "plain" | "bold" | "code";
}

export type NoteBlock =
  | { kind: "heading"; level: 1 | 2 | 3; spans: NoteSpan[] }
  | { kind: "item"; spans: NoteSpan[] }
  | { kind: "paragraph"; spans: NoteSpan[] }
  | { kind: "image"; url: string; alt: string }
  | { kind: "rule" };

/** 한 줄을 다 쓰는 이미지를 읽는다. 마크다운(`![설명](주소)`)과 GitHub가 끌어다 올린 그림에 쓰는 `<img>` 태그다. */
export function parseImage(line: string): { url: string; alt: string } | null {
  const markdown = /^!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)$/.exec(line);
  if (markdown) return { url: markdown[2], alt: markdown[1] };
  if (!/^<img\s[^>]*>$/i.test(line)) return null;
  const url = /\ssrc="(https:\/\/[^"\s]+)"/i.exec(line)?.[1];
  if (!url) return null;
  return { url, alt: /\salt="([^"]*)"/i.exec(line)?.[1] ?? "" };
}

/** 한 줄 안의 굵은 글씨와 코드를 나눈다. 짝이 맞지 않는 표시는 글자로 둔다. */
export function parseSpans(line: string): NoteSpan[] {
  const spans: NoteSpan[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > last) spans.push({ text: line.slice(last, match.index), kind: "plain" });
    spans.push(match[1] !== undefined ? { text: match[1], kind: "bold" } : { text: match[2], kind: "code" });
    last = match.index + match[0].length;
  }
  if (last < line.length) spans.push({ text: line.slice(last), kind: "plain" });
  return spans;
}

/** 패치노트를 블록으로 나눈다. 이어진 줄은 한 문단으로 잇는다. */
export function parsePatchNotes(text: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", spans: parseSpans(paragraph.join(" ")) });
    paragraph = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    const image = parseImage(line);
    if (line === "") flush();
    else if (image) {
      flush();
      blocks.push({ kind: "image", ...image });
    } else if (/^<img\s/i.test(line)) {
      // 읽지 못한 그림 태그는 글자로 보이지 않게 뺀다.
      flush();
    }
    else if (/^-{3,}$/.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
    } else if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length as 1 | 2 | 3, spans: parseSpans(heading[2]) });
    } else if (item) {
      flush();
      blocks.push({ kind: "item", spans: parseSpans(item[1]) });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** 설치 파일로 받은 사람에게만 맞는 절의 제목이다. 릴리스의 패치노트마다 같은 제목으로 넣는다. */
const INSTALLER_GUIDE = "업데이트 안내";

/** 설치 파일의 안내 절을 뺀다. 스토어판은 스토어에서 업데이트하므로 맞지 않는다. 절을 나누던 바로 앞의 구분선도 뺀다. */
export function withoutInstallerGuide(blocks: NoteBlock[]): NoteBlock[] {
  const isSection = (block: NoteBlock): boolean => block.kind === "heading" && block.level <= 2;
  const start = blocks.findIndex(
    (block) => isSection(block) && "spans" in block && block.spans.map((span) => span.text).join("").trim() === INSTALLER_GUIDE,
  );
  if (start === -1) return blocks;
  const next = blocks.findIndex((block, index) => index > start && isSection(block));
  const from = blocks[start - 1]?.kind === "rule" ? start - 1 : start;
  return [...blocks.slice(0, from), ...(next === -1 ? [] : blocks.slice(next))];
}
