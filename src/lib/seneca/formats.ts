import { t } from "../i18n";

/**
 * 표지 작업 크기를 구할 때 고르는 판형이다. 크기는 재단한 뒤의 가로와 세로이고 단위는 밀리미터다.
 * B열은 국제 규격(ISO)과 일본 규격(JIS)의 크기가 달라 따로 싣는다. 국내 인쇄소의 B5와 B6은 대개 JIS다.
 */
export interface TrimFormat {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const TRIM_FORMATS: TrimFormat[] = [
  { id: "a4", label: "A4", width: 210, height: 297 },
  { id: "a5", label: "A5", width: 148, height: 210 },
  { id: "a6", label: "A6", width: 105, height: 148 },
  { id: "b5-jis", label: "B5 (JIS)", width: 182, height: 257 },
  { id: "b6-jis", label: "B6 (JIS)", width: 128, height: 182 },
  { id: "b5-iso", label: "B5 (ISO)", width: 176, height: 250 },
  { id: "b6-iso", label: "B6 (ISO)", width: 125, height: 176 },
  { id: "singukpan", label: t("신국판"), width: 152, height: 225 },
  { id: "gukpan", label: t("국판"), width: 148, height: 210 },
  { id: "46pan", label: t("46판"), width: 127, height: 188 },
  { id: "46baepan", label: t("46배판"), width: 188, height: 257 },
  { id: "crown", label: t("크라운판"), width: 176, height: 248 },
  { id: "gukbaepan", label: t("국배판"), width: 210, height: 297 },
];

/** 판형을 직접 넣을 때 쓰는 id다. 목록에는 없다. */
export const CUSTOM_FORMAT = "custom";
export const DEFAULT_FORMAT = "a5";

export function findFormat(id: string): TrimFormat | null {
  return TRIM_FORMATS.find((format) => format.id === id) ?? null;
}

/** 목록에 보일 이름이다. 예: `A5 (148 × 210 mm)`. */
export function formatLabel(format: TrimFormat): string {
  return `${format.label} (${format.width} × ${format.height} mm)`;
}
