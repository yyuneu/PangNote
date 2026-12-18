/**
 * 사용법 안내의 손글씨 글꼴이다. 안내를 처음 열 때만 읽는다. 앱에 함께 들어 있어 인터넷 없이 쓴다.
 * 글꼴은 나눔손글씨 펜(SIL Open Font License 1.1)이다.
 */
import koreanUrl from "@fontsource/nanum-pen-script/files/nanum-pen-script-korean-400-normal.woff2?url";

/** 스타일에서 쓰는 글꼴 이름이다. */
export const HAND_FONT = "PangNote Hand";

let loading: Promise<void> | null = null;

/** 글꼴을 읽어 문서에 더한다. 여러 번 불러도 한 번만 읽는다. 읽지 못하면 앱의 글꼴로 보인다. */
export function loadHandFont(): Promise<void> {
  if (typeof FontFace !== "function") return Promise.resolve();
  loading ??= new FontFace(HAND_FONT, `url("${koreanUrl}") format("woff2")`).load().then(
    (face) => {
      document.fonts.add(face);
    },
    () => {},
  );
  return loading;
}
