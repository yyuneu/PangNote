import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomPaper, HistoryEntry, PaperRef } from "../ipc/seneca";
import { defaultValue, findPaper, findPrinter, findWeight, PAPERS } from "./catalog";
import { SenecaData } from "./senecaData.svelte";
import {
  activeGroups,
  applyBasis,
  applyPick,
  compute,
  customPaperId,
  defaultState,
  defaultThickness,
  emptyGroup,
  historyTitle,
  makeSnapshot,
  MAX_GROUPS,
  parseState,
  pickCatalog,
  pickCustom,
  pickSource,
  readSnapshot,
  reportLines,
  restoreThickness,
  serializeState,
  thicknessOrigin,
  typeThickness,
  uniqueRefs,
  usesEstimate,
  withMixed,
  type CalcState,
  type GroupState,
} from "./state";

/** 저장소를 흉내 낸다. 즐겨찾기는 저장소처럼 용지와 평량이 모두 같은 한 줄만 넣고 뺀다. */
const store = vi.hoisted(() => ({
  papers: [] as unknown[],
  favorites: [] as { paper: string; gsm: number }[],
  history: [] as unknown[],
  failLoad: false,
  failAdd: false,
  /** 이 평량의 즐겨찾기를 뺄 때 실패한다. */
  failRemoveGsm: null as number | null,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args: { target: { paper: string; gsm: number }; favorite: boolean; input: object }) => {
    if (command === "seneca_load") {
      if (store.failLoad) throw new Error("읽기 실패");
      return { papers: store.papers, presets: [], favorites: [...store.favorites], recents: [], history: [...store.history] };
    }
    if (command === "seneca_set_favorite") {
      const { target, favorite } = args;
      if (!favorite && target.gsm === store.failRemoveGsm) throw new Error("쓰기 실패");
      store.favorites = store.favorites.filter((item) => item.paper !== target.paper || item.gsm !== target.gsm);
      if (favorite) store.favorites.push(target);
      return;
    }
    if (command === "seneca_add_history") {
      if (store.failAdd) throw new Error("쓰기 실패");
      const entry = { id: `h${store.history.length}`, favorite: false, createdAt: "2026-12-17T00:00:00Z", ...args.input };
      store.history = [entry, ...store.history];
      return entry;
    }
    throw new Error(command);
  },
}));

const CUSTOM: CustomPaper = { id: "p1", name: "인쇄소 견본지", maker: "성원", gsm: 105, thicknessUm: 131.5 };

/** 백색모조지 80g을 240쪽 양면으로 넣은 입력이다. 95 μm × 120장 = 11.40 mm다. */
function basic(): CalcState {
  const state = defaultState();
  return { ...state, groups: [{ ...state.groups[0], count: "240" }] };
}

/** 두께를 싣지 못한 평량이 있는 용지다. 카탈로그에 그런 평량이 없으면 `null`이다. */
function unverified(): { paper: string; gsm: number } | null {
  for (const paper of PAPERS) {
    const weight = paper.weights.find((item) => item.values.length === 0);
    if (weight) return { paper: paper.id, gsm: weight.gsm };
  }
  return null;
}

describe("세네카 계산기의 처음 상태", () => {
  it("백색모조지 80g과 그 기본 두께로 시작하고 쪽수는 비어 있다", () => {
    const state = defaultState();
    expect(state.groups).toHaveLength(1);
    expect(state.groups[0]).toMatchObject({
      paper: "mojo-white",
      name: "백색모조지",
      gsm: 80,
      source: null,
      thickness: "95",
      mode: "double",
      unit: "pages",
      count: "",
    });
    expect(state.mixed).toBe(false);
    expect(state.allowance).toBe("0");
    expect(state.cover).toMatchObject({ open: false, format: "a5", bleed: "3", flaps: false });
  });

  it("쪽수를 넣기 전에는 결과를 내지 않고 까닭을 알린다", () => {
    const { spine } = compute(defaultState());
    expect(spine.ok).toBe(false);
    if (!spine.ok) expect(spine.issues).toEqual([{ field: "count", group: 0, reason: "empty" }]);
  });
});

