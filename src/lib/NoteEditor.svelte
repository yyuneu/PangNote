<script lang="ts">
  import ALargeSmall from "@lucide/svelte/icons/a-large-small";
  import Bold from "@lucide/svelte/icons/bold";
  import Check from "@lucide/svelte/icons/check";
  import ChevronsRight from "@lucide/svelte/icons/chevrons-right";
  import Copy from "@lucide/svelte/icons/copy";
  import Calendar from "@lucide/svelte/icons/calendar";
  import Download from "@lucide/svelte/icons/download";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import ImageIcon from "@lucide/svelte/icons/image";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Italic from "@lucide/svelte/icons/italic";
  import List from "@lucide/svelte/icons/list";
  import ListOrdered from "@lucide/svelte/icons/list-ordered";
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import Minimize2 from "@lucide/svelte/icons/minimize-2";
  import SquareCheck from "@lucide/svelte/icons/square-check";
  import Type from "@lucide/svelte/icons/type";
  import Strikethrough from "@lucide/svelte/icons/strikethrough";
  import Underline from "@lucide/svelte/icons/underline";
  import type { Editor } from "@tiptap/core";
  import { Selection, TextSelection } from "@tiptap/pm/state";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebview, type DragDropEvent } from "@tauri-apps/api/webview";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, tick, type Snippet } from "svelte";

  import { language, t } from "./i18n";
  import { isBlankParagraph, KEEP_DUE } from "./editor/blockMeta";
  import { createNoteEditor, type ScrollInset } from "./editor/createEditor";
  import { COPIED_MILLISECONDS, COPY_TEXT_LIMIT, copyChipsIn, restoreText, toggleCopyChip } from "./editor/copyChip";
  import { dropImages, IMAGE_MIN_WIDTH, looksLikeImage, RESIZE_EVENT, selectedImage, startImageFile, type ImageAttrs } from "./editor/image";
  import { IMAGE_SIZES, imageRoom, refreshImageShare, widestImage, widthForShare } from "./editor/imageStart";
  import { forgetFailedImage, settleImages } from "./editor/imageStore";
  import { getImageMeta, openImageWindow, pickImageFile, probeImageFile, readImage, saveImageAs, type ImageProbe } from "./ipc/images";
  import ImageSizePanel from "./ui/ImageSizePanel.svelte";
  import ImageViewer from "./ui/ImageViewer.svelte";
  import { dropLinks, dropTargetAt, type DropLine, type DropTarget } from "./editor/fileDrop";
  import { fitTools, TOOL_GROUPS, type ToolId } from "./editor/toolbarFit";
  import { FIND_LIMIT, findState, setFindQuery, stepFind } from "./editor/findInNote";
  import type { FileLinkAttrs } from "./editor/fileLink";
  import { defaultLinkName, guessLinkKind } from "./editor/linkPath";
  import { isValidDateString, msUntilNextLocalMidnight, todayLocal } from "./editor/dday";
  import { applyTaskPatch } from "./editor/taskPatch";
  import { webUrl } from "./editor/webLink";
  import { listCalendar, NOTE_TASK_PATCHED, type TaskPatch } from "./ipc/calendar";
  import {
    describeError,
    getNote,
    inspectDroppedPaths,
    isNotFound,
    isRevisionConflict,
    openLink,
    openWebLink,
    pickLinkPath,
    saveNote,
    type DroppedPath,
    type Note,
  } from "./ipc/notes";
  import { glideTo } from "./motion/glideScroll";
  import { pressPop } from "./motion/pressPop";
  import { fitScale } from "./ui/calendar";
  import WaterDrop from "./ui/WaterDrop.svelte";
  import DatePicker from "./ui/DatePicker.svelte";
  import FindBar from "./ui/FindBar.svelte";
  import { noteLabel, type NoteLabel } from "./ui/noteLabel";
  import FileLinkDialog, { type LinkMode } from "./ui/FileLinkDialog.svelte";
  import PopoverMenu from "./ui/PopoverMenu.svelte";
  import StripTitle from "./ui/StripTitle.svelte";
  import { popIn, popOut } from "./motion/transitions";
  import { cssFontFamily } from "./fonts";
  import { SaveClient, type SaveState } from "./save/saveClient";

  let {
    noteId,
    readonly = false,
    sticky = false,
    fontFamily = null,
    autofocus = true,
    onsaved,
    onloaded,
    onabandon,
    onclose,
    strip,
    rolled = null,
    onneedview,
  }: {
    noteId: string;
    /** 내용을 바꿀 수 없게 보여 주는지 여부다. */
    readonly?: boolean;
    /** 독립 메모 창의 모양으로 표시한다. */
    sticky?: boolean;
    /** 본문에 쓰는 글꼴의 이름이다. `null`이면 기본 글꼴이다. 바꿔도 편집기를 다시 만들지 않고 문서도 건드리지 않는다. */
    fontFamily?: string | null;
    /** 불러온 뒤에 포커스를 가져올지 여부다. 목록에서 메모를 지워 옆의 메모가 열릴 때는 포커스를 목록에 둔다. */
    autofocus?: boolean;
    /** 변경이 모두 저장될 때마다 호출된다. */
    onsaved?: () => void;
    /** 메모를 불러온 뒤 호출된다. */
    onloaded?: (note: Note) => void;
    /**
     * 지워져서 저장할 수 없는 메모를 닫는다. 메모 관리 창이 준다.
     * 저장을 기다리면 닫을 수 없으므로 받은 쪽은 저장을 확인하지 않고 다른 메모로 옮긴다.
     */
    onabandon?: () => void;
    /** 창을 닫기 직전에, 변경을 모두 저장한 뒤 호출된다. */
    onclose?: () => Promise<void> | void;
    /** 독립 메모 창의 머리띠다. 편집기 위에 그리며 제목란을 받아 안에 놓는다. 주지 않으면 제목란을 본문 위에 둔다. */
    strip?: Snippet<[Snippet]>;
    /**
     * 창을 접고 펴는 동안과 접혀 있는 동안 고정할 편집기의 크기다. 창 크기가 바뀌는 동안 본문을 다시 배치하지 않고,
     * 스크롤 위치도 그대로 남는다. `hidden`이면 보이지 않고 입력도 받지 않는다.
     */
    rolled?: { width: number; height: number; hidden: boolean } | null;
    /** 저장하지 못한 안내처럼 사용자가 봐야 하는 것이 생기면 호출된다. 접혀 있는 창을 펴는 데 쓴다. */
    onneedview?: () => void;
  } = $props();

  const SAVE_STATE_LABEL: Record<SaveState, string> = {
    saved: t("저장됨"),
    saving: t("저장 중"),
    error: t("저장 실패 · 다시 시도 중"),
    conflict: t("저장할 수 없음"),
    gone: t("메모가 없어 저장할 수 없음"),
  };

  const ICON_SIZE = 18;
  /** 도구 모음의 크기다. 아래 스타일의 값과 같다. 묶음 사이는 간격 4px와 구분선 자리 9px다. */
  const TOOL_METRICS = { button: 32, gap: 2, groupGap: 13 };
  const TOOLBAR_GAP = 4;
  /** 묶음 안에서 사용법 안내가 함께 가리키는 단추들이다. */
  const TOOL_SETS: { help?: string; tools: ToolId[] }[][] = [
    [{ tools: ["style"] }, { help: "format", tools: ["bold", "italic", "underline", "strike"] }],
    [{ tools: ["checkbox", "due"] }, { help: "lists", tools: ["bullet", "ordered"] }],
    [{ tools: ["copy", "link", "image"] }],
  ];
  /**
   * 이 블록 수를 넘는 메모는 아주 긴 메모로 다룬다. 화면 밖 블록의 배치와 그리기를 미루고(content-visibility),
   * 저장 요청은 입력한 글자를 화면에 그린 뒤에 보낸다. 짧은 메모는 그대로 둔다.
   */
  const LONG_DOC_BLOCKS = 150;
  /** 화면을 그리지 않는 창(최소화 등)에서도 저장이 이만큼 넘게 밀리지 않게 한다. */
  const LONG_SAVE_FALLBACK_MS = 50;

  /** 달력의 대략적인 높이다. 아래에 이만큼 자리가 없으면 위로 연다. */
  const DUE_POPOVER_HEIGHT = 410;
  /** 달력과 메모 가장자리 사이의 여백이다. */
  const DUE_POPOVER_MARGIN = 8;

  interface DueAnchor {
    left: number;
    top: number;
    below: boolean;
  }

  let noteElement: HTMLElement;
  let longDoc = $state(false);

  /**
   * 다음 화면을 그린 뒤에 실행한다. 창이 가려져 화면을 그리지 않으면 잠시 뒤에 실행한다.
   * 긴 메모의 저장 직렬화가 입력한 글자의 표시를 늦추지 않게 한다. 의도적으로 모아 두는 지연은 없다.
   */
  function afterPaint(run: () => void): void {
    let done = false;
    const go = (): void => {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      run();
    };
    const fallback = setTimeout(go, LONG_SAVE_FALLBACK_MS);
    requestAnimationFrame(() => setTimeout(go, 0));
  }
  let dueAnchor = $state<DueAnchor | null>(null);

  /** 글자 크기 메뉴의 항목이다. 0은 본문이다. 단축키는 편집기의 기본 단축키와 같다. */
  const TEXT_STYLES = [
    { level: 0, label: t("본문"), keys: "Ctrl+Alt+0" },
    { level: 1, label: t("제목 1"), keys: "Ctrl+Alt+1" },
    { level: 2, label: t("제목 2"), keys: "Ctrl+Alt+2" },
    { level: 3, label: t("제목 3"), keys: "Ctrl+Alt+3" },
  ] as const;

  let styleMenuOpen = $state(false);

  /** 좁은 창에서 숨긴 서식·목록·링크 단추를 여는 메뉴다. */
  let overflowMenuOpen = $state(false);
  /** 너비가 모자라 숨은 도구 메뉴로 보낸 단추다. */
  let hiddenTools = $state<Set<ToolId>>(new Set());
  let toolbarElement = $state<HTMLElement | null>(null);
  let trailingElement = $state<HTMLElement | null>(null);
  /** 링크 추가·수정 창이다. `editPos`가 있으면 그 자리의 링크를 고친다. */
  let linkDialog = $state<{ mode: LinkMode; path: string; name: string; editPos: number | null } | null>(null);
  /** 링크를 오른쪽 클릭해 연 메뉴다. 좌표는 메모 영역 기준이다. */
  let chipMenu = $state<{ pos: number; attrs: FileLinkAttrs; left: number; top: number } | null>(null);
  let chipMenuOpen = $state(false);
  /** 클릭 복사를 오른쪽 클릭해 연 메뉴다. */
  let copyMenu = $state<{ pos: number; text: string; left: number; top: number } | null>(null);
  let copyMenuOpen = $state(false);
  /** 오른쪽 클릭한 이미지의 메뉴다. */
  let imageMenu = $state<{ pos: number; attrs: ImageAttrs; left: number; top: number } | null>(null);
  let imageMenuOpen = $state(false);
  /** 고른 이미지다. 그 위에 크기와 크게 보기 단추가 든 막대를 띄운다. */
  let imageSel = $state<{ pos: number; attrs: ImageAttrs } | null>(null);
  /** 막대의 자리와 지금 보이는 이미지의 폭이다. 이미지가 화면 밖이거나 끄는 중이면 `null`이다. */
  let imageBar = $state<{ left: number; top: number; narrow: boolean; width: number; panelTop: number; panelLeft: number } | null>(null);
  let sizePanelOpen = $state(false);
  /** 이미지의 모서리를 끌어 크기를 바꾸는 중인지다. */
  let resizingImage = false;
  /** 크게 보는 이미지의 식별자다. */
  let viewing = $state<string | null>(null);
  /** 이미지 파일을 고르는 창이 떠 있는지다. 두 번 띄우지 않는다. */
  let pickingImage = false;
  /** 복사했다고 메모 아래에 잠깐 떠오르는 방울이다. */
  let copyDrop = $state<WaterDrop | null>(null);
  /** 찾기 줄이 열려 있는지 여부다. */
  let finding = $state(false);
  let findQuery = $state("");
  let findInfo = $state({ index: -1, total: 0 });
  let findBar = $state<FindBar | null>(null);
  let findTimer: ReturnType<typeof setTimeout> | undefined;
  /** 찾기를 닫은 뒤 표시가 옅어지는 시간이다. 이 시간이 지나면 표시를 없앤다. */
  const FIND_FADE = 220;
  /** 링크를 넣을 자리다. 선택 창이나 추가 창을 여는 동안 편집기의 선택이 흐트러져도 이 자리에 넣는다. */
  let linkRange: { from: number; to: number } | null = null;
  /** 링크를 열거나 고른 결과를 잠시 알리는 시간이다. 복사했다는 알림보다 길다. */
  const NOTICE_MS = 4500;
  /** 물방울로 알린 횟수다. 같은 문구를 다시 알리면 출렁인다. */
  let dropCount = 0;
  /** 끌어온 파일이 놓일 자리의 선이다. 좌표는 메모 영역 기준이다. */
  let dropLine = $state<DropLine | null>(null);
  /** 창 위로 끌려온 파일이다. 놓기 전에 종류를 미리 확인해 놓는 즉시 링크가 나타나게 한다. */
  /** `time`은 본문을 넘긴 앞선 화면의 시각이고 `carry`는 1픽셀이 안 되어 다음으로 넘긴 거리다. 넘기지 않는 동안에는 0이다. */
  let drag: { total: number; paths: Promise<DroppedEntry[] | null>; x: number; y: number; frame: number; time: number; carry: number } | null =
    null;
  /** 종류를 확인하는 동안 기억하는 놓인 자리다. 그 사이에 글이 바뀌면 자리도 따라 옮긴다. 이어서 놓으면 여럿이다. */
  const dropping = new Set<DropTarget>();
  /** 한 번에 놓을 수 있는 항목의 수다. */
  const DROP_LIMIT = 100;
  /** 한 번에 이미지로 넣는 파일 수의 한도다. 나머지 이미지 파일은 링크로 넣는다. */
  const IMAGE_DROP_LIMIT = 10;
  /** 끌어온 경로다. 이미지 파일이면 넣었을 때의 식별자와 크기가 있다. 너무 커서 이미지로 넣지 못하면 `tooBig`이다. */
  type DroppedEntry = DroppedPath & { image?: ImageProbe; tooBig?: boolean };
  /** 끌고 있는 포인터가 본문의 위아래 끝에서 이 안에 들면 본문을 넘긴다. */
  const DROP_SCROLL_EDGE = 28;
  /** 본문을 넘기는 속도다. 초당 픽셀이다. 화면의 주사율과 관계없이 같다. */
  const DROP_SCROLL_SPEED = 420;
  /** 마우스를 올린 웹 링크의 주소를 보여 주는 말풍선이다. `anchor`는 링크의 화면 위치다. */
  let webTip = $state<{ url: string; anchor: DOMRect } | null>(null);
  let webTipTimer: ReturnType<typeof setTimeout> | undefined;
  /** 링크 위를 지나가기만 할 때는 말풍선이 뜨지 않게 기다리는 시간이다. */
  const WEB_TIP_DELAY = 350;

  let editorElement: HTMLElement;
  let titleInput = $state<HTMLInputElement | null>(null);
  let stripTitle = $state<StripTitle | null>(null);
  let editor: Editor | null = null;
  let client: SaveClient | null = null;
  /** 컴포넌트가 제거된 뒤에 도착한 불러오기 결과를 무시하기 위한 표시다. */
  let unmounted = false;
  /** 불러오기가 겹쳤을 때 가장 마지막 요청의 결과만 반영하기 위한 번호다. */
  let loadToken = 0;
  /** 메모를 불러오는 동안 받은 캘린더의 변경이다. 편집기를 만든 뒤에 적용한다. */
  let earlyPatches: TaskPatch[] = [];

  let title = $state("");
  /** 본문에 아무것도 없는지 여부다. 체크박스나 마감일만 있는 문단은 비어 있는 것으로 보지 않는다. */
  let bodyEmpty = $state(false);
  let loaded = $state(false);
  let loading = $state(false);
  let saveState = $state<SaveState>("saved");
  let loadError = $state<string | null>(null);
  /** 저장하지 못한 변경 때문에 창 닫기를 막은 상태다. */
  let closeBlocked = $state(false);
  /** 마감일을 입력받는 중인 문단의 식별자다. `null`이면 입력창을 닫는다. */
  let dueTargetId = $state<string | null>(null);
  let dueValue = $state("");
  /** 커서 위치에 적용되어 있는 서식이다. 도구 모음의 버튼 상태에 반영한다. */
  let active = $state({
    checkbox: false,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    /** 고른 범위에 클릭 복사가 있는지 여부다. */
    copyChip: false,
    bulletList: false,
    orderedList: false,
    /** 커서가 있는 문단의 제목 단계다. 본문이면 0이다. */
    heading: 0,
    /** 커서가 있는 문단에 체크박스나 마감일이 있는지 여부다. 이런 문단은 제목으로 바꾸지 않는다. */
    meta: false,
  });

  /** 충돌했거나 메모가 지워진 뒤에는 입력해도 저장되지 않는다. */
  const stopped = $derived(saveState === "conflict" || saveState === "gone");
  /** 불러오기가 끝났고 저장이 멈춘 상태가 아니며 읽기 전용이 아닐 때만 편집할 수 있다. */
  const editable = $derived(loaded && !stopped && !readonly);
  /** 창이 활성 상태인지 여부다. 독립 메모 창은 활성일 때만 도구 모음을 보인다. */
  let windowActive = $state(typeof document === "undefined" || document.hasFocus());
  /**
   * 독립 메모 창을 띄워 두기만 할 때는 도구 모음을 아래로 숨긴다. 창을 눌러 고치기 시작하면 올라온다.
   * 저장에 실패했거나 충돌한 상태는 알아야 하므로 숨기지 않는다.
   */
  const toolbarTucked = $derived(sticky && !windowActive && saveState !== "error" && !stopped);

  /**
   * 보류 중인 변경을 저장한다. 모든 변경이 저장되었으면 `true`를 반환한다.
   * `false`이면 저장하지 못한 변경이 남아 있다.
   */
  export async function flush(): Promise<boolean> {
    // 넣은 이미지의 저장이 끝난 뒤에 문서를 저장한다. 문서만 남고 이미지가 없는 상태로 닫지 않는다.
    // 이 메모에 든 이미지만 기다린다. 다른 메모에서 줄이고 있는 이미지 때문에 늦어지지 않는다.
    const ids = new Set<string>();
    editor?.state.doc.descendants((node) => {
      if (node.type.name === "image") ids.add(String(node.attrs.id));
    });
    const failed = await settleImages(ids);
    // 저장하지 못한 이미지는 문서를 저장하기 전에 뺀다. 그림이 없는 자리만 남은 문서로 닫지 않는다.
    // 같은 이미지가 전부터 저장되어 있었으면 문서의 것은 멀쩡하므로 둔다. 확인하지 못하면 건드리지 않는다.
    for (const [id, message] of failed) {
      const meta = await getImageMeta(id).catch(() => undefined);
      if (meta === undefined) continue;
      forgetFailedImage(id);
      if (meta === null && editor && !editor.isDestroyed && dropImages(editor, id) > 0) showNotice(message, true);
    }
    return client ? client.flush() : true;
  }

  /**
   * 바로 입력할 수 있도록 제목이 비어 있으면 제목에, 아니면 본문의 끝에 커서를 둔다.
   * 제목이 머리띠에 있으면 늘 본문에 둔다.
   */
  export function focus(): void {
    if (!editor || !editable) return;
    if (title === "" && titleInput) titleInput.focus();
    else editor.chain().focus("end").setMeta(KEEP_DUE, true).run();
  }

  /**
   * 메모를 불러오는 사이에 사용자가 다른 입력 칸이나 대화 상자로 옮겨 갔는지다. 포커스를 가져오면 이어서 누른 키가
   * 방금 열린 메모에 입력된다. 닫히는 중인 대화 상자(inert)와 곧 사라질 앞 메모의 칸은 세지 않는다.
   * `left`는 사용자가 이미 떠난 것으로 보는 입력 칸이다.
   */
  function focusTaken(left: Element | null): boolean {
    const active = document.activeElement;
    if (active === null || active.closest(".note, [inert]") !== null) return false;
    if (active.closest('[aria-modal="true"], [data-list-search]') !== null) return true;
    return active !== left && active.matches("input, textarea, select");
  }

  /** 머리띠의 제목에서 본문의 처음으로 내려간다. */
  function enterBody(): void {
    editor?.chain().focus("start").setMeta(KEEP_DUE, true).run();
  }

  /**
   * 사용자가 봐야 하는 안내가 떠 있는지 여부다. 저장에 실패하면 저장될 때까지 참이다.
   * 다시 시도하는 동안에도 실패 상태가 이어지므로 시도할 때마다 바뀌지 않는다.
   */
  const needsView = $derived(closeBlocked || loadError !== null || saveState === "error" || stopped);

  $effect(() => {
    if (needsView) onneedview?.();
  });

  /**
   * 창을 접기 전에 떠 있는 것을 닫고, 접은 창에 보일 이름을 돌려준다. 제목이 없으면 본문 첫 줄이다.
   * 아직 불러오지 않았거나 저장하지 못했거나, 답해야 하는 안내나 링크 추가 창이 떠 있으면 접지 않도록 `null`을 돌려준다.
   */
  export function prepareRoll(): NoteLabel | null {
    if (!editor || !loaded || needsView || linkDialog !== null) return null;
    dueTargetId = null;
    styleMenuOpen = false;
    overflowMenuOpen = false;
    chipMenuOpen = false;
    copyMenuOpen = false;
    imageMenuOpen = false;
    sizePanelOpen = false;
    viewing = null;
    hideWebTip();
    copyDrop?.hide();
    closeFind();
    return noteLabel({ title, preview: title.trim() === "" ? editor.getText({ blockSeparator: "\n" }).trimStart() : "" });
  }

  /** 본문에 포커스를 돌려준다. 커서와 스크롤 위치는 그대로다. */
  export function restoreFocus(): void {
    if (editable) editor?.view.focus();
  }

  /** 찾기 줄을 연다. 한 문단 안에서 고른 글자가 있으면 그 글자를 찾는다. 이미 열려 있으면 입력 칸으로 간다. */
  export function openFind(): void {
    if (!editor || linkDialog !== null) return;
    dueTargetId = null;
    const { selection, doc } = editor.state;
    const picked =
      selection instanceof TextSelection && selection.$from.sameParent(selection.$to)
        ? doc.textBetween(selection.from, selection.to).trim()
        : "";
    if (picked !== "" && picked.length <= 100 && editor.isFocused) findQuery = picked;
    else if (!finding) findQuery = "";
    clearTimeout(findTimer);
    finding = true;
    runFind();
    // 입력 칸의 글자가 바뀐 뒤에 전부 고른다.
    void tick().then(() => findBar?.focus());
  }

  function runFind(): void {
    if (!editor) return;
    setFindQuery(editor.view, findQuery);
    showFound();
  }

  function stepFound(step: 1 | -1): void {
    if (!editor) return;
    stepFind(editor.view, step);
    showFound();
  }

  /**
   * 본문의 위아래에서 가려지는 높이다. 위는 찾기 줄, 아래는 메모 창의 도구 모음이다. 커서나 찾은 글자가 이 안에 들면
   * 본문을 넘겨 보이게 한다. 본문의 스크롤 여백(scroll-padding)과 같은 값이다.
   */
  function scrollInset(): ScrollInset {
    return { top: finding ? 56 : 8, bottom: sticky ? 58 : 12 };
  }

  /** 지금 보고 있는 결과가 가려져 있으면 본문의 가운데쯤으로 스크롤한다. 커서와 선택 영역은 그대로 둔다. */
  function showFound(): void {
    const target = editorElement.querySelector(".pn-find-current");
    if (!target) return;
    const body = editorElement.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    // 위는 찾기 줄, 아래는 도구 모음에 가린다.
    const inset = scrollInset();
    if (box.top >= body.top + inset.top && box.bottom <= body.bottom - inset.bottom) return;
    const top = editorElement.scrollTop + box.top - body.top - body.height * 0.4;
    // 긴 메모는 화면 밖 블록의 높이를 어림하므로 바로 옮긴 뒤 실제 높이로 한 번 더 맞춘다.
    if (longDoc) {
      editorElement.scrollTop = top;
      requestAnimationFrame(() => {
        if (!target.isConnected) return;
        editorElement.scrollTop += target.getBoundingClientRect().top - body.top - body.height * 0.4;
      });
    } else {
      glideTo(editorElement, { top });
    }
  }

  /** 찾기를 닫는다. 보고 있던 결과가 있으면 그 글자를 골라 바로 고칠 수 있게 한다. */
  function closeFind(): void {
    if (!finding) return;
    finding = false;
    if (editor) {
      const { matches, index } = findState(editor.state);
      const match = matches[index];
      const { tr, doc } = editor.state;
      if (match) {
        tr.setSelection(TextSelection.create(doc, match.chip ? match.to : match.from, match.to)).setMeta(KEEP_DUE, true);
        editor.view.dispatch(tr);
      }
      editor.view.focus();
    }
    clearTimeout(findTimer);
    findTimer = setTimeout(() => {
      if (editor) setFindQuery(editor.view, "");
    }, FIND_FADE);
  }

  /** 제목에서 Enter나 ↓를 누르면 본문의 첫머리로 내려간다. 한글 조합이 끝나기 전에는 움직이지 않는다. */
  function onTitleKeydown(event: KeyboardEvent): void {
    if ((event.key !== "Enter" && event.key !== "ArrowDown") || !editor || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    event.preventDefault();
    editor.chain().focus("start").run();
  }

  /** 본문 첫 줄에서 ↑를 누르면 머리띠의 제목으로 올라간다. */
  function onBodyKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && finding && !event.isComposing && dueTargetId === null) {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
      return;
    }
    if (event.key !== "ArrowUp" || !stripTitle || !editor || !editable || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    const { doc, selection } = editor.state;
    const first = Selection.atStart(doc);
    const { empty } = selection;
    const at = selection.$from;
    const onTop = at.parent.isTextblock
      ? empty && at.sameParent(first.$from) && editor.view.endOfTextblock("up")
      : selection.eq(first);
    if (!onTop) return;
    event.preventDefault();
    event.stopPropagation();
    stripTitle.focus();
  }

  function scheduleSave(): void {
    if (!editor || !client || readonly) return;
    const current = editor;
    // 한글 조합 중의 변경도 저장한다. 조합이 끝나기를 기다리면 공백 없이 이어 쓰는 동안
    // 저장이 계속 미뤄지고, 그 사이에 창을 닫으면 입력한 내용이 사라진다.
    client.update(() => ({ title, doc: JSON.stringify(current.getJSON()) }));
  }

  function refreshActive(): void {
    if (!editor) return;
    const { doc } = editor.state;
    longDoc = doc.childCount > LONG_DOC_BLOCKS;
    bodyEmpty = doc.childCount === 1 && isBlankParagraph(doc.firstChild);
    active = {
      checkbox: editor.state.selection.$from.parent.attrs.checked != null,
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      copyChip: copyChipsIn(editor.state).length > 0,
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      meta:
        editor.state.selection.$from.parent.type.name === "paragraph" &&
        (editor.state.selection.$from.parent.attrs.checked != null ||
          editor.state.selection.$from.parent.attrs.due != null),
      heading: editor.state.selection.$from.parent.type.name === "heading"
        ? Number(editor.state.selection.$from.parent.attrs.level) || 0
        : 0,
    };
    const picked = selectedImage(editor.state);
    if (picked?.pos !== imageSel?.pos || picked?.attrs.id !== imageSel?.attrs.id || picked?.attrs.w !== imageSel?.attrs.w || picked?.attrs.fold !== imageSel?.attrs.fold) {
      // 크기를 바꾸거나 접는 도중에 그 이미지가 없어지면 끝났다는 알림이 오지 않는다. 막대가 계속 숨지 않게 푼다.
      if (picked?.pos !== imageSel?.pos || picked?.attrs.id !== imageSel?.attrs.id) resizingImage = false;
      imageSel = picked;
    }
    if (!picked) sizePanelOpen = false;
    placeImageBar();
  }

  /** 막대의 폭과 높이, 크기 창의 크기다. 아래 스타일의 값과 같다. 영어는 크기의 이름이 길어 막대가 더 넓다. */
  const IMAGE_BAR = {
    ...(language === "en" ? { width: 366, narrow: 242, folded: 166 } : { width: 322, narrow: 234, folded: 160 }),
    height: 36,
    gap: 8,
  };
  const SIZE_PANEL = { width: 272, height: 232 };

  /** 고른 이미지 위에 막대를 놓는다. */
  function placeImageBar(): void {
    const dom = editor && imageSel && editable && !resizingImage ? editor.view.nodeDOM(imageSel.pos) : null;
    if (!(dom instanceof HTMLElement) || !editorElement || !noteElement) {
      imageBar = null;
      return;
    }
    const box = dom.getBoundingClientRect();
    const note = noteElement.getBoundingClientRect();
    const body = editorElement.getBoundingClientRect();
    // 이미지가 본문 밖으로 넘어가 보이지 않으면 막대도 치운다.
    if (box.bottom < body.top + 24 || box.top > body.bottom - 24) {
      imageBar = null;
      return;
    }
    const within = (value: number, size: number, limit: number): number => Math.max(8, Math.min(value, limit - size - 8));
    const above = box.top - IMAGE_BAR.height - IMAGE_BAR.gap;
    // 위에 자리가 없으면 이미지 안의 위쪽에 놓는다. 막대에 다 가려지는 낮은 이미지(접은 것)는 아래에 놓는다.
    const inside = box.height >= IMAGE_BAR.height * 3 ? Math.max(box.top, body.top) : box.bottom;
    const top = (above >= body.top ? above : inside + IMAGE_BAR.gap) - note.top;
    // 좁은 창에서는 폭을 숫자로 적지 않아 막대가 창 안에 들어간다.
    const narrow = note.width < IMAGE_BAR.width + 16;
    const left = within(box.left - note.left, imageSel?.attrs.fold ? IMAGE_BAR.folded : narrow ? IMAGE_BAR.narrow : IMAGE_BAR.width, note.width);
    imageBar = {
      left,
      top,
      narrow,
      width: Math.round(box.width),
      panelLeft: within(left, SIZE_PANEL.width, note.width),
      panelTop: within(top + IMAGE_BAR.height + 6, SIZE_PANEL.height, note.height),
    };
  }

  /** 고른 이미지가 가장 크게 보일 수 있는 폭과 본문의 폭이다. */
  function imageLimits(attrs: ImageAttrs): { max: number; body: number } {
    const room = editor ? imageRoom(editor.view.dom) : null;
    if (!room) return { max: attrs.width, body: attrs.width };
    return { max: widestImage(room, attrs), body: room.body };
  }

  /**
   * 막대에서 바로 고르는 크기다. `width`는 고른 이미지가 그 크기로 보일 때의 폭이고, `on`은 지금 그 크기인지다.
   * 작은 이미지는 여러 크기의 폭이 같아진다. 그때는 가장 큰 것 하나만 켠다.
   */
  function imageSizes(attrs: ImageAttrs, shown: number): { label: string; width: number; on: boolean }[] {
    const room = editor ? imageRoom(editor.view.dom) : null;
    if (!room) return [];
    const sizes = IMAGE_SIZES.map(({ label, share }) => ({ label, width: widthForShare(share, room, attrs), on: false }));
    for (let index = sizes.length - 1; index >= 0; index -= 1) {
      if (Math.abs(shown - sizes[index].width) > 1) continue;
      sizes[index].on = true;
      break;
    }
    return sizes;
  }

  /** 크기 창에서 끄는 동안 화면에만 반영한다. 정하면 문서에 적는다. */
  function previewImageWidth(width: number): void {
    const dom = editor && imageSel ? editor.view.nodeDOM(imageSel.pos) : null;
    if (dom instanceof HTMLElement) dom.style.width = `${width}px`;
  }

  function commitImageWidth(width: number | null): void {
    if (!editor || !imageSel || !editable) return;
    // 가장 크게 보이는 폭 이상은 원래 크기와 같다. 폭을 적어 두지 않아 창이 넓어지면 따라 커진다.
    editor.commands.setImageWidth(imageSel.pos, width === null || width >= imageLimits(imageSel.attrs).max ? null : width);
  }

  function onImageResize(event: Event): void {
    resizingImage = (event as CustomEvent<boolean>).detail;
    if (resizingImage) sizePanelOpen = false;
    placeImageBar();
  }

  function foldImage(fold: boolean): void {
    if (!editor || !imageSel || !editable) return;
    sizePanelOpen = false;
    editor.commands.setImageFold(imageSel.pos, fold);
  }

  function openImageBarMenu(event: MouseEvent): void {
    if (!imageSel) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    openImageMenu(imageSel.pos, imageSel.attrs, box.left, box.bottom);
  }

  function findParagraphById(id: string): number | null {
    let found: number | null = null;
    editor?.state.doc.descendants((node, pos) => {
      if (found !== null) return false;
      if (node.type.name === "paragraph" && node.attrs.id === id) found = pos;
      return true;
    });
    return found;
  }

  function requestDueDate(pos: number): void {
    if (!editable) return;
    const node = editor?.state.doc.nodeAt(pos);
    if (!node || node.type.name !== "paragraph" || typeof node.attrs.id !== "string") return;
    // 입력창이 열린 동안 본문이 바뀌면 위치가 달라지므로 식별자로 대상을 기억한다.
    dueAnchor = anchorFor(pos);
    dueTargetId = node.attrs.id;
    dueValue = node.attrs.due ?? "";
  }

  /**
   * 달력을 열 자리다. 마감일 알약이 있으면 그 아래, 없으면 문단의 글자 시작 아래다. 메모 영역 기준의 좌표다.
   * 아래에 자리가 모자라면 위로 연다.
   */
  function anchorFor(pos: number): DueAnchor | null {
    if (!editor) return null;
    const base = noteElement.getBoundingClientRect();
    const dom = editor.view.nodeDOM(pos);
    const chip = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>(".pn-due") : null;
    let rect: { left: number; top: number; bottom: number };
    if (chip) {
      rect = chip.getBoundingClientRect();
    } else {
      try {
        rect = editor.view.coordsAtPos(pos + 1);
      } catch {
        return null;
      }
    }
    const below = base.bottom - rect.bottom >= DUE_POPOVER_HEIGHT + 16 || rect.top - base.top < DUE_POPOVER_HEIGHT + 16;
    return {
      left: rect.left - base.left,
      top: below ? rect.bottom - base.top + 6 : rect.top - base.top - 6,
      below,
    };
  }

  /**
   * 달력을 메모 안에 맞춰 놓는다. 열린 뒤 실제 크기로 맞춘다.
   * 창이 달력보다 작으면 모양을 그대로 둔 채 줄여서 잘리지 않게 한다.
   */
  function placeDuePopover(node: HTMLElement, anchor: DueAnchor | null): void {
    const margin = DUE_POPOVER_MARGIN;
    let width = node.offsetWidth;
    let height = node.offsetHeight;
    const scale = fitScale(width, height, noteElement.clientWidth - margin * 2, noteElement.clientHeight - margin * 2);
    // 새로 만든 요소에는 배율이 없으므로 처음 잰 크기가 원래 크기다. 줄일 때만 배율을 쓰고 다시 잰다.
    // 배율을 쓰면 달력 전체의 스타일과 배치를 다시 계산하기 때문이다.
    if (scale !== 1) {
      node.style.setProperty("--picker-zoom", String(scale));
      width = node.offsetWidth;
      height = node.offsetHeight;
    }
    if (!anchor) return;
    const maxLeft = noteElement.clientWidth - width - margin;
    const left = Math.min(Math.max(anchor.left - 8, margin), Math.max(margin, maxLeft));
    const top = anchor.below ? anchor.top : anchor.top - height;
    node.style.left = `${left}px`;
    node.style.top = `${Math.max(margin, Math.min(top, noteElement.clientHeight - height - margin))}px`;
    node.style.bottom = "auto";
  }

  /** 커서가 있는 문단을 본문이나 제목으로 바꾼다. 같은 단계를 다시 고르면 바꾸지 않는다. */
  function setTextStyle(level: 0 | 1 | 2 | 3): void {
    if (!editor || !editable || level === active.heading) {
      editor?.commands.focus();
      return;
    }
    const chain = editor.chain().focus();
    if (level === 0) chain.setParagraph().run();
    else chain.setHeading({ level }).run();
  }

  /** 링크를 열거나 고른 결과를 메모 아래의 물방울로 알린다. 복사했다는 알림과 같은 자리다. */
  function showNotice(text: string, danger = false): void {
    void copyDrop?.show({ id: ++dropCount, text, icon: danger ? "warn" : "info", duration: NOTICE_MS });
  }

  /** 링크를 연다. 실행 파일은 위치만 보여 준다. 실패해도 편집기는 그대로 쓸 수 있다. */
  async function openFileLink(attrs: FileLinkAttrs): Promise<void> {
    try {
      const outcome = await openLink(attrs.path);
      if (outcome === "revealed") {
        showNotice(t("실행 파일은 열지 않고 파일 탐색기에서 위치만 보여 드렸어요."));
      }
    } catch (cause) {
      showNotice(describeError(cause), true);
    }
  }

  /** 웹 링크를 기본 브라우저로 연다. */
  async function openWeb(href: string): Promise<void> {
    const url = webUrl(href);
    if (url === null) {
      showNotice(t("http나 https로 시작하는 주소만 열 수 있어요."), true);
      return;
    }
    try {
      await openWebLink(url);
    } catch (cause) {
      showNotice(describeError(cause), true);
    }
  }

  function hideWebTip(): void {
    clearTimeout(webTipTimer);
    webTip = null;
  }

  function hoverWebLink(link: HTMLAnchorElement | null): void {
    hideWebTip();
    if (!link) return;
    const href = link.getAttribute("href") ?? "";
    // 열 수 없는 주소에는 열린다는 안내를 띄우지 않는다.
    if (webUrl(href) === null) return;
    webTipTimer = setTimeout(() => {
      if (link.isConnected) webTip = { url: href, anchor: link.getBoundingClientRect() };
    }, WEB_TIP_DELAY);
  }

  /** 말풍선을 링크 아래 가운데에 놓는다. 아래에 자리가 없으면 위에 놓고, 메모 밖으로 나가지 않게 한다. */
  function placeWebTip(node: HTMLElement, anchor: DOMRect): void {
    const margin = 8;
    const gap = 9;
    const base = noteElement.getBoundingClientRect();
    const width = node.offsetWidth;
    const center = anchor.left + anchor.width / 2 - base.left;
    const left = Math.max(margin, Math.min(center - width / 2, base.width - width - margin));
    const above = anchor.bottom + gap + node.offsetHeight + margin > base.bottom;
    node.style.left = `${left}px`;
    node.style.top = `${above ? anchor.top - base.top - node.offsetHeight - gap : anchor.bottom - base.top + gap}px`;
    node.style.setProperty("--tip-x", `${Math.max(14, Math.min(center - left, width - 14))}px`);
    node.classList.toggle("above", above);
  }

  /** 끌고 있는 포인터가 가리키는 자리다. 본문 밖이거나 위에 다른 창이 떠 있으면 놓을 수 없다. */
  function dropSpot(x: number, y: number): ReturnType<typeof dropTargetAt> {
    if (!editor || !editable || linkDialog !== null) return null;
    const hit = document.elementFromPoint(x, y);
    return hit && editorElement.contains(hit) ? dropTargetAt(editor.view, x, y) : null;
  }

  function showDropLine(): void {
    if (!drag) return;
    drag.frame = 0;
    const spot = dropSpot(drag.x, drag.y);
    if (!spot) {
      dropLine = null;
      return;
    }
    const bounds = editorElement.getBoundingClientRect();
    const base = noteElement.getBoundingClientRect();
    dropLine = {
      left: spot.line.left - base.left,
      top: Math.min(Math.max(spot.line.top, bounds.top + 2), bounds.bottom - 2) - base.top,
      width: spot.line.width,
      height: spot.line.height,
    };
    // 긴 메모의 보이지 않는 자리에도 놓을 수 있게 끝에서는 본문을 넘긴다. 더 넘어가지 않으면 멈춘다.
    const towards = drag.y < bounds.top + DROP_SCROLL_EDGE ? -1 : drag.y > bounds.bottom - DROP_SCROLL_EDGE ? 1 : 0;
    const now = performance.now();
    // 넘기기 시작한 화면에서는 시간을 세지 않는다. 화면이 잠깐 멈춘 뒤에 한꺼번에 넘어가지 않게 한도를 둔다.
    const elapsed = drag.time === 0 ? 0 : Math.min(now - drag.time, 50);
    drag.time = towards === 0 ? 0 : now;
    if (towards === 0) return;
    const before = editorElement.scrollTop;
    drag.carry += (towards * DROP_SCROLL_SPEED * elapsed) / 1000;
    const whole = Math.trunc(drag.carry);
    drag.carry -= whole;
    if (whole !== 0) {
      editorElement.scrollTop = before + whole;
      if (editorElement.scrollTop === before) {
        drag.time = 0;
        return;
      }
    }
    drag.frame = requestAnimationFrame(showDropLine);
  }

  function endDrag(): void {
    if (drag) cancelAnimationFrame(drag.frame);
    drag = null;
    dropLine = null;
  }

  /** 탐색기에서 끌어온 파일과 폴더를 다룬다. 파일을 복사하지 않고 경로만 링크로 넣는다. */
  function onFileDrag(event: DragDropEvent): void {
    if (event.type === "leave") {
      endDrag();
      return;
    }
    // 받은 좌표는 실제 화면의 픽셀이다. 화면 배율로 나누어 화면 안의 좌표로 바꾼다.
    const x = event.position.x / window.devicePixelRatio;
    const y = event.position.y / window.devicePixelRatio;
    if (event.type === "enter") {
      endDrag();
      hideWebTip();
      if (!editable) return;
      const paths = inspectDrop(event.paths.slice(0, DROP_LIMIT)).catch(() => null);
      drag = { total: event.paths.length, paths, x, y, frame: 0, time: 0, carry: 0 };
    }
    if (!drag) return;
    if (event.type === "drop") {
      const { total, paths } = drag;
      const spot = dropSpot(x, y);
      endDrag();
      if (spot) void insertDropped(spot.target, total, paths);
      return;
    }
    drag.x = x;
    drag.y = y;
    if (drag.frame === 0) drag.frame = requestAnimationFrame(showDropLine);
  }

  /** 끌어온 경로가 파일인지 폴더인지, 이미지 파일인지 확인한다. 이미지인지는 놓기 전에 미리 알아 둔다. */
  async function inspectDrop(paths: string[]): Promise<DroppedEntry[]> {
    const dropped = await inspectDroppedPaths(paths);
    let budget = IMAGE_DROP_LIMIT;
    return Promise.all(
      dropped.map(async (entry): Promise<DroppedEntry> => {
        if (entry.kind !== "file" || !looksLikeImage(entry.path) || budget <= 0) return entry;
        budget -= 1;
        try {
          const image = await probeImageFile(entry.path);
          return image ? { ...entry, image } : entry;
        } catch {
          return { ...entry, tooBig: true };
        }
      }),
    );
  }

  async function insertDropped(target: DropTarget, total: number, paths: Promise<DroppedEntry[] | null>): Promise<void> {
    const spot = { ...target };
    dropping.add(spot);
    try {
      await placeDropped(spot, total, await paths);
    } finally {
      // 넣을 때까지 자리를 지킨다. 기다리는 사이에 앞에 친 글만큼 자리가 따라 옮겨진다.
      dropping.delete(spot);
    }
  }

  async function placeDropped(spot: DropTarget, total: number, dropped: DroppedEntry[] | null): Promise<void> {
    if (!editor || !editable) return;
    const entries = dropped ?? [];
    const links = entries.map(({ path, kind, image }) =>
      image ? image : { path, name: defaultLinkName(path), kind: kind ?? guessLinkKind(path) },
    );
    const tooBig = entries.filter((entry) => entry.tooBig).length;
    // 문서에 넣기 전에 저장을 시작한다. 넣는 순간 화면이 저장 중인 이미지로 알아보고 끝나기를 기다린다.
    // 줄이고 저장하는 일은 뒤에서 한다.
    for (const { path, image } of entries) if (image) startImageFile(image.id, path);
    if (entries.some((entry) => entry.image)) {
      await refreshImageShare();
      if (!editor || !editable) return;
    }
    if (!dropLinks(editor, spot, links)) {
      showNotice(t("링크로 넣을 수 있는 파일이나 폴더가 없어요."), true);
      return;
    }
    if (tooBig > 0) {
      showNotice(t("너무 큰 이미지 {0}개는 링크로 넣었어요.", tooBig));
    } else if (total > DROP_LIMIT) {
      showNotice(t("한 번에 {0}개까지 넣을 수 있어요. 앞의 {1}개를 넣었어요.", DROP_LIMIT, links.length));
    } else if (links.length < total) {
      showNotice(t("링크로 쓸 수 없는 {0}개는 넣지 않았어요.", total - links.length));
    }
  }

  function rememberLinkRange(): void {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    linkRange = { from, to };
  }

  /** Windows 선택 창으로 고른다. 실패하면 이유를 알리고 `null`이다. */
  async function browseLinkPath(folder: boolean): Promise<string | null> {
    try {
      return await pickLinkPath(folder);
    } catch (cause) {
      throw new Error(describeError(cause), { cause });
    }
  }

  /**
   * 링크 추가 창을 연다. 종류는 창의 탭에서 바꾸고, Windows 선택 창은 "찾아보기"를 누를 때만 띄운다.
   */
  function startLink(mode: LinkMode): void {
    if (!editor || !editable || linkDialog !== null) return;
    overflowMenuOpen = false;
    rememberLinkRange();
    // 추가 창은 닫힐 때 열기 전의 포커스로 돌아간다. 도구 모음의 단추가 아니라 본문으로 돌아가게 한다.
    editor.view.focus();
    linkDialog = { mode, path: "", name: "", editPos: null };
  }

  function submitLink(attrs: FileLinkAttrs): void {
    const target = linkDialog;
    linkDialog = null;
    // 창을 연 뒤에 편집이 막혔으면(충돌, 삭제) 문서를 바꾸지 않는다.
    if (!editor || !editable || target === null) return;
    if (target.editPos !== null) {
      if (!isLinkAt(target.editPos, target.path)) {
        showNotice(LINK_MOVED, true);
        editor.commands.focus();
        return;
      }
      editor.chain().focus().updateFileLink(target.editPos, attrs).run();
      return;
    }
    const chain = editor.chain().focus();
    if (linkRange) chain.setTextSelection(linkRange);
    if (!chain.insertFileLink(attrs).run()) {
      showNotice(t("이 자리에는 링크를 넣을 수 없어요. 코드 블록 밖에 넣어 주세요."), true);
    }
  }

  function cancelLink(): void {
    linkDialog = null;
    editor?.commands.focus();
  }

  const LINK_MOVED = t("링크가 바뀌었거나 지워져서 고치지 못했어요.");

  /** `pos`에 아직 같은 경로의 링크가 있는지 확인한다. 메뉴나 창을 연 사이에 문서가 바뀌었으면 다른 노드를 고치지 않는다. */
  function isLinkAt(pos: number, path: string): boolean {
    const node = editor?.state.doc.nodeAt(pos);
    return node?.type.name === "fileLink" && node.attrs.path === path;
  }

  function openChipMenu(pos: number, attrs: FileLinkAttrs, x: number, y: number): void {
    chipMenu = { pos, attrs, ...menuSpot(x, y) };
    chipMenuOpen = true;
  }

  /** 이미지 메뉴의 대략적인 높이다. 다른 메뉴보다 항목이 많다. */
  const IMAGE_MENU_HEIGHT = 240;

  /** 오른쪽 클릭 메뉴를 둘 자리다. 메뉴가 메모 영역 밖으로 나가지 않게 한다. 메뉴의 대략적인 크기를 쓴다. */
  function menuSpot(x: number, y: number, height = 190): { left: number; top: number } {
    const bounds = noteElement.getBoundingClientRect();
    return {
      left: Math.min(Math.max(8, x - bounds.left), Math.max(8, bounds.width - 196)),
      top: Math.min(Math.max(8, y - bounds.top + 6), Math.max(8, bounds.height - height)),
    };
  }

  function openCopyMenu(pos: number, text: string, x: number, y: number): void {
    copyMenu = { pos, text, ...menuSpot(x, y) };
    copyMenuOpen = true;
  }

  /** 글자를 복사하고 메모 아래에 방울로 알린다. 같은 자리에 떠 있던 안내는 치운다. */
  async function copyText(text: string, done?: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      showNotice(t("복사하지 못했어요. 다시 눌러 주세요."), true);
      return false;
    }
    void copyDrop?.show({ id: ++dropCount, text: done ?? t("복사됨"), duration: COPIED_MILLISECONDS });
    return true;
  }

  /** 고른 글자나 커서가 놓인 낱말을 클릭 복사로 바꾸거나 글자로 되돌린다. */
  function toggleCopy(): void {
    // 한글 조합이 진행 중이면 건드리지 않는다. 키보드 경로(CopyChipKeys)와 같은 규칙이다.
    if (!editor || editor.view.composing) return;
    const issue = toggleCopyChip(editor);
    if (issue === "empty") showNotice(t("복사할 글자에 커서를 두거나 글자를 골라 주세요."));
    else if (issue === "line") showNotice(t("한 줄 안의 글자만 클릭 복사로 바꿀 수 있어요."), true);
    else if (issue === "long") showNotice(t("클릭 복사는 {0}자까지 만들 수 있어요.", COPY_TEXT_LIMIT), true);
    editor.commands.focus();
  }

  /** 메뉴를 연 사이에 문서가 바뀌었으면 다른 글자를 고치지 않는다. */
  function changeCopyChip(change: "restore" | "remove"): void {
    if (!copyMenu || !editor || !editable) return;
    const { pos, text } = copyMenu;
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "copyChip" || node.attrs.text !== text) {
      showNotice(t("글자가 바뀌었거나 지워져서 고치지 못했어요."), true);
      return;
    }
    const tr = change === "restore" ? restoreText(editor.state, [pos]) : editor.state.tr.delete(pos, pos + node.nodeSize);
    editor.view.dispatch(tr);
    editor.commands.focus();
  }

  function editChip(): void {
    if (!chipMenu || !editable) return;
    const { pos, attrs } = chipMenu;
    linkDialog = { mode: attrs.kind, path: attrs.path, name: attrs.name, editPos: pos };
  }

  function openImageMenu(pos: number, attrs: ImageAttrs, x: number, y: number): void {
    imageMenu = { pos, attrs, ...menuSpot(x, y, IMAGE_MENU_HEIGHT) };
    imageMenuOpen = true;
  }

  /** 메뉴를 연 뒤 글이 바뀌어 그 자리에 같은 이미지가 없으면 `false`다. */
  function isImageAt(pos: number, id: string): boolean {
    const node = editor?.state.doc.nodeAt(pos);
    return node?.type.name === "image" && node.attrs.id === id;
  }

  /** 이미지를 클립보드에 복사한다. 다른 프로그램이 받을 수 있게 PNG로 넣는다. */
  async function copyImage(id: string): Promise<void> {
    try {
      const bytes = new Uint8Array(await readImage(id));
      let blob = new Blob([bytes], { type: "image/png" });
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      if (!isPng) {
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
        bitmap.close();
        blob = await canvas.convertToBlob({ type: "image/png" });
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    } catch {
      showNotice(t("복사하지 못했어요. 다시 해 주세요."), true);
      return;
    }
    void copyDrop?.show({ id: ++dropCount, text: t("이미지 복사됨"), duration: COPIED_MILLISECONDS });
  }

  async function saveImage(id: string): Promise<void> {
    try {
      if (await saveImageAs(id)) void copyDrop?.show({ id: ++dropCount, text: t("저장됨"), duration: COPIED_MILLISECONDS });
    } catch (cause) {
      showNotice(describeError(cause), true);
    }
  }

  function changeImage(change: "reset" | "remove" | "fold"): void {
    if (!imageMenu || !editor || !editable) return;
    const { pos, attrs } = imageMenu;
    if (!isImageAt(pos, attrs.id)) {
      showNotice(t("글이 바뀌어 이미지의 자리를 찾지 못했어요. 다시 해 주세요."), true);
      return;
    }
    if (change === "fold") editor.chain().focus().setImageFold(pos, !attrs.fold).run();
    else if (change === "reset") editor.chain().focus().setImageWidth(pos, null).run();
    else editor.chain().focus().removeImage(pos).run();
  }

  /** 이미지를 따로 뜨는 창에서 크게 본다. 창을 열지 못하면 이 메모 안에서 보여 준다. */
  function viewImage(id: string): void {
    // 저장하는 중인 이미지는 끝난 뒤에 연다. 저장소에 아직 없으면 창이 열리지 않는다.
    settleImages(new Set([id]))
      .then(() => openImageWindow(id))
      .catch(() => {
        viewing = id;
      });
  }

  function closeViewer(): void {
    viewing = null;
    editor?.view.focus();
  }

  /** Windows 선택 창으로 이미지 파일을 골라 커서 자리에 넣는다. */
  async function pickImage(): Promise<void> {
    if (!editor || !editable || pickingImage) return;
    overflowMenuOpen = false;
    pickingImage = true;
    try {
      const path = await pickImageFile();
      if (path === null || !editor || !editable) return;
      const image = await probeImageFile(path);
      if (!editor || !editable) return;
      if (image === null) {
        showNotice(t("넣을 수 없는 이미지 형식이에요."), true);
        return;
      }
      startImageFile(image.id, path);
      await refreshImageShare();
      if (!editor || !editable) return;
      editor.chain().focus().insertImage(image).run();
    } catch (cause) {
      showNotice(describeError(cause), true);
    } finally {
      pickingImage = false;
    }
  }

  function removeChip(): void {
    if (!chipMenu || !editor || !editable) return;
    if (!isLinkAt(chipMenu.pos, chipMenu.attrs.path)) {
      showNotice(LINK_MOVED, true);
      return;
    }
    editor.chain().focus().removeFileLink(chipMenu.pos).run();
  }

  function requestDueDateAtCursor(): void {
    if (!editor) return;
    // Svelte 컴포넌트에서는 $로 시작하는 변수 이름을 쓸 수 없다.
    const cursor = editor.state.selection.$from;
    if (cursor.parent.type.name === "paragraph") requestDueDate(cursor.before());
  }

  function closeDueInput(): void {
    dueTargetId = null;
    editor?.commands.focus();
  }

  /** 도구 모음의 마감일 단추는 달력을 열고 닫는다. */
  function toggleDueInput(): void {
    if (dueTargetId !== null) closeDueInput();
    else requestDueDateAtCursor();
  }

  /**
   * 달력 밖을 누르면 고르던 날짜를 버리고 닫는다. 누른 곳으로 포커스가 가야 하므로 편집기로 돌리지 않는다.
   * 마감일 단추와 마감일 알약은 스스로 달력을 다루므로 여기서 닫지 않는다.
   */
  function onDueOutsidePointer(event: PointerEvent): void {
    if (dueTargetId === null) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".due-popover, [data-due-toggle], .pn-due")) return;
    dueTargetId = null;
  }

  function applyDueDate(value: string | null): void {
    if (!editor || !editable || dueTargetId === null) return;
    if (value !== null && !isValidDateString(value)) return;
    const pos = findParagraphById(dueTargetId);
    if (pos !== null) {
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "due", value));
    }
    closeDueInput();
  }

  function onSaveStateChange(state: SaveState): void {
    saveState = state;
    // 충돌했거나 메모가 지워졌으면 입력해도 저장되지 않으므로 편집을 막는다. 내용은 화면에 남겨 둔다.
    if (state === "conflict" || state === "gone") editor?.setEditable(false);
    if (state === "saved") {
      closeBlocked = false;
      onsaved?.();
    }
  }

  async function load(): Promise<void> {
    const token = ++loadToken;
    loading = true;
    try {
      await loadNote(token);
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  /**
   * 캘린더에서 이 메모의 문단을 바꿨다. 편집기의 문서에도 같은 변경을 넣는다.
   * 넣지 않으면 문서 전체를 저장하는 다음 저장이 캘린더의 변경을 되돌린다.
   */
  function onTaskPatched(patch: TaskPatch): void {
    if (patch.noteId !== noteId || readonly) return;
    if (editor === null) earlyPatches.push(patch);
    else applyTaskPatch(editor, patch);
  }

  async function loadNote(token: number): Promise<void> {
    // 이 뒤에 받은 변경은 불러온 내용에 들어 있지 않을 수 있으므로 모아 둔다.
    earlyPatches = [];
    const focusedBefore = document.activeElement;
    const note = await getNote(noteId);
    // 컴포넌트가 제거되었거나 더 새로운 불러오기가 시작되었으면 이 결과는 버린다.
    if (unmounted || token !== loadToken) return;
    // 스키마에 맞지 않는 문서이면 여기에서 예외가 발생하고 저장 클라이언트를 만들지 않는다.
    const created = createNoteEditor({
      element: editorElement,
      content: JSON.parse(note.doc),
      onUpdate: scheduleSave,
      onRequestDueDate: requestDueDate,
      fileLink: {
        onOpen: openFileLink,
        onMenu: openChipMenu,
        onPick: startLink,
      },
      copyChip: { onCopy: (text) => copyText(text), onMenu: openCopyMenu },
      image: {
        onError: (message) => showNotice(message, true),
        onOpen: (attrs) => viewImage(attrs.id),
        onMenu: openImageMenu,
      },
      scrollInset,
      webLink: {
        onOpen: (href) => void openWeb(href),
        onHover: hoverWebLink,
      },
    });
    // 커서만 둔 채 서식을 켜면 문서와 선택 영역이 바뀌지 않으므로 transaction에서 갱신한다.
    // 포커스가 드나들 때의 transaction은 문서도 선택 영역도 바꾸지 않으므로 건너뛴다. 포커스를 가진
    // 편집기가 화면에서 빠질 때 브라우저가 그 도중에 blur를 보내는데, 그때 상태를 바꾸면 Svelte가
    // 오류(state_unsafe_mutation)를 낸다.
    created.on("transaction", ({ transaction, appendedTransactions }) => {
      const found = findState(created.state);
      if (found.index !== findInfo.index || found.matches.length !== findInfo.total) {
        findInfo = { index: found.index, total: found.matches.length };
      }
      // 확장이 appendTransaction으로 덧붙인 변경도 자리를 민다. 둘 다 차례대로 반영한다.
      for (const changed of [transaction, ...appendedTransactions]) {
        if (changed.docChanged) for (const spot of dropping) spot.pos = changed.mapping.map(spot.pos);
      }
      if (transaction.getMeta("focus") || transaction.getMeta("blur")) return;
      refreshActive();
    });
    if (readonly) created.setEditable(false);
    title = note.title;
    client = new SaveClient({
      noteId,
      revision: note.revision,
      save: saveNote,
      isConflict: isRevisionConflict,
      isGone: isNotFound,
      onStateChange: onSaveStateChange,
      schedule: (run) => (longDoc ? afterPaint(run) : run()),
    });
    longDoc = created.state.doc.childCount > LONG_DOC_BLOCKS;
    editor = created;
    saveState = "saved";
    loaded = true;
    // 불러온 내용에 이미 들어 있는 변경은 아무것도 바꾸지 않는다.
    for (const patch of earlyPatches.splice(0)) applyTaskPatch(created, patch);
    refreshActive();
    onloaded?.(note);
    await tick();
    if (unmounted || token !== loadToken) return;
    // 폴더 이름 칸에서 Ctrl+N으로 만든 새 메모는 그 칸에 포커스가 남아 있어도 가져온다. 한 번도 저장하지 않은 메모가 새 메모다.
    if (autofocus && !focusTaken(note.revision === 0 ? focusedBefore : null)) focus();
  }

  function reportLoadError(error: unknown): void {
    loadError = describeError(error);
  }

  /** 저장된 최신 내용을 다시 불러온다. 이 창에서 저장하지 못한 변경은 버려진다. */
  function reload(): void {
    if (loading) return;
    client?.dispose();
    client = null;
    editor?.destroy();
    editor = null;
    loaded = false;
    loadError = null;
    closeBlocked = false;
    dueTargetId = null;
    finding = false;
    findInfo = { index: -1, total: 0 };
    load().catch(reportLoadError);
  }

  async function retrySave(): Promise<void> {
    await flush();
  }

  /** 창을 닫기 전의 처리를 수행한다. 실패해도 닫기를 막지 않는다. */
  async function beforeClose(): Promise<void> {
    try {
      await onclose?.();
    } catch {
      // 닫기 전 처리의 실패로 창이 닫히지 않으면 안 된다. 메모의 저장과는 관계가 없다.
    }
  }

  function closeWithoutSaving(): void {
    void beforeClose().then(() => getCurrentWindow().destroy());
  }

  /** 도구 모음의 너비에 맞춰 보일 단추를 다시 정한다. */
  function fitToolbar(): void {
    if (!toolbarElement || !trailingElement) return;
    const style = getComputedStyle(toolbarElement);
    const inner = toolbarElement.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const next = fitTools(inner - trailingElement.offsetWidth - TOOLBAR_GAP, TOOL_METRICS);
    if (next.size === hiddenTools.size && [...next].every((id) => hiddenTools.has(id))) return;
    hiddenTools = next;
    if (next.size === 0) overflowMenuOpen = false;
  }

  // 이미지의 크기를 끄는 동안에는 막대를 치우고, 본문의 크기가 바뀌면 막대를 다시 놓는다.
  $effect(() => {
    const body = editorElement;
    if (!body) return;
    body.addEventListener(RESIZE_EVENT, onImageResize);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(placeImageBar);
    observer?.observe(body);
    return () => {
      body.removeEventListener(RESIZE_EVENT, onImageResize);
      observer?.disconnect();
    };
  });

  $effect(() => {
    if (!toolbarElement || !trailingElement || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fitToolbar);
    observer.observe(toolbarElement);
    observer.observe(trailingElement);
    return () => observer.disconnect();
  });

  onMount(() => {
    let lastDay = todayLocal();
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    let stopCloseListener: (() => void) | undefined;
    let stopPatchListener: (() => void) | undefined;
    let stopDragListener: (() => void) | undefined;

    function refreshIfDayChanged(): void {
      const today = todayLocal();
      if (today !== lastDay) {
        lastDay = today;
        editor?.commands.refreshDueLabels();
      }
    }

    // 자정이 지나면 D-Day를 다시 계산한다. 절전 복귀나 시각 변경은 창이 활성화될 때 확인한다.
    function scheduleMidnightRefresh(): void {
      midnightTimer = setTimeout(() => {
        refreshIfDayChanged();
        scheduleMidnightRefresh();
      }, msUntilNextLocalMidnight() + 1000);
    }

    // 불러오기 전에 듣기 시작한다. 불러오는 사이의 변경을 놓치지 않는다.
    void listen<TaskPatch>(NOTE_TASK_PATCHED, (event) => onTaskPatched(event.payload))
      .then((unlisten) => {
        if (unmounted) unlisten();
        else stopPatchListener = unlisten;
      })
      .catch(() => {
        // 알림을 받을 수 없는 환경에서는 이 창의 편집만 저장한다
      });
    void getCurrentWebview()
      .onDragDropEvent((event) => onFileDrag(event.payload))
      .then((unlisten) => {
        if (unmounted) unlisten();
        else stopDragListener = unlisten;
      })
      .catch(() => {
        // 끌어온 파일을 받을 수 없어도 링크 추가 창으로 넣을 수 있다
      });
    load().catch(reportLoadError);
    scheduleMidnightRefresh();
    window.addEventListener("focus", refreshIfDayChanged);

    // 창을 닫기 전에 보류 중인 변경을 저장한다. 저장하지 못했으면 닫지 않고 사용자에게 알린다.
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (!(await flush())) {
          event.preventDefault();
          closeBlocked = true;
          return;
        }
        await beforeClose();
      })
      .then((unlisten) => {
        if (unmounted) unlisten();
        else stopCloseListener = unlisten;
      });

    return () => {
      unmounted = true;
      clearTimeout(midnightTimer);
      clearTimeout(webTipTimer);
      clearTimeout(findTimer);
      window.removeEventListener("focus", refreshIfDayChanged);
      stopCloseListener?.();
      stopPatchListener?.();
      stopDragListener?.();
      endDrag();

      const closingEditor = editor;
      const closingClient = client;
      editor = null;
      client = null;
      // 진행 중이거나 보류 중인 저장을 끝까지 수행한다. 실패하면 저장 클라이언트가 계속 재시도하므로
      // 정리하지 않고 둔다. 편집기는 마지막 내용을 넘겨준 뒤에 정리한다.
      const flushed = closingClient ? closingClient.flush() : Promise.resolve(true);
      void flushed.finally(() => closingEditor?.destroy());
    };
  });
