<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import History from "@lucide/svelte/icons/history";
  import PictureInPicture2 from "@lucide/svelte/icons/picture-in-picture-2";
  import Star from "@lucide/svelte/icons/star";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { listen } from "@tauri-apps/api/event";
  import { onMount, untrack } from "svelte";

  import { t } from "../i18n";
  import { followLanguage, reloadWindow } from "../i18n/reload";
  import CalendarBoard from "../calendar/CalendarBoard.svelte";
  import { openCalendarWidget } from "../ipc/calendar";
  import { openSenecaWidget } from "../ipc/seneca";
  import NoteEditor from "../NoteEditor.svelte";
  import {
    countNotes,
    createFolder,
    createNote,
    deleteFolder,
    deletedNotes,
    deleteNotes,
    describeError,
    getNoteSummary,
    getSetting,
    getTaskbarPolicy,
    listFolders,
    listNotes,
    listNoteWindows,
    openNoteWindow,
    renameFolder,
    reorderFolders,
    reorderNotes,
    restoreDeletedNotes,
    restoreNotes,
    restoreNoteVersion,
    setFolderColor,
    setNoteColor,
    setNoteFont,
    setNoteFavorite,
    setNoteFolder,
    setSetting,
    type CustomColor,
    type Folder,
    type ListFilter,
    type NoteColor,
    type NoteCounts,
    type NoteOrder,
    type NoteSummary,
    type NoteView,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import { fadeIn, fadeSoft, popIn, popOut, springPop } from "../motion/transitions";
  import { resolveAppShortcut } from "../shortcuts";
  import { setIconPolicy, setNoteWindowsOpen } from "../theme/icons";
  import { currentTheme } from "../theme/store";
  import { queryColors, usableColors } from "../ui/colorFilter";
  import type { Settled } from "../ipc/update";
  import PatchNotes from "../ui/PatchNotes.svelte";
  import UpdateNotice from "../ui/UpdateNotice.svelte";
  import { revealWhenReady } from "./reveal";
  import ColorSwatches from "../ui/ColorSwatches.svelte";
  import FontMenuItem from "../ui/FontMenuItem.svelte";
  import FontPicker from "../ui/FontPicker.svelte";
  import ConfirmDialog from "../ui/ConfirmDialog.svelte";
  import EmptyState from "../ui/EmptyState.svelte";
  import NoteList from "../ui/NoteList.svelte";
  import { applyOrder, NOTE_ORDER_KEY, parseNoteOrder } from "../ui/order";
  import PopoverMenu from "../ui/PopoverMenu.svelte";
  import {
    clear,
    currentAfterRemoval,
    EMPTY_SELECTION,
    extendTo,
    prune,
    selectAll,
    toggle,
    type Selection,
  } from "../ui/selection";
  import SettingsPanel from "../ui/SettingsPanel.svelte";
  import Sidebar from "../ui/Sidebar.svelte";
  import TitleBar from "../ui/TitleBar.svelte";
  import WaterDrop, { type DropNote } from "../ui/WaterDrop.svelte";
  import VersionHistory from "../ui/VersionHistory.svelte";

  let {
    helpOpen,
    onhelp,
  }: {
    helpOpen: boolean;
    onhelp: () => void;
  } = $props();

  interface ToastState {
    key: number;
    message: string;
    undo: string[] | null;
    focusId: string | null;
  }

  const UNSAVED_MESSAGE = t("저장하지 못한 변경이 있어서 이동하지 않았어요. 저장 상태를 확인해 주세요.");
  const UNSAVED_HANDOFF_MESSAGE =
    t("저장하지 못한 변경이 있어서 메모 창으로 넘기지 않았어요. 저장 상태를 확인해 주세요.");
  /** 사용법 안내를 한 번이라도 보았는지 기록하는 설정 키다. */
  const HELP_SEEN_KEY = "help.seen";
  /** 휴지통에 있던 메모를 보관하고 있다는 안내를 보았는지 기록하는 설정 키다. */
  const KEPT_NOTICE_KEY = "deleted.kept-notice";
  /** 지운 뒤에 실행 취소를 받는 시간이다. 지나도 메모는 보관 기간 동안 남아 있고 설정에서 되돌릴 수 있다. */
  const UNDO_DURATION = 8000;
  /** 한 번에 되돌리는 메모의 수다. 저장소가 한 번에 받는 수와 같다. */
  const RESTORE_BATCH = 1000;
  /** 되돌렸다는 안내가 보이는 시간이다. */
  const DONE_DURATION = 3000;
  /** 한 번에 불러오는 메모의 수다. */
  const LIST_LIMIT = 200;
  /** 저장이 이어질 때 목록을 다시 읽기까지 기다리는 시간이다. */
  const REFRESH_DELAY = 300;
  /** 검색어 입력을 멈춘 뒤 목록을 다시 읽기까지 기다리는 시간이다. */
  const SEARCH_DELAY = 150;
  const FOLDER_PREFIX = "folder:";
  /** 사이드바에서 캘린더를 가리키는 값이다. */
  const CALENDAR_KEY = "calendar";

  const VIEW_PLACEHOLDER: Record<NoteView, string> = {
    all: t("왼쪽에서 메모를 골라 주세요."),
    tasks: t("체크박스가 남아 있는 메모가 여기에 모여요."),
    scheduled: t("마감일을 정한 메모가 여기에 모여요."),
    favorites: t("별을 단 메모가 여기에 모여요."),
  };

  let view = $state<NoteView>("all");
  /** 보고 있는 폴더다. 폴더를 보는 동안 view는 all이다. */
  let folderId = $state<string | null>(null);
  /** 메모 목록 대신 캘린더를 보고 있는지다. 그동안 보기와 폴더의 값은 그대로 남아 있다. */
  let calendarOpen = $state(false);
  /** 캘린더의 일정 창이 열려 있는지다. */
  let calendarModal = $state(false);
  let folders = $state<Folder[]>([]);
  let query = $state("");
  /** 목록에 반영한 검색어다. 입력이 바뀔 때마다 읽지 않고 멈췄을 때 한 번 읽는다. */
  let appliedQuery = $state("");
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchInput = $state<HTMLInputElement | null>(null);
  let notes = $state<NoteSummary[]>([]);
  /** 목록의 순서다. 직접 정렬이 아닌 순서로 보다가 메모를 끌면 직접 정한 순서로 바뀐다. */
  let noteOrder = $state<NoteOrder>("updated");
  /** 목록을 가리는 색상이다. 비어 있으면 가리지 않는다. 기록하지 않으므로 앱을 다시 켜면 비어 있다. */
  let filterColors = $state.raw<NoteColor[]>([]);
  const slotFilled = (slot: CustomColor): boolean => currentTheme().notes[slot] !== undefined;
  /** 순서를 골라 바꾼 횟수다. 바뀌면 목록을 새로 그린다. 끌어서 바뀐 순서는 세지 않아 목록이 그대로 이어진다. */
  let orderChanges = 0;
  /** 목록을 읽은 조건이다. 조건이 바뀌면 목록을 항목별 애니메이션 없이 통째로 바꾼다. */
  let listKey = $state("");
  let counts = $state<NoteCounts>({ all: 0, tasks: 0, scheduled: 0, favorites: 0 });
  let currentId = $state<string | null>(null);
  /** 처음 내용을 불러왔는지다. 불러오기 전에는 빈 화면을 보여 주지 않는다. */
  let ready = $state(false);
  /** 메모를 불러오지 못한 상태다. 메모가 없는 것과 구분하여 빈 화면을 보여 주지 않는다. */
  let loadFailed = $state(false);
  /** 독립 창이 열려 있는 메모다. */
  let noteWindows = $state<string[]>([]);
  /** 독립 창이 열렸지만 저장을 확인하지 못해 아직 여기에 편집기를 남겨 둔 메모다. 저장되면 넘긴다. */
  let heldId = $state<string | null>(null);
  /** 독립 창에서 편집 중인 메모다. 같은 메모를 두 창에서 동시에 편집하지 않는다. */
  const detached = $derived(heldId === null ? noteWindows : noteWindows.filter((id) => id !== heldId));
  // 메모 창이 모두 닫히면 새 메모 바로가기의 아이콘을 이 창이 되돌린다. 열려 있는 동안에는 메모 창이 맡는다.
  $effect(() => {
    const open = noteWindows.length > 0;
    if (ready) void setNoteWindowsOpen(open, currentTheme()).catch(() => {});
  });
  let error = $state<string | null>(null);
  let noteEditor = $state<NoteEditor | null>(null);
  /** 메모 전환이나 삭제가 진행 중이면 같은 동작을 다시 시작하지 않는다. */
  let busy = $state(false);
  let menuOpen = $state(false);
  /** 더보기 메뉴가 글꼴을 고르는 화면을 보이는지 여부다. */
  let fontPage = $state(false);
  /** 편집 영역이 불러온 메모의 글꼴이다. 어느 메모의 값인지 함께 둔다. */
  let noteFont = $state<{ id: string; font: string | null } | null>(null);
  /** 글꼴을 바꾼 요청의 순번이다. 연달아 고르면 마지막 요청의 결과만 반영한다. */
  let fontRequest = 0;
  let starButton = $state<HTMLButtonElement | null>(null);
  /** 목록에서 여러 메모를 고르는 중인지 여부다. */
  let selecting = $state(false);
  let selection = $state<Selection>(EMPTY_SELECTION);
  /** 지울지 묻고 있는 메모들이다. 여러 메모를 한 번에 지울 때만 묻는다. */
  let deleteTarget = $state<string[] | null>(null);
  /** 묻는 창의 답을 목록에 알린다. 지웠으면 true다. */
  let deleteAnswer: ((deleted: boolean) => void) | null = null;
  /** 목록에서 보고 있던 메모를 지워 옆의 메모가 열릴 때다. 편집기가 포커스를 가져가지 않아 Delete를 이어서 누를 수 있다. */
  let keepListFocus = $state(false);
  /**
   * 아래에 띄운 안내다. `undo`가 있으면 그 메모들을 되돌리는 실행 취소 버튼을 둔다.
   * `focusId`는 지울 때 편집 화면에 보이던 메모이며, 되돌리면 다시 보인다.
   */
  let toast = $state<ToastState | null>(null);
  let toastKey = 0;
  /** 지운 메모를 보관하는 날 수다. 저장소가 알려 준 값으로 바꾼다. */
  let keepDays = $state(30);
  /** 휴지통에 있던 메모를 보관하고 있다고 알릴 때의 그 메모 수다. */
  let keptNotice = $state<number | null>(null);
  /** 지울지 묻고 있는 폴더다. */
  let folderTarget = $state<Folder | null>(null);
  let folderMenuOpen = $state(false);
  let versionsOpen = $state(false);
  let settingsOpen = $state(false);
  /** 언어를 바꾸어 창을 다시 불러올 때 설정이 열려 있었음을 남기는 이름이다. */
  const REOPEN_SETTINGS = "pangnote.reopen-settings";
  /** 버전으로 되돌린 뒤 편집기를 새로 불러오기 위한 번호다. */
  let editorEpoch = $state(0);

  /** 현재 보기에 해당하지 않는 메모를 목록에 남겨 두었는지 여부다. 다른 메모로 옮길 때만 목록을 다시 읽는 데 쓴다. */
  let keptStale = false;
  /** 목록 요청이 겹쳤을 때 가장 마지막 요청의 결과만 반영하기 위한 번호다. */
  let refreshToken = 0;
  /** 목록에 꼭 넣을 메모다. 넣기 전에 다른 갱신이 그 요청을 밀어내면 나중 갱신이 이어서 챙긴다. */
  let ensuringId: string | null = null;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  const current = $derived(notes.find((note) => note.id === currentId) ?? null);
  const isDetached = $derived(currentId !== null && detached.includes(currentId));
  /** 지금 메모의 글꼴을 읽어 왔는지 여부다. 다른 메모의 값을 보이지 않는다. */
  const fontLoaded = $derived(noteFont !== null && noteFont.id === currentId);
  const currentFont = $derived(noteFont !== null && noteFont.id === currentId ? noteFont.font : null);

  // 메뉴를 닫으면 다음에 열 때 처음 화면부터 보인다.
  $effect(() => {
    if (!menuOpen) fontPage = false;
  });
  // 캘린더를 내리면 그 안의 창도 함께 사라진다. 열려 있던 것으로 남아 단축키를 막지 않게 한다.
  $effect(() => {
    if (!calendarOpen) calendarModal = false;
  });
  const noNotesAtAll = $derived(ready && view === "all" && counts.all === 0);
  /** 사이드바에서 선택된 항목이다. */
  const selectedKey = $derived(calendarOpen ? CALENDAR_KEY : folderId === null ? view : FOLDER_PREFIX + folderId);
  const currentFolder = $derived(folders.find((folder) => folder.id === current?.folderId) ?? null);
  /** 대화 상자가 열려 있으면 단축키를 받지 않는다. */
  /** 패치노트를 보이는 버전이다. 닫혀 있으면 `null`이다. */
  let notesVersion = $state<string | null>(null);
  const modalOpen = $derived(
    helpOpen ||
      notesVersion !== null ||
      deleteTarget !== null ||
      keptNotice !== null ||
      folderTarget !== null ||
      versionsOpen ||
      settingsOpen ||
      calendarModal,
  );

  // 다른 메모로 옮기면 편집기도 내려가므로 더 남겨 둘 것이 없다.
  $effect(() => {
    if (heldId !== null && heldId !== currentId) releaseHeld();
  });

  // 목록에서 사라진 메모는 고른 것에서 뺀다. 화면에 없는 메모가 함께 지워지지 않게 한다.
  $effect(() => {
    const order = notes.map((note) => note.id);
    untrack(() => {
      selection = prune(selection, order);
    });
  });
  // 캘린더로 가면 고르기를 끝낸다. 목록이 보이지 않는 동안 고른 메모가 남아 있지 않게 한다.
  $effect(() => {
    if (calendarOpen) untrack(() => stopSelecting());
  });

  export function focusEditor(): void {
    noteEditor?.focus();
  }

  /** 현재 편집기의 변경이 모두 저장되었는지 확인한다. 편집기가 없으면 저장할 것도 없다. */
  async function flushCurrent(): Promise<boolean> {
    return noteEditor ? noteEditor.flush() : true;
  }

  async function settleForUpdate(): Promise<Settled> {
    if (calendarModal) return "draft";
    return (await flushCurrent()) ? "ready" : "unsaved";
  }

  /**
   * 열려 있는 독립 창의 메모를 반영한다. 여기에서 편집하던 메모는 저장을 확인한 뒤에 넘긴다.
   * 확인하지 않고 편집기를 내리면 저장하지 못한 내용과 그 안내가 함께 사라진다.
   */
  async function setNoteWindows(ids: string[]): Promise<void> {
    const id = currentId;
    const hold = id !== null && noteEditor !== null && heldId !== id && ids.includes(id) && !detached.includes(id);
    noteWindows = ids;
    if (heldId !== null && !ids.includes(heldId)) releaseHeld();
    if (!hold) return;
    heldId = id;
    await handOff();
  }

  /** 남겨 둔 메모의 변경이 모두 저장되었으면 독립 창에 넘긴다. 저장하지 못했으면 편집기를 그대로 두고 알린다. */
  async function handOff(): Promise<void> {
    const id = heldId;
    if (id === null) return;
    const saved = await flushCurrent();
    // 기다리는 동안 다른 메모로 옮겼거나 독립 창이 닫혔으면 넘길 것이 없다.
    if (heldId !== id) return;
    if (saved) releaseHeld();
    else error = UNSAVED_HANDOFF_MESSAGE;
  }

  function releaseHeld(): void {
    heldId = null;
    if (error === UNSAVED_HANDOFF_MESSAGE) error = null;
  }

  /**
   * 목록과 개수를 다시 읽는다.
   *
   * 편집 중인 메모가 더는 현재 보기에 해당하지 않아도 목록에서 바로 빼지 않는다.
   * 마지막 할 일을 완료하는 순간 편집하던 메모가 사라지지 않도록 다른 메모로 옮길 때까지 남겨 둔다.
   *
   * `ensureId`를 주면 그 메모가 읽은 목록에 없을 때 따로 읽어 맨 위에 둔다. 목록은 최근 메모만 읽으므로
   * 캘린더에서 오래된 메모를 열 때와, 제목순에서 맨 뒤에 놓이는 새 메모를 열 때 쓴다.
   */
  async function refresh(keepCurrent: boolean, ensureId?: string): Promise<void> {
    const token = ++refreshToken;
    if (ensureId !== undefined) ensuringId = ensureId;
    else if (ensuringId !== currentId) ensuringId = null;
    const wantedId = ensuringId;
    // 고른 내 색 칸의 색을 지웠으면 필터에서도 뺀다. 그 칸은 필터 메뉴에 보이지 않는다.
    const usable = usableColors(filterColors, slotFilled);
    if (usable.length !== filterColors.length) filterColors = usable;
    const filter: ListFilter = { view, order: noteOrder, folderId, query: query.trim() || null, colors: filterColors };
    const [list, nextCounts, nextFolders] = await Promise.all([
      listNotes({ ...filter, colors: queryColors(filterColors, slotFilled) }, LIST_LIMIT, 0),
      countNotes(),
      listFolders(),
    ]);
    folders = nextFolders;
    const extra =
      wantedId !== null && !list.some((note) => note.id === wantedId) ? await getNoteSummary(wantedId).catch(() => null) : null;
    if (
      token !== refreshToken ||
      filter.view !== view ||
      filter.folderId !== folderId ||
      filter.order !== noteOrder ||
      filter.colors !== filterColors
    ) {
      return;
    }

    // 읽은 뒤에 적는다. 읽지 못한 검색어를 적용한 것으로 두면 같은 검색어로 다시 찾지 않는다.
    appliedQuery = filter.query ?? "";
    keptStale = false;
    ensuringId = null;
    if (extra !== null) {
      list.unshift(extra);
      // 다른 메모로 옮기면 목록을 다시 읽어 원래 순서로 되돌린다.
      keptStale = true;
    }
    if (keepCurrent && currentId !== null && !list.some((note) => note.id === currentId)) {
      const index = notes.findIndex((note) => note.id === currentId);
      if (index !== -1) {
        list.splice(Math.min(index, list.length), 0, notes[index]);
        keptStale = true;
      }
    }
    // 조건이 바뀐 목록은 항목별로 사라지게 하지 않고 한 번에 바꾼다. 같은 조건의 갱신은 항목별로 움직인다.
    listKey = `${filter.view}|${filter.folderId ?? ""}|${filter.query ?? ""}|${filterColors.join(",")}|${orderChanges}`;
    notes = list;
    counts = nextCounts;
    if (currentId === null || !list.some((note) => note.id === currentId)) {
      currentId = list[0]?.id ?? null;
    }
  }

  /**
   * 저장이나 다른 창의 변경에 맞춰 목록과 독립 창 목록을 다시 읽는다. 연속된 요청은 한 번으로 모은다.
   * 메모 창에서 입력할 때마다 저장이 일어나므로 매번 읽지 않는다.
   */
  function scheduleRefresh(): void {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      void (async () => {
        // 저장을 기다리느라 목록이 늦어지지 않게 한다.
        void setNoteWindows(await listNoteWindows());
        await refresh(true);
      })().catch(report);
    }, REFRESH_DELAY);
  }

  /**
   * 목록의 한 항목만 고친다. 현재 보기에서 빠진 메모를 목록에 남겨 둘 때 옛 값이 쓰이지 않도록
   * 다시 읽기 전에 먼저 반영한다.
   */
  function patchSummary(id: string, change: Partial<NoteSummary>): void {
    notes = notes.map((note) => (note.id === id ? { ...note, ...change } : note));
  }

  function report(cause: unknown): void {
    error = describeError(cause);
  }

  async function start(): Promise<void> {
    error = null;
    loadFailed = false;
    try {
      // 메모 관리 창이 다시 불러와져도 열려 있는 독립 창의 메모를 여기에서 편집하지 않도록 한다.
      void setNoteWindows(await listNoteWindows());
      // 읽지 못하면 최근 수정순으로 본다.
      noteOrder = parseNoteOrder(await getSetting(NOTE_ORDER_KEY).catch(() => null));
      await refresh(false);
      ready = true;
    } catch (cause) {
      report(cause);
      loadFailed = true;
      return;
    }
    // 메모가 있을 때만 안내한다. 메모가 없으면 편집 버튼이 화면에 없으므로 첫 메모를 만든 뒤에 안내한다.
    if (currentId !== null) await showHelpOnFirstRun();
    await checkDeletedNotes();
  }

  /**
   * 휴지통 화면이 없어진 뒤 처음 실행했을 때, 휴지통에 있던 메모가 지워지지 않고 남아 있음을 한 번 알린다.
   * 사용법 안내가 떠 있으면 다음 실행 때 알린다. 실패해도 메모 편집에는 영향을 주지 않는다.
   */
  async function checkDeletedNotes(): Promise<void> {
    try {
      const info = await deletedNotes();
      keepDays = info.keepDays;
      if (helpOpen || (await getSetting(KEPT_NOTICE_KEY)) !== null) return;
      if (info.kept > 0) keptNotice = info.kept;
      else await setSetting(KEPT_NOTICE_KEY, "1");
    } catch (cause) {
      report(cause);
    }
  }

  /** 안내를 닫는다. 모두 되돌리기를 골랐으면 휴지통에 있던 메모를 포함해 보관 중인 메모를 되돌린다. */
  async function closeKeptNotice(restore: boolean): Promise<void> {
    keptNotice = null;
    try {
      await setSetting(KEPT_NOTICE_KEY, "1");
      if (!restore) return;
      const count = await restoreDeletedNotes();
      await refresh(true);
      showToast(t("메모 {0}개를 되돌렸어요", count));
    } catch (cause) {
      report(cause);
    }
  }

  function showToast(message: string, undo: string[] | null = null, focusId: string | null = null): void {
    toastKey += 1;
    toast = { key: toastKey, message, undo, focusId };
  }

  function closeToast(key: number): void {
    if (toast?.key === key) toast = null;
  }

  let noteList = $state<NoteList | null>(null);
  let drop = $state<WaterDrop | null>(null);
  const allChosen = $derived(notes.length > 0 && selection.ids.length >= notes.length);

  /**
   * 목록 아래의 물방울에 띄울 내용이다. 지우거나 되돌린 결과가 먼저이고, 그 밖에는 고르는 중일 때 고른 수와 동작이다.
   * 고른 메모를 지우면 같은 물방울이 지웠다는 알림과 실행 취소로 바뀌고, 알림이 끝나면 흘러내린다.
   */
  const dropNote = $derived.by((): DropNote | null => {
    const item = toast;
    if (item) {
      return {
        id: item.key,
        text: item.message,
        icon: item.undo ? "info" : "check",
        duration: item.undo ? UNDO_DURATION : DONE_DURATION,
        actions: item.undo
          ? [
              { label: t("실행 취소"), disabled: busy, run: () => void undoDelete(item) },
              { label: t("안내 닫기"), icon: "close", run: () => closeToast(item.key) },
            ]
          : [],
        onexpire: () => closeToast(item.key),
      };
    }
    if (!selecting) return null;
    const count = selection.ids.length;
    return {
      id: "select",
      text: count === 0 ? t("메모를 골라 주세요") : t("{0}개 선택", count),
      icon: "none",
      duration: null,
      actions: [
        {
          label: allChosen ? t("선택 해제") : t("전체 선택"),
          run: () => {
            if (allChosen) selection = clear(selection);
            else selectAllNotes();
            noteList?.focusToggle();
          },
        },
        { label: t("고른 메모 지우기"), icon: "trash", danger: true, disabled: busy || count === 0, run: () => noteList?.removeSelected() },
        { label: t("고르기 끝내기"), icon: "close", run: () => { setSelecting(false); noteList?.focusToggle(); } },
      ],
    };
  });

  $effect(() => {
    const note = dropNote;
    if (note) void drop?.show(note);
    else drop?.hide();
  });

  /** 처음 실행했을 때 사용법 안내를 한 번 보여 준다. 실패해도 메모 편집에는 영향을 주지 않는다. */
  async function showHelpOnFirstRun(): Promise<void> {
    try {
      if ((await getSetting(HELP_SEEN_KEY)) !== null) return;
      onhelp();
      await setSetting(HELP_SEEN_KEY, "1");
    } catch (cause) {
      report(cause);
    }
  }

  /**
   * 지워져서 저장할 수 없는 메모를 닫고 목록을 다시 읽는다.
   * 이 메모의 저장은 끝나지 않으므로 `afterFlush`를 거치지 않는다. 거치면 다른 메모로 옮길 수 없다.
   */
  async function abandonCurrent(): Promise<void> {
    if (busy) return;
    error = null;
    currentId = null;
    try {
      await refresh(false);
    } catch (cause) {
      report(cause);
    }
  }

  /** 저장을 마친 뒤에 동작을 수행한다. 저장하지 못했으면 수행하지 않고 알린다. */
  async function afterFlush(action: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    busy = true;
    error = null;
    try {
      if (!(await flushCurrent())) {
        error = UNSAVED_MESSAGE;
        return false;
      }
      await action();
      return true;
    } catch (cause) {
      report(cause);
      return false;
    } finally {
      busy = false;
    }
  }

  /**
   * 저장을 마친 뒤 선택을 바꾸고 목록은 뒤에서 다시 읽는다.
   * 목록 읽기를 기다리지 않아 빠르게 연달아 고른 선택이 무시되지 않는다. 늦게 도착한 목록은 refresh가 버린다.
   */
  async function selectNote(id: string): Promise<void> {
    if (id === currentId) return;
    const moved = await afterFlush(async () => {
      keepListFocus = false;
      currentId = id;
    });
    // 보기에 해당하지 않아 남겨 두었던 메모가 있을 때만 목록을 다시 읽어 정리한다.
    // 고를 때마다 다시 읽으면 200개 항목의 자리를 매번 다시 재어 저사양 PC에서 전환이 느려진다.
    if (moved && keptStale) refresh(false).catch(report);
  }

  /** 보기나 폴더, 캘린더를 고른다. 폴더는 `folder:{id}` 형식이다. */
  async function selectView(key: string): Promise<void> {
    if (key === selectedKey) return;
    if (key === CALENDAR_KEY) {
      // 편집하던 메모를 저장한 뒤에 편집기를 내리고 캘린더를 보인다.
      await afterFlush(async () => {
        calendarOpen = true;
      });
      return;
    }
    const nextFolder = key.startsWith(FOLDER_PREFIX) ? key.slice(FOLDER_PREFIX.length) : null;
    const moved = await afterFlush(async () => {
      calendarOpen = false;
      stopSelecting();
      view = nextFolder === null ? (key as NoteView) : "all";
      folderId = nextFolder;
      // 목록은 새 목록이 올 때까지 그대로 둔다. 비우면 "메모가 없어요"가 잠깐 비치고 항목이 모두 사라지는 애니메이션이 돈다.
      currentId = null;
    });
    if (moved) refresh(false).catch(report);
  }

  /**
   * 검색어 입력을 멈추면 목록을 다시 읽는다. 결과에 따라 편집하는 메모가 바뀔 수 있으므로 먼저 저장한다.
   */
  function scheduleSearch(): void {
    clearTimeout(searchTimer);
    if (query.trim() === appliedQuery) return;
    searchTimer = setTimeout(() => {
      // 메모를 여는 중이면 끝난 뒤에 다시 본다. 그때 이미 반영된 검색어이면 읽지 않아 방금 연 메모가 바뀌지 않는다.
      if (busy || query.trim() === appliedQuery) return scheduleSearch();
      void (async () => {
        if (!(await flushCurrent())) {
          error = UNSAVED_MESSAGE;
          return;
        }
        await refresh(false);
      })().catch(report);
    }, SEARCH_DELAY);
  }

  $effect(() => {
    void query;
    untrack(scheduleSearch);
  });

  /**
   * 검색 칸이나 필터 메뉴에 포커스가 있는지다. 결과로 다른 메모가 열려도 편집기가 포커스를 가져가지 않게 한다.
   * 포커스를 가져가면 이어서 누른 키가 방금 열린 메모에 입력된다.
   */
  function searching(): boolean {
    return document.activeElement?.closest("[data-list-search]") != null;
  }

  function focusSearch(): void {
    searchInput?.focus();
    searchInput?.select();
  }

  /**
   * 새 메모를 만든다. 폴더를 보고 있으면 그 폴더에 만든다. 새 메모는 검색어나 고른 색상에 맞지 않을 수 있으므로
   * 검색과 색상 필터를 지운다.
   */
  async function newNote(): Promise<void> {
    const created = await afterFlush(async () => {
      const note = await createNote(view === "all" ? folderId : null);
      keepListFocus = false;
      if (view !== "all") folderId = null;
      calendarOpen = false;
      stopSelecting();
      view = "all";
      query = "";
      filterColors = [];
      currentId = note.id;
      await refresh(false, note.id);
    });
    if (created) await showHelpOnFirstRun();
  }

  /** 캘린더에서 고른 메모를 편집 화면에 연다. 어느 보기에 있든 보이도록 모든 메모에서 연다. */
  async function openNoteFromCalendar(id: string): Promise<void> {
    await afterFlush(async () => {
      keepListFocus = false;
      calendarOpen = false;
      view = "all";
      folderId = null;
      query = "";
      filterColors = [];
      currentId = id;
      await refresh(false, id);
    });
  }

  /** 목록의 순서를 바꾸고 기록한다. 기록하지 못해도 이번 실행에서는 바꾼 순서로 본다. */
  async function changeNoteOrder(next: NoteOrder): Promise<void> {
    if (next === noteOrder) return;
    noteOrder = next;
    orderChanges += 1;
    try {
      await setSetting(NOTE_ORDER_KEY, next);
    } catch (cause) {
      report(cause);
    }
    try {
      await refresh(true);
    } catch (cause) {
      report(cause);
    }
  }

  /**
   * 목록을 가릴 색상을 바꾼다. 결과에 따라 편집하는 메모가 바뀔 수 있으므로 먼저 저장한다.
   * 검색과 같이 다른 전환이 진행 중이어도 받는다. 연달아 고른 색이 버려지지 않고, 늦게 온 목록은 refresh가 버린다.
   */
  async function changeFilterColors(next: NoteColor[]): Promise<void> {
    filterColors = next;
    try {
      if (!(await flushCurrent())) {
        error = UNSAVED_MESSAGE;
        return;
      }
      await refresh(false);
    } catch (cause) {
      report(cause);
    }
  }

  /**
   * 목록에서 끌어 놓은 메모의 순서를 저장한다. 화면에는 먼저 반영하고, 저장하지 못하면 되돌린다.
   * 직접 정렬이 아닌 순서로 보던 목록에서 끌었으면 그 목록의 메모만 보던 순서를 직접 정한 순서의 시작으로 삼는다.
   */
  async function reorderNoteList(ids: string[]): Promise<void> {
    const before = notes;
    const from: ListFilter = { view, order: noteOrder, folderId };
    notes = applyOrder(notes, ids);
    try {
      await reorderNotes(ids, from);
    } catch (cause) {
      notes = before;
      report(cause);
      return;
    }
    // 순서는 저장되었다. 뒤의 일이 실패해도 화면을 이전 순서로 되돌리지 않는다.
    try {
      if (from.order !== "manual") {
        noteOrder = "manual";
        await setSetting(NOTE_ORDER_KEY, "manual");
        showToast(t("직접 정렬로 바꿨어요"));
      }
    } catch (cause) {
      report(cause);
    }
    try {
      await refresh(true);
    } catch (cause) {
      report(cause);
    }
  }

  /** 끌어 놓은 폴더의 순서를 저장한다. 화면에는 먼저 반영하고, 저장하지 못하면 되돌린다. */
  async function reorderFolderList(ids: string[]): Promise<void> {
    const before = folders;
    folders = applyOrder(folders, ids);
    try {
      await reorderFolders(ids);
      folders = await listFolders();
    } catch (cause) {
      folders = before;
      report(cause);
    }
  }

  async function addFolder(name: string, color: NoteColor): Promise<void> {
    try {
      await createFolder(name, color);
      folders = await listFolders();
    } catch (cause) {
      report(cause);
    }
  }

  async function renameFolderAction(id: string, name: string): Promise<void> {
    try {
      await renameFolder(id, name);
      folders = await listFolders();
    } catch (cause) {
      report(cause);
    }
  }

  async function colorFolder(id: string, color: NoteColor): Promise<void> {
    try {
      await setFolderColor(id, color);
      folders = folders.map((folder) => (folder.id === id ? { ...folder, color } : folder));
    } catch (cause) {
      report(cause);
    }
  }

  /** 폴더를 지운다. 폴더에 있던 메모는 폴더 없이 남는다. */
  async function deleteFolderConfirmed(): Promise<void> {
    const target = folderTarget;
    folderTarget = null;
    if (target === null) return;
    try {
      await deleteFolder(target.id);
      if (folderId === target.id) {
        folderId = null;
        currentId = null;
      }
      await refresh(folderId !== null);
    } catch (cause) {
      report(cause);
    }
  }

  async function moveToFolder(next: string | null): Promise<void> {
    if (current === null || current.folderId === next) return;
    const { id } = current;
    try {
      await setNoteFolder(id, next);
      patchSummary(id, { folderId: next });
      await refresh(true);
    } catch (cause) {
      report(cause);
    }
  }

  async function openVersions(): Promise<void> {
    if (current === null || isDetached) return;
    // 지금 내용이 버전 목록과 비교되도록 저장을 마친 뒤에 연다.
    await afterFlush(async () => {
      versionsOpen = true;
    });
  }

  /** 버전으로 되돌린다. 저장소가 지금 내용을 버전으로 남긴 뒤 바꾸므로 편집기를 새로 불러온다. */
  /**
   * 버전으로 되돌린다. 저장하지 못했거나 되돌리지 못한 사유는 던져서 버전 기록 창이 보이게 한다.
   * 창 뒤의 오류 줄에 쓰면 창에 가려 보이지 않는다.
   */
  async function restoreVersion(versionId: number): Promise<void> {
    if (currentId === null || busy) return;
    const id = currentId;
    busy = true;
    error = null;
    try {
      if (!(await flushCurrent())) throw new Error(UNSAVED_MESSAGE);
      await restoreNoteVersion(id, versionId);
      versionsOpen = false;
      editorEpoch += 1;
    } finally {
      busy = false;
    }
    // 되돌린 뒤에는 창이 닫혀 있으므로 목록을 읽지 못한 사유는 메인 창에 보인다.
    await refresh(true).catch(report);
  }

  async function openSettings(): Promise<void> {
    // 백업이 지금 내용을 담도록 저장을 마친 뒤에 연다.
    await afterFlush(async () => {
      settingsOpen = true;
    });
  }

  async function toggleFavorite(): Promise<void> {
    if (current === null) return;
    const { id } = current;
    const favorite = !current.favorite;
    try {
      await setNoteFavorite(id, favorite);
      patchSummary(id, { favorite });
      // 별을 달면 별이 스프링 곡선으로 커졌다가 돌아온다.
      if (favorite) springPop(starButton?.querySelector("svg"), 0.4);
      await refresh(true);
    } catch (cause) {
      report(cause);
    }
  }

  async function chooseColor(color: NoteColor): Promise<void> {
    if (current === null || current.color === color) return;
    const { id } = current;
    try {
      await setNoteColor(id, color);
      patchSummary(id, { color });
      await refresh(true);
    } catch (cause) {
      report(cause);
    }
  }

  /** 지금 메모의 본문 글꼴을 바꾼다. `null`이면 기본 글꼴로 되돌린다. */
  async function chooseFont(font: string | null): Promise<void> {
    if (currentId === null || !fontLoaded || currentFont === font) return;
    const id = currentId;
    const request = ++fontRequest;
    try {
      await setNoteFont(id, font);
      if (request === fontRequest && currentId === id) noteFont = { id, font };
    } catch (cause) {
      report(cause);
    }
  }

  async function detach(): Promise<void> {
    if (currentId === null || isDetached) return;
    const id = currentId;
    // 독립 창이 최신 내용을 읽도록 저장을 마친 뒤에 연다.
    await afterFlush(async () => {
      await openNoteWindow(id);
      if (!noteWindows.includes(id)) await setNoteWindows([...noteWindows, id]);
    });
  }

  function stopSelecting(): void {
    selecting = false;
    selection = EMPTY_SELECTION;
  }

  /** 여러 메모를 고르기 시작하거나 끝낸다. 시작할 때는 보고 있는 메모가 범위 선택의 기준이 된다. */
  function setSelecting(on: boolean): void {
    if (!on) {
      stopSelecting();
      return;
    }
    selecting = true;
    selection = { ids: [], anchor: currentId };
  }

  /**
   * 목록에서 메모를 고른다. Ctrl이나 Shift를 누른 채 눌러 고르기를 시작하면 보고 있는 메모부터 고른다.
   * 탐색기에서 한 파일을 고른 뒤 다른 파일을 Ctrl로 더하는 것과 같다.
   */
  function pickNote(id: string, mode: "toggle" | "range"): void {
    const order = notes.map((note) => note.id);
    let next = selection;
    if (!selecting) {
      selecting = true;
      next = currentId !== null && order.includes(currentId) ? { ids: [currentId], anchor: currentId } : EMPTY_SELECTION;
      // 보고 있는 메모를 Ctrl로 누르면 그 메모만 고른 채로 시작한다. 바로 풀리지 않게 한다.
      if (mode === "toggle" && id === currentId) {
        selection = next;
        return;
      }
    }
    selection = mode === "range" ? extendTo(next, id, order) : toggle(next, id);
  }

  function selectAllNotes(): void {
    selecting = true;
    selection = selectAll(selection, notes.map((note) => note.id));
  }

  /** 지우기를 요청받는다. 한 메모는 바로 지우고 실행 취소를 받는다. 여러 메모는 먼저 묻는다. */
  function requestDelete(ids: string[]): Promise<boolean> {
    if (ids.length === 0 || busy) return Promise.resolve(false);
    if (ids.length === 1) return removeNotes(ids);
    deleteAnswer?.(false);
    deleteTarget = ids;
    return new Promise((resolve) => (deleteAnswer = resolve));
  }

  /** 묻는 창을 닫는다. 지우기를 골랐으면 지운다. */
  async function answerDelete(confirmed: boolean): Promise<void> {
    const ids = deleteTarget;
    const answer = deleteAnswer;
    deleteTarget = null;
    deleteAnswer = null;
    answer?.(confirmed && ids !== null && (await removeNotes(ids)));
  }

  /**
   * 메모를 지운다. 편집 중인 변경을 먼저 저장하므로 되돌리면 마지막 내용이 돌아온다.
   * 여러 메모는 한 번에 지워지며, 하나라도 지울 수 없으면 아무것도 지워지지 않는다. 지웠으면 true를 돌려준다.
   */
  async function removeNotes(ids: string[]): Promise<boolean> {
    const before = currentId;
    const next = currentAfterRemoval(
      notes.map((note) => note.id),
      ids,
      before,
    );
    let deleted = false;
    await afterFlush(async () => {
      const blocked = await deleteNotes(ids);
      if (blocked.length > 0) {
        error = t("바탕화면에 띄워 둔 메모 창을 닫지 못해서 지우지 않았어요. 그 메모 창의 저장 상태를 확인해 주세요.");
        return;
      }
      deleted = true;
      stopSelecting();
      if (before !== null && ids.includes(before)) keepListFocus = true;
      currentId = next;
      // 안내가 떠 있는 동안 이어서 지운 메모는 한 번에 되돌릴 수 있게 모은다.
      const undo = [...(toast?.undo ?? []), ...ids];
      const focusId = before !== null && ids.includes(before) ? before : (toast?.undo ? toast.focusId : null);
      // 목록을 읽지 못해도 실행 취소는 받을 수 있게 안내를 먼저 띄운다.
      showToast(undo.length === 1 ? t("메모를 지웠어요") : t("메모 {0}개를 지웠어요", undo.length), undo, focusId);
      await refresh(false);
    });
    return deleted;
  }

  /** 방금 지운 메모를 되돌린다. 지울 때 보고 있던 메모가 목록에 돌아오면 다시 보인다. */
  async function undoDelete(target: ToastState): Promise<void> {
    if (target.undo === null) return;
    const ids = target.undo;
    await afterFlush(async () => {
      // 이어서 지운 메모가 저장소가 한 번에 받는 수를 넘을 수 있어 나누어 되돌린다.
      const restored: string[] = [];
      for (let start = 0; start < ids.length; start += RESTORE_BATCH) {
        restored.push(...(await restoreNotes(ids.slice(start, start + RESTORE_BATCH))));
      }
      keepListFocus = false;
      await refresh(true);
      if (target.focusId !== null && restored.includes(target.focusId) && notes.some((note) => note.id === target.focusId)) {
        currentId = target.focusId;
      }
      if (restored.length === 0) showToast(t("되돌릴 메모가 없어요"));
      else showToast(restored.length === 1 ? t("메모를 되돌렸어요") : t("메모 {0}개를 되돌렸어요", restored.length));
    });
  }

  /** 떠 있는 안내의 실행 취소를 한다. 목록의 Ctrl+Z가 부른다. */
  function undoLast(): void {
    if (toast?.undo) void undoDelete(toast);
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = resolveAppShortcut(event);
    if (action === null || action === "help") return;
    event.preventDefault();
    // 키를 누르고 있어도 한 번만 실행한다. 안내나 확인 창이 열려 있는 동안에는 받지 않는다.
    if (event.repeat || modalOpen) return;
    switch (action) {
      case "new-note":
        void newNote();
        break;
      case "search":
        focusSearch();
        break;
      case "save":
        void flushCurrent();
        break;
      case "find":
        noteEditor?.openFind();
        break;
      case "close-window":
        // 메모 관리 창은 실수로 닫히지 않도록 단축키로 닫지 않는다.
        break;
    }
  }

  onMount(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    function keep(registration: Promise<() => void>): void {
      void registration.then((stop) => {
        if (disposed) stop();
        else stops.push(stop);
      });
    }

    window.addEventListener("keydown", onKeydown);
    // 첫 목록을 그린 뒤 창을 보인다. 불러오기에 실패해도 안내를 보여야 하므로 결과와 관계없이 보인다.
    void revealWhenReady(start());

    keep(
      listen<string>("note-window-closed", (event) => {
        void setNoteWindows(noteWindows.filter((id) => id !== event.payload));
        scheduleRefresh();
      }),
    );
    // 메모 창이 열리면 그 메모를 여기에서 편집하지 않도록 막는다. 저장하지 못한 변경이 있으면 저장된 뒤에 막는다.
    keep(
      listen<string>("note-window-opened", (event) => {
        if (!noteWindows.includes(event.payload)) void setNoteWindows([...noteWindows, event.payload]);
        scheduleRefresh();
      }),
    );
    // 독립 메모 창에서 메모를 만들거나 저장하면 목록을 맞춘다.
    keep(listen("notes-changed", scheduleRefresh));
    // 메모 창에서 색상을 바꾸면 목록의 항목을 바로 고치고 다시 읽는다.
    keep(
      listen<{ id: string; color: NoteColor }>("note-color-changed", (event) => {
        patchSummary(event.payload.id, { color: event.payload.color });
        scheduleRefresh();
      }),
    );

    // 메모 창에서 글꼴을 바꾸면 여기에서 보고 있는 같은 메모의 본문도 맞춘다.
    keep(
      listen<{ id: string; font: string | null }>("note-font-changed", (event) => {
        if (event.payload.id === currentId) noteFont = { id: event.payload.id, font: event.payload.font };
      }),
    );

    // 설정에서 언어를 바꾸었으면 다시 불러온 뒤 설정을 다시 연다.
    if (sessionStorage.getItem(REOPEN_SETTINGS) !== null) {
      sessionStorage.removeItem(REOPEN_SETTINGS);
      settingsOpen = true;
    }
    keep(
      followLanguage(settleForUpdate, () => {
        if (settingsOpen) sessionStorage.setItem(REOPEN_SETTINGS, "");
      }),
    );

    // 백업으로 되돌리면 모든 내용이 바뀌므로 화면을 처음부터 다시 불러온다.
    keep(listen("data-restored", () => void reloadWindow()));
    // 앱 테마와 아이콘을 연동할지는 작업 표시줄 설정에 있다. 설정을 바꾸면 앱 아이콘을 다시 그린다.
    void getTaskbarPolicy()
      .then((policy) => {
        if (!disposed) return setIconPolicy(policy, currentTheme());
      })
      .catch(() => {});
    keep(
      listen<TaskbarPolicy>("taskbar-policy-changed", (event) => {
        void setIconPolicy(event.payload, currentTheme()).catch(() => {});
      }),
    );

    return () => {
      disposed = true;
      clearTimeout(refreshTimer);
      clearTimeout(searchTimer);
      window.removeEventListener("keydown", onKeydown);
      for (const stop of stops) stop();
    };
  });
