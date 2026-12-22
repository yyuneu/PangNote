<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import Building2 from "@lucide/svelte/icons/building-2";
  import Check from "@lucide/svelte/icons/check";
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import Copy from "@lucide/svelte/icons/copy";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import Files from "@lucide/svelte/icons/files";
  import History from "@lucide/svelte/icons/history";
  import Info from "@lucide/svelte/icons/info";
  import Layers from "@lucide/svelte/icons/layers";
  import Minus from "@lucide/svelte/icons/minus";
  import NotebookPen from "@lucide/svelte/icons/notebook-pen";
  import Palette from "@lucide/svelte/icons/palette";
  import Pin from "@lucide/svelte/icons/pin";
  import Plus from "@lucide/svelte/icons/plus";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Save from "@lucide/svelte/icons/save";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import { onMount, setContext } from "svelte";

  import { t } from "../i18n";
  import { followLanguage, reloadWindow } from "../i18n/reload";
  import {
    addNoteText,
    markWidgetWindowClosed,
    saveWidgetWindowGeometry,
    setWidgetWindowPinned,
    widgetWindowState,
  } from "../ipc/calendar";
  import {
    describeError,
    getSetting,
    getTaskbarPolicy,
    openNoteWindow,
    setSetting,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import type { CustomPaper, HistoryEntry, PrinterPreset } from "../ipc/seneca";
  import { enter } from "../motion/enter";
  import { expand, fadeIn, popIn, popOut, springPop } from "../motion/transitions";
  import AppearanceSheet from "../seneca/AppearanceSheet.svelte";
  import {
    DEFAULT_SENECA_APPEARANCE,
    parseSenecaAppearance,
    SENECA_WIDGET_KEY,
    senecaStyle,
    serializeSenecaAppearance,
    type SenecaAppearance,
  } from "../seneca/appearance";
  import CoverSection from "../seneca/CoverSection.svelte";
  import { formatInput, formatMm, type IssueReason, type PrintMode } from "../seneca/engine";
  import HistorySheet from "../seneca/HistorySheet.svelte";
  import MemoSheet from "../seneca/MemoSheet.svelte";
  import MethodSheet from "../seneca/MethodSheet.svelte";
  import NumberField from "../seneca/NumberField.svelte";
  import PaperFields from "../seneca/PaperFields.svelte";
  import PaperManagerSheet from "../seneca/PaperManagerSheet.svelte";
  import PaperPicker from "../seneca/PaperPicker.svelte";
  import { basisCoverage, findPrinter, PRINTERS } from "../seneca/catalog";
  import PresetSheet from "../seneca/PresetSheet.svelte";
  import "../seneca/seneca.css";
  import { SHEET_ERROR } from "../seneca/Sheet.svelte";
  import { SenecaData } from "../seneca/senecaData.svelte";
  import SenecaIcon from "../seneca/SenecaIcon.svelte";
  import {
    activeGroups,
    applyBasis,
    applyPick,
    compute,
    customPaperId,
    defaultState,
    emptyGroup,
    makeSnapshot,
    MAX_GROUPS,
    parseState,
    readSnapshot,
    reportLines,
    restoreThickness,
    serializeState,
    STATE_KEY,
    usesEstimate,
    withMixed,
    type CalcState,
    type CoverState,
    type GroupState,
    type PaperPick,
  } from "../seneca/state";
  import { resolveAppShortcut } from "../shortcuts";
  import { setIconPolicy, setWidgetIconColors } from "../theme/icons";
  import { currentTheme } from "../theme/store";
  import ConfirmDialog from "../ui/ConfirmDialog.svelte";
  import { dragRegion } from "../ui/dragRegion";
  import PopoverMenu from "../ui/PopoverMenu.svelte";
  import ResizeGrips from "../ui/ResizeGrips.svelte";
  import SelectMenu from "../ui/SelectMenu.svelte";
  import Segmented from "../ui/Segmented.svelte";
  import WaterDrop from "../ui/WaterDrop.svelte";
  import Toggle from "../ui/Toggle.svelte";
  import type { Settled } from "../ipc/update";
  import UpdateNotice from "../ui/UpdateNotice.svelte";
  import { revealWhenReady } from "./reveal";

  /** 창을 옮기거나 크기를 바꾼 뒤 위치를 저장하기까지 기다리는 시간이다. 메모 창과 같다. */
  const GEOMETRY_SAVE_DELAY = 600;
  /** 입력이나 모양을 바꾼 뒤 저장하기까지 기다리는 시간이다. 글자를 치는 동안의 값은 저장하지 않는다. */
  const SAVE_DELAY = 500;
  const TOAST_DURATION = 4200;

  const MODES = [
    { value: "double", label: t("양면 인쇄") },
    { value: "single", label: t("단면 인쇄") },
  ] as const;
  const UNITS = [
    { value: "pages", label: t("쪽수") },
    { value: "sheets", label: t("장수") },
  ] as const;
  /** 기준 인쇄소를 고르지 않은 것을 나타내는 값이다. */
  const BASIS_AUTO = "auto";
  /** 기준 인쇄소의 목록이다. 인쇄소마다 두께를 낸 평량의 수와, 안내를 확인한 보정과 도련을 덧붙인다. */
  const BASIS_OPTIONS = [
    { value: BASIS_AUTO, label: t("자동"), note: t("제지사 값 먼저") },
    ...PRINTERS.map((printer) => ({
      value: printer.id,
      label: printer.name,
      note: [
        t("평량 {0}개", basisCoverage(printer)),
        printer.allowanceMm === null
          ? ""
          : printer.allowanceMm === 0
            ? t("보정 없음")
            : t("보정 +{0} mm", formatInput(printer.allowanceMm)),
        printer.bleedMm === null ? "" : t("도련 {0} mm", formatInput(printer.bleedMm)),
      ]
        .filter((part) => part !== "")
        .join(" · "),
    })),
  ];

  let {
    helpOpen,
    onhelp,
  }: {
    /** 사용법 안내가 열려 있으면 이 창의 단축키를 쓰지 않는다. */
    helpOpen: boolean;
    onhelp: () => void;
  } = $props();

  const uid = $props.id();

  const appWindow = getCurrentWindow();
  // 창이 투명하므로 문서의 바탕을 칠하지 않는다. 바탕은 계산기가 불투명도와 함께 칠한다.
  document.documentElement.dataset.window = "widget";

  const data = new SenecaData();

  let calc = $state.raw<CalcState>(defaultState());
  let appearance = $state.raw<SenecaAppearance>({ ...DEFAULT_SENECA_APPEARANCE });
  /** 다른 창 위에 항상 표시하는지 여부다. */
  let pinned = $state(false);
  /** 작업 표시줄에 단추가 있는지다. 없으면 최소화한 창을 다시 찾을 곳이 없어 최소화 단추를 두지 않는다. */
  let inTaskbar = $state(true);
  let menuOpen = $state(false);

  // F1로 사용법 안내를 열면 더보기 메뉴를 닫는다. 메뉴가 안내 아래에 남아 Esc를 함께 받지 않게 한다.
  $effect(() => {
    if (helpOpen) menuOpen = false;
  });

  let pinButton = $state<HTMLButtonElement | null>(null);
  let error = $state<string | null>(null);
  /** 방금 복사한 것이다. 그 단추의 아이콘을 잠깐 체크로 바꾼다. */
  let copied = $state<"spine" | "report" | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  /** 메모에 넣는 중인지다. */
  let adding = $state(false);

  /** 창을 덮는 판이다. 열 때만 그린다. */
  type SheetState =
    | { type: "picker"; group: number }
    /** `from`은 용지 선택에서 넘어왔을 때 돌아갈 묶음이다. */
    | { type: "papers"; from: number | null }
    | { type: "history" }
    | { type: "presets" }
    | { type: "appearance" }
    | { type: "method" }
    | { type: "memo"; lines: string[] };
  let sheet = $state.raw<SheetState | null>(null);

  interface ToastState {
    id: number;
    message: string;
    actionLabel?: string;
    onaction?: () => void;
    /** 글자 앞의 표시다. 마친 일은 체크, 알려 주는 말은 안내, 하지 못한 일은 경고다. */
    tone: "check" | "info" | "warn";
  }
  let toast = $state.raw<ToastState | null>(null);
  let toastId = 0;

  interface Confirm {
    title: string;
    message: string;
    confirmLabel: string;
    run: () => Promise<void>;
  }
  let confirm = $state.raw<Confirm | null>(null);

  /** 저장된 입력과 모양을 읽었는지 여부다. 읽기 전에는 저장하지 않는다. */
  let ready = false;
  /**
   * 마지막으로 저장한 값이다. 같은 값은 다시 저장하지 않는다.
   * 처음 값은 화면의 기본값이다. 저장된 값을 읽지 못했을 때 고치지 않고 닫아도 기본값으로 덮어쓰지 않는다.
   */
  let savedCalc = serializeState(defaultState());
  let savedAppearance = serializeSenecaAppearance(DEFAULT_SENECA_APPEARANCE);
  let calcTimer: ReturnType<typeof setTimeout> | undefined;
  let appearanceTimer: ReturnType<typeof setTimeout> | undefined;
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  const tokens = $derived(senecaStyle(appearance));
  const computed = $derived(compute(calc));
  const spine = $derived(computed.spine);
  const result = $derived(spine.ok ? spine.result : null);
  const groups = $derived(activeGroups(calc));
  const first = $derived(calc.groups[0]);
  /** 기준으로 고른 인쇄소다. 고르지 않았으면 `null`이다. */
  const basis = $derived(findPrinter(calc.basis));
  /** 추정한 두께로 계산했는지다. 결과 옆에 알린다. */
  const estimated = $derived(result !== null && usesEstimate(calc, data.papers));
  /** 제본 보정 칸 아래의 안내다. 기준 인쇄소가 있으면 그 인쇄소의 안내를 알린다. */
  const allowanceHint = $derived(
    !basis
      ? t("보정은 인쇄소가 책등에 더하라고 한 여유예요.")
      : basis.allowanceMm === null
        ? t("{0}의 보정 안내는 확인하지 못했어요.", basis.name)
        : basis.allowanceMm === 0
          ? t("{0}의 계산기는 보정을 더하지 않아요.", basis.name)
          : t("{0} 안내는 +{1} mm예요.", basis.name, formatInput(basis.allowanceMm)),
  );

  /** 묶음의 칸이 잘못된 까닭이다. 잘못되지 않았으면 `null`이다. */
  function groupIssue(index: number, field: "count" | "thickness"): IssueReason | null {
    if (spine.ok) return null;
    for (const issue of spine.issues) {
      if (issue.field === field && issue.group === index) return issue.reason;
    }
    return null;
  }

  const allowanceIssue = $derived.by<IssueReason | null>(() => {
    if (spine.ok) return null;
    for (const issue of spine.issues) if (issue.field === "allowance") return issue.reason;
    return null;
  });

  /** 결과를 내지 못한 까닭을 한 줄로 알린다. 가장 먼저 채워야 하는 칸부터 알린다. */
  const problem = $derived.by(() => {
    if (spine.ok) return null;
    const issue = spine.issues[0];
    const where = groups.length > 1 && "group" in issue ? t("내지 {0}의 ", issue.group + 1) : "";
    if (issue.field === "count") {
      const unit = groups[issue.group]?.unit === "sheets" ? t("장수|수량") : t("페이지 수|수량");
      if (issue.reason === "empty") return t("{0}{1}를 입력하면 책등 두께가 나와요.", where, unit);
      if (issue.reason === "tooLarge") return t("{0}{1}가 너무 커요.", where, unit);
      return t("{0}{1}는 1 이상의 정수로 입력해 주세요.", where, unit);
    }
    if (issue.field === "thickness") {
      if (issue.reason === "empty") return t("{0}용지 1장 두께를 입력해 주세요.", where);
      if (issue.reason === "tooLarge") return t("{0}용지 두께가 너무 커요. μm 단위인지 확인해 주세요.", where);
      return t("{0}용지 두께는 0보다 큰 숫자로 입력해 주세요.", where);
    }
    if (issue.field === "allowance") {
      if (issue.reason === "empty") return t("제본 보정을 입력해 주세요. 없으면 0이에요.");
      if (issue.reason === "tooLarge") return t("제본 보정이 너무 커요.");
      return t("제본 보정은 0 이상의 숫자로 입력해 주세요.");
    }
    return t("내지를 하나 이상 넣어 주세요.");
  });

  /** 칸에 잘못된 표시를 하는지다. 아직 비워 둔 칸은 표시하지 않는다. */
  function marked(reason: IssueReason | null): boolean {
    return reason !== null && reason !== "empty";
  }

  // 입력이 바뀌면 잠시 뒤에 저장한다. 다음에 열면 마지막 입력으로 시작한다.
  $effect(() => {
    const json = serializeState(calc);
    clearTimeout(calcTimer);
    if (!ready || json === savedCalc) return;
    calcTimer = setTimeout(() => void persistCalc(json), SAVE_DELAY);
  });

  // 색과 투명도가 바뀌면 잠시 뒤에 저장한다.
  $effect(() => {
    const json = serializeSenecaAppearance(appearance);
    clearTimeout(appearanceTimer);
    if (!ready || json === savedAppearance) return;
    appearanceTimer = setTimeout(() => void persistAppearance(json), SAVE_DELAY);
  });

  // 계산기에 정한 색이 바뀌면 창과 바로가기의 아이콘을 다시 그린다. 저장된 모양을 읽은 뒤부터다.
  $effect(() => {
    const colors = appearance.colors;
    if (ready) setWidgetIconColors(colors, currentTheme());
  });

  /** 보이는 오류가 입력이나 모양을 저장하다 난 것인지다. 다음 저장이 되면 그 오류를 지운다. */
  let persistFailed = false;

  function persisted(): void {
    if (!persistFailed) return;
    persistFailed = false;
    error = null;
  }

  function persistError(cause: unknown): void {
    persistFailed = true;
    error = describeError(cause);
  }

  async function persistCalc(json: string): Promise<void> {
    try {
      await setSetting(STATE_KEY, json);
      savedCalc = json;
      persisted();
    } catch (cause) {
      persistError(cause);
    }
  }

  async function persistAppearance(json: string): Promise<void> {
    try {
      await setSetting(SENECA_WIDGET_KEY, json);
      savedAppearance = json;
      persisted();
    } catch (cause) {
      persistError(cause);
    }
  }

  /** 기다리는 중인 저장을 바로 마친다. */
  async function flush(): Promise<void> {
    clearTimeout(calcTimer);
    clearTimeout(appearanceTimer);
    if (!ready) return;
    const calcJson = serializeState(calc);
    if (calcJson !== savedCalc) await persistCalc(calcJson);
    const appearanceJson = serializeSenecaAppearance(appearance);
    if (appearanceJson !== savedAppearance) await persistAppearance(appearanceJson);
  }

  /** 용지나 프리셋을 적는 칸이 열려 있는지다. 적던 내용은 저장하기 전에는 이 창에만 있다. */
  let drafting = $state(false);

  async function settleForUpdate(): Promise<Settled> {
    await flush();
    if (drafting) return "draft";
    const saved = serializeState(calc) === savedCalc && serializeSenecaAppearance(appearance) === savedAppearance;
    return !ready || saved ? "ready" : "unsaved";
  }

  /** 저장소를 부르는 동작이다. 실패하면 창 위쪽이나 떠 있는 판에 까닭을 보이고 `false`를 돌려준다. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      error = null;
      persistFailed = false;
      return true;
    } catch (cause) {
      persistFailed = false;
      error = describeError(cause);
      return false;
    }
  }

  // 판은 창을 덮으므로 판이 떠 있는 동안의 오류는 판 안에 보인다.
  setContext(SHEET_ERROR, () => error);

  // 판을 열거나 닫으면 앞선 오류를 지운다. 다른 화면의 오류가 남아 따라다니지 않게 한다.
  $effect(() => {
    void sheet;
    error = null;
  });

  function notify(message: string, actionLabel?: string, onaction?: () => void, tone: ToastState["tone"] = "check"): void {
    toast = { id: ++toastId, message, actionLabel, onaction, tone };
  }

  /** 창의 아래에서 솟는 물방울이다. 메모 창의 복사 알림과 같은 모양과 움직임이다. */
  let drop = $state<WaterDrop | null>(null);

  $effect(() => {
    const item = toast;
    if (!item) {
      drop?.hide();
      return;
    }
    const close = (): void => {
      if (toast?.id === item.id) toast = null;
    };
    void drop?.show({
      id: item.id,
      text: item.message,
      icon: item.tone,
      duration: TOAST_DURATION,
      actions:
        item.actionLabel && item.onaction
          ? [
              { label: item.actionLabel, run: item.onaction },
              { label: t("안내 닫기"), icon: "close", run: close },
            ]
          : [],
      onexpire: close,
    });
  });

  /** 묶음 하나를 바꾼다. 용지나 평량이 바뀌었으면 최근에 쓴 용지로 기록한다. */
  function setGroup(index: number, next: GroupState): void {
    const before = calc.groups[index];
    calc = { ...calc, groups: calc.groups.map((group, at) => (at === index ? next : group)) };
    if (next.paper !== null && (next.paper !== before.paper || next.gsm !== before.gsm)) {
      // 기록하지 못해도 계산에는 지장이 없으므로 알리지 않는다.
      void data.touchRecent({ paper: next.paper, gsm: next.gsm ?? 0 }).catch(() => {});
    }
  }

  function setCover(cover: CoverState): void {
    calc = { ...calc, cover };
  }

  /** 혼합 내지를 켜고 끈다. 처음 켜면 둘째 묶음을 하나 놓는다. 끄더라도 넣어 둔 묶음은 남는다. */
  function setMixed(mixed: boolean): void {
    const groups = mixed && calc.groups.length === 1 ? [...calc.groups, newGroup()] : calc.groups;
    calc = withMixed({ ...calc, groups }, mixed);
  }

  /** 더하는 묶음은 첫 묶음의 인쇄 방식을 따르고 용지는 비워 둔다. */
  function newGroup(): GroupState {
    return { ...emptyGroup(), mode: first.mode };
  }

  function addGroup(): void {
    if (calc.groups.length >= MAX_GROUPS) return;
    calc = { ...calc, groups: [...calc.groups, newGroup()] };
  }

  function removeGroup(index: number): void {
    const groups = calc.groups.filter((_, at) => at !== index);
    calc = withMixed({ ...calc, groups }, groups.length > 1);
  }

  function pick(index: number, choice: PaperPick): void {
    setGroup(index, applyPick(calc.groups[index], choice, basis));
    sheet = null;
  }

  /** 복사했으면 `true`다. */
  async function copy(text: string, message: string, mark: "spine" | "report" | null = null): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
      if (mark) {
        copied = mark;
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => (copied = null), 1600);
      }
      return true;
    } catch {
      notify(t("복사하지 못했어요."), undefined, undefined, "warn");
      return false;
    }
  }

  function copyReport(): void {
    const lines = reportLines(calc, data.papers);
    if (lines) void copy(lines.join("\n"), t("계산 내역을 복사했어요."), "report");
  }

  function openMemo(lines: string[] | null): void {
    if (lines) sheet = { type: "memo", lines };
  }

  async function addToMemo(noteId: string | null, lines: string[]): Promise<void> {
    if (adding) return;
    adding = true;
    try {
      const patch = await addNoteText(noteId, lines);
      error = null;
      sheet = null;
      notify(t("메모에 추가했어요."), t("메모 열기"), () => {
        toast = null;
        void run(() => openNoteWindow(patch.noteId));
      });
    } catch (cause) {
      error = describeError(cause);
    } finally {
      adding = false;
    }
  }

  async function saveHistory(): Promise<void> {
    const snapshot = makeSnapshot(calc);
    if (!snapshot) {
      notify(t("계산을 마친 뒤에 저장할 수 있어요."), undefined, undefined, "info");
      return;
    }
    if (await run(() => data.addHistory(snapshot))) {
      notify(t("계산 기록에 저장했어요."), t("기록 보기"), () => {
        toast = null;
        sheet = { type: "history" };
      });
    }
  }

  /** 입력을 통째로 바꾼다. 바꾸기 전의 입력으로 되돌릴 수 있게 한다. */
  function replaceCalc(next: CalcState, message: string): void {
    const before = calc;
    calc = next;
    notify(message, t("되돌리기|계산"), () => {
      calc = before;
      toast = null;
    });
  }

  function loadHistory(entry: HistoryEntry): void {
    const loaded = readSnapshot(entry.snapshot);
    if (!loaded) {
      notify(t("이 기록은 읽을 수 없어요."), undefined, undefined, "warn");
      return;
    }
    sheet = null;
    replaceCalc(loaded, t("기록을 불러왔어요."));
  }

  function historyLines(entry: HistoryEntry): string[] | null {
    const loaded = readSnapshot(entry.snapshot);
    const lines = loaded ? reportLines(loaded, data.papers) : null;
    if (!lines) notify(t("이 기록은 읽을 수 없어요."), undefined, undefined, "warn");
    return lines;
  }

  /** 기준 인쇄소를 바꾼다. 기본값을 쓰던 두께와, 인쇄소가 안내한 보정과 도련이 함께 바뀐다. */
  function setBasis(id: string): void {
    const next = findPrinter(id);
    replaceCalc(
      applyBasis(calc, next?.id ?? null, data.papers),
      next ? t("{0} 기준으로 바꿨어요.", next.name) : t("기준 인쇄소를 풀었어요."),
    );
  }

  function applyPreset(preset: PrinterPreset): void {
    sheet = null;
    replaceCalc(
      {
        ...calc,
        allowance: formatInput(preset.allowanceMm),
        cover: { ...calc.cover, bleed: formatInput(preset.bleedMm) },
      },
      t("{0} 프리셋을 적용했어요.", preset.name),
    );
  }

  /** 사용자 용지를 고친 뒤에 그 용지를 쓰는 묶음의 이름과 평량을 맞춘다. 직접 넣은 두께는 그대로 둔다. */
  function syncCustomPaper(paper: CustomPaper): void {
    const key = `custom:${paper.id}`;
    if (!calc.groups.some((group) => group.paper === key)) return;
    calc = {
      ...calc,
      groups: calc.groups.map((group) => {
        if (group.paper !== key) return group;
        const renamed = { ...group, name: paper.name, gsm: paper.gsm };
        return group.source === "user" ? renamed : restoreThickness(renamed, [paper]);
      }),
    };
  }

  /** 지운 사용자 용지를 쓰던 묶음은 용지만 비우고 넣어 둔 두께는 직접 넣은 값으로 남긴다. */
  function dropCustomPaper(id: string): void {
    if (!calc.groups.some((group) => customPaperId(group.paper) === id)) return;
    calc = {
      ...calc,
      groups: calc.groups.map((group) => (customPaperId(group.paper) === id ? applyPick(group, { kind: "none" }) : group)),
    };
  }

  async function togglePin(): Promise<void> {
    const next = !pinned;
    if (await run(() => setWidgetWindowPinned(next))) {
      pinned = next;
      // 고정하면 핀이 스프링 곡선으로 커졌다가 돌아온다.
      if (next) springPop(pinButton?.querySelector("svg"), 0.4);
    }
  }

  function scheduleGeometrySave(): void {
    clearTimeout(geometryTimer);
    geometryTimer = setTimeout(() => {
      // 위치 저장의 실패는 알리지 않는다. 다음 이동 때 다시 저장한다.
      void saveWidgetWindowGeometry().catch(() => {});
    }, GEOMETRY_SAVE_DELAY);
  }

  /** 사용자가 창을 닫을 때 입력과 모양과 마지막 위치를 저장하고 다음 실행 때 다시 열지 않도록 기록한다. */
  async function beforeClose(): Promise<void> {
    clearTimeout(geometryTimer);
    await flush();
    await saveWidgetWindowGeometry().catch(() => {});
    await markWidgetWindowClosed().catch(() => {});
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = resolveAppShortcut(event);
    if (action === null) return;
    // 편집기가 없는 창이다. 웹뷰의 기본 동작(인쇄, 페이지 저장)이 나오지 않게 막는다.
    event.preventDefault();
    // 사용법 안내(F1)는 모든 창에서 앱이 함께 연다.
    if (event.repeat || confirm !== null || helpOpen) return;
    if (action === "close-window") void appWindow.close();
    else if (action === "save") void saveHistory();
  }

  onMount(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    function keep(registration: Promise<() => void>): void {
      void registration
        .then((stop) => {
          if (disposed) stop();
          else stops.push(stop);
        })
        .catch(() => {});
    }

    const loaded = Promise.allSettled([
      getSetting(STATE_KEY).then((value) => {
        if (disposed) return;
        calc = parseState(value);
        savedCalc = value === null ? "" : serializeState(calc);
      }).catch(() => {
        if (!disposed) error = t("마지막 입력을 불러오지 못했어요. 값을 바꾸면 새 입력으로 저장돼요.");
      }),
      getSetting(SENECA_WIDGET_KEY).then((value) => {
        if (disposed) return;
        appearance = parseSenecaAppearance(value);
        savedAppearance = serializeSenecaAppearance(appearance);
      }),
      widgetWindowState().then((state) => {
        if (!disposed) pinned = state.pinned;
      }),
      data.load().catch((cause) => {
        if (!disposed) error = describeError(cause);
      }),
    ]).then(() => {
      ready = true;
      // 저장된 색을 읽었으므로 아이콘을 계산기의 색으로 그린다.
      if (!disposed) setWidgetIconColors(appearance.colors, currentTheme());
    });

    keep(appWindow.onMoved(scheduleGeometrySave));
    keep(appWindow.onResized(scheduleGeometrySave));
    keep(appWindow.onCloseRequested(beforeClose));
    keep(followLanguage(settleForUpdate));
    // 백업으로 되돌리면 저장된 입력과 기록이 모두 바뀐다. 화면을 다시 불러온다.
    keep(listen("data-restored", () => void reloadWindow()));
    // 작업 표시줄 설정에 따라 큰 아이콘과 최소화 단추가 달라진다. 설정을 바꾸면 다시 맞춘다.
    void getTaskbarPolicy()
      .then((policy) => {
        if (disposed) return;
        inTaskbar = policy.seneca;
        return setIconPolicy(policy, currentTheme());
      })
      .catch(() => {});
    keep(
      listen<TaskbarPolicy>("taskbar-policy-changed", (event) => {
        inTaskbar = event.payload.seneca;
        void setIconPolicy(event.payload, currentTheme()).catch(() => {});
      }),
    );
    window.addEventListener("keydown", onKeydown);
    void revealWhenReady(loaded);

    return () => {
      disposed = true;
      clearTimeout(geometryTimer);
      clearTimeout(calcTimer);
      clearTimeout(appearanceTimer);
      clearTimeout(copiedTimer);
      window.removeEventListener("keydown", onKeydown);
      for (const stop of stops) stop();
    };
  });
