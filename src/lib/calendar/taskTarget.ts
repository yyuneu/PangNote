import type { DateString } from "../editor/dday";
import { addTask, type TaskPatch } from "../ipc/calendar";
import { getSetting, isStorageError, setSetting } from "../ipc/notes";

/** 캘린더에서 더한 할 일을 마지막으로 넣은 메모를 기억하는 설정 키다. */
const TASK_NOTE_KEY = "calendar.task-note";

/** 마지막으로 할 일을 넣은 메모다. 없거나 읽지 못하면 `null`이다. */
export async function rememberedTaskNote(): Promise<string | null> {
  try {
    return await getSetting(TASK_NOTE_KEY);
  } catch {
    return null;
  }
}

/** 할 일을 넣은 메모를 기억한다. 기억하지 못해도 할 일은 이미 저장되었으므로 오류로 다루지 않는다. */
export function rememberTaskNote(noteId: string): void {
  void setSetting(TASK_NOTE_KEY, noteId).catch(() => {});
}

/**
 * 마지막으로 쓴 메모에 할 일을 더한다. 그 메모가 없거나 지워졌으면 새 메모를 만들어 거기에 더한다.
 * 할 일을 더할 때마다 메모가 하나씩 늘지 않게 한다.
 */
export async function addTaskToRemembered(title: string, due: DateString): Promise<TaskPatch> {
  const remembered = await rememberedTaskNote();
  let patch: TaskPatch;
  try {
    patch = await addTask(remembered, title, due);
  } catch (cause) {
    if (remembered === null || !isStorageError(cause) || cause.code !== "NOT_FOUND") throw cause;
    patch = await addTask(null, title, due);
  }
  if (patch.noteId !== remembered) rememberTaskNote(patch.noteId);
  return patch;
}
