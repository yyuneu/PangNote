import { describe, expect, it } from "vitest";

import type { TaskbarPolicy } from "../ipc/notes";
import {
  artKey,
  calendarArt,
  calendarTaskbarArt,
  iconTheme,
  mainArt,
  noteArt,
  noteKindArt,
  noteOwnArt,
  noteTaskbarArt,
  senecaArt,
  senecaTaskbarArt,
  taskbarButtons,
  trayArt,
} from "./iconArt";
import { EMPTY_THEME, noteColors, type ThemeSettings } from "./theme";

const CUSTOM: ThemeSettings = { ...EMPTY_THEME, app: { background: "#f1f8f4", accent: "#3f9d6b" } };
/** 기본 설정이다. 메모 창과 캘린더 위젯을 종류별로 따로 표시하고 아이콘을 색에 맞춘다. */
const POLICY: TaskbarPolicy = {
  note: true,
  calendar: true,
  seneca: true,
  grouping: "kind",
  themeIcon: true,
  noteIcon: true,
};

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

  it("앱 테마와 아이콘을 연동하지 않으면 앱 색을 바꿔도 원래 색으로 그린다", () => {
    expect(iconTheme(POLICY, CUSTOM)).toBe(CUSTOM);
    expect(iconTheme(null, CUSTOM)).toBe(CUSTOM);
    const plain = iconTheme({ ...POLICY, themeIcon: false }, CUSTOM);
    expect(mainArt(plain)).toEqual(mainArt(EMPTY_THEME));
    expect(calendarTaskbarArt({ ...POLICY, themeIcon: false }, CUSTOM)).toEqual(calendarArt(EMPTY_THEME));
  });

  it("메모 창 아이콘은 메모 색과 연동하면 그 메모의 색이고 아니면 종류의 아이콘이다", () => {
    const { background, accent } = noteColors(CUSTOM, "butter");
    expect(noteOwnArt(POLICY, CUSTOM, "butter")).toEqual(noteArt(background, accent));
    expect(noteOwnArt(POLICY, CUSTOM, "butter")).not.toEqual(noteOwnArt(POLICY, CUSTOM, "rose"));
    const unlinked = { ...POLICY, noteIcon: false };
    expect(noteOwnArt(unlinked, CUSTOM, "butter")).toEqual(noteKindArt(CUSTOM));
    expect(noteOwnArt(unlinked, CUSTOM, "rose")).toEqual(noteKindArt(CUSTOM));
    // 두 연동을 모두 끄면 테마와 메모 색 어느 쪽에도 맞추지 않는다.
    expect(noteOwnArt({ ...unlinked, themeIcon: false }, CUSTOM, "rose")).toEqual(noteKindArt(EMPTY_THEME));
  });

  it("앱 하나로 묶여 작업표시줄에 나오는 창은 앱 아이콘을 쓴다", () => {
    const grouped: TaskbarPolicy = { ...POLICY, grouping: "app" };
    expect(noteTaskbarArt(grouped, CUSTOM, "butter")).toEqual(mainArt(CUSTOM));
    expect(calendarTaskbarArt(grouped, CUSTOM)).toEqual(mainArt(CUSTOM));
    // 작업표시줄에 나오지 않는 창은 묶이지 않으므로 자신의 아이콘을 쓴다.
    expect(noteTaskbarArt({ ...grouped, note: false }, CUSTOM, "butter")).toEqual(noteOwnArt(grouped, CUSTOM, "butter"));
    expect(calendarTaskbarArt({ ...grouped, calendar: false }, CUSTOM)).toEqual(calendarArt(CUSTOM));
    expect(noteTaskbarArt(POLICY, CUSTOM, "butter")).toEqual(noteOwnArt(POLICY, CUSTOM, "butter"));
    expect(calendarTaskbarArt(POLICY, CUSTOM)).toEqual(calendarArt(CUSTOM));
  });

  it("세네카 계산기 아이콘은 바탕과 기호를 따로 칠하고 앱 색을 따른다", () => {
    const base = senecaArt(EMPTY_THEME);
    expect(base).toHaveLength(2);
    expect(base[0].paint).toEqual({ from: "#a98be0", to: "#855cc7" });
    expect(base[1]).toMatchObject({ paint: "#ffffff", stroke: 17 });

    const themed = senecaArt(CUSTOM);
    expect(themed.map((layer) => layer.d)).toEqual(base.map((layer) => layer.d));
    expect(themed[0].paint).toMatchObject({ to: "#3f9d6b" });
    // 밝은 강조색 위에서는 기호를 어두운 색으로 그린다.
    const bright = senecaArt({ ...EMPTY_THEME, app: { background: "#2c2e33", accent: "#f2e9a0" } });
    expect(bright[1].paint).not.toBe("#ffffff");
  });

  it("세네카 계산기는 메모 관리 창과 하나로 묶일 때만 앱 아이콘을 쓴다", () => {
    const grouped: TaskbarPolicy = { ...POLICY, grouping: "app" };
    expect(senecaTaskbarArt(grouped, CUSTOM)).toEqual(mainArt(CUSTOM));
    expect(senecaTaskbarArt({ ...grouped, seneca: false }, CUSTOM)).toEqual(senecaArt(CUSTOM));
    expect(senecaTaskbarArt(POLICY, CUSTOM)).toEqual(senecaArt(CUSTOM));
    // 앱 테마와 아이콘을 연동하지 않으면 원래 색이다.
    expect(senecaTaskbarArt({ ...POLICY, themeIcon: false }, CUSTOM)).toEqual(senecaArt(EMPTY_THEME));
  });

  it("미리보기의 단추는 표시 방식마다 수가 다르다", () => {
    const ids = (policy: TaskbarPolicy): string[] => taskbarButtons(policy, EMPTY_THEME).map((button) => button.id);
    expect(ids({ ...POLICY, grouping: "app" })).toEqual(["main"]);
    expect(ids(POLICY)).toEqual(["main", "note", "calendar", "seneca"]);
    expect(ids({ ...POLICY, grouping: "window" })).toEqual([
      "main",
      "note-butter",
      "note-rose",
      "note-sky",
      "calendar",
      "seneca",
    ]);
    expect(ids({ ...POLICY, note: false, seneca: false })).toEqual(["main", "calendar"]);
    expect(ids({ ...POLICY, note: false, calendar: false })).toEqual(["main", "seneca"]);
    expect(ids({ ...POLICY, note: false, calendar: false, seneca: false })).toEqual(["main"]);
    expect(taskbarButtons(POLICY, EMPTY_THEME).filter((button) => button.main)).toHaveLength(1);
  });

  it("종류별로 묶은 메모 단추는 새 메모 바로가기처럼 앱 색의 메모 아이콘이다", () => {
    const note = (policy: TaskbarPolicy) => taskbarButtons(policy, CUSTOM).find((button) => button.id === "note");
    expect(note(POLICY)?.layers).toEqual(noteKindArt(CUSTOM));
    // 앱 테마와 아이콘을 연동하지 않으면 바로가기의 기본 아이콘과 같은 원래 색이다.
    expect(note({ ...POLICY, themeIcon: false })?.layers).toEqual(noteKindArt(EMPTY_THEME));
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