describe("용지 고르기", () => {
  it("카탈로그의 용지를 고르면 이름과 기본 두께를 함께 담는다", () => {
    const group = pickCatalog(emptyGroup(), "mojo-white", 70);
    const weight = findWeight(findPaper("mojo-white")!, 70)!;
    expect(group).toMatchObject({ paper: "mojo-white", name: "백색모조지", gsm: 70, source: null });
    expect(group.thickness).toBe(String(defaultValue(weight)!.um));
  });

  it("용지에 없는 평량이면 가장 가까운 평량을 고르고 값을 지어내지 않는다", () => {
    const paper = findPaper("mojo-white")!;
    const group = pickCatalog(emptyGroup(), "mojo-white", 83);
    expect(paper.weights.map((weight) => weight.gsm)).toContain(group.gsm);
    expect(group.gsm).toBe(80);
    // 다른 용지로 바꾸면 쓰던 평량에 가장 가까운 평량으로 옮긴다.
    const other = PAPERS.find((item) => item.id !== "mojo-white" && item.weights.length > 0)!;
    const moved = pickCatalog(group, other.id);
    expect(other.weights.map((weight) => weight.gsm)).toContain(moved.gsm);
  });

  it("없는 용지를 고르면 묶음을 바꾸지 않는다", () => {
    const group = pickCatalog(emptyGroup(), "mojo-white", 80);
    expect(pickCatalog(group, "no-such-paper")).toBe(group);
  });

  it("두께를 확인하지 못한 평량은 두께를 비워 직접 넣게 한다", () => {
    const target = unverified();
    if (!target) return;
    const group = pickCatalog(emptyGroup(), target.paper, target.gsm);
    expect(group.gsm).toBe(target.gsm);
    expect(group.thickness).toBe("");
    expect(thicknessOrigin(group, [])).toEqual({ kind: "none" });
    const { spine } = compute({ ...defaultState(), groups: [{ ...group, count: "100" }] });
    expect(spine.ok).toBe(false);
  });

  it("평량을 하나도 확인하지 못한 용지는 평량과 두께를 모두 비운다", () => {
    const paper = PAPERS.find((item) => item.weights.length === 0);
    if (!paper) return;
    const group = pickCatalog(emptyGroup(), paper.id);
    expect(group).toMatchObject({ paper: paper.id, gsm: null, thickness: "" });
  });

  it("사용자 용지는 넣어 둔 두께를 쓴다", () => {
    const group = pickCustom(emptyGroup(), CUSTOM);
    expect(group).toMatchObject({ paper: "custom:p1", name: "인쇄소 견본지", gsm: 105, thickness: "131.5" });
    expect(customPaperId(group.paper)).toBe("p1");
    expect(customPaperId("mojo-white")).toBeNull();
    expect(defaultThickness(group, [CUSTOM])).toBe(131.5);
    expect(thicknessOrigin(group, [CUSTOM])).toEqual({ kind: "default", source: null });
  });

  it("사용자 용지의 두께는 넣은 값 그대로 계산한다", () => {
    const fine: CustomPaper = { ...CUSTOM, thicknessUm: 97.25, gsm: 104.5 };
    const group = pickCustom(emptyGroup(), fine);
    expect(group.thickness).toBe("97.25");
    expect(thicknessOrigin(group, [fine])).toEqual({ kind: "default", source: null });
    expect(restoreThickness(typeThickness(group, "90"), [fine]).thickness).toBe("97.25");
    const { spine } = compute({ ...defaultState(), groups: [{ ...group, count: "200" }] });
    expect(spine.ok && spine.result.spineMm).toBe(9.725);
    const lines = reportLines({ ...defaultState(), groups: [{ ...group, count: "200" }] }, [fine])!;
    expect(lines[2]).toContain("인쇄소 견본지 104.5g");
    expect(lines[2]).toContain("장당 97.25 μm(사용자 지정 용지)");
  });

  it("용지를 고르지 않으면 넣어 둔 두께는 직접 넣은 값으로 남는다", () => {
    const picked = pickCatalog(emptyGroup(), "mojo-white", 80);
    const cleared = applyPick(picked, { kind: "none" });
    expect(cleared).toMatchObject({ paper: null, name: "", gsm: null, source: "user", thickness: "95" });
    expect(applyPick(emptyGroup(), { kind: "none" }).source).toBeNull();
    expect(applyPick(emptyGroup(), { kind: "custom", paper: CUSTOM }).paper).toBe("custom:p1");
    expect(applyPick(emptyGroup(), { kind: "catalog", paper: "mojo-white", gsm: 80 }).thickness).toBe("95");
  });
});

