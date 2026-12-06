import { describe, expect, it } from "vitest";

import { HELP_ITEMS, SHORTCUT_GROUPS, shortcutGroupsFor } from "./items";

describe("단축키 목록", () => {
  it("사용법 안내에서 버튼에 붙이는 단축키는 모두 단축키 목록에도 있다", () => {
    const listed = new Set(SHORTCUT_GROUPS.flatMap((group) => group.items.map((item) => item.keys)));
    for (const item of HELP_ITEMS) {
      if (item.keys) expect(listed, item.target).toContain(item.keys);
    }
  });

  it("창에서 쓰지 않는 단축키와 빈 묶음은 뺀다", () => {
    const names = (window: "main" | "sticky") =>
      shortcutGroupsFor(window).flatMap((group) => group.items.map((item) => item.name));

    expect(names("main")).toContain("검색");
    expect(names("main")).not.toContain("메모 창 닫기");
    expect(names("sticky")).toContain("메모 창 닫기");
    expect(names("sticky")).not.toContain("검색");
    // 메모 목록 묶음은 메모 관리 창에만 있다.
    expect(shortcutGroupsFor("sticky").map((group) => group.title)).not.toContain("메모 목록");
    expect(shortcutGroupsFor("main").map((group) => group.title)).toContain("메모 목록");
  });

  it("안내 항목의 대상은 서로 다르다", () => {
    const targets = HELP_ITEMS.map((item) => item.target);
    expect(new Set(targets).size).toBe(targets.length);
  });
});
