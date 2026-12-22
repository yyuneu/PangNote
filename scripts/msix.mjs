// Microsoft Store에 올릴 MSIX 패키지를 만든다. 먼저 `pnpm tauri build --no-bundle`로 실행 파일을 만들어 둔다.
//
// 사용법: node scripts/msix.mjs [--bench] [--stage-only]
// --bench는 측정용 빌드를 시험용 이름으로 묶는다. --stage-only는 패키지 파일 없이 내용만 펼쳐 둔다.
//
// 배포용 패키지의 이름과 게시자는 Partner Center의 "제품 ID"에 있는 값을 환경 변수로 받는다.
// MSIX_IDENTITY_NAME, MSIX_PUBLISHER, MSIX_PUBLISHER_NAME. 서명은 스토어가 하므로 여기서는 하지 않는다.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const bench = process.argv.includes("--bench");
const stageOnly = process.argv.includes("--stage-only");

const tauri = resolve(import.meta.dirname, "../src-tauri");
const release = join(tauri, "target/release");
const output = join(release, "bundle/msix");
const stage = join(output, "stage");
const config = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8"));

const identity = bench
  ? { name: "PangNoteBench", publisher: "CN=PangNoteBench", publisherName: "PangNoteBench" }
  : {
      name: process.env.MSIX_IDENTITY_NAME,
      publisher: process.env.MSIX_PUBLISHER,
      publisherName: process.env.MSIX_PUBLISHER_NAME,
    };
for (const [key, value] of Object.entries(identity)) {
  if (!value) throw new Error(`패키지 정보가 없다: ${key}. MSIX_ 환경 변수를 지정한다`);
}

// 스토어는 버전의 첫 자리가 0인 패키지를 받지 않고, 넷째 자리는 0이어야 한다(1.0.0 → 1.0.0.0).
const [major, minor, patch] = config.version.split(".").map(Number);
if (major < 1) throw new Error(`스토어는 첫 자리가 0인 버전을 받지 않는다: ${config.version}`);
const version = `${major}.${minor}.${patch}.0`;

const exe = join(release, "pangnote.exe");
const isBenchExe = readFileSync(exe).includes("com.pangnote.desktop.bench");
if (isBenchExe !== bench) throw new Error(`실행 파일이 ${isBenchExe ? "측정용" : "배포용"} 빌드다`);

/** 스토어에 예약한 앱 이름이다. 패키지의 이름이 이와 다르면 Partner Center가 패키지를 받지 않는다. 앱과 시작 메뉴의 이름은 따로 정한다. */
const STORE_NAME = "PangNote memo";
/** 패키지가 담는 언어다. 첫 언어는 Windows가 다른 언어일 때 쓴다. 이름은 `i18n.rs`의 창 제목과 같다. */
const LANGUAGES = ["en-US", "ko-KR"];
/** 시작 메뉴에 나오는 항목이다. id는 앱 사용자 모델 ID의 끝이 되며 `package.rs`와 같아야 한다. 이름과 설명은 언어의 차례대로 적는다. */
const apps = [
  { id: "main", name: ["pangnote", "pangnote"], description: ["Local notes and to-dos", "로컬 메모와 할 일"], args: "", icon: "icon.ico" },
  {
    id: "calendar",
    name: ["pangnote Calendar", "pangnote 캘린더"],
    description: ["Calendar widget", "캘린더 위젯"],
    args: "--widget=calendar",
    icon: "widget-calendar.ico",
  },
  {
    id: "seneca",
    name: ["pangnote Spine Calculator", "pangnote 세네카 계산기"],
    description: ["Book spine width calculator", "책등 두께 계산기"],
    args: "--widget=seneca",
    icon: "widget-seneca.ico",
  },
  { id: "note", name: ["pangnote New Note", "pangnote 새 메모"], description: ["New note", "새 메모"], args: "--new-note", icon: "widget-note.ico" },
];

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** ICO 안의 PNG 그림을 크기별로 꺼낸다. */
function iconImages(path) {
  const ico = readFileSync(path);
  const images = [];
  for (let i = 0; i < ico.readUInt16LE(4); i += 1) {
    const entry = 6 + 16 * i;
    const start = ico.readUInt32LE(entry + 12);
    const data = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
    if (data.readUInt32BE(0) === 0x89504e47) images.push({ size: ico[entry] || 256, data });
  }
  return images;
}