</script>

<div class="window">
  <TitleBar />

  <div class="panes">
    <Sidebar
      selected={selectedKey}
      {counts}
      {folders}
      {busy}
      onselect={selectView}
      onnew={newNote}
      {onhelp}
      onsettings={openSettings}
      onseneca={() => void openSenecaWidget().catch(report)}
      oncreatefolder={addFolder}
      onrenamefolder={renameFolderAction}
      oncolorfolder={colorFolder}
      ondeletefolder={(folder) => (folderTarget = folder)}
      onreorderfolders={(ids) => void reorderFolderList(ids)}
    />

    {#if loadFailed}
      <div class="notice">
        <p>{t("메모를 불러오지 못했어요.")}</p>
        {#if error}<p class="detail">{error}</p>{/if}
        <button type="button" class="pn-button" onclick={() => void start()}>{t("다시 시도")}</button>
      </div>
    {:else if !ready}
      <p class="notice" in:fadeSoft={{ duration: 300 }}>{t("메모를 불러오고 있어요.")}</p>
    {:else if calendarOpen}
      <!-- 메모가 하나도 없어도 캘린더는 쓸 수 있다. -->
      <div class="calendar-pane">
        {#if error}<p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>{/if}
        <CalendarBoard
          bind:modal={calendarModal}
          onopennote={(id) => void openNoteFromCalendar(id)}
          onpopout={() => void openCalendarWidget().catch(report)}
        />
      </div>
    {:else if noNotesAtAll}
      <div class="blank">
        {#if error}<p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>{/if}
        <EmptyState oncreate={newNote} disabled={busy} />
      </div>
    {:else}
      <NoteList
        bind:this={noteList}
        {notes}
        {view}
        selectedId={currentId}
        inFolder={folderId !== null}
        order={noteOrder}
        {filterColors}
        {listKey}
        limit={LIST_LIMIT}
        bind:query
        bind:searchInput
        {selecting}
        selectedIds={selection.ids}
        floatingIds={detached}
        {busy}
        onselect={selectNote}
        onpick={pickNote}
        onselecting={setSelecting}
        onselectall={selectAllNotes}
        ondelete={requestDelete}
        onundo={toast?.undo ? undoLast : null}
        onorder={(next) => void changeNoteOrder(next)}
        onfilter={(colors) => void changeFilterColors(colors)}
        onreorder={(ids) => void reorderNoteList(ids)}
      />

      <section class="editor-pane">
        {#if error}
          <p class="error" role="alert" in:popIn={{ y: -6 }} out:popOut={{ y: -4 }}>{error}</p>
        {/if}

        {#if current === null}
          <p class="placeholder" in:fadeIn>
            {appliedQuery !== "" ? t("검색어를 바꾸거나 지워 보세요.") : filterColors.length > 0 ? t("필터를 바꾸거나 지워 보세요.") : folderId !== null ? t("폴더에 메모를 만들거나 옮겨 보세요.") : VIEW_PLACEHOLDER[view]}
          </p>
        {:else}
          <header class="note-head">
            <!-- 시안에서 메모가 속한 묶음의 이름이 놓이는 자리다. 누르면 메모를 다른 폴더로 옮긴다. -->
            <div class="folder-pick">
              <button
                type="button"
                class="folder-chip"
                data-help="folder-pick"
                aria-haspopup="menu"
                aria-expanded={folderMenuOpen}
                title={t("폴더로 옮기기")}
                onclick={() => (folderMenuOpen = !folderMenuOpen)}
              >
                {#if currentFolder}
                  <span class="chip-swatch" data-note-color={currentFolder.color} aria-hidden="true"></span>
                  <span class="chip-name">{currentFolder.name}</span>
                {:else}
                  <span class="chip-swatch empty" aria-hidden="true"></span>
                  <span class="chip-name muted">{t("폴더 없음")}</span>
                {/if}
              </button>
              <PopoverMenu bind:open={folderMenuOpen} label={t("폴더로 옮기기")}>
                <div class="menu-label">{t("폴더로 옮기기")}</div>
                <button type="button" class="menu-item" role="menuitem" onclick={() => void moveToFolder(null)}>
                  <span class="chip-swatch empty" aria-hidden="true"></span>
                  <span class="menu-name">{t("폴더 없음")}</span>
                  {#if current.folderId === null}<Check size={15} />{/if}
                </button>
                {#each folders as folder (folder.id)}
                  <button type="button" class="menu-item" role="menuitem" onclick={() => void moveToFolder(folder.id)}>
                    <span class="chip-swatch" data-note-color={folder.color} aria-hidden="true"></span>
                    <span class="menu-name">{folder.name}</span>
                    {#if current.folderId === folder.id}<Check size={15} />{/if}
                  </button>
                {/each}
                {#if folders.length === 0}
                  <p class="menu-hint">{t("왼쪽 폴더 옆의 +로 폴더를 만들어요")}</p>
                {/if}
              </PopoverMenu>
            </div>
            <div class="head-actions">
              <button
                type="button"
                class="pn-icon-button"
                data-help="detach"
                aria-label={t("바탕화면에 띄우기")}
                title={isDetached ? t("바탕화면에 띄워 둔 메모예요") : t("바탕화면에 띄우기")}
                disabled={busy || isDetached}
                onclick={detach}
              >
                <PictureInPicture2 size={19} />
              </button>
              <button
                type="button"
                class="pn-icon-button star"
                bind:this={starButton}
                data-help="favorite"
                aria-label={t("즐겨찾기")}
                title={current.favorite ? t("즐겨찾기에서 빼기") : t("즐겨찾기에 넣기")}
                aria-pressed={current.favorite}
                onclick={toggleFavorite}
              >
                <Star size={19} fill={current.favorite ? "currentColor" : "none"} />
              </button>
              <div class="more">
                <button
                  type="button"
                  class="pn-icon-button"
                  data-help="more"
                  aria-label={t("더보기")}
                  title={t("더보기")}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onclick={() => (menuOpen = !menuOpen)}
                >
                  <Ellipsis size={19} />
                </button>
                <PopoverMenu bind:open={menuOpen} label={t("더보기")}>
                  {#if fontPage}
                    <FontPicker value={currentFont} onselect={chooseFont} onback={() => (fontPage = false)} />
                  {:else}
                    <div class="menu-page" in:fadeIn={{ duration: 180 }}>
                      <div class="menu-label">{t("메모 색상")}</div>
                      <ColorSwatches value={current.color} onselect={chooseColor} />
                      <div class="menu-separator"></div>
                      <FontMenuItem
                        value={currentFont}
                        disabled={busy || isDetached || !fontLoaded}
                        onopen={() => (fontPage = true)}
                      />
                      <button
                        type="button"
                        class="menu-item"
                        role="menuitem"
                        disabled={busy || isDetached}
                        onclick={openVersions}
                      >
                        <History size={16} />
                        {t("버전 기록")}
                      </button>
                      <button
                        type="button"
                        class="menu-item danger"
                        role="menuitem"
                        disabled={busy}
                        onclick={() => {
                          menuOpen = false;
                          requestDelete([current.id]);
                        }}
                      >
                        <Trash2 size={16} />
                        {t("메모 지우기")}
                      </button>
                    </div>
                  {/if}
                </PopoverMenu>
              </div>
            </div>
          </header>

          {#if isDetached}
            <div class="detached" in:fadeIn>
              <p>{t("이 메모는 바탕화면의 메모 창에서 편집하고 있어요. 그 창을 닫으면 여기에서 다시 편집할 수 있어요.")}</p>
              <button type="button" class="pn-button" onclick={() => void openNoteWindow(current.id).catch(report)}>
                {t("메모 창 보기")}
              </button>
            </div>
          {:else}
            {#key `${current.id}:${editorEpoch}`}
              <!-- 다른 메모를 고르면 새 내용이 제자리에서 짧게 나타난다. 글씨가 움직이지 않는다. -->
              <div class="editor-swap" in:fadeIn>
                <NoteEditor
                  bind:this={noteEditor}
                  noteId={current.id}
                  fontFamily={currentFont}
                  autofocus={!keepListFocus && !searching()}
                  onloaded={(note) => {
                    noteFont = { id: note.id, font: note.fontFamily ?? null };
                    void handOff();
                  }}
                  onsaved={() => {
                    scheduleRefresh();
                    void handOff();
                  }}
                  onabandon={() => void abandonCurrent()}
                />
              </div>
            {/key}
          {/if}
        {/if}
      </section>
    {/if}
  </div>
</div>

{#if deleteTarget}
  <ConfirmDialog
    title={t("메모 {0}개를 지울까요?", deleteTarget.length)}
    message={t("지운 직후에는 실행 취소로 되돌릴 수 있어요. 그 뒤에도 {0}일 동안 보관하니 설정의 백업에 있는 '지운 메모'에서 되돌릴 수 있어요.", keepDays)}
    confirmLabel={t("{0}개 지우기", deleteTarget.length)}
    onconfirm={() => void answerDelete(true)}
    oncancel={() => void answerDelete(false)}
  />
{/if}

{#if keptNotice !== null}
  <ConfirmDialog
    title={t("휴지통에 있던 메모를 보관하고 있어요")}
    message={t("휴지통 화면이 없어졌어요. 휴지통에 있던 메모 {0}개는 지워지지 않았고, 자동으로 지워지지도 않아요. 설정의 백업에 있는 '지운 메모'에서 언제든 되돌리거나 완전히 지울 수 있어요.", keptNotice)}
    confirmLabel={t("모두 되돌리기")}
    cancelLabel={t("그대로 두기")}
    danger={false}
    onconfirm={() => void closeKeptNotice(true)}
    oncancel={() => void closeKeptNotice(false)}
  />
{/if}

<!-- 목록 아래에서 솟는 물방울이다. 목록이 없으면 창의 아래 가운데에서 솟는다. -->
<WaterDrop bind:this={drop} place="window" scale={1.2} strong anchor={() => document.querySelector<HTMLElement>(".list-pane")} />
<UpdateNotice
  away={modalOpen || !ready}
  view={calendarOpen ? "calendar" : noNotesAtAll ? "empty" : "list"}
  settle={settleForUpdate}
  anchor={() => document.querySelector<HTMLElement>(".list-pane")}
  onnotes={(version) => (notesVersion = version)}
/>
{#if notesVersion !== null}
  <PatchNotes version={notesVersion} onclose={() => (notesVersion = null)} />
{/if}

{#if folderTarget}
  <ConfirmDialog
    title={t("폴더를 지울까요?")}
    message={t("\"{0}\" 폴더만 지워져요. 폴더에 있던 메모는 지워지지 않고 모든 메모에 남아요.", folderTarget.name)}
    confirmLabel={t("폴더 지우기")}
    onconfirm={deleteFolderConfirmed}
    oncancel={() => (folderTarget = null)}
  />
{/if}

{#if versionsOpen && current}
  <VersionHistory
    noteId={current.id}
    onrestore={restoreVersion}
    onclose={() => (versionsOpen = false)}
  />
{/if}

{#if settingsOpen}
  <SettingsPanel onclose={() => (settingsOpen = false)} />
{/if}

<style>
  .window {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    /* 사용법 안내가 장을 넘기는 줄의 자리다. 위의 단추 줄은 비어 있는 제목 줄의 가운데에 놓인다. */
    padding-bottom: var(--pn-help-band);
    transition: padding var(--pn-help-shift) var(--pn-ease-soft);
  }

  .panes {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .editor-pane {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    background: var(--pn-app-pane);
    animation: rise-soft 0.6s var(--pn-ease-soft) 200ms backwards;
  }

  .editor-swap {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .blank {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  /* 캘린더 위에 오류 안내가 놓일 자리를 둔다. */
  .calendar-pane {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--pn-app-pane);
  }

  .note-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding: 14px 20px 0 28px;
  }

  .folder-pick {
    position: relative;
    min-width: 0;
  }

  /* 메모가 놓인 폴더다. 글자 크기와 높이가 늘 같아 폴더를 바꿔도 머리띠가 움직이지 않는다. */
  .folder-chip {
    display: flex;
    align-items: center;
    gap: 7px;
    max-width: 240px;
    height: 30px;
    padding: 0 10px 0 9px;
    border: 1px solid transparent;
    border-radius: 9px;
    background: transparent;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft);
  }

  .folder-chip:hover,
  .folder-chip[aria-expanded="true"] {
    border-color: var(--pn-border);
    background: var(--pn-hover);
  }

  .chip-name {
    min-width: 0;
    overflow: hidden;
    color: var(--pn-text);
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip-name.muted {
    color: var(--pn-text-subtle);
    font-weight: 400;
  }

  .chip-swatch {
    flex: none;
    width: 12px;
    height: 12px;
    border: 1px solid var(--note-line);
    border-radius: 4px;
    background: var(--note-dot);
    transition: background-color 300ms var(--pn-ease-soft);
  }

  .chip-swatch.empty {
    border: 1.5px dashed var(--pn-text-secondary);
    background: transparent;
  }

  /* 폴더 메뉴는 버튼의 왼쪽에 맞춰 연다. */
  /* 메뉴는 칩과 같은 부모에 둔다. 메뉴가 열린 채 칩을 누르면 다시 열리지 않고 닫힌다. */
  .folder-pick :global(.menu) {
    right: auto;
    left: 0;
    /* 메뉴가 시작하는 자리(518px)를 뺀 폭이다. 이름이 길어도 메뉴가 창 밖으로 나가지 않는다. */
    box-sizing: border-box;
    max-width: min(320px, calc(100vw - 530px));
    max-height: 320px;
    overflow-y: auto;
  }

  .menu-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .menu-hint {
    margin: 0;
    padding: 4px 10px 8px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
  }

  .star[aria-pressed="true"] {
    background: transparent;
    color: var(--pn-star);
  }

  .more {
    position: relative;
  }

  .placeholder,
  .notice {
    margin: 0;
    padding: 28px;
    color: var(--pn-text-subtle);
  }

  .notice {
    flex: 1;
  }

  .notice p {
    margin: 0 0 12px;
  }

  .notice .detail {
    font-size: 13px;
  }

  .detached {
    padding: 20px 28px;
    color: var(--pn-text-subtle);
  }

  .detached p {
    margin: 0 0 14px;
    max-width: 44ch;
    text-wrap: pretty;
  }

  .error {
    flex: none;
    margin: 12px 20px 0;
    padding: 10px 14px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
    font-size: 13px;
  }
</style>
