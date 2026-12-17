// 측정용 빌드(`vite build --mode bench`)에서만 번들에 포함된다.
//
// 문서 길이에 따라 편집, 직렬화, 저장 요청에 걸리는 시간을 실제 WebView에서 측정한다.
// 메모 창에서는 날짜 선택기를 열고 날짜를 누르는 동안의 프레임 간격을 측정한다.

import { invoke } from "@tauri-apps/api/core";
import type { JSONContent } from "@tiptap/core";

import { createNoteEditor } from "./lib/editor/createEditor";
import { createNote, saveNote } from "./lib/ipc/notes";

const PARAGRAPH_COUNTS = [100, 1_000, 10_000];
const ITERATIONS = 30;
const SENTENCE = "회의 전에 확인할 항목을 정리하고 담당자에게 공유한다. ";

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildDoc(paragraphCount: number): JSONContent {
  const content: JSONContent[] = [];
  for (let index = 0; index < paragraphCount; index++) {
    content.push({
      type: "paragraph",
      attrs: {
        id: crypto.randomUUID(),
        // 열 문단 중 하나는 체크박스, 스무 문단 중 하나는 마감일을 가진다.
        checked: index % 10 === 0 ? index % 20 === 0 : null,
        due: index % 20 === 0 ? "2026-12-06" : null,
      },
      content: [{ type: "text", text: `${index + 1}. ${SENTENCE}` }],
    });
  }
  return { type: "doc", content };
}

async function measure(paragraphCount: number): Promise<Record<string, number>> {
  const note = await createNote();
  const element = document.createElement("div");
  document.body.append(element);

  const createStarted = performance.now();
  const editor = createNoteEditor({
    element,
    content: buildDoc(paragraphCount),
    onUpdate: () => {},
    onRequestDueDate: () => {},
  });
  const createMs = performance.now() - createStarted;

  const edit: number[] = [];
  const toJson: number[] = [];
  const stringify: number[] = [];
  const save: number[] = [];
  let revision = note.revision;
  let docBytes = 0;

  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    // 문서 끝에 글자 하나를 입력한다.
    const end = editor.state.doc.content.size - 1;
    let started = performance.now();
    editor.commands.insertContentAt(end, "가");
    edit.push(performance.now() - started);

    started = performance.now();
    const json = editor.getJSON();
    toJson.push(performance.now() - started);

    started = performance.now();
    const doc = JSON.stringify(json);
    stringify.push(performance.now() - started);
    docBytes = new TextEncoder().encode(doc).length;

    started = performance.now();
    const response = await saveNote({ id: note.id, baseRevision: revision, title: "측정", doc });
    save.push(performance.now() - started);
    revision = response.revision;
  }

  editor.destroy();
  element.remove();

  return {
    paragraphs: paragraphCount,
    docKb: round(docBytes / 1024),
    createMs: round(createMs),
    editMs: round(median(edit)),
    getJsonMs: round(median(toJson)),
    stringifyMs: round(median(stringify)),
    saveMs: round(median(save)),
  };
}

