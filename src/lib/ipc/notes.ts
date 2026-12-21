import { invoke } from "@tauri-apps/api/core";

import { t, type Language } from "../i18n";
import type { SaveRequest, SaveResponse } from "../save/saveClient";

/** 처음부터 있던 기본 색이다. 메모, 폴더, 일정에 지정할 수 있다. */
export const PRESET_COLORS = ["lavender", "rose", "butter", "sage", "sky", "white"] as const;
/** 나중에 더한 기본 색이다. 메모에만 지정할 수 있고 폴더와 일정에는 쓰지 않는다. */
export const EXTRA_COLORS = ["whiteblue"] as const;
/** 메모의 기본 색 일곱 가지다. 색 메뉴의 윗줄에 이 차례로 보인다. */
export const NOTE_PRESET_COLORS = [...PRESET_COLORS, ...EXTRA_COLORS] as const;
/** 사용자가 직접 만든 색을 담는 칸이다. 색의 값은 테마 설정에 있고 메모에는 칸 이름만 저장한다. */
export const CUSTOM_COLORS = ["custom1", "custom2", "custom3", "custom4", "custom5", "custom6"] as const;
/** 메모에 지정할 수 있는 색상이다. */
export const NOTE_COLORS = [...NOTE_PRESET_COLORS, ...CUSTOM_COLORS] as const;
export type PresetColor = (typeof PRESET_COLORS)[number];
export type CustomColor = (typeof CUSTOM_COLORS)[number];
export type NoteColor = (typeof NOTE_COLORS)[number];

export function isCustomColor(color: NoteColor): color is CustomColor {
  return (CUSTOM_COLORS as readonly string[]).includes(color);
}

/** 화면 읽기 프로그램과 풍선 도움말에 쓰는 이름이다. */
export const NOTE_COLOR_NAMES: Record<NoteColor, string> = {
  lavender: t("라벤더"),
  rose: t("로즈"),
  butter: t("버터"),
  sage: t("세이지"),
  sky: t("스카이"),
  white: t("샌드"),
  whiteblue: t("화이트 블루"),
  custom1: t("내 색 1"),
  custom2: t("내 색 2"),
  custom3: t("내 색 3"),
  custom4: t("내 색 4"),
  custom5: t("내 색 5"),
  custom6: t("내 색 6"),
};

export interface Note {
  id: string;
  revision: number;
  title: string;
  /** Editor JSON 문자열이다. */
  doc: string;
  createdAt: string;
  updatedAt: string;
  /** 지운 시각이다. 지우지 않았으면 `null`이다. */
  deletedAt: string | null;
  favorite: boolean;
  color: NoteColor;
  folderId: string | null;
  /** 본문에 쓰는 글꼴의 이름이다. 정하지 않았으면 `null`이고 기본 글꼴로 보인다. */
  fontFamily: string | null;
}

/** PC에 설치된 글꼴 패밀리 하나다. */
export interface FontFamily {
  /** 저장하고 화면에 적용할 때 쓰는 이름이다. */
  family: string;
  /** 목록에 보여 주는 이름이다. 한국어 이름이 있으면 한국어 이름이다. */
  name: string;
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
  folderId: string | null;
  /** 검색했을 때 본문에서 찾은 글자의 주변이다. */
  snippet: string | null;
}

/**
 * 메모 목록의 순서다. `updated`는 최근에 고친 순서, `created`는 최근에 만든 순서, `title`은 제목의 글자순,
 * `manual`은 끌어서 정한 순서다.
 */
export const NOTE_ORDERS = ["updated", "created", "title", "manual"] as const;
export type NoteOrder = (typeof NOTE_ORDERS)[number];

/** 목록 조회 조건이다. */
export interface ListFilter {
  view: NoteView;
  /** 예정된 항목은 이 값과 관계없이 마감일이 이른 순서다. 주지 않으면 최근 수정순이다. */
  order?: NoteOrder;
  /** 이 폴더의 메모만 조회한다. */
  folderId?: string | null;
  /** 제목이나 본문에 이 글자가 들어 있는 메모만 조회한다. 공백으로 나눈 낱말이 모두 들어 있어야 한다. */
  query?: string | null;
  /** 이 색상들 가운데 하나인 메모만 조회한다. 비어 있으면 색상을 가리지 않는다. */
  colors?: readonly NoteColor[];
}

export interface Folder {
  id: string;
  name: string;
  color: NoteColor;
  position: number;
  /** 지우지 않은 메모의 수다. */
  noteCount: number;
}

/** 폴더 이름의 최대 글자 수다. Rust와 같다. */
export const MAX_FOLDER_NAME_CHARS = 40;

export interface NoteVersion {
  id: number;
  revision: number;
  title: string;
  preview: string;
  createdAt: string;
}

