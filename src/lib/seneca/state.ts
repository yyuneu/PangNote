/**
 * 세네카 계산기 화면의 입력이다. 화면과 저장에 기대지 않는 순수 함수만 둔다.
 *
 * 입력란의 글자를 그대로 들고 있는다. 수로 바꾸는 일과 계산은 `engine.ts`가 한다.
 * 묶음에는 용지의 이름과 두께를 고른 때의 값으로 함께 담는다. 저장한 기록을 다시 불러오거나
 * 카탈로그가 바뀌어도 그때의 값으로 같은 결과가 나온다. 카탈로그는 용지를 고를 때에만 읽는다.
 */
import { t } from "../i18n";
import type { CustomPaper, PaperRef } from "../ipc/seneca";
import {
  defaultValue,
  findPaper,
  findPrinter,
  findWeight,
  SOURCES,
  sourceOf,
  type CatalogPaper,
  type CatalogWeight,
  type PrinterBasis,
  type SourceId,
} from "./catalog";
import {
  calculateSpine,
  coverSize,
  formatInput,
  formatMm,
  parseNumber,
  toInput,
  type CoverInput,
  type CoverOutcome,
  type InteriorGroup,
  type PrintMode,
  type SpineOutcome,
} from "./engine";
import { CUSTOM_FORMAT, DEFAULT_FORMAT, findFormat } from "./formats";

/** 설정 표에서 마지막 입력을 저장하는 키다. */
export const STATE_KEY = "seneca.state";
/** 혼합 내지의 최대 묶음 수다. 설정 값 하나의 크기 한도 안에 들어가게 한다. */
export const MAX_GROUPS = 8;
/** 입력란 하나에 담는 글자 수의 한도다. */
const MAX_INPUT_CHARS = 12;
const MAX_NAME_CHARS = 60;

/** 두께를 정한 방식이다. `null`은 카탈로그의 기본값, 출처의 식별자는 고른 출처, `user`는 직접 넣은 값이다. */
export type ThicknessSource = SourceId | "user" | null;

/** 같은 용지로 찍는 내지 한 묶음의 입력이다. */
export interface GroupState {
  /** 카탈로그 용지의 식별자이거나 사용자 용지의 `custom:{id}`다. 용지를 고르지 않았으면 `null`이다. */
  paper: string | null;
  /** 고른 때의 용지 이름이다. */
  name: string;
  /** 평량이다. 평량을 확인하지 못한 용지는 `null`이다. */
  gsm: number | null;
  source: ThicknessSource;
  /** 한 장의 두께 입력란의 글자다. 단위는 마이크로미터다. */
  thickness: string;
  mode: PrintMode;
  unit: "pages" | "sheets";
  /** 쪽수 또는 장수 입력란의 글자다. */
  count: string;
}

export interface CoverState {
  /** 표지 작업 크기 영역을 펼쳤는지다. */
  open: boolean;
  /** 판형의 식별자다. 직접 넣으면 `custom`이다. */
  format: string;
  /** 직접 넣는 판형의 가로와 세로다. */
  width: string;
  height: string;
  /** 네 변에 같이 주는 도련이다. */
  bleed: string;
  /** 작업 크기에 도련을 더하는지다. 끄면 도련 없는 크기를 내고, 넣어 둔 도련 값은 그대로 둔다. */
  bleedIncluded: boolean;
  flaps: boolean;
  /** 앞뒤 날개의 폭이다. */
  flap: string;
}

export interface CalcState {
  /** 내지의 묶음이다. 하나 이상이다. 혼합 내지가 아니면 첫 묶음만 계산한다. */
  groups: GroupState[];
  mixed: boolean;
  /** 제본 보정값 입력란의 글자다. 단위는 밀리미터다. */
  allowance: string;
  cover: CoverState;
  /** 기준으로 고른 인쇄소의 식별자다. 고르지 않았으면 `null`이며 제지사, 유통사, 인쇄소의 순서로 기본값을 고른다. */
  basis: string | null;
}

