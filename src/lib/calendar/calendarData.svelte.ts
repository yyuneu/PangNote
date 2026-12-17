import { listen } from "@tauri-apps/api/event";

import { msUntilNextLocalMidnight, todayLocal, type DateString } from "../editor/dday";
import { CALENDAR_CHANGED, listCalendar, setTaskDone, type CalendarItem } from "../ipc/calendar";
import { describeError } from "../ipc/notes";
import { groupByDate, withTaskDone } from "./items";

/** 연달아 온 변경 알림을 한 번의 조회로 모으는 시간이다. */
const RELOAD_DELAY = 120;
/** 바꾸거나 더하지 못한 사유를 보여 주는 시간이다. 그 뒤에는 저절로 지운다. */
const ACTION_ERROR_MS = 8000;
/**
 * 날짜가 바뀌었는지 확인하는 가장 긴 간격이다. 절전하는 동안에는 타이머가 멈춰 자정 타이머가 늦게 울린다.
 * 위젯은 늘 보이지만 포커스를 받지 않을 때가 많으므로, 깨어난 뒤에도 이 시간 안에 오늘을 옮긴다.
 */
const TODAY_CHECK_MAX_MS = 5 * 60 * 1000;

/**
 * 캘린더 화면과 캘린더 위젯이 함께 쓰는 조회 상태다. 기간의 항목, 오늘 날짜, 오류를 쥐고 있다.
 * 화면은 보이는 기간만 알려 주고, 변경 알림과 자정을 따라 다시 읽는 일은 여기에서 한다.
 */
export class CalendarData {
  today = $state<DateString>(todayLocal());
  items = $state<CalendarItem[]>([]);
  /** 조회하지 못한 사유다. 다음 조회가 되면 지운다. */
  loadError = $state<string | null>(null);
  /**
   * 바꾸거나 더하지 못한 사유다. 뒤따르는 조회가 지우지 않도록 따로 둔다. 다음 동작이 되거나 잠시 뒤에 지운다.
   * 바꿀 때는 `showActionError`를 쓴다.
   */
  actionError = $state<string | null>(null);

  readonly byDate = $derived(groupByDate(this.items));
  readonly error = $derived(this.actionError ?? this.loadError);

  #from: DateString | null = null;
  #to: DateString | null = null;
  /** 조회가 겹쳤을 때 가장 마지막 요청의 결과만 반영하기 위한 번호다. */
  #token = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #errorTimer: ReturnType<typeof setTimeout> | undefined;

  /** 바꾸거나 더하지 못한 사유를 보인다. `null`이면 지운다. 사유는 잠시 뒤 저절로 지운다. */
  showActionError(message: string | null): void {
    clearTimeout(this.#errorTimer);
    this.actionError = message;
    if (message !== null) {
      this.#errorTimer = setTimeout(() => (this.actionError = null), ACTION_ERROR_MS);
    }
  }

  /** 보이는 기간을 정한다. 기간이 바뀌었을 때만 조회한다. 새 결과가 올 때까지 이전 항목을 그대로 둔다. */
  setRange(from: DateString, to: DateString): void {
    if (from === this.#from && to === this.#to) return;
    this.#from = from;
    this.#to = to;
    void this.load();
  }

  async load(): Promise<void> {
    if (this.#from === null || this.#to === null) return;
    const token = ++this.#token;
    try {
      const list = await listCalendar(this.#from, this.#to);
      if (token !== this.#token) return;
      this.items = list;
      this.loadError = null;
    } catch (cause) {
      if (token === this.#token) this.loadError = describeError(cause);
    }
  }

  readonly scheduleReload = (): void => {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.load(), RELOAD_DELAY);
  };

  /** 할 일을 끝냈는지 바꾼다. 화면에 먼저 보이고, 저장하지 못하면 되돌린다. */
  async toggleTask(item: CalendarItem): Promise<void> {
    if (item.noteId === null || item.blockId === null || item.done === null) return;
    const { noteId, blockId } = item;
    const done = !item.done;
    // 진행 중이던 조회의 옛 결과가 이 변경을 덮지 않게 버린다.
    this.#token += 1;
    this.items = withTaskDone(this.items, noteId, blockId, done);
    try {
      await setTaskDone(noteId, blockId, done);
      this.showActionError(null);
    } catch (cause) {
      this.items = withTaskDone(this.items, noteId, blockId, !done);
      this.showActionError(describeError(cause));
    }
    this.scheduleReload();
  }

  /** 날짜가 바뀌었으면 오늘을 옮긴다. */
  readonly refreshToday = (): void => {
    const now = todayLocal();
    if (now !== this.today) this.today = now;
  };

  /**
   * 화면에 붙어 있는 동안 변경 알림과 날짜가 바뀌는 때를 따라간다. 화면이 생길 때 부르고,
   * 돌려받은 함수로 정리한다.
   */
  mount(): () => void {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    let midnightTimer: ReturnType<typeof setTimeout>;

    void listen(CALENDAR_CHANGED, this.scheduleReload)
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch(() => {
        // 알림을 받을 수 없는 환경에서는 이 화면에서 바꾼 것만 다시 읽는다
      });

    const scheduleMidnight = (): void => {
      midnightTimer = setTimeout(
        () => {
          this.refreshToday();
          scheduleMidnight();
        },
        Math.min(msUntilNextLocalMidnight() + 500, TODAY_CHECK_MAX_MS),
      );
    };
    scheduleMidnight();
    // 절전에서 돌아오면 타이머가 늦을 수 있으므로 창을 다시 보거나 마우스를 올릴 때도 확인한다.
    // 조회가 실패한 채 남아 있으면 같은 시점에 다시 읽는다. 시작 직후의 일시적 실패가 저절로 복구된다.
    const comeBack = (): void => {
      this.refreshToday();
      if (this.loadError !== null) this.scheduleReload();
    };
    const onVisible = (): void => {
      if (document.visibilityState === "visible") comeBack();
    };
    window.addEventListener("focus", comeBack);
    document.addEventListener("visibilitychange", onVisible);
    document.documentElement.addEventListener("pointerenter", comeBack);

    return () => {
      disposed = true;
      stopListening?.();
      clearTimeout(midnightTimer);
      clearTimeout(this.#timer);
      clearTimeout(this.#errorTimer);
      window.removeEventListener("focus", comeBack);
      document.removeEventListener("visibilitychange", onVisible);
      document.documentElement.removeEventListener("pointerenter", comeBack);
    };
  }
}
