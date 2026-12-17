/**
 * 세네카(책등 두께) 계산이다. 화면과 저장에 기대지 않는 순수 함수만 둔다.
 *
 * 무선 제본을 기준으로 한다. 내지의 두께는 장수에 한 장의 두께를 곱해 구하고, 여기에 제본 보정값을 더한다.
 * 계산하는 동안에는 반올림하지 않고 2진 소수의 오차만 `settle`로 정리한다. 화면에 보일 때만 `formatMm`으로 소수 둘째 자리에 맞춘다.
 * 값이 비었거나 잘못되면 결과를 내지 않고 어느 칸이 왜 잘못됐는지 돌려준다. `NaN`과 `Infinity`는 결과에 들어가지 않는다.
 */

/** 내지를 찍는 방식이다. 양면은 종이 한 장에 두 쪽, 단면은 한 쪽이 들어간다. */
export type PrintMode = "double" | "single";

/** 받는 값의 한도다. 잘못 누른 큰 수가 화면을 깨지 않게 한다. */
export const MAX_PAGES = 100_000;
export const MAX_THICKNESS_UM = 5_000;
export const MAX_ALLOWANCE_MM = 100;
export const MAX_SIZE_MM = 5_000;

/** 쪽수에 필요한 종이의 장수다. 양면에서 쪽수가 홀수면 마지막 한 장을 더 쓴다. */
export function sheetsForPages(pages: number, mode: PrintMode): number {
  return mode === "double" ? Math.ceil(pages / 2) : pages;
}

/** 같은 용지로 찍는 내지 한 묶음이다. 혼합 내지는 묶음이 여럿이다. */
export interface InteriorGroup {
  mode: PrintMode;
  /** 수량을 세는 단위다. 장수는 면지처럼 쪽수로 세지 않는 종이에 쓴다. 장수면 인쇄 방식을 보지 않는다. */
  unit: "pages" | "sheets";
  /** 쪽수 또는 장수다. 비었으면 `null`이다. */
  count: number | null;
  /** 한 장의 두께다. 단위는 마이크로미터다. 두께를 정하지 못했으면 `null`이다. */
  thicknessUm: number | null;
}

export type IssueReason = "empty" | "invalid" | "tooLarge";

/** 결과를 내지 못한 까닭이다. 묶음의 칸이면 묶음의 순서를 함께 준다. */
export type SpineIssue =
  | { field: "count" | "thickness"; group: number; reason: IssueReason }
  | { field: "allowance"; reason: IssueReason }
  | { field: "groups"; reason: "empty" };

export interface SpineResult {
  /** 묶음마다의 장수와 두께다. 넣은 순서와 같다. */
  groups: { sheets: number; thicknessMm: number }[];
  /** 내지 전체의 장수다. */
  sheets: number;
  /** 내지의 두께다. 단위는 밀리미터다. */
  interiorMm: number;
  /** 제본 보정값이다. */
  allowanceMm: number;
  /** 책등의 두께다. 내지의 두께에 제본 보정값을 더한 값이다. */
  spineMm: number;
}

export type SpineOutcome = { ok: true; result: SpineResult } | { ok: false; issues: SpineIssue[] };

/**
 * 곱과 합에 생긴 2진 소수의 오차를 정리한다. 3.735 + 0.5가 4.234999999999999로 남으면 화면에 4.24가 아니라 4.23으로 보인다.
 * 입력은 μm로 소수 넷째 자리까지 다루므로 mm로 일곱째 자리에 맞추면 넣은 값이 줄지 않는다.
 */
function settle(mm: number): number {
  return roundTo(mm, 7);
}

function isCount(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 1;
}

/** 1 이상의 정수인지 본다. 비었으면 `empty`, 한도를 넘으면 `tooLarge`다. */
function checkCount(value: number | null, max: number): IssueReason | null {
  if (value === null) return "empty";
  if (!isCount(value)) return "invalid";
  return value > max ? "tooLarge" : null;
}

