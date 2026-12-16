import { describe, expect, it } from "vitest";

import { resolveAppShortcut } from "./shortcuts";

type Modifiers = Partial<Record<"ctrl" | "meta" | "shift" | "alt", boolean>>;

/** 실제 키보드 입력처럼 물리 키 정보와 글자 값을 모두 가진 입력이다. */
function key(code: string, keyValue: string, modifiers: Modifiers = {}) {
  return {
    code,
    key: keyValue,
    ctrlKey: modifiers.ctrl ?? false,
    metaKey: modifiers.meta ?? false,
    shiftKey: modifiers.shift ?? false,
    altKey: modifiers.alt ?? false,
  };
}

describe("resolveAppShortcut", () => {
  it("Ctrl과 함께 누른 키를 동작으로 바꾼다", () => {
    expect(resolveAppShortcut(key("KeyN", "n", { ctrl: true }))).toBe("new-note");
    expect(resolveAppShortcut(key("KeyS", "s", { ctrl: true }))).toBe("save");
    expect(resolveAppShortcut(key("KeyW", "w", { ctrl: true }))).toBe("close-window");
    expect(resolveAppShortcut(key("Slash", "/", { ctrl: true }))).toBe("help");
  });

  it("한글 입력 상태에서도 물리 키로 판별한다", () => {
    // 한글 입력 상태에서는 글자 값이 한글 자모로 전달된다.
    expect(resolveAppShortcut(key("KeyN", "ㅜ", { ctrl: true }))).toBe("new-note");
    expect(resolveAppShortcut(key("KeyS", "ㄴ", { ctrl: true }))).toBe("save");
    expect(resolveAppShortcut(key("KeyF", "ㄹ", { ctrl: true }))).toBe("find");
    expect(resolveAppShortcut(key("KeyW", "ㅈ", { ctrl: true }))).toBe("close-window");
  });

  it("물리 키 정보가 없는 입력은 글자 값으로 판별한다", () => {
    expect(resolveAppShortcut(key("", "n", { ctrl: true }))).toBe("new-note");
    expect(resolveAppShortcut(key("", "S", { ctrl: true }))).toBe("save");
    expect(resolveAppShortcut(key("", "/", { ctrl: true }))).toBe("help");
    expect(resolveAppShortcut(key("", "F1"))).toBe("help");
    expect(resolveAppShortcut(key("", "x", { ctrl: true }))).toBeNull();
  });

  it("F1은 단독으로 눌렀을 때 사용법을 연다", () => {
    expect(resolveAppShortcut(key("F1", "F1"))).toBe("help");
    expect(resolveAppShortcut(key("F1", "F1", { ctrl: true }))).toBeNull();
    expect(resolveAppShortcut(key("F1", "F1", { shift: true }))).toBeNull();
  });

  it("Ctrl 없이 누른 글자 키는 입력으로 남긴다", () => {
    expect(resolveAppShortcut(key("KeyN", "n"))).toBeNull();
    expect(resolveAppShortcut(key("KeyS", "s"))).toBeNull();
    expect(resolveAppShortcut(key("Slash", "/"))).toBeNull();
  });

  it("Shift나 Alt가 함께 눌린 조합은 편집기의 단축키에 양보한다", () => {
    // Ctrl+Shift+S는 편집기의 취소선, Ctrl+Alt+숫자는 제목이다.
    expect(resolveAppShortcut(key("KeyS", "S", { ctrl: true, shift: true }))).toBeNull();
    expect(resolveAppShortcut(key("KeyN", "n", { ctrl: true, alt: true }))).toBeNull();
  });

  it("관련 없는 키는 무시한다", () => {
    expect(resolveAppShortcut(key("KeyB", "b", { ctrl: true }))).toBeNull();
    expect(resolveAppShortcut(key("Enter", "Enter", { ctrl: true }))).toBeNull();
  });
});
