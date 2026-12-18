import { describe, expect, it } from "vitest";

import { fitImage, readImageSize } from "./imageSize";

function bytes(...parts: (number[] | string)[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === "string") for (const ch of part) out.push(ch.charCodeAt(0));
    else out.push(...part);
  }
  return new Uint8Array(out);
}

const be16 = (value: number): number[] => [value >> 8, value & 0xff];
const be32 = (value: number): number[] => [value >>> 24, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
const le16 = (value: number): number[] => [value & 0xff, value >> 8];

/** 방향 정보가 든 APP1 조각이다. */
function exif(orientation: number): number[] {
  const tiff = [...bytes("MM"), ...be16(42), ...be32(8), ...be16(1), ...be16(0x0112), ...be16(3), ...be32(1), ...be16(orientation), 0, 0, ...be32(0)];
  const body = [...bytes("Exif"), 0, 0, ...tiff];
  return [0xff, 0xe1, ...be16(body.length + 2), ...body];
}

function jpeg(width: number, height: number, extra: number[] = []): Uint8Array {
  return bytes([0xff, 0xd8], [0xff, 0xe0, ...be16(4), 0, 0], extra, [0xff, 0xc2, ...be16(11), 8, ...be16(height), ...be16(width), 3, 0, 0, 0, 0, 0, 0]);
}

describe("readImageSize", () => {
  it("PNG의 크기를 읽는다", () => {
    const png = bytes([0x89], "PNG\r\n", [0x1a, 0x0a], be32(13), "IHDR", be32(1920), be32(1080), [8, 6, 0, 0, 0]);
    expect(readImageSize(png)).toEqual({ width: 1920, height: 1080, type: "png" });
  });

  it("JPEG의 크기를 읽고 눕혀 찍은 사진은 가로세로를 바꾼다", () => {
    expect(readImageSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000, type: "jpeg" });
    expect(readImageSize(jpeg(4000, 3000, exif(6)))).toEqual({ width: 3000, height: 4000, type: "jpeg" });
    expect(readImageSize(jpeg(4000, 3000, exif(3)))).toEqual({ width: 4000, height: 3000, type: "jpeg" });
    // EXIF 뒤에 XMP가 든 APP1이 와도 읽은 방향이 남는다.
    const xmp = [0xff, 0xe1, 0x00, 0x08, 0x68, 0x74, 0x74, 0x70, 0x3a, 0x2f];
    expect(readImageSize(jpeg(4000, 3000, [...exif(6), ...xmp]))).toEqual({ width: 3000, height: 4000, type: "jpeg" });
  });

  it("GIF와 WebP의 크기를 읽는다", () => {
    expect(readImageSize(bytes("GIF89a", le16(320), le16(200), [0, 0, 0]))).toEqual({ width: 320, height: 200, type: "gif" });
    const vp8x = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8X", [10, 0, 0, 0], [0, 0, 0, 0], [0xff, 0x03, 0], [0xff, 0x01, 0]);
    expect(readImageSize(vp8x)).toEqual({ width: 1024, height: 512, type: "webp" });
    const vp8 = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8 ", [0, 0, 0, 0], [0, 0, 0], [0x9d, 0x01, 0x2a], le16(640), le16(480));
    expect(readImageSize(vp8)).toEqual({ width: 640, height: 480, type: "webp" });
  });

  it("모르는 형식과 잘린 내용은 null이다", () => {
    expect(readImageSize(bytes("BM", [0, 0, 0, 0]))).toBeNull();
    expect(readImageSize(new Uint8Array())).toBeNull();
    expect(readImageSize(bytes([0xff, 0xd8, 0xff]))).toBeNull();
    expect(readImageSize(bytes([0x89], "PNG\r\n", [0x1a, 0x0a]))).toBeNull();
    expect(readImageSize(bytes("just some text, not an image at all"))).toBeNull();
  });
});

describe("fitImage", () => {
  it("긴 변이 한도를 넘으면 비율을 지켜 줄인다", () => {
    expect(fitImage(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitImage(5120, 2880)).toEqual({ width: 2560, height: 1440 });
    expect(fitImage(3000, 6000)).toEqual({ width: 1280, height: 2560 });
    expect(fitImage(100000, 10)).toEqual({ width: 2560, height: 1 });
  });
});