describe("용지 한 장의 두께", () => {
  const group = pickCatalog(emptyGroup(), "mojo-white", 80);

  it("기본값은 제지사가 낸 값이고 그 출처를 알린다", () => {
    const weight = findWeight(findPaper("mojo-white")!, 80)!;
    expect(thicknessOrigin(group, [])).toEqual({ kind: "default", source: defaultValue(weight)!.source });
  });

  it("직접 넣은 값은 그 계산에서 카탈로그의 값보다 먼저다", () => {
    const typed = typeThickness(group, "101.5");
    expect(typed).toMatchObject({ source: "user", thickness: "101.5" });
    expect(thicknessOrigin(typed, [])).toEqual({ kind: "user" });
    const { spine } = compute({ ...defaultState(), groups: [{ ...typed, count: "200" }] });
    expect(spine.ok && spine.result.spineMm).toBe(10.15);
    // 카탈로그의 값은 바뀌지 않는다.
    expect(defaultThickness(typed, [])).toBe(95);
  });

  it("기본값으로 되돌리면 직접 넣은 값을 지운다", () => {
    const restored = restoreThickness(typeThickness(group, "140"), []);
    expect(restored).toMatchObject({ source: null, thickness: "95" });
    const custom = restoreThickness(typeThickness(pickCustom(emptyGroup(), CUSTOM), "90"), [CUSTOM]);
    expect(custom.thickness).toBe("131.5");
    // 지운 사용자 용지는 기본값이 없으므로 입력란을 비운다.
    expect(restoreThickness(pickCustom(emptyGroup(), CUSTOM), []).thickness).toBe("");
  });

  it("다른 출처의 값을 고르면 그 값을 쓰고 평균하지 않는다", () => {
    const picked = pickSource(group, "sodaSpine");
    expect(picked).toMatchObject({ source: "sodaSpine", thickness: "90" });
    expect(thicknessOrigin(picked, [])).toEqual({ kind: "source", source: "sodaSpine" });
    // 그 평량에 값이 없는 출처는 고를 수 없다.
    expect(pickSource(group, "moorimArt")).toBe(group);
  });

  it("저장된 표시와 값이 맞지 않으면 직접 넣은 값으로 본다", () => {
    expect(thicknessOrigin({ ...group, thickness: "96" }, [])).toEqual({ kind: "user" });
    expect(thicknessOrigin({ ...group, source: "sodaSpine", thickness: "95" }, [])).toEqual({ kind: "user" });
    expect(thicknessOrigin({ ...group, thickness: "abc" }, [])).toEqual({ kind: "user" });
    expect(thicknessOrigin({ ...group, thickness: " " }, [])).toEqual({ kind: "none" });
  });

  it("입력란에 담는 글자 수를 넘기지 않는다", () => {
    expect(typeThickness(group, "1".repeat(40)).thickness).toHaveLength(12);
  });
});

describe("계산", () => {
  it("양면 240쪽은 120장이고 장당 두께를 곱해 책등 두께를 낸다", () => {
    const { spine, cover } = compute(basic());
    expect(spine.ok).toBe(true);
    if (!spine.ok) return;
    expect(spine.result).toMatchObject({ sheets: 120, interiorMm: 11.4, allowanceMm: 0, spineMm: 11.4 });
    // A5 148 × 210, 도련 3, 날개 없음: 148 × 2 + 11.4 + 6 = 313.4, 210 + 6 = 216
    expect(cover.ok && cover.result).toMatchObject({ width: 313.4, height: 216 });
  });

  it("도련을 빼면 앞뒤 표지와 책등만 더한다", () => {
    const state = basic();
    const { cover } = compute({ ...state, cover: { ...state.cover, bleedIncluded: false } });
    expect(cover.ok && cover.result).toMatchObject({ width: 148 * 2 + 11.4, height: 210 });
  });

  it("도련을 뺀 상태를 저장해도 넣어 둔 도련 값은 남는다", () => {
    const state = basic();
    const excluded = { ...state, cover: { ...state.cover, bleed: "5", bleedIncluded: false } };
    expect(parseState(serializeState(excluded)).cover).toMatchObject({ bleed: "5", bleedIncluded: false });
  });

  it("도련을 빼면 도련 칸의 잘못된 값이 계산을 막지 않는다", () => {
    const state = basic();
    const { cover } = compute({ ...state, cover: { ...state.cover, bleed: "-1", bleedIncluded: false } });
    expect(cover.ok).toBe(true);
  });

  it("도련을 더하는지가 없던 때의 저장 값은 도련을 더한다", () => {
    const saved = JSON.parse(serializeState(basic())) as { cover: Record<string, unknown> };
    delete saved.cover.bleedIncluded;
    expect(parseState(JSON.stringify(saved)).cover.bleedIncluded).toBe(true);
    saved.cover.bleedIncluded = false;
    expect(parseState(JSON.stringify(saved)).cover.bleedIncluded).toBe(false);
  });

  it("제본 보정과 날개를 더한다", () => {
    const state = basic();
    const { spine, cover } = compute({ ...state, allowance: "0.5", cover: { ...state.cover, flaps: true, flap: "90" } });
    expect(spine.ok && spine.result.spineMm).toBe(11.9);
    expect(cover.ok && cover.result.width).toBe(148 * 2 + 11.9 + 90 * 2 + 6);
  });

  it("혼합 내지를 끄면 첫 묶음만 계산한다", () => {
    const first = basic().groups[0];
    const second: GroupState = { ...pickCatalog(emptyGroup(), "mojo-white", 70), unit: "sheets", count: "8" };
    const state: CalcState = { ...basic(), groups: [first, second] };
    expect(activeGroups(state)).toHaveLength(1);
    const single = compute(state).spine;
    expect(single.ok && single.result.sheets).toBe(120);
    const mixed = compute({ ...state, mixed: true }).spine;
    expect(mixed.ok).toBe(true);
    if (!mixed.ok) return;
    expect(mixed.result.sheets).toBe(128);
    expect(mixed.result.groups).toHaveLength(2);
    expect(mixed.result.interiorMm).toBeCloseTo(11.4 + (8 * Number(second.thickness)) / 1000, 6);
  });

  it("혼합 내지를 끄면 첫 묶음은 쪽수로 센다", () => {
    const first: GroupState = { ...basic().groups[0], unit: "sheets", count: "120" };
    const second: GroupState = { ...pickCatalog(emptyGroup(), "mojo-white", 70), unit: "sheets", count: "8" };
    const mixed: CalcState = { ...basic(), mixed: true, groups: [first, second] };
    const on = compute(mixed).spine;
    expect(on.ok && on.result.sheets).toBe(128);

    const off = withMixed(mixed, false);
    expect(off.mixed).toBe(false);
    expect(off.groups[0].unit).toBe("pages");
    // 화면에 쪽수라고 적힌 대로 계산한다. 둘째 묶음은 다시 켤 때를 위해 그대로 둔다.
    expect(off.groups[1]).toBe(second);
    const single = compute(off).spine;
    expect(single.ok && single.result.sheets).toBe(60);
    // 켤 때와 이미 쪽수일 때는 묶음을 바꾸지 않는다.
    expect(withMixed(mixed, true).groups).toBe(mixed.groups);
    const plain = basic();
    expect(withMixed(plain, false).groups).toBe(plain.groups);
  });

  it("책등을 구하지 못하면 표지 크기도 내지 않는다", () => {
    const { cover } = compute(defaultState());
    expect(cover.ok).toBe(false);
  });

  it("직접 넣은 판형으로 표지 크기를 구한다", () => {
    const state = basic();
    const { cover } = compute({
      ...state,
      cover: { ...state.cover, format: "custom", width: "130", height: "190", bleed: "5" },
    });
    expect(cover.ok && cover.result).toMatchObject({ width: 130 * 2 + 11.4 + 10, height: 200 });
  });
});

