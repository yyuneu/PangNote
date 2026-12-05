import { invoke } from "@tauri-apps/api/core";

import type { DateString } from "../editor/dday";
import type { NoteColor, PresetColor } from "./notes";

/** 캘린더에 보이는 항목의 종류다. `task`는 메모의 마감일 문단이고 `event`는 일반 일정이다. */
export type CalendarItemKind = "task" | "event";

/** 캘린더에 보이는 항목 하나다. 반복 일정은 날짜마다 하나씩 온다. */
export interface CalendarItem {
  kind: CalendarItemKind;
  date: DateString;
  title: string;
  /** 일정의 색상이다. 할 일은 메모가 보이는 색이다. */
  color: NoteColor;
  /** 할 일의 완료 여부다. 체크박스가 아닌 문단과 일반 일정은 `null`이다. */
  done: boolean | null;
  /** 일정의 시작과 끝 시각이다(`HH:MM`). 종일 일정과 할 일은 `null`이다. */
  startTime: string | null;
  endTime: string | null;
  /** 할 일이 있는 메모, 또는 일정에 연결된 메모다. */
  noteId: string | null;
  /** 할 일이 있는 메모의 제목이다. */
  noteTitle: string | null;
  /** 할 일인 문단의 식별자다. */
  blockId: string | null;
  eventId: string | null;
  /** 반복 일정이면 규칙이 정한 원래 날짜다. */
  occurrence: DateString | null;
  repeats: boolean;
}

export type RepeatFreq = "daily" | "weekly" | "monthly" | "yearly";

/** 반복 규칙이다. 끝나는 조건은 종료일과 횟수 가운데 하나만 둘 수 있고 둘 다 없으면 계속 반복한다. */
export interface Repeat {
  freq: RepeatFreq;
  /** 반복 간격이다. 2이면 이틀, 2주, 두 달, 2년마다다. */
  interval: number;
  /** 매주 반복하는 요일이다. 월요일이 1, 일요일이 64인 비트 합이다. 0이면 시작일의 요일이다. */
  weekdays: number;
  /** 이 날짜까지 반복한다. 이 날짜를 포함한다. */
  until: DateString | null;
  /** 이 횟수만큼 반복한다. */
  count: number | null;
}

/** 일정을 만들거나 고칠 때의 입력이다. */
export interface EventInput {
  title: string;
  description: string;
  date: DateString;
  /** 시작과 끝 시각이다. 둘 다 없으면 종일 일정이다. */
  startTime: string | null;
  endTime: string | null;
  color: PresetColor;
  /** 연결할 메모다. */
  noteId: string | null;
  repeat: Repeat | null;
}

export interface CalendarEvent extends EventInput {
  id: string;
  /** 반복 일정을 날짜로 조회했을 때, 규칙이 정한 그 일정의 원래 날짜다. */
  occurrence: DateString | null;
}

/** 반복 일정을 고치거나 지울 때의 범위다. 이 일정만, 이 일정과 이후의 일정, 모든 반복 일정이다. */
export type EventScope = "one" | "following" | "all";

/** 메모의 문단 하나에 대한 변경이다. */
export type TaskChange =
  | { type: "done"; done: boolean }
  /** `due`가 `null`이면 마감일을 지운다. 문단은 메모에 남는다. */
  | { type: "due"; due: DateString | null }
  /** 메모의 끝에 할 일 문단을 더한다. */
  | { type: "append"; title: string; due: DateString }
  /** 메모의 끝에 일반 문단 하나를 더한다. 줄은 문단 안의 줄바꿈으로 나뉜다. */
  | { type: "text"; lines: string[] };

/** 적용된 변경이다. `note-task-patched` 알림의 내용이기도 하다. */
export interface TaskPatch {
  noteId: string;
  blockId: string;
  change: TaskChange;
}

/** 일정 제목과 설명의 최대 글자 수다. Rust와 같다. */
export const MAX_EVENT_TITLE_CHARS = 200;
export const MAX_EVENT_DESCRIPTION_CHARS = 2000;
/** 반복 간격과 반복 횟수의 최댓값이다. Rust와 같다. */
export const MAX_REPEAT_INTERVAL = 999;
export const MAX_REPEAT_COUNT = 999;

/** 캘린더에 보이는 할 일이나 일정이 바뀌면 모든 창이 받는 알림이다. */
export const CALENDAR_CHANGED = "calendar-changed";
/** 캘린더에서 메모의 문단을 바꾸면 모든 창이 받는 알림이다. 내용은 `TaskPatch`다. */
export const NOTE_TASK_PATCHED = "note-task-patched";

/** 기간 안의 할 일과 일정을 날짜순으로 조회한다. 두 끝 날짜를 포함한다. */
export function listCalendar(from: DateString, to: DateString): Promise<CalendarItem[]> {
  return invoke<CalendarItem[]>("list_calendar", { from, to });
}