export interface NoteVersionDetail extends Omit<NoteVersion, "preview"> {
  noteId: string;
  doc: string;
}

export interface BackupInfo {
  fileName: string;
  kind: "regular" | "beforeRestore" | "beforeUpdate";
  /** 만든 시각이다. 유닉스 시간의 밀리초다. */
  createdMs: number;
  size: number;
}

export interface AppInfo {
  version: string;
  backupDir: string;
  /** 이 실행에서 시작 프로그램 등록을 다루는지 여부다. 개발 중에는 다루지 않는다. */
  autostartManaged: boolean;
  /** Microsoft Store에서 받은 앱인지다. */
  store: boolean;
}

/** 메모 목록의 종류다. */
export type NoteView = "all" | "tasks" | "scheduled" | "favorites";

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

/** 메모가 없어서 난 오류인지다. 지웠거나 완전히 삭제한 메모다. */
export function isNotFound(error: unknown): boolean {
  return isStorageError(error) && error.code === "NOT_FOUND";
}

/** 고른 언어를 저장하는 설정의 이름과 값이다. 빈 값은 Windows의 언어를 따르는 것이다. */
export const LANGUAGE_KEY = "ui.language";
export type LanguageChoice = "" | Language;

/** 사용자에게 표시할 오류 문구를 만든다. */
export function describeError(error: unknown): string {
  if (isStorageError(error)) return error.message;
  // 화면에서 만든 오류는 "Error: " 없이 문구만 보인다.
  return error instanceof Error ? error.message : String(error);
}

/** 화면의 언어를 고른다. 빈 값이면 Windows의 언어를 따른다. 언어가 바뀌면 모든 창이 저장을 마친 뒤 다시 불러온다. */
export function setLanguage(choice: LanguageChoice): Promise<void> {
  return invoke("set_language", { choice });
}

/** 새 메모를 만든다. 폴더를 주면 그 폴더에 만든다. */
export function createNote(folderId: string | null = null): Promise<Note> {
  return invoke<Note>("create_note", { folderId });
}

/** 메모를 조회한다. 지운 메모도 조회한다. */
export function getNote(id: string): Promise<Note> {
  return invoke<Note>("get_note", { id });
}

/** 메모 한 건의 요약을 조회한다. 목록이 읽지 않은 오래된 메모를 열 때 쓴다. 지운 메모는 찾지 않는다. */
export function getNoteSummary(id: string): Promise<NoteSummary> {
  return invoke<NoteSummary>("get_note_summary", { id });
}

export function listNotes(filter: ListFilter, limit: number, offset: number): Promise<NoteSummary[]> {
  return invoke<NoteSummary[]>("list_notes", { filter, limit, offset });
}

/**
 * 목록에 보이는 메모들을 `ids`의 순서대로 놓는다. 메모의 내용과 수정 시각은 바뀌지 않는다.
 * `from`은 끌 때 보던 목록이다. 직접 정한 순서로 보던 목록이 아니면, 그 목록에 들어가는 메모(같은 보기, 같은 폴더)만
 * 보던 순서를 직접 정한 순서의 시작으로 삼는다. 다른 폴더의 메모는 순서가 그대로다.
 */
export function reorderNotes(ids: string[], from: ListFilter): Promise<void> {
  return invoke<void>("reorder_notes", { ids, from });
}

export function setNoteFolder(id: string, folderId: string | null): Promise<void> {
  return invoke<void>("set_note_folder", { id, folderId });
}

export function listFolders(): Promise<Folder[]> {
  return invoke<Folder[]>("list_folders");
}

export function createFolder(name: string, color: NoteColor): Promise<Folder> {
  return invoke<Folder>("create_folder", { name, color });
}

export function renameFolder(id: string, name: string): Promise<void> {
  return invoke<void>("rename_folder", { id, name });
}

export function setFolderColor(id: string, color: NoteColor): Promise<void> {
  return invoke<void>("set_folder_color", { id, color });
}

/** 폴더들을 `ids`의 순서대로 놓는다. */
export function reorderFolders(ids: string[]): Promise<void> {
  return invoke<void>("reorder_folders", { ids });
}

/** 폴더를 지운다. 폴더에 있던 메모는 지우지 않는다. */
export function deleteFolder(id: string): Promise<void> {
  return invoke<void>("delete_folder", { id });
}

export function listNoteVersions(noteId: string): Promise<NoteVersion[]> {
  return invoke<NoteVersion[]>("list_note_versions", { noteId });
}

export function getNoteVersion(versionId: number): Promise<NoteVersionDetail> {
  return invoke<NoteVersionDetail>("get_note_version", { versionId });
}

