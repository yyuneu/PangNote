/**
 * 화면의 언어다. 문구는 코드에 한국어로 적고 `t`로 감싼다. 영어 화면에서는 그 한국어를 열쇠로 영어 사전(`en.ts`)에서 찾는다.
 *
 * 언어는 창을 만들 때 Rust가 주소의 `lang` 값으로 알린다. 창이 뜬 뒤에는 바뀌지 않는다. 설정에서 언어를 바꾸면 모든 창이
 * 저장을 마친 뒤 새 언어의 주소로 다시 불러온다(`reload.ts`). 그래서 모듈을 불러올 때 한 번 만드는 목록에도 `t`를 쓸 수 있다.
 */
import { EN } from "./en";

export type Language = "ko" | "en";

/** 주소의 값을 읽는다. 모르는 값이면 한국어다. */
export function languageOf(search: string): Language {
  return new URLSearchParams(search).get("lang") === "en" ? "en" : "ko";
}

export const language: Language = typeof location === "undefined" ? "ko" : languageOf(location.search);

/** 한국어 문구를 `target` 언어로 바꾼다. `t`와 시험이 쓴다. */
export function translate(target: Language, text: string, values: readonly unknown[] = []): string {
  const found = target === "en" ? EN[text] : undefined;
  // 뜻이 여럿인 낱말은 `일|요일`처럼 뒤에 뜻을 붙여 구분한다. 화면에는 앞부분만 보인다.
  const template = found ?? text.replace(/\|.*$/s, "");
  if (values.length === 0) return template;
  return template.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, index: string, one?: string, many?: string) => {
    const value = values[Number(index)];
    if (one === undefined) return String(value ?? "");
    return Number(value) === 1 ? one : (many ?? "");
  });
}

/**
 * 문구를 화면의 언어로 바꾼다. `{0}`, `{1}` 자리에 값을 차례로 넣는다.
 * 영어 사전의 `{0|note|notes}`는 값이 1이면 앞의 말, 아니면 뒤의 말이 된다.
 */
export function t(text: string, ...values: unknown[]): string {
  return translate(language, text, values);
}