describe("계산 내역", () => {
  it("결과를 내지 못하면 내역이 없다", () => {
    expect(reportLines(defaultState(), [])).toBeNull();
    expect(makeSnapshot(defaultState())).toBeNull();
  });

  it("용지, 수량, 두께의 출처, 결과를 적는다", () => {
    const lines = reportLines(basic(), [])!;
    expect(lines[0]).toBe("세네카 계산");
    expect(lines[1]).toBe("예상 책등 두께: 11.40 mm");
    expect(lines[2]).toContain("내지: 백색모조지 80g · 240쪽(양면), 120장 · 장당 95 μm(");
    expect(lines[2]).toContain("→ 11.40 mm");
    expect(lines[3]).toBe("제본 보정: 0.00 mm");
    expect(lines.at(-1)).toContain("참고용");
    // 표지 작업 크기는 펼쳐 두었을 때만 적는다.
    expect(lines.some((line) => line.startsWith("표지 작업 크기"))).toBe(false);
  });

  it("직접 넣은 두께는 직접 입력으로 적는다", () => {
    const state = basic();
    const lines = reportLines({ ...state, groups: [typeThickness(state.groups[0], "100.")] }, [])!;
    expect(lines[2]).toContain("장당 100 μm(직접 입력)");
  });

  it("사용자 용지는 사용자 지정 용지로 적는다", () => {
    const group = { ...pickCustom(emptyGroup(), CUSTOM), count: "100" };
    const lines = reportLines({ ...basic(), groups: [group] }, [CUSTOM])!;
    expect(lines[2]).toContain("인쇄소 견본지 105g");
    expect(lines[2]).toContain("(사용자 지정 용지)");
  });

  it("혼합 내지는 묶음마다 적고 합계를 더한다", () => {
    const second: GroupState = { ...pickCatalog(emptyGroup(), "mojo-white", 70), unit: "sheets", count: "8" };
    const state: CalcState = { ...basic(), mixed: true, groups: [basic().groups[0], second] };
    const lines = reportLines(state, [])!;
    expect(lines[2].startsWith("내지 1: ")).toBe(true);
    expect(lines[3].startsWith("내지 2: 백색모조지 70g · 8장 · ")).toBe(true);
    expect(lines[4].startsWith("내지 합계: 128장 · ")).toBe(true);
    expect(historyTitle(state, 128)).toBe("백색모조지 80g 외 1종 · 128장");
  });

  it("표지 작업 크기를 펼쳐 두면 판형과 도련, 날개를 함께 적는다", () => {
    const state = basic();
    const lines = reportLines({ ...state, cover: { ...state.cover, open: true, flaps: true } }, [])!;
    expect(lines).toContain("표지 작업 크기: 493.40 × 216.00 mm (A5 148 × 210 mm, 도련 3 mm, 날개 90 mm)");
  });

  it("도련을 뺀 작업 크기는 도련 제외라고 적는다", () => {
    const state = basic();
    const lines = reportLines({ ...state, cover: { ...state.cover, open: true, bleedIncluded: false } }, [])!;
    expect(lines).toContain("표지 작업 크기: 307.40 × 210.00 mm (A5 148 × 210 mm, 도련 제외, 날개 없음)");
  });

  it("직접 넣은 판형과 도련은 넣은 값 그대로 적는다", () => {
    const state = basic();
    const lines = reportLines(
      {
        ...state,
        cover: { ...state.cover, open: true, format: "custom", width: "128.25", height: "188", bleed: "3.175" },
      },
      [],
    )!;
    expect(lines.at(-2)).toContain("(직접 입력 128.25 × 188 mm, 도련 3.175 mm, 날개 없음)");
  });

  it("기록의 제목은 저장소가 받는 길이를 넘지 않는다", () => {
    const long: CustomPaper = { ...CUSTOM, name: "가".repeat(60) };
    const state: CalcState = { ...basic(), groups: [{ ...pickCustom(emptyGroup(), long), count: "240" }] };
    const made = makeSnapshot(state)!;
    expect(Array.from(made.title)).toHaveLength(60);
    // 이름만 줄이고 뒤의 평량과 수량은 남긴다.
    expect(made.title).toMatch(/^가+… \d+g · 240쪽$/);
    for (const length of [48, 49, 50, 51, 52, 53]) {
      const name = "가".repeat(length);
      const title = historyTitle({ ...state, groups: [{ ...state.groups[0], name }] }, 120);
      expect(Array.from(title).length).toBeLessThanOrEqual(60);
      expect(title).toMatch(/^가+…? \d+g · 240쪽$/);
    }
    expect(historyTitle(basic(), 120)).toBe("백색모조지 80g · 240쪽");
  });

  it("줄마다 메모에 넣을 수 있는 길이다", () => {
    const long = "가".repeat(60);
    const groups = Array.from({ length: MAX_GROUPS }, () => ({
      ...typeThickness(emptyGroup(), "1234.5"),
      name: long,
      gsm: 1999.5,
      count: "100000",
    }));
    const state: CalcState = { ...basic(), mixed: true, groups, cover: { ...basic().cover, open: true, flaps: true } };
    const lines = reportLines(state, [])!;
    expect(lines.length).toBeLessThanOrEqual(40);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(200);
  });
});

