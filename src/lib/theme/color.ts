/** 색 계산이다. 테마의 파생 색을 만들고 글자 명암비를 맞추는 데 쓴다. 외부 라이브러리를 쓰지 않는다. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * HEX 색 코드를 검사하고 `#rrggbb` 소문자로 정리한다. `#`은 없어도 되고 세 자리(`#abc`)도 받는다.
 * 올바르지 않으면 `null`이다.
 */
export function normalizeHex(raw: string): string | null {
  const value = raw.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(value)) {
    return `#${[...value].map((c) => c + c).join("")}`;
  }
  return /^[0-9a-f]{6}$/.test(value) ? `#${value}` : null;
}

const CHOSEONG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNGSEONG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const JONGSEONG = " ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";
/** 두벌식 자판에서 HEX에 쓰는 글쇠(a~f)에 놓인 한글 자모다. 겹받침 ㄻ은 ㄹ과 ㅁ을 이어 친 것이다. */
const HEX_KEYS: Record<string, string> = { ㅁ: "a", ㅠ: "b", ㅊ: "c", ㅇ: "d", ㄷ: "e", ㄸ: "e", ㄹ: "f", ㄻ: "fa" };

/**
 * 색 코드 입력 칸에 한글 입력 상태로 친 글자를 같은 글쇠의 영문자로 바꾼다. 그 밖의 글자는 그대로 둔다.
 * 흰색(`ffffff`)을 한글 상태로 치면 "ㄹㄹㄹㄹㄹㄹ"이 되어 색으로 읽히지 않는다.
 */
export function hexKeys(raw: string): string {
  let latin = "";
  for (const char of raw) {
    const code = char.charCodeAt(0) - 0xac00;
    // 글자마디는 첫소리, 가운뎃소리, 끝소리로 풀어서 읽는다.
    const jamo =
      code >= 0 && code < 11172
        ? [CHOSEONG[Math.floor(code / 588)], JUNGSEONG[Math.floor((code % 588) / 28)], JONGSEONG[code % 28].trim()]
        : [char];
    for (const piece of jamo) latin += HEX_KEYS[piece] ?? piece;
  }
  return latin;
}

/** 색 코드 입력 칸에 친 글자를 HEX로 읽는다. 한글 입력 상태로 친 글자도 받는다. 올바르지 않으면 `null`이다. */
export function typedHex(raw: string): string | null {
  return normalizeHex(hexKeys(raw));
}

export function hexToRgb(hex: string): Rgb {
  const value = normalizeHex(hex) ?? "#000000";
  return {
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const part = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** `a`에서 `b` 쪽으로 `amount`(0~1)만큼 섞는다. */
export function mix(a: string, b: string, amount: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex({ r: x.r + (y.r - x.r) * amount, g: x.g + (y.g - x.g) * amount, b: x.b + (y.b - x.b) * amount });
}

/** WCAG의 상대 휘도다. */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG의 명암비다. 1~21이다. */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** 어두운 바탕인지 여부다. 흰 글자가 검은 글자보다 잘 보이면 어둡다고 본다. 그 위의 글자를 밝게 써야 한다. */
export function isDark(hex: string): boolean {
  return contrast("#ffffff", hex) > contrast("#000000", hex);
}

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

export function hexToHsl(hex: string): Hsl {
  const { r, g, b } = hexToRgb(hex);
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
  else if (max === gg) h = (bb - rr) / d + 2;
  else h = (rr - gg) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return rgbToHex({ r: l * 255, g: l * 255, b: l * 255 });
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return rgbToHex({ r: channel(hue + 1 / 3) * 255, g: channel(hue) * 255, b: channel(hue - 1 / 3) * 255 });
}

/**
 * `color`가 `against` 위에서 `ratio` 이상의 명암비를 갖도록 밝기만 조금씩 바꾼다.
 * 바탕이 밝으면 어둡게, 어두우면 밝게 한다. 색상(hue)은 유지한다.
 */
export function ensureContrast(color: string, against: string, ratio: number): string {
  let current = normalizeHex(color) ?? "#000000";
  if (contrast(current, against) >= ratio) return current;
  const darken = !isDark(against);
  const hsl = hexToHsl(current);
  for (let step = 0; step < 40; step++) {
    hsl.l = Math.min(1, Math.max(0, hsl.l + (darken ? -0.025 : 0.025)));
    current = hslToHex(hsl);
    if (contrast(current, against) >= ratio || hsl.l === 0 || hsl.l === 1) break;
  }
  return current;
}

export interface Hsv {
  /** 색상이다. 0~360이다. */
  h: number;
  /** 채도다. 0~1이다. */
  s: number;
  /** 명도다. 0~1이다. */
  v: number;
}

/** 색 선택기가 쓰는 HSV로 바꾼다. 채도가 0이면 색상은 0이다. */
export function hexToHsv(hex: string): Hsv {
  const { r, g, b } = hexToRgb(hex);
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const d = max - Math.min(rr, gg, bb);
  let h = 0;
  if (d !== 0) {
    if (max === rr) h = ((gg - bb) / d + 6) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
  }
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    hue < 1 ? [c, x, 0] : hue < 2 ? [x, c, 0] : hue < 3 ? [0, c, x] : hue < 4 ? [0, x, c] : hue < 5 ? [x, 0, c] : [c, 0, x];
  return rgbToHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 });
}