</script>

<!-- 창 안을 누르면 활성 상태다. 창의 focus 이벤트를 놓쳐도 누르는 순간 도구 모음이 올라온다. -->
<svelte:window
  onpointerdowncapture={onDueOutsidePointer}
  onpointerdown={() => (windowActive = true)}
  onfocus={() => (windowActive = true)}
  onblur={() => {
    windowActive = false;
    hideWebTip();
  }}
/>

{#snippet titleField()}
  <StripTitle
    bind:this={stripTitle}
    bind:value={title}
    {editable}
    always={loaded && (title.trim() !== "" || bodyEmpty)}
    oninput={scheduleSave}
    onleave={enterBody}
  />
{/snippet}

{#if strip}{@render strip(titleField)}{/if}

<section
  class="note"
  class:sticky
  class:tucked={toolbarTucked}
  class:rolled={rolled !== null}
  class:away={rolled?.hidden}
  inert={rolled?.hidden}
  style:width={rolled && `${rolled.width}px`}
  style:height={rolled && `${rolled.height}px`}
  bind:this={noteElement}
>
  {#if loadError}
    <div class="banner" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>
      <p>{t("메모를 열 수 없어요. 저장된 내용은 그대로 두었어요.")}</p>
      <p class="detail">{loadError}</p>
    </div>
  {/if}

  {#if saveState === "conflict"}
    <div class="banner" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>
      <p>
        {t("다른 창에서 이 메모가 먼저 저장돼서 이 창의 변경은 저장할 수 없어요. 필요한 내용을 복사한 뒤 최신 내용을 불러와 주세요.")}
      </p>
      <div class="banner-actions">
        <button type="button" class="pn-button" onclick={reload} disabled={loading}>
          {t("최신 내용 불러오기")}
        </button>
        <!-- 메모 관리 창에서는 다른 메모로 옮기면 되므로 창 전체를 닫는 버튼을 두지 않는다. -->
        {#if sticky}
          <button type="button" class="pn-button" onclick={closeWithoutSaving}>{t("저장하지 않고 닫기")}</button>
        {/if}
      </div>
    </div>
  {:else if saveState === "gone"}
    <div class="banner" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>
      <p>{t("이 메모를 찾을 수 없어 저장할 수 없어요. 다른 창에서 지웠을 수 있어요. 필요한 내용은 복사해 두세요.")}</p>
      {#if sticky}
        <div class="banner-actions">
          <button type="button" class="pn-button" onclick={closeWithoutSaving}>{t("저장하지 않고 닫기")}</button>
        </div>
      {:else if onabandon}
        <div class="banner-actions">
          <button type="button" class="pn-button" onclick={onabandon}>{t("저장하지 않고 닫기")}</button>
        </div>
      {/if}
    </div>
  {:else if closeBlocked}
    <div class="banner" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>
      <p>{t("저장하지 못한 변경이 있어서 창을 닫지 않았어요.")}</p>
      <div class="banner-actions">
        <button type="button" class="pn-button" onclick={retrySave}>{t("다시 저장")}</button>
        <button type="button" class="pn-button" onclick={closeWithoutSaving}>{t("저장하지 않고 닫기")}</button>
      </div>
    </div>
  {/if}

  {#if !strip}
    <input
      class="title"
      type="text"
      spellcheck="false"
      autocomplete="off"
      placeholder={t("제목")}
      aria-label={t("제목")}
      readonly={!editable}
      bind:this={titleInput}
      bind:value={title}
      oninput={scheduleSave}
      onkeydown={onTitleKeydown}
    />
  {/if}

  <!-- 찾기 줄은 본문의 오른쪽 위에 겹친다. 자리를 차지하지 않는 칸에 두어 위의 제목이나 안내를 밀지 않는다. -->
  <div class="find-slot">
    {#if finding}
      <FindBar
        bind:this={findBar}
        bind:query={findQuery}
        index={findInfo.index}
        total={findInfo.total}
        more={findInfo.total >= FIND_LIMIT}
        oninput={runFind}
        onstep={stepFound}
        onclose={closeFind}
      />
    {/if}
  </div>

  <!-- 메모별 글꼴은 CSS 변수로만 넘긴다. 본문 안의 글에만 적용되고 제목, 도구 모음, 메뉴는 그대로다. -->
  <div
    class="body"
    class:long={longDoc}
    class:finding
    class:custom-font={fontFamily !== null}
    style:--note-font={fontFamily === null ? null : cssFontFamily(fontFamily)}
    bind:this={editorElement}
    onscroll={() => {
      hideWebTip();
      placeImageBar();
    }}
    onkeydowncapture={onBodyKeydown}
  ></div>

  {#if dropLine}
    <div
      class="drop-line"
      class:caret={dropLine.height !== undefined}
      aria-hidden="true"
      style:width="{dropLine.width}px"
      style:height="{dropLine.height ?? 2}px"
      style:translate="{dropLine.left}px {dropLine.top}px"
      in:popIn={{ y: 0, scale: 0.7, duration: 240, origin: "left" }}
      out:popOut={{ y: 0, scale: 0.9, duration: 140, origin: "left" }}
    ></div>
  {/if}

  {#if webTip}
    {#key webTip}
      <div
        class="web-tip"
        role="tooltip"
        use:placeWebTip={webTip.anchor}
        in:popIn|global={{ y: -4, scale: 0.94, duration: 240 }}
        out:popOut|global={{ y: -2, scale: 0.97, duration: 140 }}
      >
        <span class="web-tip-url">{webTip.url}</span>
        <span class="web-tip-hint">{t("기본 브라우저에서 열기")}</span>
      </div>
    {/key}
  {/if}

  <WaterDrop bind:this={copyDrop} />

  {#if copyMenu}
    {@const target = copyMenu}
    <div class="chip-menu" style:left="{target.left}px" style:top="{target.top}px">
      <PopoverMenu bind:open={copyMenuOpen} label={t("클릭 복사 메뉴")}>
        <button type="button" class="menu-item" role="menuitem" onclick={() => void copyText(target.text)}>
          <Copy size={16} />
          {t("복사")}
        </button>
        <div class="menu-separator"></div>
        <button type="button" class="menu-item" role="menuitem" disabled={!editable} onclick={() => changeCopyChip("restore")}>
          <Type size={16} />
          {t("글자로 되돌리기")}
        </button>
        <button type="button" class="menu-item danger" role="menuitem" disabled={!editable} onclick={() => changeCopyChip("remove")}>
          <Trash2 size={16} />
          {t("지우기")}
        </button>
      </PopoverMenu>
    </div>
  {/if}

  {#if chipMenu}
    {@const target = chipMenu}
    <!-- 링크를 오른쪽 클릭한 자리에 메뉴를 연다. 메뉴는 스크롤 영역 밖에 두어 잘리지 않게 한다. -->
    <div class="chip-menu" style:left="{target.left}px" style:top="{target.top}px">
      <PopoverMenu bind:open={chipMenuOpen} label={t("링크 메뉴")}>
        <button type="button" class="menu-item" role="menuitem" onclick={() => void openFileLink(target.attrs)}>
          <ExternalLink size={16} />
          {t("열기")}
        </button>
        <button type="button" class="menu-item" role="menuitem" onclick={() => void copyText(target.attrs.path, t("경로 복사됨"))}>
          <FolderIcon size={16} />
          {t("경로 복사")}
        </button>
        <div class="menu-separator"></div>
        <button type="button" class="menu-item" role="menuitem" disabled={!editable} onclick={editChip}>
          <Pencil size={16} />
          {t("링크 수정…")}
        </button>
        <button type="button" class="menu-item danger" role="menuitem" disabled={!editable} onclick={removeChip}>
          <Trash2 size={16} />
          {t("링크 제거")}
        </button>
      </PopoverMenu>
    </div>
  {/if}

  {#if imageMenu}
    {@const target = imageMenu}
    <div class="chip-menu" style:left="{target.left}px" style:top="{target.top}px">
      <PopoverMenu bind:open={imageMenuOpen} label={t("이미지 메뉴")}>
        <button type="button" class="menu-item" role="menuitem" onclick={() => viewImage(target.attrs.id)}>
          <ExternalLink size={16} />
          {t("크게 보기")}
        </button>
        <button type="button" class="menu-item" role="menuitem" onclick={() => void copyImage(target.attrs.id)}>
          <Copy size={16} />
          {t("이미지 복사")}
        </button>
        <button type="button" class="menu-item" role="menuitem" onclick={() => void saveImage(target.attrs.id)}>
          <Download size={16} />
          {t("다른 이름으로 저장")}
        </button>
        <div class="menu-separator"></div>
        <button type="button" class="menu-item" role="menuitem" disabled={!editable} onclick={() => changeImage("fold")}>
          {#if target.attrs.fold}
            <Maximize2 size={16} />
            {t("펼치기")}
          {:else}
            <Minimize2 size={16} />
            {t("작게 접기")}
          {/if}
        </button>
        {#if target.attrs.w !== null && !target.attrs.fold}
          <button type="button" class="menu-item" role="menuitem" disabled={!editable} onclick={() => changeImage("reset")}>
            <RotateCcw size={16} />
            {t("원래 크기로")}
          </button>
        {/if}
        <button type="button" class="menu-item danger" role="menuitem" disabled={!editable} onclick={() => changeImage("remove")}>
          <Trash2 size={16} />
          {t("이미지 삭제")}
        </button>
      </PopoverMenu>
    </div>
  {/if}

  <!-- 고른 이미지 위의 막대다. 폭을 누르면 크기 창이 열린다. 단추를 눌러도 이미지가 고른 채로 남게 포커스를 옮기지 않는다. -->
  {#if imageBar && imageSel && !viewing}
    {@const bar = imageBar}
    {@const picked = imageSel}
    <div
      class="image-bar"
      class:narrow={bar.narrow}
      role="toolbar"
      aria-label={t("이미지")}
      style:left="{bar.left}px"
      style:top="{bar.top}px"
      transition:popIn={{ y: 4, scale: 0.94, duration: 180 }}
    >
      {#if picked.attrs.fold}
        <button type="button" class="image-bar-size unfold" onmousedown={(event) => event.preventDefault()} onclick={() => foldImage(false)}>
          <Maximize2 size={14} />
          <span>{t("펼치기")}</span>
        </button>
      {:else}
      <div class="image-bar-sizes" role="group" aria-label={t("크기 고르기")}>
        {#each imageSizes(picked.attrs, bar.width) as size (size.label)}
          <button
            type="button"
            aria-pressed={size.on}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => commitImageWidth(size.width)}
          >
            {size.label}
          </button>
        {/each}
      </div>
      <span class="image-bar-divider" aria-hidden="true"></span>
      <button
        type="button"
        class="image-bar-size"
        class:narrow={bar.narrow}
        aria-label={t("이미지 크기 {0}픽셀, 직접 정하기", bar.width)}
        title={t("크기 직접 정하기")}
        aria-haspopup="dialog"
        aria-expanded={sizePanelOpen}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => (sizePanelOpen = !sizePanelOpen)}
      >
        {#if !bar.narrow}<span>{bar.width} px</span>{/if}
        <ChevronDown size={14} />
      </button>
      {/if}
      <span class="image-bar-divider" aria-hidden="true"></span>
      {#if !picked.attrs.fold}
        <button
          type="button"
          class="pn-icon-button"
          aria-label={t("작게 접기")}
          title={t("작게 접기")}
          onmousedown={(event) => event.preventDefault()}
          onclick={() => foldImage(true)}
        >
          <Minimize2 size={16} />
        </button>
      {/if}
      {#if !bar.narrow || picked.attrs.fold}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("크게 보기")}
        title={t("크게 보기")}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => viewImage(picked.attrs.id)}
      >
        <ExternalLink size={16} />
      </button>
      {/if}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("더보기")}
        title={t("더보기")}
        aria-haspopup="menu"
        onmousedown={(event) => event.preventDefault()}
        onclick={openImageBarMenu}
      >
        <Ellipsis size={16} />
      </button>
    </div>
    {#if sizePanelOpen && !picked.attrs.fold}
      {@const limits = imageLimits(picked.attrs)}
      <div class="image-size" style:left="{bar.panelLeft}px" style:top="{bar.panelTop}px">
        <ImageSizePanel
          width={bar.width}
          ratio={picked.attrs.width / picked.attrs.height}
          min={IMAGE_MIN_WIDTH}
          max={limits.max}
          body={limits.body}
          onpreview={previewImageWidth}
          oncommit={commitImageWidth}
          onclose={() => (sizePanelOpen = false)}
        />
      </div>
    {/if}
  {/if}

  {#if viewing}
    <ImageViewer id={viewing} onclose={closeViewer} />
  {/if}

  {#if linkDialog}
    <FileLinkDialog
      mode={linkDialog.mode}
      path={linkDialog.path}
      name={linkDialog.name}
      editing={linkDialog.editPos !== null}
      onbrowse={browseLinkPath}
      onsubmit={submitLink}
      oncancel={cancelLink}
    />
  {/if}

  {#if dueTargetId !== null}
    <!-- 대상 문단이 바뀌면 달력을 다시 만들어 그 문단의 마감일에 포커스를 둔다.
         전환은 global이어야 바깥의 if가 바뀔 때(열고 닫을 때)도 움직인다. -->
    {#key dueTargetId}
      <div
        class="due-popover"
        role="dialog"
        aria-label={t("마감일")}
        use:placeDuePopover={dueAnchor}
        in:popIn|global={{ y: dueAnchor?.below ? -10 : 10, scale: 0.9, duration: 340, origin: dueAnchor?.below ? "top left" : "bottom left" }}
        out:popOut|global={{ y: dueAnchor?.below ? -8 : 8, scale: 0.94, duration: 180, origin: dueAnchor?.below ? "top left" : "bottom left" }}
      >
        <!-- 날짜를 누르면 고르고 "적용"으로 정한다. 두 번 누르거나 고른 날짜에서 Enter를 누르면 바로 정한다. -->
        <DatePicker
          value={isValidDateString(dueValue) ? dueValue : null}
          today={todayLocal()}
          onpick={(date) => applyDueDate(date)}
          onclear={() => applyDueDate(null)}
          oncancel={closeDueInput}
          listItems={listCalendar}
        />
      </div>
    {/key}
  {/if}

  <!-- 도구 모음의 단추다. 도구 모음과 숨은 도구 메뉴가 같이 쓴다.
       `data-keep-open`은 메뉴 안에서 이어서 누를 수 있게 메뉴를 닫지 않는다는 표시다. -->
  {#snippet tool(id: ToolId)}
    {#if id === "style"}
      <div class="style-pick">
        <button
          type="button"
          class="pn-icon-button"
          data-help="text-style"
          aria-label={t("글자 크기")}
          title={t("글자 크기")}
          aria-haspopup="menu"
          aria-expanded={styleMenuOpen}
          aria-pressed={active.heading > 0}
          disabled={!editable}
          onclick={() => (styleMenuOpen = !styleMenuOpen)}
        >
          <ALargeSmall size={ICON_SIZE} />
        </button>
        <PopoverMenu bind:open={styleMenuOpen} placement="above" label={t("글자 크기")}>
          {#each TEXT_STYLES as style (style.level)}
            <button
              type="button"
              class="menu-item style-item"
              role="menuitemradio"
              aria-checked={active.heading === style.level}
              disabled={active.meta && style.level > 0}
              onclick={() => setTextStyle(style.level)}
            >
              <span class="style-check">{#if active.heading === style.level}<Check size={15} />{/if}</span>
              <span class="style-label" data-level={style.level}>{style.label}</span>
              <kbd class="pn-kbd">{style.keys}</kbd>
            </button>
          {/each}
          {#if active.meta}
            <p class="style-hint">{t("체크박스나 마감일이 있는 문단은 제목으로 바꿀 수 없어요. 바꾸면 체크박스와 마감일이 사라져요.")}</p>
          {/if}
        </PopoverMenu>
      </div>
    {:else if id === "bold"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("굵게")}
        title={t("굵게")}
        use:pressPop
        data-keep-open
        aria-pressed={active.bold}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleBold().run()}
      >
        <Bold size={ICON_SIZE} />
      </button>
    {:else if id === "italic"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("기울임")}
        title={t("기울임")}
        use:pressPop
        data-keep-open
        aria-pressed={active.italic}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleItalic().run()}
      >
        <Italic size={ICON_SIZE} />
      </button>
    {:else if id === "underline"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("밑줄")}
        title={t("밑줄")}
        use:pressPop
        data-keep-open
        aria-pressed={active.underline}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleUnderline().run()}
      >
        <Underline size={ICON_SIZE} />
      </button>
    {:else if id === "strike"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("취소선")}
        title={t("취소선")}
        use:pressPop
        data-keep-open
        aria-pressed={active.strike}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleStrike().run()}
      >
        <Strikethrough size={ICON_SIZE} />
      </button>
    {:else if id === "checkbox"}
      <button
        type="button"
        class="pn-icon-button"
        data-help="checkbox"
        aria-label={t("체크박스")}
        title={t("체크박스")}
        use:pressPop
        aria-pressed={active.checkbox}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleCheckbox().run()}
      >
        <SquareCheck size={ICON_SIZE} />
      </button>
    {:else if id === "due"}
      <button
        type="button"
        class="pn-icon-button"
        data-help="due"
        data-due-toggle
        aria-label={t("마감일")}
        title={t("마감일")}
        aria-expanded={dueTargetId !== null}
        disabled={!editable}
        onclick={toggleDueInput}
      >
        <Calendar size={ICON_SIZE} />
      </button>
    {:else if id === "bullet"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("글머리 기호 목록")}
        title={t("글머리 기호 목록")}
        use:pressPop
        data-keep-open
        aria-pressed={active.bulletList}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleBulletList().run()}
      >
        <List size={ICON_SIZE} />
      </button>
    {:else if id === "ordered"}
      <button
        type="button"
        class="pn-icon-button"
        aria-label={t("번호 목록")}
        title={t("번호 목록")}
        use:pressPop
        data-keep-open
        aria-pressed={active.orderedList}
        disabled={!editable}
        onclick={() => editor?.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered size={ICON_SIZE} />
      </button>
    {:else if id === "copy"}
      <button
        type="button"
        class="pn-icon-button"
        data-help="copy-chip"
        aria-label={t("클릭 복사")}
        title={t("클릭 복사")}
        use:pressPop
        data-keep-open
        aria-pressed={active.copyChip}
        disabled={!editable}
        onmousedown={(event) => event.preventDefault()}
        onclick={toggleCopy}
      >
        <Copy size={ICON_SIZE - 1} />
      </button>
    {:else if id === "link"}
      <button
        type="button"
        class="pn-icon-button"
        data-help="file-link"
        aria-label={t("파일/폴더 링크")}
        title={t("파일/폴더 링크")}
        aria-haspopup="dialog"
        disabled={!editable}
        onclick={() => startLink("file")}
      >
        <FolderIcon size={ICON_SIZE} />
      </button>
    {:else if id === "image"}
      <button
        type="button"
        class="pn-icon-button"
        data-help="image"
        aria-label={t("이미지 삽입")}
        title={t("이미지 삽입")}
        aria-haspopup="dialog"
        disabled={!editable}
        onclick={() => void pickImage()}
      >
        <ImageIcon size={ICON_SIZE} />
      </button>
    {/if}
  {/snippet}

  <footer class="toolbar" inert={toolbarTucked} bind:this={toolbarElement}>
    <!-- 왼쪽부터 글자, 문단, 넣기 묶음이다. 너비가 모자라면 들어가지 않는 단추만 숨은 도구 메뉴로 보낸다. -->
    {#each TOOL_SETS as group, index (index)}
      {#if group.some((set) => set.tools.some((id) => !hiddenTools.has(id)))}
        <div class="group">
          {#each group as set (set.tools[0])}
            {@const shown = set.tools.filter((id) => !hiddenTools.has(id))}
            {#if shown.length > 0 && set.help}
              <div class="set" data-help={set.help}>
                {#each shown as id (id)}{@render tool(id)}{/each}
              </div>
            {:else}
              {#each shown as id (id)}{@render tool(id)}{/each}
            {/if}
          {/each}
        </div>
      {/if}
    {/each}

    <!-- 들어가지 않아 숨긴 단추를 여기서 연다. 숨긴 단추가 없으면 이 단추도 보이지 않는다. -->
    {#if hiddenTools.size > 0}
      <div class="group overflow">
        <div class="overflow-pick">
          <button
            type="button"
            class="pn-icon-button"
            data-help="toolbar-more"
            aria-label={t("숨은 도구")}
            title={t("숨은 도구")}
            aria-haspopup="menu"
            aria-expanded={overflowMenuOpen}
            disabled={!editable}
            onclick={() => (overflowMenuOpen = !overflowMenuOpen)}
          >
            <span class="more-icon" class:open={overflowMenuOpen}><ChevronsRight size={ICON_SIZE} /></span>
          </button>
          <PopoverMenu bind:open={overflowMenuOpen} placement="above" label={t("숨은 도구")}>
            <!-- 숨긴 단추를 도구 모음과 같은 순서와 모양으로 놓는다. 굵게처럼 이어서 누르는 단추는 눌러도 메뉴를 닫지 않는다. -->
            <div class="overflow-tools">
              {#each TOOL_GROUPS as group, index (index)}
                {@const tucked = group.filter((id) => hiddenTools.has(id))}
                {#if tucked.length > 0}
                  <div class="overflow-row">
                    {#each tucked as id (id)}{@render tool(id)}{/each}
                  </div>
                {/if}
              {/each}
            </div>
          </PopoverMenu>
        </div>
      </div>
    {/if}

    <div class="trailing" bind:this={trailingElement}>
      {#if loaded}
        <span
          class="status"
          data-state={saveState}
          data-help="save-status"
          role="status"
          title={SAVE_STATE_LABEL[saveState]}
        >
          <span class="status-label">{SAVE_STATE_LABEL[saveState]}</span>
        </span>
      {/if}
    </div>
  </footer>
</section>

<style>
  .note {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    transition:
      opacity 240ms var(--pn-ease-soft),
      translate 280ms var(--pn-ease-soft);
  }

  /* 창을 접고 펴는 동안의 편집기다. 크기를 고정해 창 크기가 바뀌어도 본문을 다시 배치하지 않는다. */
  .note.rolled {
    flex: none;
  }

  .note.away {
    opacity: 0;
    translate: 0 -10px;
  }

  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 8px 12px 0;
    padding: 10px 14px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }

  .banner p {
    margin: 0;
  }

  .banner .detail {
    flex-basis: 100%;
    opacity: 0.85;
  }

  .banner-actions {
    display: flex;
    gap: 6px;
  }

  .title {
    margin: 0;
    padding: 4px 28px 6px;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--pn-text);
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  /* 고칠 수 없을 때도 제목을 골라 복사할 수 있게 disabled 대신 readonly로 둔다. */
  .title:read-only {
    cursor: default;
  }

  .title::placeholder {
    color: var(--pn-text-secondary);
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    --body-pad-top: 6px;
    --body-pad-side: 28px;
    padding: var(--body-pad-top) var(--body-pad-side) 16px;
  }

  .find-slot {
    position: relative;
    z-index: 20;
    flex: none;
    height: 0;
  }

  /* 찾는 동안 본문이 찾기 줄만큼 내려와 첫 줄의 결과가 가려지지 않는다. 배치를 다시 하지 않도록 translate로 옮기고,
     끝까지 내려 볼 수 있게 아래 여백을 그만큼 늘린다. */
  .body > :global(.ProseMirror) {
    transition: translate 320ms var(--pn-ease-soft);
  }

  .body.finding > :global(.ProseMirror) {
    min-height: calc(100% - 46px);
    margin-bottom: 46px;
    translate: 0 46px;
  }

  /* 찾은 글자다. 글자 자리를 밀지 않도록 여백 대신 그림자로 바탕을 조금 넓힌다. */
  .body :global(.pn-find) {
    border-radius: 3px;
    transition:
      background-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .body.finding :global(.pn-find) {
    background-color: color-mix(in srgb, var(--pn-find) 60%, transparent);
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--pn-find) 60%, transparent);
  }

  .body.finding :global(.pn-find-current) {
    background-color: color-mix(in srgb, var(--pn-find) 82%, transparent);
    box-shadow: 0 0 0 2px var(--pn-accent);
    animation: pn-find-current 360ms var(--pn-ease-spring);
  }

  @keyframes -global-pn-find-current {
    from {
      box-shadow: 0 0 0 7px transparent;
    }
  }

  /* 독립 메모 창: 에셋 시트의 메모지 모양이다. 도구 모음은 아래쪽에 붙은 띠로 표시한다. */
  /* 도구 모음은 본문 위에 겹쳐 아래에 붙는다. 본문의 끝에는 늘 그 높이만큼 자리를 둔다.
     자리를 바꾸지 않으므로 도구 모음이 오르내려도 글자는 움직이지 않고, 끝까지 내려도 마지막 줄이 가려지지 않는다. */
  .note.sticky .body {
    --body-pad-top: 14px;
    --body-pad-side: 20px;
    padding: var(--body-pad-top) var(--body-pad-side) 58px;
    /* 화살표 키로 커서를 옮길 때 브라우저가 넘기는 자리도 도구 모음 위에 오게 한다. 값은 scrollInset과 같다. */
    scroll-padding-bottom: 58px;
  }

  .note.sticky .toolbar {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 5;
    margin: 0;
    padding: 6px 10px;
    border-width: 1px 0 0;
    border-color: var(--note-line);
    border-radius: 0;
    background: var(--note-body);
    box-shadow: none;
    transition:
      translate 380ms var(--pn-ease-soft),
      opacity 240ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft);
  }

  /* 창이 비활성이면 도구 모음이 아래로 내려가 사라진다. 다시 활성이 되면 올라온다. */
  .note.sticky.tucked .toolbar {
    translate: 0 100%;
    opacity: 0;
    pointer-events: none;
  }

  /* 메모 색 바탕에 바로 놓인 단추는 올리거나 켰을 때 메모 색을 진하게 한 색으로 표시한다.
     흰 면에 맞춘 색은 메모 색 위에서 눈에 띄지 않는다. 메뉴 안의 단추는 흰 면 위에 있으므로 그대로 둔다. */
  .note.sticky .group > .pn-icon-button:hover:not(:disabled),
  .note.sticky .group > div > .pn-icon-button:hover:not(:disabled) {
    background: var(--note-hover);
  }

  /* 켠 단추는 올려도 켠 색 그대로다. 올린 색의 규칙보다 뒤에 두고 선택자의 무게를 맞춘다. */
  .note.sticky .toolbar .group > .pn-icon-button[aria-pressed="true"],
  .note.sticky .toolbar .group > div > .pn-icon-button[aria-pressed="true"],
  .note.sticky .toolbar .group > div > .pn-icon-button[aria-expanded="true"] {
    background: var(--note-pressed);
    color: var(--pn-text);
  }

  .note.sticky .due-popover {
    bottom: 54px;
    left: 10px;
  }

  /* 카드의 모양은 날짜 선택기가 가진다. 여기서는 자리만 잡는다. */
  .due-popover {
    position: absolute;
    bottom: 64px;
    left: 16px;
    z-index: 20;
  }

  .toolbar {
    /* 메모 색상을 바꾸면 테두리가 부드럽게 바뀐다. */
    transition: border-color 200ms var(--pn-ease-soft);
    /* 도구 모음의 너비에 따라 표시할 묶음을 정한다. */
    container: toolbar / inline-size;
    /* 숨은 도구 메뉴는 단추가 아니라 도구 모음의 왼쪽 끝에 맞춰 연다. */
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 12px 12px;
    padding: 6px 8px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-sm);
  }

  .group,
  .set {
    display: flex;
    gap: 2px;
  }

  /* 숨긴 단추가 있을 때만 있다. 메뉴는 이 단추의 오른쪽 끝에 맞춰 위로 열린다. */
  .overflow-pick {
    position: relative;
  }

  /* 메뉴가 열려 있으면 화살표가 위를 본다. */
  .more-icon {
    display: grid;
    transition: rotate 220ms var(--pn-ease-soft);
  }

  .more-icon.open {
    rotate: -90deg;
  }

  /* 메뉴는 숨긴 단추만큼만 차지한다. 도구 모음보다 넓어지지 않고, 다 들어가지 않으면 줄을 나눈다. */
  .overflow-pick :global(.menu) {
    box-sizing: border-box;
    width: max-content;
    min-width: 0;
    max-width: calc(100cqw - 56px);
  }

  .overflow-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 0;
  }

  .overflow-row {
    display: flex;
    gap: 2px;
  }

  /* 도구 모음의 묶음 사이와 같은 구분선이다. */
  .overflow-row + .overflow-row {
    position: relative;
    margin-left: 11px;
  }

  .overflow-row + .overflow-row::before {
    position: absolute;
    top: 7px;
    bottom: 7px;
    left: -6px;
    width: 1px;
    background: var(--pn-border);
    content: "";
  }

  /* 링크를 오른쪽 클릭한 자리의 메뉴다. 메뉴는 이 점에서 아래로 열린다. */
  .chip-menu {
    position: absolute;
    z-index: 40;
    width: 0;
    height: 0;
  }

  .note .chip-menu :global(.menu) {
    top: 0;
    right: auto;
    left: 0;
    min-width: 180px;
    /* 메뉴보다 낮은 메모 창에서는 메뉴 안에서 스크롤한다. */
    max-height: calc(100vh - 16px);
    overflow-y: auto;
  }

  .note.sticky {
    --drop-bottom: 71px;
  }

  /* 도구 모음이 내려가면 물방울도 그 높이만큼 함께 내려가, 물이 창의 아래 끝에서 솟는다. */
  .note.sticky.tucked {
    --drop-shift: 45px;
  }

  /* 끌어온 파일이 놓일 자리다. 줄 사이에서는 눕고 글 옆에서는 선다. 포인터를 따라 모양을 바꾸며 미끄러진다. */
  .drop-line {
    position: absolute;
    top: -1px;
    left: 0;
    z-index: 4;
    height: 2px;
    border-radius: 999px;
    background: var(--pn-accent);
    pointer-events: none;
    transition:
      translate 180ms var(--pn-ease-soft),
      width 180ms var(--pn-ease-soft),
      height 180ms var(--pn-ease-soft);
  }

  .drop-line::before {
    position: absolute;
    top: -6px;
    left: 0;
    width: 2px;
    height: 14px;
    border-radius: 999px;
    background: inherit;
    content: "";
    transition: scale 180ms var(--pn-ease-soft);
  }

  .drop-line.caret::before {
    scale: 1 0;
  }

  /* 웹 링크의 주소를 보여 주는 말풍선이다. 글자색을 바탕으로 써서 밝은 테마와 어두운 테마 모두 본문과 뚜렷이 구별된다. */
  .web-tip {
    position: absolute;
    z-index: 35;
    display: grid;
    gap: 2px;
    box-sizing: border-box;
    width: max-content;
    max-width: min(320px, calc(100% - 16px));
    padding: 8px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--pn-text) 92%, var(--pn-accent));
    box-shadow: var(--pn-shadow-md);
    color: var(--pn-surface);
    font-size: 12px;
    line-height: 1.45;
    pointer-events: none;
  }

  .web-tip::before {
    position: absolute;
    top: -4px;
    left: var(--tip-x);
    width: 10px;
    height: 10px;
    margin-left: -5px;
    border-radius: 2px;
    background: inherit;
    content: "";
    rotate: 45deg;
  }

  .web-tip:global(.above)::before {
    top: auto;
    bottom: -4px;
  }

  .web-tip-url {
    display: -webkit-box;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .web-tip-hint {
    opacity: 0.72;
  }

  /* 웹 링크: 밑줄 그은 글자 뒤에 바깥으로 여는 표시를 둔다. 표시와 움직임은 파일 링크와 같다. */
  .body :global(.ProseMirror a[href]) {
    color: var(--pn-accent-text);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 45%, transparent);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 3px;
    cursor: pointer;
    transition: text-decoration-color 200ms var(--pn-ease-soft);
  }

  .body :global(.ProseMirror a[href]::after) {
    display: inline-block;
    width: 0.78em;
    height: 0.78em;
    margin-left: 3px;
    background: currentColor;
    content: "";
    opacity: 0.6;
    mask: var(--pn-icon-external) center / contain no-repeat;
    transition:
      translate 300ms var(--pn-ease-spring),
      opacity 200ms var(--pn-ease-soft);
  }

  .body :global(.ProseMirror a[href]:hover) {
    text-decoration-color: currentColor;
  }

  .body :global(.ProseMirror a[href]:hover::after) {
    opacity: 1;
    translate: 1.5px -1.5px;
  }

  /* 메모 안의 파일·폴더 링크: 종류 아이콘, 이름, 바깥으로 여는 표시 */
  /* 마감일 알약과 같은 모양이다. 테두리 없이 메모 색의 옅은 바탕, 같은 높이와 글자 크기를 쓴다. */
  .body :global(.pn-filelink) {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: min(320px, 100%);
    height: 22px;
    margin: 0 3px;
    padding: 0 8px 0 8px;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-size: 12px;
    line-height: 1;
    vertical-align: -1px;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
      background-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .body :global(.pn-filelink::before),
  .body :global(.pn-filelink::after) {
    flex: none;
    background: currentColor;
    content: "";
    mask: var(--pn-icon-file) center / contain no-repeat;
  }

  .body :global(.pn-filelink::before) {
    width: 12px;
    height: 12px;
  }

  .body :global(.pn-filelink[data-kind="folder"]::before) {
    mask-image: var(--pn-icon-folder);
  }

  .body :global(.pn-filelink[data-kind="network"]::before) {
    mask-image: var(--pn-icon-network);
  }

  .body :global(.pn-filelink::after) {
    width: 11px;
    height: 11px;
    opacity: 0.6;
    mask-image: var(--pn-icon-external);
    transition:
      translate 300ms var(--pn-ease-spring),
      opacity 200ms var(--pn-ease-soft);
  }

  .body :global(.pn-filelink-name) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* 올리면 마감일 알약처럼 옅은 테가 생기고 조금 커진다. 여는 표시는 바깥쪽으로 조금 움직인다. */
  .body :global(.pn-filelink:hover) {
    box-shadow: inset 0 0 0 1px var(--pn-accent-line);
    scale: 1.04;
  }

  .body :global(.pn-filelink:hover::after) {
    opacity: 1;
    translate: 1.5px -1.5px;
  }

  .body :global(.pn-filelink:active) {
    scale: 0.95;
  }

  .body :global(.pn-filelink.selected) {
    box-shadow:
      inset 0 0 0 1.5px var(--pn-accent),
      0 0 0 2px var(--pn-accent-soft);
  }

  /* 클릭 복사: 시안처럼 옅은 바탕에 가는 테를 두른 둥근 네모다. 높이와 글자 크기는 파일 링크와 같다. */
  .body :global(.pn-copychip) {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    box-sizing: border-box;
    max-width: min(320px, 100%);
    height: 22px;
    margin: 0 2px;
    padding: 0 8px 0 7px;
    border-radius: var(--pn-radius-sm);
    background: color-mix(in srgb, var(--pn-surface) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--pn-accent-line);
    color: var(--pn-accent-text);
    font-size: 12.5px;
    line-height: 1;
    vertical-align: -1px;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
      background-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  /* 위아래의 틈과 둥근 모서리를 눌러도 복사한다. 좌우의 틈은 그대로 커서가 놓이는 자리다. */
  .body :global(.pn-copychip::after) {
    position: absolute;
    inset: -3px 0;
    content: "";
  }

  .body :global(.pn-copychip::before) {
    flex: none;
    width: 12px;
    height: 12px;
    background: currentColor;
    content: "";
    mask: var(--pn-icon-copy) center / contain no-repeat;
  }

  .body :global(.pn-copychip-name) {
    min-width: 0;
    overflow: hidden;
    /* 복사되는 값과 같게 탭과 연속된 공백을 그대로 보인다. */
    white-space: pre;
    /* 줄 높이가 글자 크기와 같으면 g, y의 아래가 잘린다. */
    line-height: 1.4;
    text-overflow: ellipsis;
  }

  .body :global(.pn-copychip.wrapping .pn-copychip-name) {
    text-overflow: clip;
  }

  .body :global(.pn-copychip:hover) {
    background: var(--pn-accent-soft);
    scale: 1.04;
  }

  .body :global(.pn-copychip:active) {
    scale: 0.94;
  }

  .body :global(.pn-copychip.selected) {
    box-shadow:
      inset 0 0 0 1.5px var(--pn-accent),
      0 0 0 2px var(--pn-accent-soft);
  }

  /* 복사하면 아이콘이 체크로 바뀌며 튀어나온다. 폭은 바뀌지 않는다. */
  .body :global(.pn-copychip.copied) {
    background: var(--pn-accent-soft);
  }

  .body :global(.pn-copychip.copied::before) {
    mask-image: var(--pn-icon-check);
    animation: pn-copy-check 420ms var(--pn-ease-spring);
  }

  @keyframes -global-pn-copy-check {
    from {
      scale: 0.3;
      rotate: -20deg;
    }
  }

  /*
   * 글자로 되돌리면 알약이 만들어질 때를 거꾸로 움직인다. 테와 바탕은 글자 쪽으로 좁혀지며 옅어지고, 아이콘은 작아지며
   * 사라지고, 글자는 본문의 크기로 돌아온다. 만들 때와 같은 시간과 곡선이다. 끝나면 장식을 치운다(chipLeave.ts).
   */
  .body :global(.pn-chip-restored) {
    border-radius: var(--pn-radius-sm);
    animation: pn-chip-restored 380ms var(--pn-ease-soft);
  }

  .body :global(.pn-chip-restored::before) {
    display: inline-block;
    width: 0;
    height: 12px;
    background: currentColor;
    content: "";
    mask: var(--pn-icon-copy) center / contain no-repeat;
    opacity: 0;
    vertical-align: -1px;
    animation: pn-chip-restored-icon 380ms var(--pn-ease-soft);
  }

  @keyframes -global-pn-chip-restored {
    from {
      margin: 0 2px;
      padding: 3px 8px 3px 7px;
      background-color: color-mix(in srgb, var(--pn-surface) 55%, transparent);
      box-shadow: inset 0 0 0 1px var(--pn-accent-line);
      color: var(--pn-accent-text);
      font-size: 12.5px;
    }
  }

  @keyframes -global-pn-chip-restored-icon {
    from {
      width: 12px;
      margin-right: 5px;
      opacity: 1;
    }

    to {
      scale: 0.2;
    }
  }

  /*
   * `->`를 치면 화살표가 왼쪽에서 뻗어 나온다. 되돌린 `->`도 같은 움직임으로 돌아온다. 끝나면 장식을 치운다(arrow.ts).
   * transform은 줄 안의 글자에 적용되지 않으므로 움직이는 동안만 inline-block으로 둔다. 글자의 폭은 그대로다.
   */
  .body :global(.pn-arrow-in) {
    display: inline-block;
    transform-origin: 0 55%;
    animation: pn-arrow-in 360ms var(--pn-ease-spring);
  }

  @keyframes -global-pn-arrow-in {
    from {
      opacity: 0;
      transform: translateX(-0.3em) scaleX(0.2);
    }

    /* 투명도에 넘치는 곡선을 쓰면 깜빡이므로 앞에서 다 드러낸다. */
    45% {
      opacity: 1;
    }
  }

  /* 지운 화살표의 그림은 제자리에서 폭이 줄어든다. 줄바꿈과 선택에 끼어들지 않는다. */
  .body :global(.pn-arrow-out) {
    display: inline-block;
    overflow: hidden;
    transform-origin: 0 55%;
    vertical-align: bottom;
    white-space: pre;
    pointer-events: none;
    user-select: none;
  }

  /* 이미지: 글자처럼 줄 안에 놓인다. 폭과 비율은 문서의 값으로 미리 정해 두어 읽는 동안 글이 밀리지 않는다.
     본문보다 넓으면 본문 폭에 맞추고, 세로로 긴 그림은 높이 한도에 맞춰 폭을 줄인다. */
  .body :global(.pn-image) {
    position: relative;
    display: inline-block;
    box-sizing: border-box;
    max-width: min(100%, calc(var(--pn-image-max-height, 440px) * var(--pn-image-ratio, 1)));
    margin: 2px 1px;
    border-radius: var(--pn-radius-sm);
    background: color-mix(in srgb, var(--pn-text) 5%, transparent);
    vertical-align: bottom;
    line-height: 0;
    cursor: default;
    user-select: none;
  }

  .body :global(.pn-image img) {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: contain;
    pointer-events: none;
  }

  .body :global(.pn-image[data-state="ready"]) {
    background: none;
  }

  .body :global(.pn-image.selected) {
    box-shadow: 0 0 0 2px var(--pn-accent);
  }

  /* 접은 이미지다. 글 두 줄쯤의 썸네일로 보이고 누르면 펴진다. 그림은 상자를 채우도록 잘라 보여 준다. */
  .body :global(.pn-image.folded) {
    max-width: 100%;
    box-shadow: 0 0 0 1px var(--pn-border);
    cursor: pointer;
    transition: box-shadow 160ms var(--pn-ease-soft);
  }

  .body :global(.pn-image.folded img) {
    object-fit: cover;
  }

  .body :global(.pn-image.folded:hover) {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--pn-accent) 55%, transparent);
  }

  .body :global(.pn-image.folded.selected) {
    box-shadow: 0 0 0 2px var(--pn-accent);
  }

  /* 고른 이미지 위의 막대와 그 아래의 크기 창이다. */
  .image-bar {
    position: absolute;
    z-index: 18;
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    height: 36px;
    padding: 3px 4px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
    transition:
      left 160ms var(--pn-ease-soft),
      top 160ms var(--pn-ease-soft);
  }

  .image-bar .pn-icon-button {
    width: 28px;
    height: 28px;
  }

  .image-bar-size {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 8px 0 10px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-accent-soft);
    color: var(--pn-accent);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .image-bar-size.unfold :global(svg) {
    rotate: none;
  }

  .image-bar-size.narrow {
    padding: 0 7px;
  }

  /* 한 번 눌러 고르는 크기다. 지금 크기와 같은 것이 눌린 모양이다. */
  .image-bar-sizes {
    display: flex;
    gap: 2px;
  }

  .image-bar-sizes button {
    height: 28px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: none;
    color: var(--pn-text-muted);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 160ms var(--pn-ease-soft),
      color 160ms var(--pn-ease-soft);
  }

  /* 영어의 크기 이름이 가장 좁은 메모 창(260px)에도 들어가게 여백을 줄인다. */
  :global(html:lang(en)) .image-bar.narrow .image-bar-sizes button {
    padding: 0 2px;
  }

  :global(html:lang(en)) .image-bar.narrow .image-bar-divider {
    margin: 0 1px;
  }

  .image-bar-sizes button:hover {
    background: color-mix(in srgb, var(--pn-text) 7%, transparent);
    color: var(--pn-text);
  }

  .image-bar-sizes button[aria-pressed="true"] {
    background: var(--pn-accent-soft);
    color: var(--pn-accent);
  }

  .image-bar-size:hover,
  .image-bar-size[aria-expanded="true"] {
    background: color-mix(in srgb, var(--pn-accent) 22%, var(--pn-surface));
  }

  .image-bar-size :global(svg) {
    transition: rotate 200ms var(--pn-ease-soft);
  }

  .image-bar-size[aria-expanded="true"] :global(svg) {
    rotate: 180deg;
  }

  .image-bar-divider {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--pn-border);
  }

  .image-size {
    position: absolute;
    z-index: 19;
  }

  /* 고른 이미지의 네 모서리에 폭을 바꾸는 손잡이가 보인다. 읽기 전용과 접은 이미지에서는 보이지 않는다. */
  /* 쌓임 순서를 올리지 않는다. 올리면 메모 아래에 뜨는 복사 알림을 가린다. 그림 뒤에 놓인 요소라 그림보다는 위에 그려진다. */
  .body :global(.pn-image-grip) {
    position: absolute;
    display: none;
    box-sizing: border-box;
    width: 11px;
    height: 11px;
    border: 1.5px solid var(--pn-accent);
    border-radius: 3px;
    background: var(--pn-surface);
    touch-action: none;
  }

  .body :global(.pn-image-grip[data-corner="nw"]) {
    top: -6px;
    left: -6px;
    cursor: nwse-resize;
  }

  .body :global(.pn-image-grip[data-corner="ne"]) {
    top: -6px;
    right: -6px;
    cursor: nesw-resize;
  }

  .body :global(.pn-image-grip[data-corner="sw"]) {
    bottom: -6px;
    left: -6px;
    cursor: nesw-resize;
  }

  .body :global(.pn-image-grip[data-corner="se"]) {
    right: -6px;
    bottom: -6px;
    cursor: nwse-resize;
  }

  .body :global(.ProseMirror[contenteditable="true"] .pn-image.selected:not(.folded) .pn-image-grip),
  .body :global(.pn-image.resizing .pn-image-grip) {
    display: block;
  }

  /* 끄는 동안 이미지의 오른쪽 아래에 지금 크기를 보여 준다. */
  .body :global(.pn-image-size) {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    display: none;
    padding: 3px 8px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-text);
    color: var(--pn-surface);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
    white-space: nowrap;
    pointer-events: none;
  }

  .body :global(.pn-image.resizing .pn-image-size) {
    display: block;
  }

  /* 큰 이미지를 줄여 저장하는 동안과 읽는 동안에는 바탕에 빛이 천천히 지나간다. */
  .body :global(.pn-image[data-state="storing"]::after) {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(100deg, transparent 30%, color-mix(in srgb, var(--pn-surface) 55%, transparent) 50%, transparent 70%);
    background-size: 220% 100%;
    animation: pn-image-storing 1400ms var(--pn-ease-soft) infinite;
  }

  @keyframes -global-pn-image-storing {
    from {
      background-position: 120% 0;
    }
    to {
      background-position: -100% 0;
    }
  }

  /* 저장소에 없는 이미지는 자리와 이유만 보인다. 사용자가 지울 수 있다. */
  .body :global(.pn-image[data-state="missing"]) {
    min-width: 132px;
    min-height: 44px;
    border: 1px dashed var(--pn-border);
  }

  .body :global(.pn-image[data-state="missing"] img) {
    visibility: hidden;
  }

  .body :global(.pn-image[data-state="missing"]::after) {
    content: "이미지를 찾을 수 없어요";
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 1.2;
  }

  :global(html:lang(en)) .body :global(.pn-image[data-state="missing"]::after) {
    content: "Image not found";
  }

  .note.sticky .body :global(.pn-image) {
    --pn-image-max-height: 300px;
  }

  :global([data-motion="reduced"]) .body :global(.pn-image[data-state="storing"]::after) {
    animation: none;
  }

  /* 지운 링크와 클릭 복사는 제자리에서 폭이 줄어든다. 이름이 줄임표로 바뀌지 않고 잘리게 한다. */
  .body :global(.pn-filelink.leaving),
  .body :global(.pn-copychip.leaving) {
    box-sizing: border-box;
    overflow: hidden;
    pointer-events: none;
  }

  .body :global(.pn-filelink.leaving .pn-filelink-name),
  .body :global(.pn-copychip.leaving .pn-copychip-name) {
    flex: none;
    text-overflow: clip;
  }

  /* 여는 동안(느린 네트워크 등) 은은하게 깜빡여 눌렸음을 알린다. 여는 동안에만 돈다. */
  .body :global(.pn-filelink.opening) {
    animation: pn-link-opening 900ms var(--pn-ease-soft) infinite alternate;
  }

  @keyframes -global-pn-link-opening {
    to {
      opacity: 0.55;
    }
  }

  :global([data-motion="reduced"]) .body :global(.pn-filelink.opening) {
    animation: none;
    opacity: 0.6;
  }

  .style-pick {
    position: relative;
  }

  /* 메뉴는 버튼의 왼쪽에 맞춰 위로 연다. */
  .style-pick :global(.menu) {
    right: auto;
    left: 0;
    min-width: 210px;
  }

  .style-check {
    display: inline-flex;
    flex: none;
    width: 15px;
    color: var(--pn-accent-strong);
  }

  /* 항목의 글자 크기로 제목 단계를 미리 보여 준다. 줄 높이는 같게 두어 메뉴가 흔들리지 않는다. */
  .style-label {
    flex: 1;
    line-height: 1;
  }

  .style-label[data-level="1"] {
    font-size: 17px;
    font-weight: 700;
  }

  .style-label[data-level="2"] {
    font-size: 15.5px;
    font-weight: 700;
  }

  .style-label[data-level="3"] {
    font-size: 14px;
    font-weight: 700;
  }

  .style-item .pn-kbd {
    font-size: 11px;
  }

  .style-hint {
    max-width: 210px;
    margin: 4px 0 0;
    padding: 8px 10px 4px;
    border-top: 1px solid var(--pn-border);
    color: var(--pn-text-subtle);
    font-size: 12px;
    line-height: 1.45;
    text-wrap: pretty;
  }

  /* 구분선은 묶음의 바깥에 그린다. 사용법 안내가 묶음의 영역을 버튼에 꼭 맞게 두르기 때문이다. */
  .group + .group {
    position: relative;
    margin-left: 9px;
  }

  .group + .group::before {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -7px;
    width: 1px;
    background: var(--pn-border);
    content: "";
  }

  .trailing {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin-left: auto;
    padding-left: 8px;
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 4px 8px;
    border-radius: var(--pn-radius-sm);
    color: var(--pn-text-subtle);
    font-size: 12px;
  }

  .status-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 저장하는 동안 점이 커지고 노랗게 바뀌었다가 저장되면 돌아온다. */
  .status::before {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pn-sage);
    content: "";
    transition:
      background-color 300ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .status[data-state="saving"]::before {
    scale: 1.3;
  }

  .status {
    transition: color 300ms var(--pn-ease-soft);
  }



  /* 좁은 창에서는 저장 상태를 점으로만 표시한다. 문구는 마우스를 올리면 볼 수 있다. */
  @container toolbar (max-width: 520px) {
    .status-label {
      display: none;
    }
  }

  .status[data-state="saving"]::before {
    background: var(--pn-butter);
  }

  .status[data-state="error"],
  .status[data-state="conflict"],
  .status[data-state="gone"] {
    color: var(--pn-danger);
  }

  .status[data-state="error"]::before,
  .status[data-state="conflict"]::before,
  .status[data-state="gone"]::before {
    background: var(--pn-danger);
  }


  /* 편집기 본문 */
  .body :global(.ProseMirror) {
    min-height: 100%;
    /* 본문 옆과 위의 여백까지 편집기가 덮는다. 글의 자리는 그대로다. 여백을 눌러도 그 줄에 입력 막대가 놓이고,
       여백에서 끌어 글을 고를 수 있다. 덮지 않으면 여백을 누를 때 막대가 사라진다. */
    margin: calc(-1 * var(--body-pad-top)) calc(-1 * var(--body-pad-side)) 0;
    padding: var(--body-pad-top) var(--body-pad-side) 0;
    outline: 0;
    color: var(--pn-text);
    /* 설정에서 고른 기본 글꼴이다. 고르지 않았으면 앱의 글꼴이다. */
    font-family: var(--pn-body-font);
    font-size: 15px;
    line-height: 1.7;
    /* Tab으로 띄우는 칸이다. 글꼴과 글자 크기가 달라도 같은 자리에서 멈춘다. */
    tab-size: 2em;
  }

  /* 메모별 글꼴이다. 그 글꼴이 PC에 없으면 뒤에 둔 기본 글꼴로 보인다. */
  .body.custom-font :global(.ProseMirror) {
    font-family: var(--note-font), var(--pn-body-font);
  }

  /* 마감일 표시는 본문의 글이 아니므로 앱의 글꼴 그대로 둔다. */
  .body :global(.pn-trail) {
    font-family: var(--pn-font);
  }

  /* 아주 긴 메모: 화면 밖의 블록은 보일 때까지 배치와 그리기를 건너뛴다. 크기는 처음 그린 뒤 기억한다. */
  .body.long :global(.ProseMirror > *) {
    content-visibility: auto;
    contain-intrinsic-size: auto 1.7em;
  }

  .body :global(.ProseMirror p) {
    margin: 0;
  }

  .body :global(.ProseMirror h1),
  .body :global(.ProseMirror h2),
  .body :global(.ProseMirror h3) {
    margin: 0.9em 0 0.3em;
    line-height: 1.35;
  }

  .body :global(.ProseMirror ul),
  .body :global(.ProseMirror ol) {
    margin: 0;
    padding-left: 1.4em;
  }

  /* 인용문: 한쪽 테두리 대신 메모 색의 옅은 바탕을 둥글게 깐다. */
  .body :global(.ProseMirror blockquote) {
    margin: 8px 0;
    padding: 8px 14px;
    border-radius: 10px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    transition:
      background-color 300ms var(--pn-ease-soft),
      color 300ms var(--pn-ease-soft);
  }

  /* 구분선: 둥근 선. 메모 관리 창에서는 앱 색, 메모 창에서는 메모 색이다(강조색 변수가 창마다 다르다). 양 끝을 글의 양 끝에 맞추고, 올리거나 고르면 진해진다. */
  .body :global(.ProseMirror hr) {
    height: 3px;
    margin: 3px 0;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent-line);
    cursor: default;
    transition:
      background-color 220ms var(--pn-ease-soft),
      box-shadow 220ms var(--pn-ease-soft);
  }

  .body :global(.ProseMirror hr:hover) {
    background: var(--pn-accent);
  }

  .body :global(.ProseMirror hr.ProseMirror-selectednode) {
    background: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .body :global(.ProseMirror code) {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--pn-accent-soft);
    font-size: 0.92em;
  }

  .body :global(.ProseMirror pre) {
    margin: 6px 0;
    padding: 10px 12px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-accent-soft);
    overflow-x: auto;
  }

  .body :global(.ProseMirror pre code) {
    padding: 0;
    background: transparent;
  }

  /* 체크박스 문단: [체크박스][본문][마감일]. 본문은 글자만큼만 차지해 마감일이 글 바로 뒤에 붙는다. */
  .body :global(.pn-block) {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .body :global(.pn-gutter) {
    display: inline-flex;
    flex: none;
    align-items: center;
    /* 본문 첫 줄의 높이에 맞춘다. */
    height: 1.7em;
    user-select: none;
  }

  /* 마감일만 있는 문단은 본문 앞이 비어 있다. 빈 자리를 두지 않아 일반 문단과 글자 위치가 같다. */
  .body :global(.pn-gutter:empty) {
    display: none;
  }

  .body :global(.pn-content) {
    flex: 0 1 auto;
    min-width: 1ch;
    transition: color 180ms var(--pn-ease-out);
  }

  .body :global(.pn-trail) {
    display: inline-flex;
    flex: none;
    align-items: center;
    height: 1.7em;
    user-select: none;
  }

  .body :global(.pn-trail:empty) {
    display: none;
  }

  /* 시안의 체크박스: 비어 있을 때는 옅은 테두리, 완료하면 메모 색으로 채우고 흰 체크 */
  .body :global(.pn-check) {
    position: relative;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    cursor: pointer;
  }

  /* 네모는 단추 안에 따로 그린다. 커지고 줄어드는 것은 네모뿐이고 누르는 영역은 그대로다. 단추가 함께 줄면
     가장자리를 눌렀을 때 마우스가 단추를 벗어나 떨리고 클릭이 취소된다. */
  .body :global(.pn-check::before) {
    position: absolute;
    inset: 0;
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 5px;
    background: var(--pn-surface) center / 12px no-repeat;
    content: "";
    transition:
      background-color 180ms var(--pn-ease-soft),
      border-color 180ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  /* 네모의 바로 바깥을 눌러도 눌리게 한다. */
  .body :global(.pn-check::after) {
    position: absolute;
    inset: -3px -4px;
    content: "";
  }

  .body :global(.pn-check:hover::before) {
    border-color: var(--pn-accent);
    scale: 1.08;
  }

  .body :global(.pn-check:active::before) {
    scale: 0.9;
  }

  .body :global(.pn-block[data-checked="true"] .pn-check::before) {
    border-color: var(--pn-accent);
    background-color: var(--pn-accent);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-6.5' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  }

  /* 완료 표시는 문단 속성에 따라 적용하며 본문의 서식은 변경하지 않는다. */
  .body :global(.pn-block[data-checked="true"] .pn-content) {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  /* 마감일 알약: 테두리 없이 메모 색의 옅은 바탕. 날짜 · D-Day */
  .body :global(.pn-due) {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 9px 0 8px;
    border: 0;
    border-radius: 999px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font: inherit;
    font-size: 12px;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft),
      scale 300ms var(--pn-ease-spring);
  }

  .body :global(.pn-due:hover) {
    box-shadow: inset 0 0 0 1px var(--pn-accent-line);
    scale: 1.04;
  }

  .body :global(.pn-due:active) {
    scale: 0.96;
  }

  /* 줄어드는 동안에도 누르는 영역은 줄지 않게 한다(app.css의 "누르는 영역"). 줄 끝의 긴 알약에서 판이 본문의 여백을
     넘으면 가로 스크롤바가 생기므로 좌우는 여백 안의 길이로 둔다. */
  .body :global(.pn-due:active::after),
  .body :global(.pn-filelink:active .pn-filelink-name::after),
  .body :global(.pn-copychip:active .pn-copychip-name::after) {
    position: absolute;
    inset: -12% -12px;
    content: "";
  }

  .body :global(.pn-due::before) {
    flex: none;
    width: 12px;
    height: 12px;
    background: currentColor;
    content: "";
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 2v4M16 2v4M3 10h18'/%3E%3Crect x='3' y='4' width='18' height='18' rx='2'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }

  .body :global(.pn-dday) {
    font-weight: 700;
  }

  .body :global(.pn-dday::before) {
    margin-right: 5px;
    font-weight: 400;
    opacity: 0.55;
    content: "·";
  }

  /* 오늘이 마감이면 메모 색으로 채우고, 지났으면 붉은색으로 알린다. */
  .body :global(.pn-due[data-state="today"]) {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .body :global(.pn-due[data-state="overdue"]) {
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
  }

  /* 완료한 할 일의 알약(마감일, 링크)은 모두 흐리게 둔다. 마감일은 지났거나 오늘이어도 알리지 않는다.
     누르면 여전히 달력이 열리고 링크가 열린다. */
  .body :global(.pn-block[data-checked="true"] .pn-due),
  .body :global(.pn-block[data-checked="true"] .pn-filelink),
  .body :global(.pn-block[data-checked="true"] .pn-copychip) {
    background: transparent;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pn-text-done) 35%, transparent);
    color: var(--pn-text-done);
  }

  .body :global(.pn-block[data-checked="true"] a[href]) {
    color: var(--pn-text-done);
  }

  /* 줄 끝을 눌러 커서를 두면 Backspace로 마감일을 지울 수 있다. 그때 알약에 링크를 골랐을 때와 같은 테를 두른다. */
  .body :global(.pn-block.pn-due-armed .pn-due) {
    box-shadow:
      inset 0 0 0 1.5px var(--pn-accent),
      0 0 0 2px var(--pn-accent-soft);
  }
</style>