/** 메모를 버전의 내용으로 되돌린다. 지금 내용은 버전으로 남는다. */
export function restoreNoteVersion(noteId: string, versionId: number): Promise<SaveResponse> {
  return invoke<SaveResponse>("restore_note_version", { noteId, versionId });
}

export function createBackup(): Promise<BackupInfo> {
  return invoke<BackupInfo>("create_backup");
}

export function listBackups(): Promise<BackupInfo[]> {
  return invoke<BackupInfo[]>("list_backups");
}

/** 백업으로 되돌린다. 지금 내용은 복원 직전 백업으로 남는다. */
export function restoreBackup(fileName: string): Promise<void> {
  return invoke<void>("restore_backup", { fileName });
}

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

export function getAutostart(): Promise<boolean> {
  return invoke<boolean>("get_autostart");
}

export function setAutostart(enabled: boolean): Promise<void> {
  return invoke<void>("set_autostart", { enabled });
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

/** 메모 본문의 글꼴을 바꾼다. `null`이면 기본 글꼴로 되돌린다. 문서 내용은 바뀌지 않는다. */
export function setNoteFont(id: string, font: string | null): Promise<void> {
  return invoke<void>("set_note_font", { id, font });
}

/** Windows에 설치된 글꼴의 목록이다. */
export function listFonts(): Promise<FontFamily[]> {
  return invoke<FontFamily[]>("list_fonts");
}

/** 보관 중인 지운 메모의 수다. */
export interface DeletedNotes {
  total: number;
  /** 그 가운데 자동으로 지우지 않는 메모의 수다. 휴지통 화면이 있던 때에 휴지통으로 옮긴 메모다. */
  kept: number;
  /** 지운 메모를 보관하는 날 수다. 지나면 완전히 지워진다. */
  keepDays: number;
}

/**
 * 메모를 지운다. 하나라도 지울 수 없으면 아무것도 지우지 않는다. 내용은 보관 기간 동안 남아 되돌릴 수 있다.
 *
 * 바탕화면에 띄워 둔 메모는 그 창을 닫고 지운다. 저장하지 못한 변경이 있어 닫히지 않은 창이 있으면
 * 아무것도 지우지 않고 그 메모의 ID를 돌려준다. 모두 지웠으면 빈 배열이다.
 */
export function deleteNotes(ids: string[]): Promise<string[]> {
  return invoke<string[]>("delete_notes", { ids });
}

/** 지운 메모를 되돌린다. 실제로 되돌린 메모의 ID를 돌려준다. 지울 때 닫힌 메모 창은 다시 열린다. */
export function restoreNotes(ids: string[]): Promise<string[]> {
  return invoke<string[]>("restore_notes", { ids });
}

export function deletedNotes(): Promise<DeletedNotes> {
  return invoke<DeletedNotes>("deleted_notes");
}

/** 보관 중인 지운 메모를 모두 되돌린다. 되돌린 수를 돌려준다. */
export function restoreDeletedNotes(): Promise<number> {
  return invoke<number>("restore_deleted_notes");
}

/** 보관 중인 지운 메모를 모두 완전히 지운다. 되돌릴 수 없으므로 사용자에게 확인을 받은 뒤에만 부른다. */
export function purgeDeletedNotes(): Promise<number> {
  return invoke<number>("purge_deleted_notes");
}

/** 설정 값을 조회한다. 저장된 값이 없으면 `null`이다. */
export function getSetting(key: string): Promise<string | null> {
  return invoke<string | null>("get_setting", { key });
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke<void>("set_setting", { key, value });
}

/** 작업 표시줄에서 창을 묶는 방식이다. 앱 하나로, 창의 종류별로, 창마다 따로다. */
export type TaskbarGrouping = "app" | "kind" | "window";

export interface TaskbarPolicy {
  /** 독립 메모 창을 작업 표시줄에 표시하는지 여부다. */
  note: boolean;
  /** 캘린더 위젯을 작업 표시줄에 표시하는지 여부다. */
  calendar: boolean;
  /** 세네카 계산기를 작업 표시줄에 표시하는지 여부다. */
  seneca: boolean;
  grouping: TaskbarGrouping;
  /** 앱 아이콘을 앱 테마의 색으로 그리는지 여부다. 끄면 원래 색으로 그린다. */
  themeIcon: boolean;
  /** 메모 창 아이콘을 메모의 색으로 그리는지 여부다. 끄면 메모 창이라는 종류의 아이콘으로 그린다. */
  noteIcon: boolean;
}

export function getTaskbarPolicy(): Promise<TaskbarPolicy> {
  return invoke<TaskbarPolicy>("get_taskbar_policy");
}

/** 작업 표시줄 설정을 저장한다. 열려 있는 메모 창과 캘린더 위젯에 바로 적용되고 모든 창에 `taskbar-policy-changed`로 알린다. */
export function setTaskbarPolicy(policy: TaskbarPolicy): Promise<void> {
  return invoke<void>("set_taskbar_policy", { policy });
}

/** 이 창의 큰 아이콘(작업 표시줄, 창 전환 화면)을 바꾼다. `rid`는 `Image.new`로 만든 그림의 식별자다. */
export function setTaskbarIcon(rid: number): Promise<void> {
  return invoke<void>("set_taskbar_icon", { icon: rid });
}

/** 아이콘을 바꿀 바로가기의 종류다. `note`는 새 메모 바로가기다. */
export type ShortcutKind = "main" | "calendar" | "seneca" | "note";

/** 바로가기 한 종류에 쓸 그림이다. */
export interface ShortcutIcon {
  kind: ShortcutKind;
  /** 작업 표시줄에 고정한 메모의 식별자다. `kind`가 `note`일 때만 쓰고, 없으면 새 메모 바로가기다. */
  note?: string;
  /** `Image.new`로 만든 크기별 정사각형 그림의 식별자다. `null`이면 기본 아이콘으로 되돌린다. */
  images: number[] | null;
}

/**
 * 시작 메뉴와 바탕화면의 앱·위젯·새 메모 바로가기 아이콘을 바꾼다. 넘긴 종류만 다룬다. 설치한 앱의 창 단추와
 * 작업 표시줄에 고정한 단추가 이 아이콘을 쓴다. 기본 아이콘은 메인 앱이 실행 파일의 아이콘, 나머지가 설치 폴더의 아이콘이다.
 */
export function setAppShortcutIcon(icons: ShortcutIcon[]): Promise<void> {
  return invoke<void>("set_app_shortcut_icon", { icons });
}

/** 이 메모를 여는 단추를 작업 표시줄에 고정했는지 조회한다. */
export function isNotePinned(id: string): Promise<boolean> {
  return invoke<boolean>("note_pinned", { id });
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

/**
 * 이 독립 메모 창을 머리띠만 남기고 접는다. `width`는 접은 창의 너비다. 다 접힌 뒤에 끝난다.
 * 접은 크기는 저장하지 않으므로 앱을 다시 실행하면 펼친 채로 열린다. 다시 폈을 때의 창 크기를 돌려준다.
 */
export function rollNoteWindow(width: number, animate: boolean): Promise<{ width: number; height: number }> {
  return invoke<{ width: number; height: number }>("roll_note_window", { width, animate });
}

/** 접은 독립 메모 창을 원래 크기로 편다. 다 펴진 뒤에 끝난다. */
export function unrollNoteWindow(animate: boolean): Promise<void> {
  return invoke<void>("unroll_note_window", { animate });
}

/** 사용자가 이 독립 메모 창을 닫았음을 기록한다. 다음 실행 때 다시 열지 않는다. */
export function markNoteWindowClosed(): Promise<void> {
  return invoke<void>("mark_note_window_closed");
}

/** 메모 관리 창을 앞으로 가져온다. 닫혀 있으면 다시 연다. */
export function openMainWindow(): Promise<void> {
  return invoke<void>("open_main_window");
}

/** 링크를 연 결과다. `revealed`는 실행 파일이라 열지 않고 파일 탐색기에서 위치만 보여 준 경우다. */
export type OpenLinkOutcome = "opened" | "revealed";

/** 파일·폴더·네트워크 경로 링크를 연다. 경로가 없거나 연결되지 않으면 오류 문구로 실패한다. */
export function openLink(path: string): Promise<OpenLinkOutcome> {
  return invoke<OpenLinkOutcome>("open_link", { path });
}

/** 웹 주소를 기본 브라우저로 연다. `http`와 `https`가 아니면 오류 문구로 실패한다. */
export function openWebLink(url: string): Promise<void> {
  return invoke("open_web_link", { url });
}

/** 끌어온 경로다. 종류를 제때 확인하지 못하면 `kind`가 `null`이다. */
export interface DroppedPath {
  path: string;
  kind: "file" | "folder" | "network" | null;
}

/** 끌어온 경로가 파일인지 폴더인지 확인한다. 링크로 쓸 수 없는 경로는 결과에서 빠진다. */
export function inspectDroppedPaths(paths: string[]): Promise<DroppedPath[]> {
  return invoke<DroppedPath[]>("inspect_dropped_paths", { paths });
}

/** Windows 기본 선택 창으로 파일이나 폴더를 고른다. 고르지 않으면 `null`이다. */
export function pickLinkPath(folder: boolean): Promise<string | null> {
  return invoke<string | null>("pick_link_path", { folder });
}