/** 0보다 큰 수인지 본다. */
function checkPositive(value: number | null, max: number): IssueReason | null {
  if (value === null) return "empty";
  if (!Number.isFinite(value) || value <= 0) return "invalid";
  return value > max ? "tooLarge" : null;
}

/** 0 이상의 수인지 본다. */
function checkNonNegative(value: number | null, max: number): IssueReason | null {
  if (value === null) return "empty";
  if (!Number.isFinite(value) || value < 0) return "invalid";
  return value > max ? "tooLarge" : null;
}

/**
 * 책등의 두께를 구한다.
 * 묶음마다 `장수 × 한 장의 두께`를 더해 내지의 두께를 얻고 제본 보정값을 더한다.
 * 한 칸이라도 잘못되면 결과 없이 잘못된 칸을 모두 돌려준다.
 */
export function calculateSpine(groups: InteriorGroup[], allowanceMm: number | null): SpineOutcome {
  const issues: SpineIssue[] = [];
  if (groups.length === 0) issues.push({ field: "groups", reason: "empty" });

  const counted: { sheets: number; thicknessUm: number }[] = [];
  groups.forEach((group, index) => {
    const countIssue = checkCount(group.count, MAX_PAGES);
    if (countIssue) issues.push({ field: "count", group: index, reason: countIssue });
    const thicknessIssue = checkPositive(group.thicknessUm, MAX_THICKNESS_UM);
    if (thicknessIssue) issues.push({ field: "thickness", group: index, reason: thicknessIssue });
    if (countIssue || thicknessIssue) return;
    const count = group.count as number;
    const sheets = group.unit === "sheets" ? count : sheetsForPages(count, group.mode);
    counted.push({ sheets, thicknessUm: group.thicknessUm as number });
  });

  const allowanceIssue = checkNonNegative(allowanceMm, MAX_ALLOWANCE_MM);
  if (allowanceIssue) issues.push({ field: "allowance", reason: allowanceIssue });
  if (issues.length > 0) return { ok: false, issues };

  let sheets = 0;
  let interiorUm = 0;
  for (const group of counted) {
    sheets += group.sheets;
    interiorUm += group.sheets * group.thicknessUm;
  }
  const interiorMm = settle(interiorUm / 1000);
  const allowance = allowanceMm as number;
  return {
    ok: true,
    result: {
      groups: counted.map((group) => ({
        sheets: group.sheets,
        thicknessMm: settle((group.sheets * group.thicknessUm) / 1000),
      })),
      sheets,
      interiorMm,
      allowanceMm: allowance,
      spineMm: settle(interiorMm + allowance),
    },
  };
}

/** 표지를 펼친 작업 크기를 구할 때 넣는 값이다. 길이의 단위는 모두 밀리미터다. */
export interface CoverInput {
  spineMm: number | null;
  /** 판형의 가로와 세로다. 앞표지와 뒷표지의 크기다. */
  trimWidth: number | null;
  trimHeight: number | null;
  /** 날개의 폭이다. 날개가 없으면 0이다. */
  flapFront: number | null;
  flapBack: number | null;
  bleedLeft: number | null;
  bleedRight: number | null;
  bleedTop: number | null;
  bleedBottom: number | null;
}

export type CoverField = Exclude<keyof CoverInput, "spineMm"> | "spine";
export interface CoverIssue {
  field: CoverField;
  reason: IssueReason;
}

export interface CoverResult {
  /** 도련을 뺀 펼침면의 크기다. 뒷날개 + 뒷표지 + 책등 + 앞표지 + 앞날개다. */
  trimmedWidth: number;
  trimmedHeight: number;
  /** 도련을 더한 작업 크기다. */
  width: number;
  height: number;
}

export type CoverOutcome = { ok: true; result: CoverResult } | { ok: false; issues: CoverIssue[] };

/**
 * 표지를 펼친 작업 크기를 구한다.
 * 가로는 `뒷날개 + 뒷표지 + 책등 + 앞표지 + 앞날개 + 좌우 도련`, 세로는 `판형의 세로 + 위아래 도련`이다.
 */