</script>

{#snippet basisIcon()}<span class="basis-mark">{t("기준")}</span>{/snippet}

{#snippet countRow(group: GroupState, index: number)}
  {@const issue = groupIssue(index, "count")}
  <NumberField
    value={group.count}
    label={group.unit === "sheets" ? t("내지 장수") : t("내지 페이지 수")}
    unit={group.unit === "sheets" ? t("장") : t("쪽")}
    width={112}
    step={group.unit === "sheets" ? 1 : 2}
    invalid={marked(issue)}
    help={index > 0 ? undefined : group.unit === "sheets" ? "seneca-sheets" : "seneca-count"}
    oninput={(text) => setGroup(index, { ...group, count: text })}
  />
{/snippet}

<!--
  바탕화면에 띄워 두는 세네카(책등 두께) 계산기다. 입력을 바꾸면 결과가 바로 바뀌고, 계산하는 동안에는 저장소를 부르지 않는다.
  버튼과 입력 칸이 아닌 곳은 어디든 끌어 창을 옮긴다.
-->
<div class="widget" data-help-frame style={tokens} style:opacity={appearance.opacity / 100} use:dragRegion>
  <header class="bar" data-help-bar="seneca">
    <SenecaIcon size={28} />
    <h1>{t("세네카 계산기")}</h1>
    <div class="tools">
      <button
        type="button"
        class="pn-icon-button"
        data-help="pin"
        bind:this={pinButton}
        aria-label={t("항상 위에 고정")}
        aria-pressed={pinned}
        title={pinned ? t("고정 해제") : t("항상 위에 고정")}
        onclick={togglePin}
      >
        <Pin size={16} fill={pinned ? "currentColor" : "none"} />
      </button>
      <div class="more">
        <button
          type="button"
          class="pn-icon-button"
          aria-label={t("더보기")}
          data-help="seneca-more"
          data-sheet-return
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={t("더보기")}
          onclick={() => (menuOpen = !menuOpen)}
        >
          <Ellipsis size={18} />
        </button>
        <PopoverMenu bind:open={menuOpen} label={t("더보기")}>
          <button type="button" class="menu-item" role="menuitem" onclick={() => void saveHistory()}>
            <Save size={16} /> {t("계산 기록 저장")}
          </button>
          <button type="button" class="menu-item" role="menuitem" onclick={() => (sheet = { type: "history" })}>
            <History size={16} /> {t("계산 기록")}
          </button>
          <div class="menu-separator"></div>
          <button type="button" class="menu-item" role="menuitem" onclick={() => (sheet = { type: "papers", from: null })}>
            <Files size={16} /> {t("용지 관리")}
          </button>
          <button type="button" class="menu-item" role="menuitem" onclick={() => (sheet = { type: "presets" })}>
            <Building2 size={16} /> {t("인쇄소별 프리셋")}
          </button>
          <button type="button" class="menu-item" role="menuitem" onclick={() => (sheet = { type: "appearance" })}>
            <Palette size={16} /> {t("위젯 색상과 투명도")}
          </button>
          <div class="menu-separator"></div>
          <button
            type="button"
            class="menu-item"
            role="menuitem"
            onclick={() => replaceCalc(defaultState(), t("계산을 초기화했어요."))}
          >
            <RotateCcw size={16} /> {t("계산 초기화")}
          </button>
          <button
            type="button"
            class="menu-item"
            role="menuitem"
            onclick={() => {
              menuOpen = false;
              onhelp();
            }}
          >
            <CircleQuestionMark size={16} /> {t("사용법")}
          </button>
        </PopoverMenu>
      </div>
      {#if inTaskbar}
        <button type="button" class="pn-icon-button" aria-label={t("최소화")} title={t("최소화")} onclick={() => void appWindow.minimize()}>
          <Minus size={16} />
        </button>
      {/if}
      <button type="button" class="pn-icon-button close" aria-label={t("닫기")} title={t("닫기")} onclick={() => void appWindow.close()}>
        <X size={16} />
      </button>
    </div>
  </header>

  {#if error && sheet === null}
    <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
  {/if}

  <!-- 판이 떠 있는 동안에는 뒤의 화면이 포커스와 입력을 받지 않는다. 사용법 안내는 이 영역을 넘겨 가며 보여 준다. -->
  <div class="body" data-help-scroll inert={sheet !== null}>
    <section class="result" aria-live="polite" use:enter={{ index: 0 }}>
      <div class="result-head">
        <span class="result-label">{t("예상 책등 두께")}</span>
        <button
          type="button"
          class="pn-icon-button info"
          data-help="seneca-method"
          aria-label={t("계산 방법 보기")}
          title={t("계산 방법 보기")}
          onclick={() => (sheet = { type: "method" })}
        >
          <Info size={15} />
        </button>
        {#if estimated}
          <span class="sn-tag warn estimated" title={t("출처에서 확인한 두께가 아니라 추정한 두께로 계산했어요")} in:popIn={{ y: 0, scale: 0.7, duration: 240 }}>
            {t("추정값 포함")}
          </span>
        {/if}
        <button
          type="button"
          class="pn-button copy"
          data-help="seneca-copy"
          disabled={result === null}
          title={t("책등 두께의 숫자만 복사해요")}
          onclick={() => result && void copy(formatMm(result.spineMm), t("책등 두께({0})를 복사했어요.", formatMm(result.spineMm)), "spine")}
        >
          {#if copied === "spine"}
            <span class="copy-icon" in:popIn={{ y: 0, scale: 0.4, duration: 320 }}><Check size={15} /></span>
          {:else}
            <span class="copy-icon"><Copy size={15} /></span>
          {/if}
          {t("복사")}
        </button>
      </div>
      <p class="value" class:empty={result === null}>
        <strong>{result ? formatMm(result.spineMm) : "–"}</strong>
        <span>mm</span>
      </p>
      {#if result}
        <p class="chips">
          <span class="chip">{t("내지 {0} mm", formatMm(result.interiorMm))}</span>
          <span class="plus" aria-hidden="true">+</span>
          <span class="chip">{t("제본 보정 {0} mm", formatMm(result.allowanceMm))}</span>
        </p>
      {:else}
        <p class="chips problem">{problem}</p>
      {/if}
    </section>

    <section class="block" use:enter={{ index: 1 }}>
      <div class="block-head">
        <span class="sn-label" id="{uid}-paper">{calc.mixed ? t("용지 · 내지 1") : t("용지")}</span>
        <span class="basis" id="{uid}-basis" data-help="seneca-basis" role="group" aria-label={t("기준 인쇄소")} title={t("기준 인쇄소")}>
          <SelectMenu
            compact
            options={BASIS_OPTIONS}
            value={basis?.id ?? BASIS_AUTO}
            labelledby="{uid}-basis"
            icon={basisIcon}
            onchange={setBasis}
          />
        </span>
        <label class="mixed" data-help="seneca-mixed">
          <span class="sn-hint">{t("혼합 내지")}</span>
          <Toggle checked={calc.mixed} label={t("혼합 내지")} onchange={setMixed} />
        </label>
      </div>
      <PaperFields
        group={first}
        papers={data.papers}
        {basis}
        favorite={first.paper !== null && data.isFavorite({ paper: first.paper, gsm: first.gsm ?? 0 })}
        issue={groupIssue(0, "thickness")}
        onchange={(next) => setGroup(0, next)}
        onpick={() => (sheet = { type: "picker", group: 0 })}
        onfavorite={(next) =>
          first.paper !== null && void run(() => data.setFavorite({ paper: first.paper as string, gsm: first.gsm ?? 0 }, next))}
      />
    </section>

    <section class="block" use:enter={{ index: 2 }}>
      <div class="line">
        <span class="sn-label grow">{t("인쇄 방식")}</span>
        <div data-help="seneca-mode">
          <Segmented
            options={MODES}
            value={first.mode}
            label={t("인쇄 방식")}
            size="sm"
            disabled={first.unit === "sheets"}
            onchange={(mode: PrintMode) => setGroup(0, { ...first, mode })}
          />
        </div>
      </div>
      <div class="line">
        {#if calc.mixed}
          <Segmented
            options={UNITS}
            value={first.unit}
            label={t("수량을 세는 단위")}
            size="sm"
            onchange={(unit) => setGroup(0, { ...first, unit })}
          />
          <span class="grow"></span>
        {:else}
          <span class="sn-label grow">{t("내지 페이지 수")}</span>
        {/if}
        {@render countRow(first, 0)}
      </div>
      <div class="line">
        <span class="sn-label grow">{t("표지·제본 보정")}</span>
        <NumberField
          value={calc.allowance}
          label={t("표지·제본 보정")}
          unit="mm"
          width={112}
          step={0.1}
          invalid={marked(allowanceIssue)}
          help="seneca-allowance"
          oninput={(text) => (calc = { ...calc, allowance: text })}
        />
      </div>
      <p class="sn-hint">
        {#if result}
          {t("내지 {0}장 기준{1} · {2}", result.sheets, groups.length === 1 && first.unit === "pages"
            ? ` (${first.mode === "double" ? t("양면") : t("단면")})`
            : "", allowanceHint)}
        {:else}
          {allowanceHint}{basis ? "" : t(" 없으면 0으로 둬요.")}
        {/if}
      </p>
    </section>

    {#if calc.mixed}
      <section class="groups" aria-label={t("혼합 내지")} transition:expand={{ duration: 280 }}>
        {#each calc.groups as group, index (index)}
          {#if index > 0}
            {@const part = result?.groups[index]}
            <div class="group">
              <div class="block-head">
                <span class="sn-label"><Layers size={15} /> {t("내지 {0}", index + 1)}</span>
                {#if part}<span class="sn-hint" in:fadeIn>{t("{0}장 · {1} mm", part.sheets, formatMm(part.thicknessMm))}</span>{/if}
                <button
                  type="button"
                  class="pn-icon-button small"
                  aria-label={t("내지 {0} 지우기", index + 1)}
                  title={t("이 내지 지우기")}
                  onclick={() => removeGroup(index)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <PaperFields
                {group}
                papers={data.papers}
                {basis}
                favorite={group.paper !== null && data.isFavorite({ paper: group.paper, gsm: group.gsm ?? 0 })}
                issue={groupIssue(index, "thickness")}
                onchange={(next) => setGroup(index, next)}
                onpick={() => (sheet = { type: "picker", group: index })}
                onfavorite={(next) =>
                  group.paper !== null &&
                  void run(() => data.setFavorite({ paper: group.paper as string, gsm: group.gsm ?? 0 }, next))}
              />
              <div class="line">
                <Segmented
                  options={UNITS}
                  value={group.unit}
                  label={t("수량을 세는 단위")}
                  size="sm"
                  onchange={(unit) => setGroup(index, { ...group, unit })}
                />
                {#if group.unit === "pages"}
                  <Segmented
                    options={MODES}
                    value={group.mode}
                    label={t("인쇄 방식")}
                    size="sm"
                    onchange={(mode: PrintMode) => setGroup(index, { ...group, mode })}
                  />
                {/if}
                <span class="grow"></span>
                {@render countRow(group, index)}
              </div>
            </div>
          {/if}
        {/each}
        <button type="button" class="pn-button add" disabled={calc.groups.length >= MAX_GROUPS} onclick={addGroup}>
          <Plus size={15} />
          {t("내지 추가")}
        </button>
      </section>
    {/if}

    <div use:enter={{ index: 3 }}>
      <CoverSection
        cover={calc.cover}
        spineMm={result?.spineMm ?? null}
        outcome={computed.cover}
        onchange={setCover}
        oncopy={(text) => copy(text, t("작업 크기를 복사했어요."))}
      />
    </div>

    <div class="actions" use:enter={{ index: 4 }}>
      <button
        type="button"
        class="pn-button-primary"
        data-help="seneca-memo"
        disabled={result === null}
        onclick={() => openMemo(reportLines(calc, data.papers))}
      >
        <NotebookPen size={16} />
        {t("계산 내역을 메모에 추가")}
      </button>
      <button type="button" class="pn-button" data-help="seneca-report" disabled={result === null} onclick={copyReport}>
        {#if copied === "report"}
          <span class="copy-icon" in:popIn={{ y: 0, scale: 0.4, duration: 320 }}><Check size={15} /></span>
        {:else}
          <span class="copy-icon"><Copy size={15} /></span>
        {/if}
        {t("계산 내역 복사")}
      </button>
    </div>
    <p class="notice" use:enter={{ index: 5 }}>
      <Info size={13} />
      {t("계산값은 참고용이며, 실제 제작 전 인쇄소에 최종 두께를 확인하세요.")}
    </p>
  </div>

  {#if sheet?.type === "picker"}
    {@const target = sheet.group}
    <PaperPicker
      current={calc.groups[target]?.paper ?? null}
      currentGsm={calc.groups[target]?.gsm ?? null}
      papers={data.papers}
      {basis}
      favorites={data.favorites}
      recents={data.recents}
      onselect={(choice) => pick(target, choice)}
      onmanage={() => (sheet = { type: "papers", from: target })}
      onclose={() => (sheet = null)}
    />
  {:else if sheet?.type === "papers"}
    {@const from = sheet.from}
    <PaperManagerSheet
      bind:drafting
      papers={data.papers}
      onsave={async (id, input) => {
        let saved: CustomPaper | null = null;
        const ok = await run(async () => {
          saved = await data.savePaper(id, input);
        });
        if (saved) syncCustomPaper(saved);
        return ok;
      }}
      ondelete={(paper) =>
        (confirm = {
          title: t("용지를 지울까요?"),
          message: t("\"{0} {1}g\"을 지워요. 이 용지의 즐겨찾기도 함께 지워져요. 저장해 둔 계산 기록은 그대로예요.", paper.name, formatInput(paper.gsm)),
          confirmLabel: t("지우기"),
          run: async () => {
            await data.deletePaper(paper.id);
            dropCustomPaper(paper.id);
          },
        })}
      onclose={() => (sheet = from === null ? null : { type: "picker", group: from })}
    />
  {:else if sheet?.type === "history"}
    <HistorySheet
      history={data.history}
      onload={loadHistory}
      onrename={(entry, title) => void run(() => data.renameHistory(entry.id, title))}
      onfavorite={(entry, favorite) => void run(() => data.setHistoryFavorite(entry.id, favorite))}
      oncopy={(entry) => {
        const lines = historyLines(entry);
        if (lines) void copy(lines.join("\n"), t("계산 내역을 복사했어요."));
      }}
      onmemo={(entry) => openMemo(historyLines(entry))}
      ondelete={(entry) =>
        (confirm = {
          title: t("기록을 지울까요?"),
          message: t("\"{0}\" 기록을 지워요. 되돌릴 수 없어요.", entry.title),
          confirmLabel: t("지우기"),
          run: () => data.deleteHistory(entry.id),
        })}
      onclose={() => (sheet = null)}
    />
  {:else if sheet?.type === "presets"}
    <PresetSheet
      bind:drafting
      presets={data.presets}
      allowance={calc.allowance}
      bleed={calc.cover.bleed}
      onapply={applyPreset}
      onsave={(id, input) => run(() => data.savePreset(id, input))}
      ondelete={(preset) =>
        (confirm = {
          title: t("프리셋을 지울까요?"),
          message: t("\"{0}\" 프리셋을 지워요. 지금 계산기에 들어 있는 값은 그대로예요.", preset.name),
          confirmLabel: t("지우기"),
          run: () => data.deletePreset(preset.id),
        })}
      onclose={() => (sheet = null)}
    />
  {:else if sheet?.type === "appearance"}
    <AppearanceSheet {appearance} onchange={(next) => (appearance = next)} onclose={() => (sheet = null)} />
  {:else if sheet?.type === "method"}
    <MethodSheet onclose={() => (sheet = null)} />
  {:else if sheet?.type === "memo"}
    {@const lines = sheet.lines}
    <MemoSheet {lines} busy={adding} onadd={(noteId) => void addToMemo(noteId, lines)} onclose={() => (sheet = null)} />
  {/if}

  <WaterDrop bind:this={drop} place="window" />
  <UpdateNotice away={sheet !== null || confirm !== null || helpOpen} settle={settleForUpdate} />

  {#if confirm}
    {@const pending = confirm}
    <ConfirmDialog
      title={pending.title}
      message={pending.message}
      confirmLabel={pending.confirmLabel}
      onconfirm={() => {
        confirm = null;
        void run(pending.run);
      }}
      oncancel={() => (confirm = null)}
    />
  {/if}
</div>

<!-- 둥근 모서리 밖의 투명한 자리까지 잡히도록 틀 밖에 둔다. -->
<ResizeGrips />

<style>
  :global(html[data-window="widget"]),
  :global(html[data-window="widget"] body) {
    background: transparent;
  }

  /* 창에 그리는 것은 모두 둥근 모서리 안에 든다. 창 전체를 덮는 확인 창과 그 바탕도 모서리가 잘린다. */
  :global(html[data-window="widget"] body) {
    border-radius: 24px;
    contain: paint;
  }

  /*
   * 창 전체가 같은 정도로 비친다. 색을 정했으면 이 요소에 준 변수가 안의 화면에 그대로 쓰인다.
   * 바탕은 한 가지 색으로 칠하고, 결과만 옅은 강조색의 면으로 구별한다.
   */
  .widget {
    position: relative;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--pn-surface) 50%, var(--pn-border));
    border-radius: 24px;
    background: var(--pn-bg);
    color: var(--pn-text);
    /* 안내 글이 낱말의 가운데에서 끊기지 않게 한다. 띄어쓰기가 없는 긴 글은 어디서든 끊는다. */
    word-break: keep-all;
    overflow-wrap: anywhere;
    /* 어디를 끌어도 창이 옮겨지므로 글자는 선택되지 않게 한다. 결과와 입력 칸의 글자는 선택할 수 있다. */
    user-select: none;
    transition: opacity 200ms var(--pn-ease-soft);
    animation: widget-in 320ms var(--pn-ease-soft) backwards;
  }

  @keyframes widget-in {
    from {
      opacity: 0;
    }
  }

  .bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: 54px;
    /* 사용법 안내의 단추 줄이 놓일 자리다. 아래의 자리는 본문이 비운다. */
    margin-top: var(--pn-help-band);
    padding: 0 10px 0 16px;
    transition: margin var(--pn-help-shift) var(--pn-ease-soft);
  }

  h1 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 16px;
    font-weight: 800;
    letter-spacing: -0.015em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tools {
    display: flex;
    flex: none;
    gap: 2px;
  }

  .more {
    position: relative;
    display: flex;
  }

  .close:hover:not(:disabled) {
    background: var(--pn-close);
    color: var(--pn-on-danger);
  }

  .error {
    flex: none;
    margin: 0 16px 8px;
    padding: 8px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--pn-danger) 10%, var(--pn-surface));
    color: var(--pn-danger);
    font-size: 12.5px;
    font-weight: 600;
    user-select: text;
  }

  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    margin-bottom: var(--pn-help-band);
    padding: 2px 16px 16px;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-gutter: stable both-edges;
    transition: margin var(--pn-help-shift) var(--pn-ease-soft);
  }

  /* 결과다. 시안처럼 가장 큰 글자로 보이고 옅은 강조색의 면에 놓인다. */
  .result {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    padding: 16px 18px 16px;
    border-radius: 18px;
    background: var(--pn-accent-soft);
  }

  .result-head {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 32px;
  }

  .result-label {
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 700;
  }

  .info {
    width: 26px;
    height: 26px;
    margin-right: auto;
    color: var(--pn-text-subtle);
  }

  .estimated {
    margin-right: 8px;
  }

  .copy {
    flex: none;
    border-color: transparent;
    box-shadow: var(--pn-shadow-sm);
    font-weight: 700;
  }

  .copy-icon {
    display: inline-flex;
    color: var(--pn-accent-text);
  }

  .value {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    color: var(--pn-accent-text);
    line-height: 1.1;
    user-select: text;
  }

  .value strong {
    font-size: 46px;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: -0.03em;
  }

  .value span {
    font-size: 22px;
    font-weight: 800;
  }

  .value.empty {
    color: var(--pn-text-done);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 26px;
    margin: 8px 0 0;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    user-select: text;
  }

  .plus {
    color: var(--pn-text-subtle);
    font-weight: 700;
  }

  .problem {
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-weight: 600;
  }

  .block,
  .group {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .block-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
  }

  .block-head > .sn-label {
    display: inline-flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .block-head > .sn-label > :global(svg) {
    color: var(--pn-accent-text);
  }

  .basis {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
  }

  .basis-mark {
    color: var(--pn-text-subtle);
    font-weight: 500;
  }

  .mixed {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
  }

  .grow {
    flex: 1;
    min-width: 0;
  }

  .groups {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 10px;
  }

  .group {
    padding: 12px;
    border: 1px solid var(--pn-border);
    border-radius: 14px;
    background: var(--pn-app-pane);
  }

  .small {
    width: 28px;
    height: 28px;
  }

  .add {
    align-self: flex-start;
  }

  .actions {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    gap: 8px;
  }

  .actions > button {
    height: 40px;
    padding: 0 10px;
    border-radius: 11px;
    font-size: 13.5px;
    white-space: nowrap;
  }

  .notice {
    display: flex;
    flex: none;
    align-items: flex-start;
    justify-content: center;
    gap: 5px;
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    line-height: 1.5;
    text-wrap: pretty;
  }

  .notice > :global(svg) {
    flex: none;
    margin-top: 2px;
  }
</style>
