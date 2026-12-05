import { invoke } from "@tauri-apps/api/core";

/** 사용자가 직접 넣은 용지다. 카탈로그와 따로 저장한다. */
export interface CustomPaper {
  id: string;
  name: string;
  maker: string;
  /** 평량이다. 단위는 g/m²다. */
  gsm: number;
  /** 한 장의 두께다. 단위는 마이크로미터다. */
  thicknessUm: number;
}

export type CustomPaperInput = Omit<CustomPaper, "id">;

/** 인쇄소별 프리셋이다. 그 인쇄소가 책등에 더하는 여유와 요구하는 도련을 담는다. */
export interface PrinterPreset {
  id: string;
  name: string;
  allowanceMm: number;
  bleedMm: number;
}

export type PrinterPresetInput = Omit<PrinterPreset, "id">;

/**
 * 용지와 평량의 쌍이다. 즐겨찾기와 최근 사용이 쓴다.
 * `paper`는 카탈로그 용지의 식별자이거나 사용자 용지의 `custom:{id}`다. 평량이 없으면 `gsm`은 0이다.
 */
export interface PaperRef {
  paper: string;
  gsm: number;
}

/** 저장한 계산 기록이다. `snapshot`은 저장한 때의 입력과 결과를 담은 JSON이다. */
export interface HistoryEntry {
  id: string;
  title: string;
  spineMm: number;
  snapshot: string;
  favorite: boolean;
  createdAt: string;
}

export interface HistoryInput {
  title: string;
  spineMm: number;
  snapshot: string;
}

export interface SenecaData {
  papers: CustomPaper[];
  presets: PrinterPreset[];
  favorites: PaperRef[];
  /** 최근에 쓴 차례다. */
  recents: PaperRef[];
  /** 새로 저장한 차례다. */
  history: HistoryEntry[];
}

/** 이름의 최대 글자 수와 값의 한도다. Rust와 같다. */
export const MAX_NAME_CHARS = 60;
export const MAX_GSM = 2000;
export const MAX_SNAPSHOT_LENGTH = 16 * 1024;
/** 최근 사용으로 남기는 수다. Rust와 같다. */
export const KEEP_RECENTS = 12;

/** 사용자 용지의 식별자를 `PaperRef.paper`의 값으로 바꾼다. */
export function customPaperKey(id: string): string {
  return `custom:${id}`;
}

/** 세네카 계산기 창을 연다. 이미 열려 있으면 그 창을 앞으로 가져온다. */
export function openSenecaWidget(): Promise<void> {
  return invoke<void>("open_seneca_widget");
}

/** 사용자 용지, 프리셋, 즐겨찾기, 최근 사용, 계산 기록을 한 번에 조회한다. */
export function senecaLoad(): Promise<SenecaData> {
  return invoke<SenecaData>("seneca_load");
}

/** 사용자 용지를 만들거나 고친다. `id`가 `null`이면 새로 만든다. */
export function senecaSavePaper(id: string | null, input: CustomPaperInput): Promise<CustomPaper> {
  return invoke<CustomPaper>("seneca_save_paper", { id, input });
}

/** 사용자 용지를 지운다. 그 용지의 즐겨찾기와 최근 사용도 함께 지워진다. */
export function senecaDeletePaper(id: string): Promise<void> {
  return invoke<void>("seneca_delete_paper", { id });
}

export function senecaSavePreset(id: string | null, input: PrinterPresetInput): Promise<PrinterPreset> {
  return invoke<PrinterPreset>("seneca_save_preset", { id, input });
}

export function senecaDeletePreset(id: string): Promise<void> {
  return invoke<void>("seneca_delete_preset", { id });
}

export function senecaSetFavorite(target: PaperRef, favorite: boolean): Promise<void> {
  return invoke<void>("seneca_set_favorite", { target, favorite });
}

export function senecaTouchRecent(target: PaperRef): Promise<void> {
  return invoke<void>("seneca_touch_recent", { target });
}

export function senecaAddHistory(input: HistoryInput): Promise<HistoryEntry> {
  return invoke<HistoryEntry>("seneca_add_history", { input });
}

export function senecaRenameHistory(id: string, title: string): Promise<void> {
  return invoke<void>("seneca_rename_history", { id, title });
}

export function senecaSetHistoryFavorite(id: string, favorite: boolean): Promise<void> {
  return invoke<void>("seneca_set_history_favorite", { id, favorite });
}

export function senecaDeleteHistory(id: string): Promise<void> {
  return invoke<void>("seneca_delete_history", { id });
}
