import { beforeEach, describe, expect, it, vi } from "vitest";

const saved = new Map<string, string>();
vi.mock("../ipc/notes", () => ({
  getSetting: vi.fn(async (key: string) => saved.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    saved.set(key, value);
  }),
}));

import { DEFAULT_SHARE, imageShare, parseShare, refreshImageShare, rememberImageWidth, startWidth, widestImage, widthForShare } from "./imageStart";

const room = { body: 400, tallest: 300 };
const wide = { width: 1600, height: 900 };
const tall = { width: 600, height: 3000 };
const small = { width: 120, height: 80 };

beforeEach(async () => {
  saved.clear();
  await refreshImageShare();
});

describe("parseShare", () => {
  it("값이 없거나 숫자가 아니면 기본 크기다", () => {
    expect(parseShare(null)).toBe(DEFAULT_SHARE);
    expect(parseShare("")).toBe(DEFAULT_SHARE);
    expect(parseShare("abc")).toBe(DEFAULT_SHARE);
    expect(parseShare("-1")).toBe(DEFAULT_SHARE);
  });

  it("너무 작으면 올리고 본문 폭에 가까우면 본문 폭으로 본다", () => {
    expect(parseShare("0.01")).toBe(0.1);
    expect(parseShare("0.3")).toBe(0.3);
    expect(parseShare("0.99")).toBe(1);
    expect(parseShare("4")).toBe(1);
  });
});

describe("widthForShare", () => {
  it("본문 폭의 비율만큼이다", () => {
    expect(widthForShare(0.25, room, wide)).toBe(100);
    expect(widthForShare(0.5, room, wide)).toBe(200);
    expect(widthForShare(1, room, wide)).toBe(400);
  });

  it("이미지가 보일 수 있는 폭을 넘지 않는다", () => {
    expect(widestImage(room, tall)).toBe(60);
    expect(widthForShare(0.5, room, tall)).toBe(60);
    expect(widthForShare(1, room, small)).toBe(120);
  });

  it("최솟값보다 작아지지 않는다", () => {
    expect(widthForShare(0.05, room, wide)).toBe(40);
  });
});

describe("startWidth", () => {
  it("처음에는 본문 폭의 절반으로 넣는다", () => {
    expect(startWidth(room, wide)).toBe(200);
  });

  it("그보다 작은 이미지는 줄이지 않는다", () => {
    expect(startWidth(room, small)).toBeNull();
    expect(startWidth(room, tall)).toBeNull();
  });

  it("화면에 그려지지 않았으면 줄이지 않는다", () => {
    expect(startWidth(null, wide)).toBeNull();
  });
});

describe("rememberImageWidth", () => {
  it("정한 크기를 다음 이미지가 따른다", () => {
    rememberImageWidth(100, room, wide);
    expect(imageShare()).toBe(0.25);
    expect(startWidth(room, wide)).toBe(100);
    expect(saved.get("image.share")).toBe("0.25");
  });

  it("원래 크기로 돌리면 다음 이미지도 줄이지 않는다", () => {
    rememberImageWidth(null, room, wide);
    expect(imageShare()).toBe(1);
    expect(startWidth(room, wide)).toBeNull();
  });

  it("본문 폭을 채울 수 없는 이미지의 크기는 기억하지 않는다", () => {
    rememberImageWidth(40, room, tall);
    rememberImageWidth(null, room, small);
    expect(imageShare()).toBe(DEFAULT_SHARE);
    expect(saved.size).toBe(0);
  });

  it("다른 창에서 바꾼 크기를 다시 읽는다", async () => {
    saved.set("image.share", "0.75");
    await refreshImageShare();
    expect(startWidth(room, wide)).toBe(300);
  });
});
