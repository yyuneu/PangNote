import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setSetting = vi.hoisted(() => vi.fn(async (_key: string, _value: string) => {}));
vi.mock("../ipc/notes", () => ({ getSetting: vi.fn(async () => null), setSetting }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));

import { applyMotion, motionEnabled, onMotionChange, parseMotion, saveMotion } from "./preference";
import { prefersReducedMotion } from "./prefersReducedMotion";

describe("움직임 설정", () => {
  let reduced = false;

  beforeEach(() => {
    reduced = false;
    setSetting.mockClear();
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  });

  afterEach(() => {
    delete document.documentElement.dataset.motion;
    vi.unstubAllGlobals();
  });

  it("모르는 값은 Windows를 따른다", () => {
    expect(parseMotion("on")).toBe("on");
    expect(parseMotion("off")).toBe("off");
    for (const value of [null, undefined, "", "1"]) expect(parseMotion(value)).toBeNull();
  });

  it("고르지 않으면 Windows를 따른다", () => {
    applyMotion(null);
    expect(prefersReducedMotion()).toBe(false);
    reduced = true;
    applyMotion(null);
    expect(prefersReducedMotion()).toBe(true);
    expect(document.documentElement.dataset.motion).toBe("reduced");
  });

  it("Windows에서 꺼도 앱에서 켜면 움직인다", async () => {
    reduced = true;
    await saveMotion(true);
    expect(setSetting).toHaveBeenLastCalledWith("ui.motion", "on");
    expect(motionEnabled()).toBe(true);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("Windows에서 켜도 앱에서 끄면 움직이지 않는다", async () => {
    await saveMotion(false);
    expect(setSetting).toHaveBeenLastCalledWith("ui.motion", "off");
    expect(prefersReducedMotion()).toBe(true);
  });

  it("Windows와 같은 값을 고르면 다시 Windows를 따른다", async () => {
    reduced = true;
    await saveMotion(true);
    await saveMotion(false);
    expect(setSetting).toHaveBeenLastCalledWith("ui.motion", "");
    reduced = false;
    applyMotion(null);
    expect(motionEnabled()).toBe(true);
  });

  it("저장하지 못하면 바꾸지 않는다", async () => {
    applyMotion(null);
    setSetting.mockRejectedValueOnce(new Error("저장 실패"));
    await expect(saveMotion(false)).rejects.toThrow();
    expect(motionEnabled()).toBe(true);
  });

  it("바뀌면 알린다", () => {
    const listener = vi.fn();
    const stop = onMotionChange(listener);
    applyMotion("off");
    stop();
    applyMotion("on");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
