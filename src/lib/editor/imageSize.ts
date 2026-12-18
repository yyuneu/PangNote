/** 저장하는 이미지의 긴 변의 한도다. Rust의 `image::MAX_SIDE`와 같은 값이다. */
export const IMAGE_MAX_SIDE = 2560;
/** 받는 파일의 최대 크기다. Rust의 `image::MAX_INPUT_BYTES`와 같은 값이다. */
export const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
/** 받는 이미지의 최대 화소 수다. Rust의 `image::MAX_PIXELS`와 같은 값이다. */
export const IMAGE_MAX_PIXELS = 50_000_000;

export interface ImageSize {
  /** 화면에 보이는 방향의 가로와 세로다. 사진의 회전 정보를 반영한다. */
  width: number;
  height: number;
  /** 화면이 그대로 읽을 수 있는 형식이다. */
  type: "png" | "jpeg" | "gif" | "webp";
}

/** 긴 변이 한도를 넘지 않게 줄인 크기다. Rust의 `image::fit`과 같은 계산이다. */
export function fitImage(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= IMAGE_MAX_SIDE) return { width, height };
  const scale = (side: number): number => Math.max(1, Math.floor((side * IMAGE_MAX_SIDE) / long));
  return { width: scale(width), height: scale(height) };
}

function ascii(bytes: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[at + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function sized(width: number, height: number, type: ImageSize["type"]): ImageSize | null {
  return width > 0 && height > 0 ? { width, height, type } : null;
}

/** JPEG의 EXIF에 적힌 방향(1~8)이다. 없거나 읽지 못하면 1이다. `at`은 APP1 내용의 시작이다. */
function exifOrientation(view: DataView, at: number, length: number): number {
  const end = Math.min(at + length, view.byteLength);
  // "Exif\0\0" 뒤에 TIFF 머리말이 온다.
  if (at + 14 > end || view.getUint32(at) !== 0x45786966 || view.getUint16(at + 4) !== 0) return 1;
  const tiff = at + 6;
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const little = order === 0x4949;
  const first = tiff + view.getUint32(tiff + 4, little);
  if (first + 2 > end) return 1;
  const count = view.getUint16(first, little);
  for (let index = 0; index < count; index += 1) {
    const entry = first + 2 + index * 12;
    if (entry + 12 > end) return 1;
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

function jpegSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let orientation = 1;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    // 채우는 바이트는 건너뛴다.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // 길이가 없는 표시다.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return null;
    // EXIF 뒤에 오는 다른 APP1(XMP)이 읽은 방향을 지우지 않게 한다.
    if (marker === 0xe1 && orientation === 1) orientation = exifOrientation(view, at + 4, length - 2);
    // 크기가 적힌 표시(SOF)다. 허프만 표(C4), 산술 부호(CC), JPG(C8)는 아니다.
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      if (at + 9 > bytes.length) return null;
      const height = view.getUint16(at + 5);
      const width = view.getUint16(at + 7);
      return orientation >= 5 ? sized(height, width, "jpeg") : sized(width, height, "jpeg");
    }
    // 화소가 시작되면 더 읽지 않는다.
    if (marker === 0xda || marker === 0xd9) return null;
    at += 2 + length;
  }
  return null;
}

function webpSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 30) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(bytes, 12, "VP8X")) {
    const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return sized(width, height, "webp");
  }
  if (ascii(bytes, 12, "VP8 ")) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff, "webp");
  }
  if (ascii(bytes, 12, "VP8L")) {
    if (bytes[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    return sized(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff), "webp");
  }
  return null;
}

/**
 * 파일의 머리말만 읽어 이미지의 형식과 크기를 알아낸다. 화소를 풀지 않으므로 큰 이미지에도 빠르고 메모리를 쓰지 않는다.
 * 화면이 그대로 읽을 수 있는 형식(PNG, JPEG, GIF, WebP)만 안다. 모르는 형식은 `null`이다.
 */
export function readImageSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && ascii(bytes, 12, "IHDR")) {
    return sized(view.getUint32(16), view.getUint32(20), "png");
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes);
  if (bytes.length >= 10 && (ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a"))) {
    return sized(view.getUint16(6, true), view.getUint16(8, true), "gif");
  }
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return webpSize(bytes);
  return null;
}
