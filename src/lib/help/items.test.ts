import { describe, expect, it } from "vitest";

import { HELP_ITEMS, SHORTCUT_GROUPS, shortcutGroupsFor, type HelpWindow } from "./items";

const names = (window: HelpWindow) =>
  shortcutGroupsFor(window).flatMap((group) => group.items.map((item) => item.name));
const titles = (window: HelpWindow) => shortcutGroupsFor(window).map((group) => group.title);

describe("단축키 목록", () => {
  it("사용법 안내에서 버튼에 붙이는 단축키는 모두 단축키 목록에도 있다", () => {
    const listed = new Set(SHORTCUT_GROUPS.flatMap((group) => group.items.map((item) => item.keys)));
    for (const item of HELP_ITEMS) {
      if (item.keys) expect(listed, item.target).toContain(item.keys);
    }
  });

  it("창에서 쓰지 않는 단축키와 빈 묶음은 뺀다", () => {
    expect(names("main")).toContain("검색");
    expect(names("main")).not.toContain("메모 창 · 위젯 닫기");
    expect(names("sticky")).toContain("메모 창 · 위젯 닫기");
    expect(names("sticky")).not.toContain("검색");
    // 메모 목록 묶음은 메모 관리 창에만 있다.
    expect(titles("sticky")).not.toContain("메모 목록");
    expect(titles("main")).toContain("메모 목록");
  });

  it("위젯에는 메모의 단축키를 보이지 않고 그 위젯과 창의 단축키만 보인다", () => {
    expect(titles("calendar")).toEqual(["캘린더", "창"]);
    expect(titles("seneca")).toEqual(["세네카 계산기", "창"]);
    expect(names("calendar")).toContain("메모 창 · 위젯 닫기");
    expect(names("seneca")).toContain("사용법");
    // 캘린더의 키는 메모 관리 창의 캘린더 화면에서도 쓴다.
    expect(titles("main")).toContain("캘린더");
    expect(titles("sticky")).not.toContain("캘린더");
  });

  it("단축키의 이름은 모두 다르다", () => {
    const all = SHORTCUT_GROUPS.flatMap((group) => group.items.map((item) => item.name));
    expect(new Set(all).size).toBe(all.length);
  });

  it("안내 항목의 대상은 서로 다르다", () => {
    const targets = HELP_ITEMS.map((item) => item.target);
    expect(new Set(targets).size).toBe(targets.length);
  });
});