describe("마지막 입력의 저장", () => {
  it("저장한 입력을 그대로 읽는다", () => {
    const state: CalcState = {
      ...basic(),
      allowance: "0.5",
      cover: { ...basic().cover, open: true, format: "custom", width: "130", height: "190", flaps: true, flap: "80" },
    };
    expect(parseState(serializeState(state))).toEqual(state);
  });

  it("없거나 깨진 값은 처음 상태로 읽는다", () => {
    expect(parseState(null)).toEqual(defaultState());
    expect(parseState("")).toEqual(defaultState());
    expect(parseState("{")).toEqual(defaultState());
    expect(parseState("[]")).toEqual(defaultState());
    expect(parseState('{"groups":[]}')).toEqual(defaultState());
    expect(parseState('{"groups":[1,null,"x"]}')).toEqual(defaultState());
  });

  it("깨진 항목은 기본값으로 바꾸고 나머지는 살린다", () => {
    const state = parseState(
      JSON.stringify({
        groups: [
          {
            paper: "<script>",
            name: 12,
            gsm: -5,
            source: "nobody",
            thickness: "95",
            mode: "triple",
            unit: "boxes",
            count: "240",
          },
        ],
        mixed: true,
        allowance: 3,
        cover: { open: "yes", format: "no-such", bleed: 3, flaps: 1, flap: "70" },
      }),
    );
    expect(state.groups[0]).toEqual({
      paper: null,
      name: "",
      gsm: null,
      source: null,
      thickness: "95",
      mode: "double",
      unit: "pages",
      count: "240",
    });
    // 묶음이 하나면 혼합 내지를 켜 두지 않는다.
    expect(state.mixed).toBe(false);
    expect(state.allowance).toBe("0");
    expect(state.cover).toEqual({ ...defaultState().cover, flap: "70" });
  });

  it("혼합 내지가 꺼진 채 장수로 저장된 첫 묶음은 쪽수로 읽는다", () => {
    const group = { ...basic().groups[0], unit: "sheets" };
    const state = parseState(JSON.stringify({ groups: [group], mixed: false, allowance: "0" }));
    expect(state.groups[0].unit).toBe("pages");
    const mixed = parseState(JSON.stringify({ groups: [group, group], mixed: true, allowance: "0" }));
    expect(mixed.groups[0].unit).toBe("sheets");
  });

  it("묶음과 글자 수를 한도 안으로 줄인다", () => {
    const group = { ...emptyGroup(), name: "가".repeat(200), thickness: "9".repeat(50), count: "1".repeat(50) };
    const state = parseState(JSON.stringify({ groups: Array.from({ length: 30 }, () => group), mixed: true }));
    expect(state.groups).toHaveLength(MAX_GROUPS);
    expect(state.groups[0].name).toHaveLength(60);
    expect(state.groups[0].thickness).toHaveLength(12);
    expect(state.groups[0].count).toHaveLength(12);
  });

  it("묶음을 끝까지 채워도 설정 값 하나의 크기 한도를 넘지 않는다", () => {
    const group: GroupState = {
      paper: `custom:${"f".repeat(36)}`,
      name: "가".repeat(60),
      gsm: 1999.5,
      source: "sodaSpine",
      thickness: "1234.5678901",
      mode: "single",
      unit: "sheets",
      count: "100000.12345",
    };
    const state: CalcState = {
      groups: Array.from({ length: MAX_GROUPS }, () => group),
      mixed: true,
      allowance: "100.12345678",
      cover: {
        open: true,
        format: "custom",
        width: "1234.5678901",
        height: "1234.5678901",
        bleed: "1234.5678901",
        bleedIncluded: false,
        flaps: true,
        flap: "1234.5678901",
      },
      basis: "printallday",
    };
    const json = serializeState(state);
    expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(4096);
    expect(parseState(json)).toEqual(state);
  });
});