export function coverSize(input: CoverInput): CoverOutcome {
  const issues: CoverIssue[] = [];
  const add = (field: CoverField, reason: IssueReason | null) => {
    if (reason) issues.push({ field, reason });
  };
  add("spine", checkPositive(input.spineMm, MAX_SIZE_MM));
  add("trimWidth", checkPositive(input.trimWidth, MAX_SIZE_MM));
  add("trimHeight", checkPositive(input.trimHeight, MAX_SIZE_MM));
  add("flapFront", checkNonNegative(input.flapFront, MAX_SIZE_MM));
  add("flapBack", checkNonNegative(input.flapBack, MAX_SIZE_MM));
  add("bleedLeft", checkNonNegative(input.bleedLeft, MAX_SIZE_MM));
  add("bleedRight", checkNonNegative(input.bleedRight, MAX_SIZE_MM));
  add("bleedTop", checkNonNegative(input.bleedTop, MAX_SIZE_MM));
  add("bleedBottom", checkNonNegative(input.bleedBottom, MAX_SIZE_MM));
  if (issues.length > 0) return { ok: false, issues };

  const value = input as { [K in keyof CoverInput]: number };
  const trimmedWidth = settle(value.flapBack + value.trimWidth + value.spineMm + value.trimWidth + value.flapFront);
  return {
    ok: true,
    result: {
      trimmedWidth,
      trimmedHeight: value.trimHeight,
      width: settle(trimmedWidth + value.bleedLeft + value.bleedRight),
      height: settle(value.trimHeight + value.bleedTop + value.bleedBottom),
    },
  };
}

/** 입력란의 글자를 읽은 결과다. 비었으면 `empty`, 수가 아니면 `invalid`다. */
export type ParsedNumber = number | "empty" | "invalid";

/**
 * 입력란의 글자를 수로 읽는다. 숫자와 소수점 하나만 받는다.
 * 부호, 쉼표, 지수 표기는 받지 않는다. `1,200`이 1.2인지 1200인지 정할 수 없기 때문이다.
 */
export function parseNumber(text: string): ParsedNumber {
  const trimmed = text.trim();
  if (trimmed === "") return "empty";
  if (!/^(\d+\.?\d*|\.\d+)$/.test(trimmed)) return "invalid";
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : "invalid";
}

/** 읽은 결과를 계산에 넣을 값으로 바꾼다. 비었으면 `null`, 수가 아니면 `NaN`이다. 계산은 `NaN`을 잘못된 값으로 본다. */
export function toInput(parsed: ParsedNumber): number | null {
  if (parsed === "empty") return null;
  return parsed === "invalid" ? Number.NaN : parsed;
}

/**
 * 수를 정해진 소수 자리로 반올림한다. 2진 소수의 오차로 5가 내려가지 않게 십진 지수로 옮겨 반올림한다.
 * 예: 1.005는 1.01이 된다.
 */
export function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const shifted = Number(`${value}e${digits}`);
  if (!Number.isFinite(shifted)) return 0;
  const rounded = Number(`${Math.round(shifted)}e-${digits}`);
  return Number.isFinite(rounded) ? rounded : 0;
}

/** 밀리미터 값을 화면에 보일 글자로 바꾼다. 소수 둘째 자리까지다. */
export function formatMm(value: number): string {
  return roundTo(value, 2).toFixed(2);
}

/**
 * 저장해 둔 수를 입력란에 다시 넣거나 그대로 보일 글자로 바꾼다. 소수 넷째 자리까지 남겨 사용자가 넣은 값이 바뀌지 않게 한다.
 * `formatUm`처럼 첫째 자리로 줄이면 0.25가 0.3이 되어 계산이 달라진다.
 */
export function formatInput(value: number): string {
  return String(roundTo(value, 4));
}

/** 마이크로미터 값을 화면에 보일 글자로 바꾼다. 정수면 소수점을 붙이지 않고, 아니면 소수 첫째 자리까지다. */
export function formatUm(value: number): string {
  const rounded = roundTo(value, 1);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