/** 처음 열었을 때 고른 용지다. 내지에 가장 흔히 쓰는 백색모조지 80g이다. */
const FIRST_PAPER = "mojo-white";
const FIRST_GSM = 80;

export function emptyGroup(): GroupState {
  return { paper: null, name: "", gsm: null, source: null, thickness: "", mode: "double", unit: "pages", count: "" };
}

export function defaultCover(): CoverState {
  return { open: false, format: DEFAULT_FORMAT, width: "", height: "", bleed: "3", bleedIncluded: true, flaps: false, flap: "90" };
}

export function defaultState(): CalcState {
  const first = pickCatalog(emptyGroup(), FIRST_PAPER, FIRST_GSM);
  return { groups: [{ ...first, count: "" }], mixed: false, allowance: "0", cover: defaultCover(), basis: null };
}

/** 사용자 용지를 가리키는 값인지 본다. */
export function customPaperId(paper: string | null): string | null {
  return paper?.startsWith("custom:") ? paper.slice("custom:".length) : null;
}

/**
 * 즐겨찾기에서 같은 용지인지 본다. 카탈로그 용지는 평량마다 따로 본다.
 * 사용자 용지는 평량이 하나이므로 보지 않는다. 평량을 고치기 전의 기록을 불러오면 묶음에 옛 평량이 남아 있다.
 */
export function sameFavorite(first: PaperRef, second: PaperRef): boolean {
  return first.paper === second.paper && (first.gsm === second.gsm || customPaperId(first.paper) !== null);
}

/** 목록에 한 줄로 보일 용지만 남긴다. 옛 평량과 새 평량으로 함께 저장된 사용자 용지가 있으면 앞의 것만 남는다. */
export function uniqueRefs(refs: readonly PaperRef[]): PaperRef[] {
  return refs.filter((ref, at) => refs.findIndex((item) => sameFavorite(item, ref)) === at);
}

/**
 * 묶음에 카탈로그의 용지와 평량을 고른다. 두께는 기본값으로 채운다.
 * 평량을 주지 않았거나 그 용지에 없는 평량이면 지금 평량에 가장 가까운 평량을 고른다.
 * 두께를 확인하지 못한 평량이면 두께를 비운다. 사용자가 직접 넣어야 한다.
 * 기준 인쇄소를 주면 그 인쇄소의 값이 기본값이다.
 */
export function pickCatalog(
  group: GroupState,
  paperId: string,
  gsm: number | null = null,
  basis: PrinterBasis | null = null,
): GroupState {
  const paper = findPaper(paperId);
  if (!paper) return group;
  const weight = chooseWeight(paper, gsm ?? group.gsm, basis);
  const value = weight ? defaultValue(weight, basis) : null;
  return {
    ...group,
    paper: paper.id,
    name: paper.name,
    gsm: weight?.gsm ?? null,
    source: null,
    thickness: value ? formatInput(value.um) : "",
  };
}

/** 용지의 평량 가운데 바라는 평량과 가장 가까운 것을 고른다. 바라는 평량이 없으면 두께를 아는 첫 평량이다. */
function chooseWeight(paper: CatalogPaper, wanted: number | null, basis: PrinterBasis | null): CatalogWeight | null {
  if (paper.weights.length === 0) return null;
  if (wanted === null) return paper.weights.find((weight) => defaultValue(weight, basis) !== null) ?? paper.weights[0];
  return paper.weights.reduce((best, weight) =>
    Math.abs(weight.gsm - wanted) < Math.abs(best.gsm - wanted) ? weight : best,
  );
}

/** 묶음에 사용자 용지를 고른다. 두께는 그 용지에 넣어 둔 값이다. */
export function pickCustom(group: GroupState, paper: CustomPaper): GroupState {
  return {
    ...group,
    paper: `custom:${paper.id}`,
    name: paper.name,
    gsm: paper.gsm,
    source: null,
    thickness: formatInput(paper.thicknessUm),
  };
}