describe("계산 기록", () => {
  it("그때의 입력을 그대로 담고 다시 읽으면 같은 결과가 나온다", () => {
    const state: CalcState = { ...basic(), groups: [typeThickness(basic().groups[0], "97.3")], allowance: "1" };
    const made = makeSnapshot(state)!;
    expect(made.title).toBe("백색모조지 80g · 240쪽");
    expect(made.spineMm).toBeCloseTo(12.676, 6);
    const loaded = readSnapshot(made.snapshot)!;
    expect(loaded).toEqual(state);
    // 카탈로그를 다시 읽지 않는다. 직접 넣은 두께가 그대로다.
    expect(loaded.groups[0].thickness).toBe("97.3");
    const { spine } = compute(loaded);
    expect(spine.ok && spine.result.spineMm).toBe(made.spineMm);
  });

  it("카탈로그에서 사라진 용지도 담아 둔 이름과 두께로 계산한다", () => {
    const gone: GroupState = { ...basic().groups[0], paper: "removed-paper", name: "단종된 용지", gsm: 88 };
    const made = makeSnapshot({ ...basic(), groups: [gone] })!;
    const loaded = readSnapshot(made.snapshot)!;
    expect(loaded.groups[0]).toMatchObject({ paper: "removed-paper", name: "단종된 용지", thickness: "95" });
    const { spine } = compute(loaded);
    expect(spine.ok && spine.result.spineMm).toBe(11.4);
    // 카탈로그에 없으므로 그 값은 직접 넣은 값으로 보인다.
    expect(thicknessOrigin(loaded.groups[0], [])).toEqual({ kind: "user" });
  });

  it("혼합 내지를 끈 채 저장하면 계산에 쓰지 않은 묶음은 남기지 않는다", () => {
    const second: GroupState = { ...pickCatalog(emptyGroup(), "mojo-white", 70), unit: "sheets", count: "8" };
    const made = makeSnapshot({ ...basic(), groups: [basic().groups[0], second] })!;
    expect(readSnapshot(made.snapshot)!.groups).toHaveLength(1);
  });

  it("읽을 수 없는 기록은 버린다", () => {
    expect(readSnapshot("{")).toBeNull();
    expect(readSnapshot("null")).toBeNull();
    expect(readSnapshot('{"version":2,"state":{"groups":[{}]}}')).toBeNull();
    expect(readSnapshot('{"version":1,"state":{"groups":[]}}')).toBeNull();
  });
});

