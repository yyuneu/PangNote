import { t } from "../i18n";
import type { ImageMeta } from "../ipc/images";

/**
 * 저장하는 중인 이미지의 상태다. 창 하나에 하나만 있고 그 창의 모든 편집기가 함께 쓴다.
 *
 * 이미지를 넣으면 문서에는 바로 들어가고, 줄이고 저장하는 일은 뒤에서 한다. 그동안 화면은 여기의 미리보기를 보여 준다.
 * 저장이 끝난 이미지는 여기에 남기지 않는다. 그때부터는 저장된 주소로 읽는다.
 */

/** 저장이 끝난 뒤 미리보기를 놓아주기까지의 시간이다. 그동안 화면이 저장된 주소로 갈아탄다. */
const RELEASE_MILLISECONDS = 10_000;

export interface PendingImage {
  /** 저장이 끝났는지다. 끝났으면 저장된 주소로 읽는다. */
  stored: boolean;
  /** 저장하는 동안 보여 줄 주소다. 줄여야 하는 큰 이미지는 미리보기가 없다. */
  preview: string | null;
}

interface Entry extends PendingImage {
  listeners: Set<() => void>;
}

const entries = new Map<string, Entry>();
const running = new Map<string, Promise<void>>();
const failureListeners = new Set<(id: string, message: string) => void>();
/** 저장하지 못한 이미지와 그 이유다. 문서를 저장하기 전에 그 이미지를 빼는 데 쓴다. */
const failed = new Map<string, string>();

/** 저장하는 중이거나 방금 저장한 이미지의 상태다. 모르는 이미지는 `null`이고 저장된 주소로 읽으면 된다. */
export function pendingImage(id: string): PendingImage | null {
  return entries.get(id) ?? null;
}

/** 이미지의 저장이 끝나면 알린다. 돌려준 함수를 부르면 그만 알린다. */
export function watchImage(id: string, listener: () => void): () => void {
  const entry = entries.get(id);
  if (!entry) return () => {};
  entry.listeners.add(listener);
  return () => entry.listeners.delete(listener);
}

/** 이미지를 저장하지 못하면 알린다. 받은 쪽은 문서에서 그 이미지를 뺀다. */
export function onImageFailed(listener: (id: string, message: string) => void): () => void {
  failureListeners.add(listener);
  return () => failureListeners.delete(listener);
}

function release(id: string, entry: Entry): void {
  if (entries.get(id) === entry) entries.delete(id);
  if (entry.preview) URL.revokeObjectURL(entry.preview);
  entry.listeners.clear();
}

function messageOf(cause: unknown): string {
  if (typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string") {
    return cause.message;
  }
  return t("이미지를 넣지 못했어요. 다시 해 주세요.");
}

/**
 * 이미지를 저장하기 시작한다. 같은 이미지를 이미 저장하는 중이면 다시 시작하지 않는다.
 * `preview`는 저장하는 동안 보여 줄 내용이다. 줄여야 하는 큰 이미지는 주지 않는다.
 */
export function startImage(id: string, store: () => Promise<ImageMeta>, preview: Blob | null = null): void {
  if (entries.has(id)) return;
  failed.delete(id);
  const entry: Entry = { stored: false, preview: preview ? URL.createObjectURL(preview) : null, listeners: new Set() };
  entries.set(id, entry);
  const task = (async () => {
    try {
      const meta = await store();
      // 넣는 사이에 파일의 내용이 바뀌면 다른 이미지가 저장된다. 문서의 식별자와 맞지 않으므로 실패로 다룬다.
      if (meta.id !== id) throw new Error(t("이미지를 넣지 못했어요. 다시 해 주세요."));
      entry.stored = true;
      for (const listener of [...entry.listeners]) listener();
      setTimeout(() => release(id, entry), RELEASE_MILLISECONDS);
    } catch (cause) {
      // 기다리던 화면은 저장된 주소로 다시 읽는다. 같은 이미지가 전부터 저장되어 있었으면 그대로 보인다.
      const waiting = [...entry.listeners];
      release(id, entry);
      for (const listener of waiting) listener();
      const message = messageOf(cause);
      failed.set(id, message);
      for (const listener of [...failureListeners]) listener(id, message);
    }
  })();
  running.set(id, task);
  const done = (): void => {
    if (running.get(id) === task) running.delete(id);
  };
  task.then(done, done);
}

/**
 * 저장하는 중인 이미지가 끝날 때까지 기다린다. `ids`를 주면 그 이미지만 기다린다.
 * 문서를 저장하거나 창을 닫기 전에 부른다. 그 가운데 저장하지 못한 이미지와 이유를 준다.
 */
export async function settleImages(ids?: ReadonlySet<string>): Promise<Map<string, string>> {
  for (;;) {
    const tasks = [...running].filter(([id]) => !ids || ids.has(id)).map(([, task]) => task);
    if (tasks.length === 0) break;
    await Promise.allSettled(tasks);
  }
  return new Map([...failed].filter(([id]) => !ids || ids.has(id)));
}

/** 저장하지 못한 이미지를 문서에서 뺐거나 저장소에 있다고 확인했으면 기록을 지운다. */
export function forgetFailedImage(id: string): void {
  failed.delete(id);
}

/** 내용의 SHA-256을 소문자 16진수로 준다. 이미지의 식별자다. */
export async function imageId(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let hex = "";
  for (const byte of hash) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