/** 프레임 간격을 재는 시간이다. 날짜 선택기가 열리는 움직임(340 ms)과 그 뒤의 그림 갱신을 포함한다. 단위는 밀리초다. */
const FRAME_WINDOW = 900;
/** 날짜 선택기를 여닫는 횟수다. 첫 회는 코드와 글꼴이 준비되지 않은 상태다. */
const PICKER_ROUNDS = 3;
/** 힙의 크기를 기록하기 전에 기다리는 시간이다. 단위는 밀리초다. 창이 첫 내용을 그리고 한가해진 뒤다. */
const HEAP_DELAY = 6000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** `action`을 실행한 뒤 `FRAME_WINDOW` 동안의 프레임 간격을 잰다. 가장 긴 간격과 한 프레임(60 Hz)을 넘긴 횟수를 돌려준다. */
async function frames(action: () => void): Promise<{ syncMs: number; maxMs: number; over20: number; over34: number }> {
  const started = performance.now();
  action();
  const syncMs = performance.now() - started;
  const gaps: number[] = [];
  let last = performance.now();
  await new Promise<void>((resolve) => {
    const step = (now: number): void => {
      gaps.push(now - last);
      last = now;
      if (now - started < FRAME_WINDOW) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
  return {
    syncMs: round(syncMs),
    maxMs: round(Math.max(...gaps)),
    over20: gaps.filter((gap) => gap > 20).length,
    over34: gaps.filter((gap) => gap > 34).length,
  };
}

/**
 * 50 ms를 넘긴 프레임을 모은다. 창이 뜬 때부터의 기록을 포함한다.
 * 항목은 `시작+길이(r그리기 시작,s스타일·배치 시작)[스크립트=실행 시간/강제 레이아웃 시간]`이다.
 * 스크립트가 없는 긴 프레임은 그리기이거나, 화면 프로세스를 함께 쓰는 다른 창의 작업이다.
 */
function watchLongFrames(): string[] {
  const longFrames: string[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const frame = entry as PerformanceEntry & {
        renderStart: number;
        styleAndLayoutStart: number;
        scripts?: { invoker: string; sourceFunctionName: string; duration: number; forcedStyleAndLayoutDuration: number }[];
      };
      const scripts = (frame.scripts ?? [])
        .map(
          (script) =>
            `${script.invoker}|${script.sourceFunctionName}=${round(script.duration)}/${round(script.forcedStyleAndLayoutDuration)}`,
        )
        .join(",");
      // 그리기를 시작한 때와 스타일·배치를 시작한 때를 프레임의 시작부터 센다. 0이면 그 단계가 없었다.
      const phase = (at: number): number => (at > 0 ? round(at - frame.startTime) : 0);
      longFrames.push(
        `${round(frame.startTime)}+${round(frame.duration)}(r${phase(frame.renderStart)},s${phase(frame.styleAndLayoutStart)})[${scripts}]`,
      );
    }
  });
  try {
    observer.observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // 지원하지 않는 WebView에서는 프레임 간격만 기록한다.
  }
  return longFrames;
}

/** 메모 관리 창이 뜬 뒤 긴 프레임을 기록한다. 다른 창의 측정과 같은 시간대의 기록을 남긴다. */
async function reportStartupFrames(): Promise<void> {
  const longFrames = watchLongFrames();
  await wait(8000);
  const timing = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const loaded = timing ? `dcl=${round(timing.domContentLoadedEventEnd)} load=${round(timing.loadEventEnd)}` : "";
  await invoke("bench_report", { text: `MAIN LONG ${loaded} ${longFrames.join(" ")}` });
}

/**
 * 메모 창에서 날짜 선택기를 열고, 날짜를 두 번 누르고, 닫는다. 단계마다 프레임 간격을 기록한다.
 * `delay`는 시작하기 전에 기다리는 밀리초다. 편집기의 도구 단추가 생긴 뒤부터 센다.
 */
async function measurePicker(delay: number): Promise<void> {
  const longFrames = watchLongFrames();
  const button = (): HTMLButtonElement | null => document.querySelector('button[aria-label="마감일"]');
  while (button() === null) await wait(50);
  await wait(delay);
  const days = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".due-popover .day:not(.outside)")];
  for (let round_ = 1; round_ <= PICKER_ROUNDS; round_++) {
    document.querySelector<HTMLElement>(".ProseMirror")?.focus();
    const result: Record<string, unknown> = { round: round_, at: round(performance.now()) };
    result.open = await frames(() => button()?.click());
    result.firstDay = await frames(() => days()[20]?.click());
    result.secondDay = await frames(() => days()[9]?.click());
    result.close = await frames(() =>
      document.querySelector<HTMLButtonElement>(".due-popover .pn-soft-button.neutral")?.click(),
    );
    await invoke("bench_report", { text: `PICKER ${JSON.stringify(result)}` });
  }
  const timing = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const loaded = timing ? `dcl=${round(timing.domContentLoadedEventEnd)} load=${round(timing.loadEventEnd)}` : "";
  await invoke("bench_report", { text: `PICKER LONG ${loaded} ${longFrames.join(" ")}` });
  await invoke("bench_report", { text: "PICKER DONE" });
}

/** 창이 자리 잡은 뒤 이 창이 쓰는 JS 힙의 크기를 기록한다. 창들이 화면 프로세스를 함께 쓰면 힙도 함께 쓴다. */
async function reportHeap(): Promise<void> {
  await wait(HEAP_DELAY);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  if (!memory) return;
  const megabytes = (bytes: number): number => round(bytes / 1024 / 1024);
  const kind = new URLSearchParams(window.location.search).has("note") ? "note" : "main";
  await invoke("bench_report", {
    text: `HEAP ${kind} used=${megabytes(memory.usedJSHeapSize)} total=${megabytes(memory.totalJSHeapSize)}`,
  });
}

export async function runBenchIfRequested(): Promise<void> {
  void reportHeap();
  const config = await invoke<{ save: boolean; pickerDelay: number | null }>("bench_config");
  if (new URLSearchParams(window.location.search).has("note")) {
    if (config.pickerDelay !== null) await measurePicker(config.pickerDelay);
    return;
  }
  if (config.pickerDelay !== null) void reportStartupFrames();
  // 저장 비용은 메모 관리 창에서만 측정한다.
  if (!config.save) return;

  for (const count of PARAGRAPH_COUNTS) {
    const result = await measure(count);
    await invoke("bench_report", { text: `SAVE ${JSON.stringify(result)}` });
  }
  await invoke("bench_report", { text: "SAVE DONE" });
}