/** 용지를 고르는 판에서 고른 것이다. 평량이 `null`이면 지금 평량에 가장 가까운 평량을 고른다. */
export type PaperPick =
  | { kind: "catalog"; paper: string; gsm: number | null }
  | { kind: "custom"; paper: CustomPaper }
  /** 용지를 고르지 않고 두께만 넣는다. */
  | { kind: "none" };

/** 고른 용지를 묶음에 넣는다. 용지를 고르지 않으면 넣어 둔 두께는 직접 넣은 값으로 남는다. */
export function applyPick(group: GroupState, pick: PaperPick, basis: PrinterBasis | null = null): GroupState {
  if (pick.kind === "catalog") return pickCatalog(group, pick.paper, pick.gsm, basis);
  if (pick.kind === "custom") return pickCustom(group, pick.paper);
  return { ...group, paper: null, name: "", gsm: null, source: group.thickness.trim() === "" ? null : "user" };
}

/** 두께를 직접 넣는다. 그 계산에는 이 값이 카탈로그의 값보다 먼저다. */
export function typeThickness(group: GroupState, text: string): GroupState {
  return { ...group, source: "user", thickness: text.slice(0, MAX_INPUT_CHARS) };
}

/** 출처 한 곳의 값을 고른다. 그 평량에 그 출처의 값이 없으면 그대로 둔다. */
export function pickSource(group: GroupState, source: SourceId): GroupState {
  const entry = catalogWeight(group)?.values.find((value) => value.source === source);
  if (!entry) return group;
  return { ...group, source, thickness: formatInput(entry.um) };
}

/** 묶음이 가리키는 카탈로그의 평량이다. 사용자 용지이거나 카탈로그에 없으면 `null`이다. */
export function catalogWeight(group: GroupState): CatalogWeight | null {
  if (group.paper === null || group.gsm === null) return null;
  const paper = findPaper(group.paper);
  return paper ? findWeight(paper, group.gsm) : null;
}

/**
 * 묶음의 기본 두께다. 카탈로그 용지는 기본 출처의 값, 사용자 용지는 넣어 둔 값이다.
 * 기준 인쇄소를 주면 카탈로그 용지는 그 인쇄소의 값이 먼저다. 확인한 두께가 없으면 `null`이다.
 */
export function defaultThickness(
  group: GroupState,
  customPapers: readonly CustomPaper[],
  basis: PrinterBasis | null = null,
): number | null {
  const customId = customPaperId(group.paper);
  if (customId !== null) return customPapers.find((paper) => paper.id === customId)?.thicknessUm ?? null;
  const weight = catalogWeight(group);
  return weight ? (defaultValue(weight, basis)?.um ?? null) : null;
}

/** 두께를 기본값으로 되돌린다. 기본값이 없으면 입력란을 비운다. */
export function restoreThickness(
  group: GroupState,
  customPapers: readonly CustomPaper[],
  basis: PrinterBasis | null = null,
): GroupState {
  const um = defaultThickness(group, customPapers, basis);
  return { ...group, source: null, thickness: um === null ? "" : formatInput(um) };
}

/** 묶음의 두께가 어디에서 온 값인지다. 화면의 표시와 계산 내역에 쓴다. */
export type ThicknessOrigin =
  | { kind: "default"; source: SourceId | null }
  | { kind: "source"; source: SourceId }
  | { kind: "user" }
  | { kind: "none" };

/**
 * 두께의 출처를 입력란의 값으로 다시 확인한다. 저장된 표시만 믿지 않는다.
 * 카탈로그가 바뀌어 저장된 값이 기본값과 달라졌으면 직접 넣은 값으로 본다.
 */
/** 입력란에 다시 적었을 때 같은 글자가 되는 두 값인지 본다. */
function sameNumber(first: number, second: number): boolean {
  return formatInput(first) === formatInput(second);
}