/** 일정을 조회한다. 반복 일정에 날짜를 주면 그 날짜의 일정을 돌려준다. */
export function getEvent(id: string, occurrence: DateString | null = null): Promise<CalendarEvent> {
  return invoke<CalendarEvent>("get_event", { id, occurrence });
}

export function createEvent(input: EventInput): Promise<CalendarEvent> {
  return invoke<CalendarEvent>("create_event", { input });
}

/** 일정을 고친다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 고친다. */
export function updateEvent(
  id: string,
  occurrence: DateString | null,
  scope: EventScope,
  input: EventInput,
): Promise<void> {
  return invoke<void>("update_event", { id, occurrence, scope, input });
}

/** 일정을 지운다. 반복 일정은 날짜와 범위에 따라 그 일정만, 그 일정부터, 또는 전부 지운다. */
export function deleteEvent(id: string, occurrence: DateString | null, scope: EventScope): Promise<void> {
  return invoke<void>("delete_event", { id, occurrence, scope });
}

/** 메모의 할 일을 끝냈는지 바꾼다. 메모의 문단이 바뀐다. */
export function setTaskDone(noteId: string, blockId: string, done: boolean): Promise<TaskPatch> {
  return invoke<TaskPatch>("change_task", { noteId, blockId, change: { type: "done", done } });
}

/** 메모의 할 일의 마감일을 바꾼다. `null`이면 마감일을 지워 캘린더에서 뺀다. 문단은 메모에 남는다. */
export function setTaskDue(noteId: string, blockId: string, due: DateString | null): Promise<TaskPatch> {
  return invoke<TaskPatch>("change_task", { noteId, blockId, change: { type: "due", due } });
}

/** 메모의 끝에 할 일을 더한다. `noteId`가 `null`이면 새 메모를 만들어 거기에 더한다. */
export function addTask(noteId: string | null, title: string, due: DateString): Promise<TaskPatch> {
  return invoke<TaskPatch>("change_task", { noteId, blockId: null, change: { type: "append", title, due } });
}

/** 메모에 더하는 글의 최대 줄 수와 한 줄의 최대 글자 수다. Rust와 같다. */
export const MAX_TEXT_LINES = 40;
export const MAX_TEXT_LINE_CHARS = 200;

/**
 * 메모의 끝에 여러 줄의 글을 일반 문단 하나로 더한다. `noteId`가 `null`이면 새 메모를 만들어 거기에 더한다.
 * 그 메모를 편집 중인 창은 같은 변경을 자기 문서에 적용한다.
 */
export function addNoteText(noteId: string | null, lines: string[]): Promise<TaskPatch> {
  return invoke<TaskPatch>("change_task", { noteId, blockId: null, change: { type: "text", lines } });
}

/** 위젯 창의 저장된 상태다. */
export interface WidgetWindowState {
  kind: string;
  /** 다른 창 위에 항상 표시하는지 여부다. */
  pinned: boolean;
  isOpen: boolean;
}

/** 독립 캘린더 위젯을 연다. 이미 열려 있으면 그 창을 앞으로 가져온다. */
export function openCalendarWidget(): Promise<void> {
  return invoke<void>("open_calendar_widget");
}

/** 이 위젯 창의 저장된 상태를 조회한다. 연 적이 없으면 기본값이다. */
export function widgetWindowState(): Promise<WidgetWindowState> {
  return invoke<WidgetWindowState>("widget_window_state");
}

/** 이 위젯 창을 다른 창 위에 항상 표시할지 정한다. */
export function setWidgetWindowPinned(pinned: boolean): Promise<void> {
  return invoke<void>("set_widget_window_pinned", { pinned });
}

/** 이 위젯 창의 현재 위치와 크기를 저장한다. */
export function saveWidgetWindowGeometry(): Promise<void> {
  return invoke<void>("save_widget_window_geometry");
}

/** 이 위젯 창의 크기를 바꾼다. 화면 밖으로 넘어가면 창이 안으로 옮겨진다. */
export function resizeWidgetWindow(width: number, height: number): Promise<void> {
  return invoke<void>("resize_widget_window", { width, height });
}

/** 일정 창이 들어가도록 이 위젯 창을 키운다. 이미 충분히 크면 그대로 둔다. */
export function expandWidgetWindow(): Promise<void> {
  return invoke<void>("expand_widget_window");
}

/** 일정 창을 띄우느라 키운 이 위젯 창을 원래 위치와 크기로 되돌린다. */
export function restoreWidgetWindow(): Promise<void> {
  return invoke<void>("restore_widget_window");
}

/** 사용자가 이 위젯 창을 닫았음을 기록한다. 다음 실행 때 다시 열지 않는다. */
export function markWidgetWindowClosed(): Promise<void> {
  return invoke<void>("mark_widget_window_closed");
}