describe("기준 인쇄소", () => {
  const soda = findPrinter("sodaprint");

  it("처음에는 기준이 없다", () => {
    expect(defaultState().basis).toBeNull();
  });

  it("기준을 고르면 기본값을 쓰던 두께와 안내된 보정이 바뀐다", () => {
    const next = applyBasis(basic(), "sodaprint", []);
    expect(next.basis).toBe("sodaprint");
    expect(next.groups[0].thickness).toBe("90");
    expect(next.groups[0].source).toBeNull();
    expect(thicknessOrigin(next.groups[0], [], soda)).toEqual({ kind: "default", source: "sodaSpine" });
    expect(next.allowance).toBe("0.5");
    // 소다프린트의 도련은 확인하지 못했으므로 그대로 둔다.
    expect(next.cover.bleed).toBe("3");
    const { spine } = compute(next);
    expect(spine.ok && spine.result.spineMm).toBe(11.3);
  });

  it("안내를 확인한 인쇄소는 도련도 함께 넣고, 확인하지 못한 인쇄소는 보정을 바꾸지 않는다", () => {
    const printallday = applyBasis(basic(), "printallday", []);
    expect(printallday.allowance).toBe("0.5");
    expect(printallday.cover.bleed).toBe("4");
    const typed: CalcState = { ...basic(), allowance: "1.2" };
    const pfa = applyBasis(typed, "pfa", []);
    expect(pfa.allowance).toBe("1.2");
    expect(pfa.cover.bleed).toBe("3");
    expect(pfa.groups[0].thickness).toBe("95");
  });

  it("직접 넣은 두께와 따로 고른 출처는 그대로 둔다", () => {
    const state = basic();
    const typed = typeThickness(state.groups[0], "88");
    const sourced = pickSource(state.groups[0], "wowpress");
    const custom = pickCustom(emptyGroup(), CUSTOM);
    const next = applyBasis({ ...state, mixed: true, groups: [typed, sourced, custom] }, "sodaprint", [CUSTOM]);
    expect(next.groups[0]).toBe(typed);
    expect(next.groups[1]).toBe(sourced);
    expect(next.groups[2]).toBe(custom);
  });

  it("기준을 풀면 원래 순서의 기본값으로 돌아가고 보정은 그대로다", () => {
    const next = applyBasis(applyBasis(basic(), "sodaprint", []), null, []);
    expect(next.basis).toBeNull();
    expect(next.groups[0].thickness).toBe("95");
    expect(thicknessOrigin(next.groups[0], [])).toEqual({ kind: "default", source: "pfa" });
    expect(next.allowance).toBe("0.5");
    expect(applyBasis(basic(), "없는인쇄소", []).basis).toBeNull();
  });

  it("기준이 있으면 고르는 용지의 두께도 그 인쇄소의 값이다", () => {
    const picked = applyPick(emptyGroup(), { kind: "catalog", paper: "snow", gsm: 100 }, soda);
    expect(picked.thickness).toBe("96");
    expect(defaultThickness(picked, [], soda)).toBe(96);
    expect(restoreThickness(typeThickness(picked, "1"), [], soda).thickness).toBe("96");
    // 그 인쇄소에 없는 평량은 원래 순서의 기본값이다.
    const missing = pickCatalog(emptyGroup(), "vent-nouveau", 122, soda);
    expect(missing.thickness).toBe("170");
    expect(thicknessOrigin(missing, [], soda)).toEqual({ kind: "default", source: "doosung" });
  });

  it("기준을 저장하고 다시 읽는다. 모르는 기준은 버린다", () => {
    const state = applyBasis(basic(), "printallday", []);
    expect(parseState(serializeState(state))).toEqual(state);
    const raw = JSON.parse(serializeState(state)) as Record<string, unknown>;
    expect(parseState(JSON.stringify({ ...raw, basis: "없는인쇄소" })).basis).toBeNull();
    expect(parseState(JSON.stringify({ ...raw, basis: 3 })).basis).toBeNull();
    delete raw.basis;
    expect(parseState(JSON.stringify(raw)).basis).toBeNull();
  });

  it("기록은 기준과 함께 남고 다시 읽어도 같은 결과다", () => {
    const state = applyBasis(basic(), "sodaprint", []);
    const loaded = readSnapshot(makeSnapshot(state)!.snapshot)!;
    expect(loaded.basis).toBe("sodaprint");
    expect(compute(loaded).spine).toEqual(compute(state).spine);
  });

  it("계산 내역에 기준 인쇄소와 값의 출처를 적는다", () => {
    const lines = reportLines(applyBasis(basic(), "sodaprint", []), [])!;
    expect(lines[2]).toBe("기준 인쇄소: 소다프린트");
    expect(lines[3]).toContain("장당 90 μm(소다프린트 책등높이계산법)");
    expect(reportLines(basic(), [])!.some((line) => line.startsWith("기준 인쇄소"))).toBe(false);
  });
});

describe("추정한 두께", () => {
  /** 아이리스 105g을 200쪽 양면으로 넣은 입력이다. 두께를 적은 출처가 없어 추정값 149 μm를 쓴다. */
  function guessed(): CalcState {
    const state = defaultState();
    return { ...state, groups: [{ ...pickCatalog(state.groups[0], "iris", 105), count: "200" }] };
  }

  it("출처가 없는 평량은 추정값을 기본 두께로 채운다", () => {
    const state = guessed();
    expect(state.groups[0].thickness).toBe("149");
    expect(thicknessOrigin(state.groups[0], [])).toEqual({ kind: "default", source: "estimate" });
    const { spine } = compute(state);
    expect(spine.ok && spine.result.spineMm).toBe(14.9);
  });

  it("추정값으로 계산하는지 알린다", () => {
    expect(usesEstimate(basic(), [])).toBe(false);
    expect(usesEstimate(guessed(), [])).toBe(true);
    // 두께를 직접 넣으면 추정값이 아니다.
    const state = guessed();
    expect(usesEstimate({ ...state, groups: [typeThickness(state.groups[0], "150")] }, [])).toBe(false);
    // 수량을 넣지 않은 묶음은 계산에 쓰지 않으므로 보지 않는다.
    const mixed: CalcState = { ...basic(), mixed: true, groups: [basic().groups[0], pickCatalog(emptyGroup(), "iris", 105)] };
    expect(usesEstimate(mixed, [])).toBe(activeGroups(mixed).length === 2);
  });

  it("계산 내역에 추정값이라고 적고 다시 계산하라고 알린다", () => {
    const lines = reportLines(guessed(), [])!;
    expect(lines.some((line) => line.includes("장당 149 μm(추정값)"))).toBe(true);
    expect(lines.some((line) => line.startsWith("추정한 두께로 계산했어요."))).toBe(true);
    expect(reportLines(basic(), [])!.some((line) => line.startsWith("추정한 두께"))).toBe(false);
  });

  it("기준 인쇄소를 바꿔도 추정값은 그대로다", () => {
    const next = applyBasis(guessed(), "sodaprint", []);
    expect(next.groups[0].thickness).toBe("149");
    expect(usesEstimate(next, [])).toBe(true);
  });
});

