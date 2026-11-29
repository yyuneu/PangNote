import { invoke } from "@tauri-apps/api/core";

import type { SaveRequest, SaveResponse } from "../save/saveClient";

/** 메모에 지정할 수 있는 색상이다. 디자인 시안의 메모 색상과 같다. */
export const NOTE_COLORS = ["lavender", "rose", "butter", "sage", "sky", "white"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const NOTE_COLOR_NAMES: Record<NoteColor, string> = {
  lavender: "라벤더",
  rose: "분홍",
  butter: "노랑",
  sage: "초록",
  sky: "파랑",
  white: "흰색",
};

export interface Note {
  id: string;
  revision: number;
  title: string;
  /** Editor JSON 문자열이다. */
  doc: string;
  createdAt: string;
  updatedAt: string;
  /** 휴지통으로 옮긴 시각이다. 휴지통에 없으면 `null`이다. */
  deletedAt: string | null;
  favorite: boolean;
  color: NoteColor;
}

/** 목록에 표시하는 메모의 요약이다. 본문은 포함하지 않는다. */
export interface NoteSummary {
  id: string;
  revision: number;
  title: string;
  /** 본문의 앞부분이다. */
  preview: string;
  updatedAt: string;
  deletedAt: string | null;
  favorite: boolean;
  color: NoteColor;
  /** 완료하지 않은 체크박스의 수다. */
  openTasks: number;
  /** 완료하지 않은 문단의 마감일 가운데 가장 이른 날짜다. */
  nextDue: string | null;
}

/** 메모 목록의 종류다. */
export type NoteView = "all" | "tasks" | "scheduled" | "favorites" | "trash";

export type NoteCounts = Record<NoteView, number>;

/** 독립 메모 창의 저장된 상태다. */
export interface NoteWindowState {
  noteId: string;
  pinned: boolean;
  isOpen: boolean;
}

export type StorageErrorCode = "NOT_FOUND" | "REVISION_CONFLICT" | "STORAGE_FULL" | "STORAGE_ERROR";

/** Rust 코어가 반환하는 오류 형식이다. */
export interface StorageError {
  code: StorageErrorCode;
  message: string;
  currentRevision?: number;
}

export function isStorageError(error: unknown): error is StorageError {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as StorageError).code === "string" &&
    typeof (error as StorageError).message === "string"
  );
}

export function isRevisionConflict(error: unknown): boolean {
  return isStorageError(error) && error.code === "REVISION_CONFLICT";
}

/** 사용자에게 표시할 오류 문구를 만든다. */
export function describeError(error: unknown): string {
  return isStorageError(error) ? error.message : String(error);
}

export function createNote(): Promise<Note> {
  return invoke<Note>("create_note");
}

/** 메모를 조회한다. 휴지통에 있는 메모도 조회한다. */
export function getNote(id: string): Promise<Note> {
  return invoke<Note>("get_note", { id });
}

export function listNotes(view: NoteView, limit: number, offset: number): Promise<NoteSummary[]> {
  return invoke<NoteSummary[]>("list_notes", { view, limit, offset });
}

export function countNotes(): Promise<NoteCounts> {
  return invoke<NoteCounts>("count_notes");
}

export function saveNote(request: SaveRequest): Promise<SaveResponse> {
  return invoke<SaveResponse>("save_note", { ...request });
}

export function setNoteFavorite(id: string, favorite: boolean): Promise<void> {
  return invoke<void>("set_note_favorite", { id, favorite });
}

export function setNoteColor(id: string, color: NoteColor): Promise<void> {
  return invoke<void>("set_note_color", { id, color });
}

/** 메모를 휴지통으로 옮긴다. 내용은 지워지지 않는다. */
export function trashNote(id: string): Promise<void> {
  return invoke<void>("trash_note", { id });
}

export function restoreNote(id: string): Promise<void> {
  return invoke<void>("restore_note", { id });
}

/** 휴지통의 메모를 완전히 지운다. 되돌릴 수 없다. */
export function purgeNote(id: string): Promise<void> {
  return invoke<void>("purge_note", { id });
}

/** 설정 값을 조회한다. 저장된 값이 없으면 `null`이다. */
export function getSetting(key: string): Promise<string | null> {
  return invoke<string | null>("get_setting", { key });
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke<void>("set_setting", { key, value });
}

/** 독립 창으로 열려 있는 메모의 식별자를 조회한다. */
export function listNoteWindows(): Promise<string[]> {
  return invoke<string[]>("list_note_windows");
}

/** 메모를 독립 창으로 연다. 이미 열려 있으면 그 창을 앞으로 가져온다. */
export function openNoteWindow(id: string): Promise<void> {
  return invoke<void>("open_note_window", { id });
}

/** 이 독립 메모 창의 저장된 상태를 조회한다. 저장된 적이 없으면 `null`이다. */
export function noteWindowState(): Promise<NoteWindowState | null> {
  return invoke<NoteWindowState | null>("note_window_state");
}

/** 이 독립 메모 창을 다른 창 위에 항상 표시할지 정한다. */
export function setNoteWindowPinned(pinned: boolean): Promise<void> {
  return invoke<void>("set_note_window_pinned", { pinned });
}

/** 이 독립 메모 창의 현재 위치와 크기를 저장한다. */
export function saveNoteWindowGeometry(): Promise<void> {
  return invoke<void>("save_note_window_geometry");
}

/** 사용자가 이 독립 메모 창을 닫았음을 기록한다. 다음 실행 때 다시 열지 않는다. */
export function markNoteWindowClosed(): Promise<void> {
  return invoke<void>("mark_note_window_closed");
}

/** 메모 관리 창을 앞으로 가져온다. 닫혀 있으면 다시 연다. */
export function openMainWindow(): Promise<void> {
  return invoke<void>("open_main_window");
}
