import { parse } from "svelte/compiler";
import { describe, expect, it } from "vitest";

import { EN } from "./en";
import { withLanguage } from "./reload";
import { languageOf, translate } from ".";

const SOURCES = import.meta.glob<string>(["/src/**/*.{svelte,ts}", "!/src/**/*.test.ts", "!/src/**/bench*", "!/src/**/bench/**", "!/src/**/*.d.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const HANGUL = /[가-힣]/;

/** 영어로 바꾸지 않는 글이다. 파일마다 이유를 적는다. */
const KEEP: Record<string, RegExp> = {
  // 화면에 보이지 않는 개발용 오류다.
  "main.ts": /./,
  "lib/theme/color.ts": /./,
  "lib/editor/dday.ts": /^날짜 형식이 올바르지 않다/,
  // 글꼴이 한글을 그리는지 재는 표본이다.
  "lib/fonts.ts": /./,
  // 릴리스에 한국어로 적는 제목이다.
  "lib/ui/patchNotes.ts": /./,
  // 한국어 표기다. 영어 표기를 바로 옆에 둔다.
  "lib/i18n/dates.ts": /./,
  // 용지를 찾는 다른 이름이다.
  "lib/seneca/catalog.ts": /^e?[가-힣 ]+$/,
  // 저장소가 적어 둔 미리보기의 글이다.
  "lib/ui/noteLabel.ts": /^\[이미지\]$/,
  // 언어의 이름은 그 언어로 적는다.
  "lib/ui/SettingsPanel.svelte": /^한국어$/,
};

interface Node {
  type?: string;
  value?: unknown;
  data?: string;
  callee?: Node & { name?: string };
  arguments?: Node[];
  quasis?: { value: { raw: string } }[];
}

/** 화면 코드의 `t` 열쇠와, `t`로 감싸지 않은 한국어를 모은다. 주석은 문법 나무에 없어 저절로 빠진다. */
function scan(): { keys: Set<string>; bare: string[] } {
  const keys = new Set<string>();
  const bare: string[] = [];
  for (const [path, source] of Object.entries(SOURCES)) {
    const name = path.replace("/src/", "");
    if (name === "lib/i18n/en.ts") continue;
    const tree = parse(name.endsWith(".svelte") ? source : `<script lang="ts">${source}</script>`, { modern: true });
    const report = (text: string): void => {
      if (HANGUL.test(text) && !KEEP[name]?.test(text)) bare.push(`${name}: ${text.trim()}`);
    };
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(walk);
      const { type, value, data, callee, arguments: args, quasis } = node as Node;
      if (type === "CallExpression" && callee?.name === "t") {
        const [key, ...values] = args ?? [];
        if (key.type === "Literal" && typeof key.value === "string") keys.add(key.value);
        else if (name !== "lib/i18n/index.ts") bare.push(`${name}: t의 첫 값이 글이 아니다`);
        return walk(values);
      }
      if (type === "Text") report(data ?? "");
      if (type === "Literal" && typeof value === "string") report(value);
      if (type === "TemplateLiteral") quasis?.forEach((quasi) => report(quasi.value.raw));
      for (const [key, child] of Object.entries(node)) if (key !== "metadata" && key !== "parent") walk(child);
    };
    walk(tree);
  }
  return { keys, bare };
}

/** `{0}`과 `{0|note|notes}`가 가리키는 값의 번호다. */
function places(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\d+)[|}]/g)].map((found) => found[1]))].sort();
}

describe("영어 사전", () => {
  const { keys, bare } = scan();

  it("화면의 모든 문구에 영어가 있다", () => {
    expect([...keys].filter((key) => EN[key] === undefined)).toEqual([]);
  });

  it("t로 감싸지 않은 한국어가 없다", () => {
    expect(bare).toEqual([]);
  });

  it("쓰지 않는 문구가 없다", () => {
    expect(Object.keys(EN).filter((key) => !keys.has(key))).toEqual([]);
  });

  it("값이 들어갈 자리가 서로 같다", () => {
    expect(Object.entries(EN).filter(([key, value]) => places(key).join() !== places(value).join())).toEqual([]);
  });

  it("영어 문구의 한글은 괄호 안에 함께 적은 원래 이름뿐이다", () => {
    const wrong = Object.entries(EN).filter(([key, value]) => {
      const names = [...value.matchAll(/\(([^()]*[가-힣][^()]*)\)/g)].map((found) => found[1]);
      return HANGUL.test(value) && (names.length !== 1 || !key.includes(names[0]) || HANGUL.test(value.replace(names[0], "")));
    });
    expect(wrong).toEqual([]);
  });
});

describe("문구 바꾸기", () => {
  it("한국어 화면은 적은 그대로 보이고 뜻 표시는 뺀다", () => {
    expect(translate("ko", "메모 {0}개를 지웠어요", [3])).toBe("메모 3개를 지웠어요");
    expect(translate("ko", "일|요일")).toBe("일");
  });

  it("영어 화면은 값에 맞게 단수와 복수를 쓴다", () => {
    expect(translate("en", "메모 {0}개를 지웠어요", [1])).toBe("1 note deleted");
    expect(translate("en", "메모 {0}개를 지웠어요", [3])).toBe("3 notes deleted");
    expect(translate("en", "일|요일")).toBe("Sun");
  });

  it("값에 들어 있는 중괄호는 바꾸지 않는다", () => {
    expect(translate("en", '"{0}" 폴더만 지워져요. 폴더에 있던 메모는 지워지지 않고 모든 메모에 남아요.', ["{0}"])).toContain("“{0}”");
  });
});

describe("창의 언어", () => {
  it("주소의 값을 읽고 모르면 한국어다", () => {
    expect(languageOf("?note=1&lang=en")).toBe("en");
    expect(languageOf("?lang=fr")).toBe("ko");
    expect(languageOf("")).toBe("ko");
  });

  it("주소의 다른 값은 그대로 두고 언어만 바꾼다", () => {
    expect(withLanguage("http://tauri.localhost/index.html?note=1&lang=ko", "en")).toBe(
      "http://tauri.localhost/index.html?note=1&lang=en",
    );
  });
});