export function thicknessOrigin(
  group: GroupState,
  customPapers: readonly CustomPaper[],
  basis: PrinterBasis | null = null,
): ThicknessOrigin {
  const parsed = parseNumber(group.thickness);
  if (parsed === "empty") return { kind: "none" };
  if (parsed === "invalid" || group.source === "user") return { kind: "user" };
  const weight = catalogWeight(group);
  if (group.source !== null) {
    const entry = weight?.values.find((value) => value.source === group.source);
    return entry && sameNumber(entry.um, parsed) ? { kind: "source", source: entry.source } : { kind: "user" };
  }
  const fallback = defaultThickness(group, customPapers, basis);
  if (fallback === null || !sameNumber(fallback, parsed)) return { kind: "user" };
  return { kind: "default", source: weight ? (defaultValue(weight, basis)?.source ?? null) : null };
}

/** 계산에 쓰는 묶음 가운데 추정값을 두께로 쓰는 묶음이 있는지 본다. 결과 옆과 계산 내역에 알린다. */
export function usesEstimate(state: CalcState, customPapers: readonly CustomPaper[]): boolean {
  const basis = findPrinter(state.basis);
  return activeGroups(state).some((group) => {
    const origin = thicknessOrigin(group, customPapers, basis);
    return (origin.kind === "default" || origin.kind === "source") && origin.source === "estimate";
  });
}

/**
 * 기준 인쇄소를 바꾼다. `null`이면 기준을 푼다.
 * 기본값을 쓰던 묶음의 두께는 새 기준의 기본값으로 바꾼다. 직접 넣은 두께와 따로 고른 출처는 그대로 둔다.
 * 인쇄소가 안내한 제본 보정과 도련이 있으면 함께 넣는다. 안내를 확인하지 못한 값은 바꾸지 않는다.
 */
export function applyBasis(state: CalcState, basisId: string | null, customPapers: readonly CustomPaper[]): CalcState {
  const before = findPrinter(state.basis);
  const next = findPrinter(basisId);
  const groups = state.groups.map((group) =>
    customPaperId(group.paper) === null && thicknessOrigin(group, customPapers, before).kind === "default"
      ? restoreThickness(group, customPapers, next)
      : group,
  );
  return {
    ...state,
    groups,
    basis: next?.id ?? null,
    allowance: next && next.allowanceMm !== null ? formatInput(next.allowanceMm) : state.allowance,
    cover: next && next.bleedMm !== null ? { ...state.cover, bleed: formatInput(next.bleedMm) } : state.cover,
  };
}

/**
 * 혼합 내지를 켜고 끈다. 끄면 첫 묶음은 쪽수로 센다.
 * 장수로 세는 칸은 혼합 내지에만 있으므로, 그대로 두면 화면에는 쪽수라고 적힌 채 장수로 계산한다.
 */
export function withMixed(state: CalcState, mixed: boolean): CalcState {
  if (mixed || state.groups[0].unit === "pages") return { ...state, mixed };
  const [first, ...rest] = state.groups;
  return { ...state, mixed, groups: [{ ...first, unit: "pages" }, ...rest] };
}

/** 계산에 넣을 내지의 묶음이다. 혼합 내지가 아니면 첫 묶음만 쓴다. */
export function activeGroups(state: CalcState): GroupState[] {
  return state.mixed ? state.groups : state.groups.slice(0, 1);
}

function engineGroup(group: GroupState): InteriorGroup {
  return {
    mode: group.mode,
    unit: group.unit,
    count: toInput(parseNumber(group.count)),
    thicknessUm: toInput(parseNumber(group.thickness)),
  };
}