describe("사용자 용지의 즐겨찾기", () => {
  const KEY = "custom:p1";
  const OTHER: PaperRef = { paper: "mojo-white", gsm: 80 };

  beforeEach(() => {
    // 평량을 80g에서 90g으로 고친 용지다.
    store.papers = [{ ...CUSTOM, gsm: 90 }];
    store.favorites = [];
    store.failLoad = false;
    store.failRemoveGsm = null;
  });

  async function loaded(): Promise<SenecaData> {
    const data = new SenecaData();
    await data.load();
    return data;
  }

  it("옛 기록의 평량으로 보아도 이미 넣은 용지로 안다", async () => {
    store.favorites = [{ paper: KEY, gsm: 90 }];
    const data = await loaded();
    expect(data.isFavorite({ paper: KEY, gsm: 80 })).toBe(true);
  });

  it("옛 기록의 평량으로 넣어도 지금 평량으로 저장한다", async () => {
    const data = await loaded();
    await data.setFavorite({ paper: KEY, gsm: 80 }, true);
    expect(store.favorites).toEqual([{ paper: KEY, gsm: 90 }]);
    expect(data.favorites).toEqual(store.favorites);
  });

  it("이미 겹쳐 저장된 것은 한 줄로 보이고 빼면 모두 빠진다", async () => {
    store.favorites = [OTHER, { paper: KEY, gsm: 90 }, { paper: KEY, gsm: 80 }];
    const data = await loaded();
    expect(uniqueRefs(data.favorites)).toEqual([OTHER, { paper: KEY, gsm: 90 }]);
    await data.setFavorite({ paper: KEY, gsm: 90 }, false);
    expect(store.favorites).toEqual([OTHER]);
    expect(data.favorites).toEqual([OTHER]);
    expect(data.isFavorite({ paper: KEY, gsm: 80 })).toBe(false);
  });

  it("빼다가 실패하면 저장소에 남은 것이 화면에도 남는다", async () => {
    store.favorites = [{ paper: KEY, gsm: 90 }, { paper: KEY, gsm: 80 }];
    store.failRemoveGsm = 80;
    const data = await loaded();
    await expect(data.setFavorite({ paper: KEY, gsm: 90 }, false)).rejects.toThrow();
    expect(data.favorites).toEqual([{ paper: KEY, gsm: 80 }]);
    expect(store.favorites).toEqual(data.favorites);
  });

  it("카탈로그 용지는 평량마다 따로 넣고 뺀다", async () => {
    store.favorites = [OTHER, { paper: "mojo-white", gsm: 100 }];
    const data = await loaded();
    expect(uniqueRefs(data.favorites)).toEqual(store.favorites);
    expect(data.isFavorite({ paper: "mojo-white", gsm: 70 })).toBe(false);
    await data.setFavorite(OTHER, false);
    expect(store.favorites).toEqual([{ paper: "mojo-white", gsm: 100 }]);
  });
});

describe("계산 기록의 저장", () => {
  const INPUT = { title: "새 기록", spineMm: 11.4, snapshot: "{}" };
  const OLD = { id: "old", title: "옛 기록", spineMm: 1, snapshot: "{}", favorite: false, createdAt: "" } satisfies HistoryEntry;

  beforeEach(() => {
    store.history = [OLD];
    store.failLoad = false;
    store.failAdd = false;
  });

  it("저장한 뒤 목록을 다시 읽지 못해도 저장한 것으로 알린다", async () => {
    const data = new SenecaData();
    await data.load();
    store.failLoad = true;
    const saved = await data.addHistory(INPUT);
    expect(data.history).toEqual([saved, OLD]);
    expect(store.history).toHaveLength(2);
  });

  it("저장하지 못하면 실패로 알리고 목록은 그대로 둔다", async () => {
    const data = new SenecaData();
    await data.load();
    store.failAdd = true;
    await expect(data.addHistory(INPUT)).rejects.toThrow();
    expect(data.history).toEqual([OLD]);
  });
});
