import { t } from "../i18n";

export interface NoteLabel {
  /** 목록에 보일 이름이다. 제목이 없으면 본문 첫 줄, 본문도 비었으면 "제목 없음"이다. */
  name: string;
  /** 이름 아래에 보일 본문이다. 첫 줄을 이름으로 썼으면 그 다음부터다. */
  rest: string;
  /** 제목과 본문이 모두 비어 있는지 여부다. */
  empty: boolean;
}

/**
 * 목록에 보일 메모의 이름과 본문을 정한다. 미리보기는 첫 줄과 나머지를 줄바꿈으로 나눈다.
 * 예전에 저장한 미리보기에는 줄바꿈이 없으므로 앞부분 전체를 이름으로 쓴다. 메모를 다시 저장하면 나뉜다.
 */
export function noteLabel(note: { title: string; preview: string }): NoteLabel {
  // 저장소는 이미지를 "[이미지]"로 적어 둔다. 화면의 언어로 보인다.
  const preview = note.preview.replaceAll("[이미지]", t("[이미지]"));
  const title = note.title.trim();
  if (title !== "") return { name: title, rest: preview, empty: false };
  const cut = preview.indexOf("\n");
  const first = (cut === -1 ? preview : preview.slice(0, cut)).trim();
  if (first === "") return { name: t("제목 없음"), rest: "", empty: true };
  return { name: first, rest: cut === -1 ? "" : preview.slice(cut + 1), empty: false };
}