export function coverInput(cover: CoverState, spineMm: number | null): CoverInput {
  const format = cover.format === CUSTOM_FORMAT ? null : findFormat(cover.format);
  const bleed = cover.bleedIncluded ? toInput(parseNumber(cover.bleed)) : 0;
  const flap = cover.flaps ? toInput(parseNumber(cover.flap)) : 0;
  return {
    spineMm,
    trimWidth: format ? format.width : toInput(parseNumber(cover.width)),
    trimHeight: format ? format.height : toInput(parseNumber(cover.height)),
    flapFront: flap,
    flapBack: flap,
    bleedLeft: bleed,
    bleedRight: bleed,
    bleedTop: bleed,
    bleedBottom: bleed,
  };
}

export interface Computed {
  spine: SpineOutcome;
  cover: CoverOutcome;
}

/** 입력에서 책등의 두께와 표지 작업 크기를 구한다. */
export function compute(state: CalcState): Computed {
  const spine = calculateSpine(activeGroups(state).map(engineGroup), toInput(parseNumber(state.allowance)));
  const cover = coverSize(coverInput(state.cover, spine.ok ? spine.result.spineMm : null));
  return { spine, cover };
}

/** 입력란의 글자를 수로 읽어 다시 적는다. `95.`처럼 덜 친 글자를 다듬는다. 읽을 수 없으면 그대로 둔다. */
function numberText(input: string): string {
  const parsed = parseNumber(input);
  return typeof parsed === "number" ? String(parsed) : input.trim();
}

/** 평량을 적는다. 예: `80g`. 영어 화면에서는 `80 gsm`이다. */
export function gsmLabel(gsm: number): string {
  return t("{0}g|평량", formatInput(gsm));
}

/** 묶음에 고른 용지의 이름이다. 고르지 않았으면 직접 입력했다고 적는다. */
function paperName(group: GroupState): string {
  return group.name.trim() === "" ? t("직접 입력한 용지") : group.name;
}

/** 묶음에 고른 용지를 한 줄로 적는다. 예: `백색모조지 80g`. */
export function paperLabel(group: GroupState, name = paperName(group)): string {
  return group.gsm === null ? name : `${name} ${gsmLabel(group.gsm)}`;
}

/** 묶음의 수량을 한 줄로 적는다. 예: `240쪽(양면)`, `2장`. */
export function countLabel(group: GroupState): string {
  const count = numberText(group.count);
  if (group.unit === "sheets") return t("{0}장", count);
  return t("{0}쪽({1})", count, group.mode === "double" ? t("양면") : t("단면"));
}

/** 이름의 길이 한도에 맞춘다. 넘으면 끝을 줄임표로 바꾼다. 저장소는 한도를 넘는 이름을 받지 않는다. */
function clipName(title: string): string {
  const chars = Array.from(title);
  return chars.length > MAX_NAME_CHARS ? `${chars.slice(0, MAX_NAME_CHARS - 1).join("")}…` : title;
}

/** 용지의 이름이 길어 한도를 넘으면 용지의 이름만 줄여, 뒤에 적는 평량과 수량이 잘리지 않게 한다. */
function fitTitle(name: string, build: (name: string) => string): string {
  const over = Array.from(build(name)).length - MAX_NAME_CHARS;
  if (over <= 0) return build(name);
  const chars = Array.from(name);
  return clipName(build(`${chars.slice(0, Math.max(0, chars.length - over - 1)).join("").trimEnd()}…`));
}

/** 계산 기록의 제목이다. 예: `백색모조지 80g · 240쪽`, `백색모조지 80g 외 2종 · 248장`. */
export function historyTitle(state: CalcState, sheets: number): string {
  const groups = activeGroups(state);
  const first = groups[0];
  if (groups.length === 1) {
    const count = numberText(first.count);
    const amount = first.unit === "sheets" ? t("{0}장", count) : t("{0}쪽", count);
    return fitTitle(paperName(first), (name) => `${paperLabel(first, name)} · ${amount}`);
  }
  return fitTitle(paperName(first), (name) =>
    t("{0} 외 {1}종 · {2}장", paperLabel(first, name), groups.length - 1, sheets),
  );
}

