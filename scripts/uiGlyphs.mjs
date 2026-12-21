import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";


const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const EN = resolve(root, "src/lib/i18n/en.ts");

/** 창마다 처음 그리는 화면이다. 이 파일에서 불러오는 코드를 따라가며 그 창에 나올 글자를 모은다. */
const WINDOWS = {
  main: "src/lib/windows/MainWindow.svelte",
  sticky: "src/lib/windows/StickyWindow.svelte",
  calendar: "src/lib/windows/CalendarWidget.svelte",
  seneca: "src/lib/windows/SenecaWidget.svelte",
};

/**
 * 창마다 화면에 나올 수 있는 글자를 모아 `virtual:ui-glyphs`로 내보낸다(warmGlyphs.ts).
 *
 * 창의 화면 파일에서 시작해 불러오는 파일을 모두 따라가며 주석을 뺀 코드의 ASCII가 아닌 글자를 모은다. 모든 창에 있는
 * 사용법 안내(App.svelte)의 글자도 더한다. 다른 창의 글자는 넣지 않아 창마다 쓰는 글꼴 조각만 불러온다.
 */
/** @returns {import("vite").Plugin} */
export function uiGlyphs() {
  const id = "virtual:ui-glyphs";
  /** @param {string} code */
  const strip = (code) =>
    code
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  /** @param {string} from @param {string} spec @returns {string | null} */
  const resolveFile = (from, spec) => {
    if (!spec.startsWith(".")) return null;
    const base = resolve(dirname(from), spec);
    return [base, `${base}.ts`, `${base}/index.ts`].find((file) => /\.(ts|svelte)$/.test(file) && existsSync(file)) ?? null;
  };
  /** @param {string} start @param {boolean} followLazy @param {Set<string>} glyphs @param {Set<string>} seen */
  const collect = (start, followLazy, glyphs, seen) => {
    // 영어 사전에는 모든 창의 문구가 들어 있어 창마다 나누어 모을 수 없다. 한국어 화면에는 쓰지 않으므로 뺀다.
    if (seen.has(start) || start === EN) return;
    seen.add(start);
    const code = strip(readFileSync(start, "utf8"));
    for (const char of code) if (char.charCodeAt(0) > 0x7f && !/\s/.test(char)) glyphs.add(char);
    const pattern = followLazy
      ? /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g
      : /(?:\bfrom\s*|\bimport\s+)["']([^"']+)["']/g;
    for (const [, spec] of code.matchAll(pattern)) {
      const file = resolveFile(start, spec);
      if (file) collect(file, true, glyphs, seen);
    }
  };
  return {
    name: "pangnote-ui-glyphs",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(loaded) {
      if (loaded !== `\0${id}`) return null;
      const shared = new Set();
      collect(resolve(root, "src/App.svelte"), false, shared, new Set());
      const sets = Object.fromEntries(
        Object.entries(WINDOWS).map(([kind, file]) => {
          const glyphs = new Set(shared);
          collect(resolve(root, file), true, glyphs, new Set());
          return [kind, [...glyphs].sort().join("")];
        }),
      );
      return `export default ${JSON.stringify(sets)};`;
    },
  };
}

