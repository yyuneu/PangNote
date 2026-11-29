import { invoke } from "@tauri-apps/api/core";

import type { SaveRequest, SaveResponse } from "../save/saveClient";

export interface Note {
  id: string;
  revision: number;
  title: string;
  /** Editor JSON 문자열이다. */
  doc: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoteSummary {
  id: string;
  revision: number;
  title: string;
  updatedAt: string;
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

export function getNote(id: string): Promise<Note> {
  return invoke<Note>("get_note", { id });
}

export function listNotes(limit: number, offset: number): Promise<NoteSummary[]> {
  return invoke<NoteSummary[]>("list_notes", { limit, offset });
}

export function saveNote(request: SaveRequest): Promise<SaveResponse> {
  return invoke<SaveResponse>("save_note", { ...request });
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
