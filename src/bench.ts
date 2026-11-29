// 측정용 빌드(`vite build --mode bench`)에서만 번들에 포함된다.
//
// 문서 길이에 따라 편집, 직렬화, 저장 요청에 걸리는 시간을 실제 WebView에서 측정한다.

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

export async function runBenchIfRequested(): Promise<void> {
  // 메모 관리 창에서만 실행한다.
  if (new URLSearchParams(window.location.search).has("note")) return;
  const config = await invoke<{ save: boolean }>("bench_config");
  if (!config.save) return;

  for (const count of PARAGRAPH_COUNTS) {
    const result = await measure(count);
    await invoke("bench_report", { text: `SAVE ${JSON.stringify(result)}` });
  }
  await invoke("bench_report", { text: "SAVE DONE" });
}
