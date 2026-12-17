// 태그에 적은 패치노트와 이전 태그 뒤에 병합된 PR의 제목으로 릴리스 노트를 만든다. 분류는 .github/release.yml을 따른다.
//
// 패치노트는 주석 태그의 메시지다. `git tag -a v1.2.3 --cleanup=verbatim -F <파일>`로 적는다. 메시지가 없는 태그이면
// PR 제목만으로 만든다.
//
// 사용법: node scripts/releaseNotes.mjs <태그> <저장할 폴더>
// GitHub 릴리스에 쓰는 release.md와 Microsoft Store에 쓰는 store.txt를 만든다. gh가 로그인되어 있어야 한다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tag, folder] = process.argv.slice(2);
if (!tag || !folder) throw new Error("사용법: node scripts/releaseNotes.mjs <태그> <저장할 폴더>");

/** 쓰는 사람에게 보이는 변화만 싣는다. 코드 정리와 문서는 뺀다. */
const VISIBLE = ["새 기능", "버그 수정", "성능 개선", "화면과 디자인"];
/** 스토어의 "이 버전의 새로운 기능"에 넣을 수 있는 글자 수다. */
const STORE_LIMIT = 1500;

const repo = process.env.GITHUB_REPOSITORY ?? "yyuneu/PangNote";
const api = (...args) => execFileSync("gh", ["api", ...args], { encoding: "utf8" });
const generated = api(`repos/${repo}/releases/generate-notes`, "-f", `tag_name=${tag}`, "--jq", ".body");

/** 태그의 메시지다. 내려받은 저장소의 태그는 커밋만 가리킬 수 있어 GitHub에서 읽는다. 태그 이름뿐이면 없는 것으로 본다. */
function patchNotes() {
  const { object } = JSON.parse(api(`repos/${repo}/git/ref/tags/${tag}`));
  if (object.type !== "tag") return "";
  const message = JSON.parse(api(`repos/${repo}/git/tags/${object.sha}`)).message.trim();
  return message === tag ? "" : message;
}

const sections = new Map();
let items = [];
for (const line of generated.split(/\r?\n/)) {
  const heading = /^### (.+)$/.exec(line);
  if (heading) sections.set(heading[1].trim(), (items = []));
  const item = /^\* (?:[a-z]+: )?(.+) by @\S+ in \S+$/.exec(line);
  if (item) items.push(item[1]);
}
const visible = VISIBLE.filter((title) => sections.get(title)?.length).map((title) => [title, sections.get(title)]);
const changes = generated.split(/\r?\n/).find((line) => line.startsWith("**Full Changelog**"))?.split(": ")[1];

const notes = patchNotes();
let release;
if (notes) {
  const details = generated
    .split(/\r?\n/)
    .filter((line) => /^(### |\* )/.test(line))
    .join("\n");
  release = [
    notes,
    "---",
    `<details>\n<summary><strong>상세 변경 내역 (Pull Requests)</strong></summary>\n\n${details}\n\n</details>`,
  ];
  const range = changes?.split("/").pop().replace("...", " → ");
  if (changes) release.push(`**전체 변경 내역:** [${range}](${changes})`);
} else {
  release = visible.map(([title, list]) => `## ${title}\n\n${list.map((text) => `- ${text}`).join("\n")}`);
  if (release.length === 0) release.push("안정성 개선");
  if (changes) release.push(`[전체 변경 내용](${changes})`);
}

let store = "";
for (const line of visible.flatMap(([title, list]) => [`[${title}]`, ...list.map((text) => `- ${text}`)])) {
  if (store.length + line.length + 1 > STORE_LIMIT) break;
  store += `${line}\n`;
}

mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, "release.md"), `${release.join("\n\n")}\n`);
writeFileSync(join(folder, "store.txt"), store.trim() || "안정성 개선");