function originLabel(group: GroupState, customPapers: readonly CustomPaper[], basis: PrinterBasis | null): string {
  const origin = thicknessOrigin(group, customPapers, basis);
  if (origin.kind === "user" || origin.kind === "none") return t("직접 입력");
  if (origin.source !== null) return sourceOf(origin.source).name;
  return customPaperId(group.paper) !== null ? t("사용자 지정 용지") : t("직접 입력");
}

/** 표지의 판형을 한 줄로 적는다. 예: `A5 148 × 210 mm`. */
function formatLine(cover: CoverState, input: CoverInput): string {
  const format = cover.format === CUSTOM_FORMAT ? null : findFormat(cover.format);
  const size = `${formatInput(input.trimWidth ?? 0)} × ${formatInput(input.trimHeight ?? 0)} mm`;
  return format ? `${format.label} ${size}` : t("직접 입력 {0}", size);
}

/**
 * 계산 내역을 글로 적는다. 복사하거나 메모에 넣는다. 결과를 내지 못했으면 `null`이다.
 * 표지 작업 크기는 그 영역을 펼쳐 두었고 크기가 구해졌을 때만 적는다.
 */
export function reportLines(state: CalcState, customPapers: readonly CustomPaper[]): string[] | null {
  const { spine, cover } = compute(state);
  if (!spine.ok) return null;
  const groups = activeGroups(state);
  const result = spine.result;
  const basis = findPrinter(state.basis);
  const lines = [t("세네카 계산"), t("예상 책등 두께: {0} mm", formatMm(result.spineMm))];
  if (basis) lines.push(t("기준 인쇄소: {0}", basis.name));
  groups.forEach((group, index) => {
    const part = result.groups[index];
    const head = groups.length > 1 ? t("내지 {0}", index + 1) : t("내지");
    const sheets = group.unit === "pages" ? t(", {0}장", part.sheets) : "";
    lines.push(
      t("{0}: {1} · {2}{3} · 장당 {4} μm({5}) → {6} mm", head, paperLabel(group), countLabel(group), sheets, numberText(group.thickness), originLabel(group, customPapers, basis), formatMm(part.thicknessMm)),
    );
  });
  if (groups.length > 1) lines.push(t("내지 합계: {0}장 · {1} mm", result.sheets, formatMm(result.interiorMm)));
  lines.push(t("제본 보정: {0} mm", formatMm(result.allowanceMm)));
  if (state.cover.open && cover.ok) {
    const input = coverInput(state.cover, result.spineMm);
    const flap = state.cover.flaps ? t("날개 {0} mm", formatInput(input.flapFront ?? 0)) : t("날개 없음");
    const bleed = state.cover.bleedIncluded ? t("도련 {0} mm", formatInput(input.bleedLeft ?? 0)) : t("도련 제외");
    lines.push(
      t("표지 작업 크기: {0} × {1} mm ({2}, {3}, {4})", formatMm(cover.result.width), formatMm(cover.result.height), formatLine(state.cover, input), bleed, flap),
    );
  }
  if (usesEstimate(state, customPapers)) {
    lines.push(t("추정한 두께로 계산했어요. 출처에서 확인한 값이 아니니 인쇄소에서 받은 두께로 다시 계산하세요."));
  }
  lines.push(t("계산값은 참고용이에요. 제작 전 인쇄소에 최종 두께를 확인하세요."));
  return lines;
}

function text(value: unknown, fallback: string, max = MAX_INPUT_CHARS): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

