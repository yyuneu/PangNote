// 배포하는 앱에 들어가는 외부 라이브러리와 서체의 라이선스 고지를 THIRD-PARTY-NOTICES.txt로 만든다.
// 의존성을 바꾸면 다시 실행한다: pnpm notices
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;
/** 고정된 명령만 실행한다. 바깥에서 들어오는 값은 넣지 않는다. */
function run(command, cwd) {
  return execSync(command, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** 패키지 폴더에서 라이선스 파일을 찾는다. MIT를 고를 수 있으면 MIT 문안만 쓴다. */
function licenseTexts(dir, license) {
  if (!dir || !existsSync(dir)) return [];
  const files = readdirSync(dir).filter((name) => LICENSE_FILE.test(name)).sort();
  const choosesMit = /\bMIT\b/.test(license ?? "") && /\bOR\b|\//.test(license ?? "");
  const mitOnly = files.filter((name) => /mit/i.test(name));
  const picked = choosesMit && mitOnly.length > 0 ? [...mitOnly, ...files.filter((n) => /notice/i.test(n))] : files;
  return picked.map((name) => readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n").trim()).filter(Boolean);
}

// Rust: 앱 실행 파일에 들어가는 크레이트(일반 의존성)만. 빌드 때만 쓰는 크레이트와 절차 매크로는 넣지 않는다.
const metadata = JSON.parse(
  run("cargo metadata --format-version 1 --filter-platform x86_64-pc-windows-msvc", join(root, "src-tauri")),
);
const byId = new Map(metadata.packages.map((p) => [p.id, p]));
const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
const reached = new Set();
const stack = [metadata.resolve.root];
while (stack.length > 0) {
  const id = stack.pop();
  if (reached.has(id)) continue;
  reached.add(id);
  for (const dep of nodes.get(id).deps) {
    if (dep.dep_kinds.some((kind) => kind.kind === null)) stack.push(dep.pkg);
  }
}
reached.delete(metadata.resolve.root);
const entries = [];
for (const id of reached) {
  const pkg = byId.get(id);
  if (pkg.targets.some((target) => target.kind.includes("proc-macro"))) continue;
  entries.push({
    name: pkg.name,
    version: pkg.version,
    license: pkg.license ?? (pkg.license_file ? "파일 참조" : "표기 없음"),
    source: pkg.repository ?? `https://crates.io/crates/${pkg.name}`,
    authors: pkg.authors?.join(", ") ?? "",
    texts: licenseTexts(dirname(pkg.manifest_path), pkg.license),
  });
}

// 화면: 배포용 의존성(서체 포함)
const npm = JSON.parse(run("pnpm licenses list --prod --json", root));
for (const [license, packages] of Object.entries(npm)) {
  for (const pkg of packages) {
    const dir = pkg.paths[0];
    let texts = licenseTexts(dir, license);
    // Pretendard는 라이선스 전문이 dist 폴더에 있다
    if (texts.length === 0 && existsSync(join(dir, "dist"))) texts = licenseTexts(join(dir, "dist"), license);
    entries.push({
      name: pkg.name,
      version: pkg.versions.join(", "),
      license,
      source: pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`,
      authors: typeof pkg.author === "string" ? pkg.author : (pkg.author?.name ?? ""),
      texts,
    });
  }
}

entries.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

// 같은 문안은 한 번만 싣고, 그 문안을 쓰는 패키지를 함께 적는다.
const groups = new Map();
const missing = [];
for (const entry of entries) {
  if (entry.texts.length === 0) {
    missing.push(entry);
    continue;
  }
  const text = entry.texts.join("\n\n-----\n\n");
  const hash = createHash("sha256").update(text).digest("hex");
  const group = groups.get(hash) ?? { text, packages: [] };
  group.packages.push(entry);
  groups.set(hash, group);
}

const line = "=".repeat(78);
const out = [];
out.push("pangnote 제3자 라이선스 고지 (Third-Party Notices)");
out.push("");
out.push("pangnote는 MIT 라이선스로 배포됩니다. pangnote에는 아래의 오픈소스 소프트웨어와 서체가 들어 있으며,");
out.push("각각의 라이선스를 따릅니다. 여러 라이선스 중 하나를 고를 수 있는 경우(예: MIT OR Apache-2.0) MIT를 따릅니다.");
out.push("MPL-2.0 구성 요소는 수정하지 않고 사용했으며 원본 소스는 각 출처에서 받을 수 있습니다.");
out.push("SQLite는 rusqlite(libsqlite3-sys)를 통해 포함되며 퍼블릭 도메인입니다.");
out.push("");
out.push(`구성 요소 ${entries.length}개`);
out.push("");
for (const entry of entries) out.push(`- ${entry.name} ${entry.version} (${entry.license})`);
out.push("");
for (const group of groups.values()) {
  out.push(line);
  for (const entry of group.packages) out.push(`${entry.name} ${entry.version} — ${entry.license} — ${entry.source}`);
  out.push(line);
  out.push("");
  out.push(group.text);
  out.push("");
}
if (missing.length > 0) {
  out.push(line);
  out.push("아래 구성 요소는 패키지에 라이선스 파일이 없습니다. 표기된 라이선스, 저작자, 출처를 적고");
  out.push("해당 라이선스의 표준 문안을 함께 싣습니다. 표준 문안의 저작권자는 각 구성 요소의 저작자로 읽습니다.");
  out.push(line);
  for (const entry of missing) {
    out.push(`${entry.name} ${entry.version} — ${entry.license} — 저작자: ${entry.authors || "출처 참조"} — ${entry.source}`);
  }
  out.push("");
  // 같은 라이선스 하나만 쓰는 다른 구성 요소의 문안을 표준 문안으로 쓴다
  for (const id of [...new Set(missing.map((entry) => entry.license))]) {
    const sample = [...groups.values()].find((group) => group.packages.every((entry) => entry.license === id));
    out.push(`[${id} 표준 문안]`);
    out.push(sample ? sample.text : `https://spdx.org/licenses/${id}.html`);
    out.push("");
  }
}

writeFileSync(join(root, "THIRD-PARTY-NOTICES.txt"), out.join("\n"));
console.log(`구성 요소 ${entries.length}개, 문안 ${groups.size}개, 파일 없음 ${missing.length}개`);
if (missing.length > 0) console.log("파일 없음:", missing.map((e) => `${e.name} (${e.license})`).join(", "));