function application(app) {
  const parameters = app.args ? ` uap10:Parameters="${app.args}"` : "";
  const extensions =
    app.id === "main"
      ? `
      <Extensions>
        <uap5:Extension Category="windows.startupTask" Executable="pangnote.exe" EntryPoint="Windows.FullTrustApplication">
          <uap5:StartupTask TaskId="pangnote" Enabled="false" DisplayName="ms-resource:${app.id}-name" />
        </uap5:Extension>
        <uap5:Extension Category="windows.appExecutionAlias" Executable="pangnote.exe" EntryPoint="Windows.FullTrustApplication">
          <uap5:AppExecutionAlias>
            <uap5:ExecutionAlias Alias="${bench ? "pangnote-bench" : "pangnote"}.exe" />
          </uap5:AppExecutionAlias>
        </uap5:Extension>
      </Extensions>`
      : "";
  return `
    <Application Id="${app.id}" Executable="pangnote.exe" EntryPoint="Windows.FullTrustApplication"${parameters}>
      <uap:VisualElements DisplayName="ms-resource:${app.id}-name" Description="ms-resource:${app.id}-description" BackgroundColor="transparent"
        Square150x150Logo="Assets\\${app.id}\\Square150x150Logo.png" Square44x44Logo="Assets\\${app.id}\\Square44x44Logo.png" />${extensions}
    </Application>`;
}

const manifest = `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"
  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap5 uap10 rescap">
  <Identity Name="${escape(identity.name)}" Publisher="${escape(identity.publisher)}" Version="${version}" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>${escape(STORE_NAME)}${bench ? " (Bench)" : ""}</DisplayName>
    <PublisherDisplayName>${escape(identity.publisherName)}</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources>
${LANGUAGES.map((language) => `    <Resource Language="${language}" />`).join("\n")}
  </Resources>
  <Applications>${apps.map(application).join("")}
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
`;

/** 설치된 Windows SDK에서 가장 새로운 도구를 찾는다. */
function sdkTool(name) {
  const bin = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits\\10\\bin");
  const found = readdirSync(bin)
    .filter((entry) => /^10\./.test(entry))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map((entry) => join(bin, entry, "x64", name))
    .find(existsSync);
  if (!found) throw new Error(`Windows SDK에 ${name}이 없다`);
  return found;
}

const run = (tool, args) => execFileSync(sdkTool(tool), args, { stdio: ["ignore", "ignore", "inherit"] });

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "Assets"), { recursive: true });
cpSync(exe, join(stage, "pangnote.exe"));
for (const [from, to] of Object.entries(config.bundle.resources)) cpSync(join(tauri, from), join(stage, to));
cpSync(join(tauri, "icons/StoreLogo.png"), join(stage, "Assets/StoreLogo.png"));
for (const app of apps) {
  const target = join(stage, "Assets", app.id);
  mkdirSync(target);
  const source = app.id === "main" ? join(tauri, "icons") : join(tauri, "icons/store", app.id);
  for (const name of ["Square44x44Logo", "Square150x150Logo"]) cpSync(join(source, `${name}.png`), join(target, `${name}.png`));
  // 작업 표시줄과 시작 메뉴 목록이 바탕색 판 없이 쓰는 그림이다.
  for (const { size, data } of iconImages(join(tauri, "icons", app.icon))) {
    for (const form of ["unplated", "lightunplated"]) {
      writeFileSync(join(target, `Square44x44Logo.targetsize-${size}_altform-${form}.png`), data);
    }
  }
}
writeFileSync(join(stage, "AppxManifest.xml"), manifest);

// 언어마다의 이름과 설명이다. resources.pri에 담기므로 패키지에는 넣지 않는다.
const strings = join(stage, "Strings");
LANGUAGES.forEach((language, index) => {
  const entry = (name, value) => `  <data name="${name}" xml:space="preserve"><value>${escape(value)}</value></data>`;
  const entries = apps.flatMap((app) => [
    entry(`${app.id}-name`, `${app.name[index]}${bench ? " (Bench)" : ""}`),
    entry(`${app.id}-description`, app.description[index]),
  ]);
  const header = (name, value) => `  <resheader name="${name}"><value>${value}</value></resheader>`;
  mkdirSync(join(strings, language), { recursive: true });
  writeFileSync(
    join(strings, language, "Resources.resw"),
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<root>",
      header("resmimetype", "text/microsoft-resx"),
      header("version", "2.0"),
      header("reader", "System.Resources.ResXResourceReader, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089"),
      header("writer", "System.Resources.ResXResourceWriter, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089"),
      ...entries,
      "</root>",
      "",
    ].join("\n"),
  );
});

const priConfig = join(output, "priconfig.xml");
run("makepri.exe", ["createconfig", "/cf", priConfig, "/dq", LANGUAGES[0], "/pv", "10.0.0", "/o"]);
// 언어나 배율에 따른 별도 패키지로 나누지 않는다.
writeFileSync(priConfig, readFileSync(priConfig, "utf8").replace(/<packaging>[\s\S]*?<\/packaging>/, ""));
run("makepri.exe", ["new", "/pr", stage, "/cf", priConfig, "/mn", join(stage, "AppxManifest.xml"), "/of", join(stage, "resources.pri"), "/o"]);
rmSync(strings, { recursive: true });

if (!stageOnly) {
  const target = join(output, `pangnote_${config.version}_x64${bench ? "_bench" : ""}.msix`);
  run("makeappx.exe", ["pack", "/d", stage, "/p", target, "/o"]);
  console.log(target);
} else console.log(stage);