function parseGroup(raw: unknown): GroupState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const base = emptyGroup();
  const paper = typeof value.paper === "string" && /^[a-z0-9:-]{1,80}$/i.test(value.paper) ? value.paper : null;
  const gsm = typeof value.gsm === "number" && Number.isFinite(value.gsm) && value.gsm > 0 ? value.gsm : null;
  const source =
    value.source === "user" || SOURCES.some((item) => item.id === value.source) ? (value.source as ThicknessSource) : null;
  return {
    paper,
    // 카탈로그의 용지는 지금 언어의 이름을 쓴다. 저장한 뒤에 언어를 바꿨을 수 있다.
    name: (paper && findPaper(paper)?.name) || text(value.name, "", MAX_NAME_CHARS),
    gsm,
    source,
    thickness: text(value.thickness, base.thickness),
    mode: value.mode === "single" ? "single" : "double",
    unit: value.unit === "sheets" ? "sheets" : "pages",
    count: text(value.count, base.count),
  };
}

function parseCover(raw: unknown): CoverState {
  const base = defaultCover();
  if (typeof raw !== "object" || raw === null) return base;
  const value = raw as Record<string, unknown>;
  const format =
    typeof value.format === "string" && (value.format === CUSTOM_FORMAT || findFormat(value.format) !== null)
      ? value.format
      : base.format;
  return {
    open: value.open === true,
    format,
    width: text(value.width, base.width),
    height: text(value.height, base.height),
    bleed: text(value.bleed, base.bleed),
    // 이 값이 없던 때에 저장한 상태는 도련을 더한다.
    bleedIncluded: value.bleedIncluded !== false,
    flaps: value.flaps === true,
    flap: text(value.flap, base.flap),
  };
}

/** 읽은 값을 입력으로 바꾼다. 묶음이 하나도 없으면 `null`이다. 깨진 항목은 기본값을 쓴다. */
function toState(raw: unknown): CalcState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const groups = (Array.isArray(value.groups) ? value.groups : [])
    .slice(0, MAX_GROUPS)
    .map(parseGroup)
    .filter((group): group is GroupState => group !== null);
  if (groups.length === 0) return null;
  const state: CalcState = {
    groups,
    mixed: false,
    allowance: text(value.allowance, "0"),
    cover: parseCover(value.cover),
    basis: typeof value.basis === "string" ? (findPrinter(value.basis)?.id ?? null) : null,
  };
  return withMixed(state, value.mixed === true && groups.length > 1);
}

/** 저장된 마지막 입력을 읽는다. 없거나 깨졌으면 처음 상태다. */
export function parseState(json: string | null): CalcState {
  if (!json) return defaultState();
  try {
    return toState(JSON.parse(json)) ?? defaultState();
  } catch {
    return defaultState();
  }
}

export function serializeState(state: CalcState): string {
  return JSON.stringify({ ...state, groups: state.groups.slice(0, MAX_GROUPS) });
}

/** 계산 기록에 남기는 내용의 판이다. 모양이 바뀌면 올린다. */
const SNAPSHOT_VERSION = 1;

/**
 * 계산 기록에 남길 내용을 만든다. 그때의 입력을 그대로 담으므로 다시 불러와도 카탈로그에서 값을 새로 읽지 않는다.
 * 결과를 내지 못한 입력은 기록하지 않으므로 `null`이다.
 */
export function makeSnapshot(state: CalcState): { title: string; spineMm: number; snapshot: string } | null {
  const { spine } = compute(state);
  if (!spine.ok) return null;
  // 혼합 내지를 끈 채 저장하면 계산에 쓰지 않은 묶음은 남기지 않는다.
  const kept: CalcState = { ...state, groups: activeGroups(state) };
  return {
    title: historyTitle(state, spine.result.sheets),
    spineMm: spine.result.spineMm,
    snapshot: JSON.stringify({ version: SNAPSHOT_VERSION, state: kept }),
  };
}

/** 계산 기록의 내용에서 입력을 읽는다. 읽을 수 없으면 `null`이다. */
export function readSnapshot(json: string): CalcState | null {
  try {
    const raw = JSON.parse(json) as Record<string, unknown> | null;
    if (typeof raw !== "object" || raw === null || raw.version !== SNAPSHOT_VERSION) return null;
    return toState(raw.state);
  } catch {
    return null;
  }
}
