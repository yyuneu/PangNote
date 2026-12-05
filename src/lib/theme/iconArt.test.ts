import { describe, expect, it } from "vitest";

import { artKey, calendarArt, mainArt, noteArt, noteKindArt, trayArt } from "./iconArt";
import { EMPTY_THEME, type ThemeSettings } from "./theme";

const CUSTOM: ThemeSettings = { ...EMPTY_THEME, app: { background: "#f1f8f4", accent: "#3f9d6b" } };

describe("아이콘의 모양과 색", () => {
  it("앱 색을 바꾸지 않으면 앱 아이콘을 원래 색으로 만든다", () => {
    const layers = mainArt(EMPTY_THEME);
    expect(layers.map((layer) => layer.paint)).toEqual([
      { from: "#cdbbe6", to: "#a58ccb" },
      "#fcf9ff",
      "#dfd1f0",
      "#a58bcb",
    ]);
  });

  it("앱 색을 바꾸면 층마다 그 색에서 만든 색을 쓰고 모양은 그대로다", () => {
    const base = mainArt(EMPTY_THEME);
    const layers = mainArt(CUSTOM);
    expect(layers.map((layer) => layer.d)).toEqual(base.map((layer) => layer.d));
    expect(layers[0].paint).toMatchObject({ to: "#3f9d6b" });
    expect(layers[3].paint).toBe("#3f9d6b");
    expect(layers[1].paint).not.toBe(base[1].paint);
  });

  it("메모 창 아이콘은 종이, 접힌 모서리, 선을 따로 칠한다", () => {
    const layers = noteArt("#fff3c4", "#c99a2e");
    expect(layers).toHaveLength(3);
    expect(layers[0].paint).toBe("#fff3c4");
    expect(new Set(layers.map((layer) => layer.paint)).size).toBe(3);
    expect(layers[2].stroke).toBeGreaterThan(0);
  });

  it("캘린더 위젯 아이콘은 앱 색을 바꾸지 않으면 원래 색으로 만든다", () => {
    expect(calendarArt(EMPTY_THEME).map((layer) => layer.paint)).toEqual([
      "#dccff7",
      "#ffffff",
      "#855cc7",
      "#ffffff",
      "#e8dbfa",
      "#ba9bea",
    ]);
  });

  it("캘린더 위젯 아이콘은 앱 색을 바꾸면 머리띠를 그 강조색으로 칠하고 모양은 그대로다", () => {
    const base = calendarArt(EMPTY_THEME);
    const layers = calendarArt(CUSTOM);
    expect(layers.map((layer) => layer.d)).toEqual(base.map((layer) => layer.d));
    expect(layers[2].paint).toBe("#3f9d6b");
    expect(layers[0].paint).not.toBe(base[0].paint);
    expect(layers[5].stroke).toBe(12);
  });

  it("종류를 나타내는 메모 창 아이콘은 메모 색이 아니라 앱 색을 따른다", () => {
    expect(noteKindArt(EMPTY_THEME)).toEqual(noteKindArt(EMPTY_THEME));
    expect(noteKindArt(CUSTOM)).not.toEqual(noteKindArt(EMPTY_THEME));
    expect(noteKindArt(CUSTOM).map((layer) => layer.d)).toEqual(noteArt("#ffffff", "#000000").map((layer) => layer.d));
  });

  it("알림 영역 아이콘은 한 가지 색이고 안쪽을 비운다", () => {
    expect(trayArt("#9b7edb")).toEqual([expect.objectContaining({ paint: "#9b7edb", rule: "evenodd" })]);
  });

  it("색과 크기가 같으면 비교 값이 같고 하나라도 다르면 다르다", () => {
    const key = artKey(noteArt("#fff3c4", "#c99a2e"), 64);
    expect(artKey(noteArt("#fff3c4", "#c99a2e"), 64)).toBe(key);
    expect(artKey(noteArt("#fff3c4", "#c99a2e"), 96)).not.toBe(key);
    expect(artKey(noteArt("#fff3c5", "#c99a2e"), 64)).not.toBe(key);
    expect(artKey(mainArt(EMPTY_THEME), 64)).not.toBe(key);
  });
});
