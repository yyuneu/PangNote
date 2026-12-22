import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { glideIntoView, glideTo } from "./glideScroll";

describe("부드러운 스크롤", () => {
  let system = false;
  let now = 0;
  let frames = new Map<number, FrameRequestCallback>();
  let element: HTMLElement;
  const scrollTo = vi.fn();
  const play = (milliseconds: number): void => {
    now += milliseconds;
    const current = [...frames.values()];
    frames.clear();
    for (const frame of current) frame(now);
  };

  beforeEach(() => {
    system = false;
    now = 0;
    frames = new Map();
    let id = 0;
    scrollTo.mockClear();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("matchMedia", () => ({ matches: system }));
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => (frames.set((id += 1), frame), id));
    vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
    document.documentElement.dataset.motion = "full";
    element = document.createElement("div");
    Object.defineProperties(element, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } });
    element.scrollTo = scrollTo;
    document.body.append(element);
  });

  afterEach(() => {
    element.remove();
    delete document.documentElement.dataset.motion;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Windows의 애니메이션이 켜져 있으면 브라우저에 맡긴다", () => {
    glideTo(element, { top: 500 });
    expect(scrollTo).toHaveBeenCalledWith({ top: 500, behavior: "smooth" });
    expect(frames.size).toBe(0);
  });

  it("움직임을 줄였으면 바로 옮긴다", () => {
    system = true;
    document.documentElement.dataset.motion = "reduced";
    glideTo(element, { top: 500 });
    expect(scrollTo).toHaveBeenCalledWith({ top: 500, behavior: "auto" });
  });

  it("앱에서만 켰으면 나누어 옮기고 끝에서 멈춘다", () => {
    system = true;
    glideTo(element, { top: 5000 });
    play(100);
    expect(element.scrollTop).toBeGreaterThan(0);
    expect(element.scrollTop).toBeLessThan(800);
    play(300);
    expect(element.scrollTop).toBe(800);
    expect(frames.size).toBe(0);
  });

  it("도중에 사용자가 넘기면 멈춘다", () => {
    system = true;
    glideTo(element, { top: 500 });
    play(50);
    element.scrollTop = 20;
    play(50);
    expect(element.scrollTop).toBe(20);
    expect(frames.size).toBe(0);
  });

  it("잇달아 옮기면 마지막 자리로 간다", () => {
    system = true;
    glideTo(element, { top: 500 });
    play(50);
    glideTo(element, { top: 100 });
    expect(frames.size).toBe(1);
    play(400);
    expect(element.scrollTop).toBe(100);
  });

  it("보일 만큼 넘길 때도 처음 자리에서 움직인다", () => {
    system = true;
    const child = document.createElement("p");
    child.scrollIntoView = () => (element.scrollTop = 300);
    element.append(child);
    glideIntoView(child, element);
    expect(element.scrollTop).toBe(0);
    play(400);
    expect(element.scrollTop).toBe(300);
  });
});
