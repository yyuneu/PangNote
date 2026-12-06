/** 저장할 내용이다. `doc`은 Editor JSON 문자열이다. */
export interface NoteSnapshot {
  title: string;
  doc: string;
}

export interface SaveRequest extends NoteSnapshot {
  id: string;
  baseRevision: number;
}

export interface SaveResponse {
  revision: number;
  savedAt: string;
}

/**
 * - `saved`: 모든 변경이 COMMIT되었다.
 * - `saving`: 저장 요청이 진행 중이거나 보류 중인 변경이 있다.
 * - `error`: 마지막 저장이 실패했다. 내용은 유지하며 재시도한다.
 * - `conflict`: 다른 곳에서 먼저 저장되어 기준 리비전이 맞지 않는다. 자동으로 덮어쓰지 않는다.
 */
/** `gone`은 메모가 지워져 더는 저장할 수 없는 상태다. `conflict`처럼 멈추고 다시 보내지 않는다. */
export type SaveState = "saved" | "saving" | "error" | "conflict" | "gone";

export interface SaveClientOptions {
  noteId: string;
  revision: number;
  save: (request: SaveRequest) => Promise<SaveResponse>;
  /** 저장 실패가 리비전 충돌인지 판별한다. */
  isConflict: (error: unknown) => boolean;
  /** 저장 실패가 메모가 없어서인지 판별한다. 지운 메모에는 다시 보내도 저장되지 않으므로 재시도하지 않는다. */
  isGone?: (error: unknown) => boolean;
  onStateChange: (state: SaveState) => void;
  /** 저장 실패 후 첫 재시도까지의 대기 시간(ms)이다. 실패가 이어지면 두 배씩 늘어난다. */
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
  /**
   * 저장 요청을 보내는 시점을 정한다. 지정하지 않으면 변경이 생긴 즉시 보낸다.
   * 아주 긴 문서는 직렬화가 수 ms~수십 ms 걸려 입력한 글자가 늦게 그려지므로, 화면을 먼저 그린 뒤 보내도록 미룬다.
   * `flush`는 이 시점을 기다리지 않고 바로 보낸다.
   */
  schedule?: (run: () => void) => void;
}

const DEFAULT_RETRY_DELAY_MS = 1_000;
const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;

/**
 * 편집 내용을 저장소에 전달한다.
 *
 * 진행 중인 저장 요청은 항상 하나이며, 그동안 발생한 변경은 가장 최신의 것 하나만 보류한다.
 * 요청이 누적되지 않으므로 저장 지연은 커밋 한 번에 걸리는 시간으로 제한된다.
 */
export class SaveClient {
  private revision: number;
  private state: SaveState = "saved";
  /** 보류 중인 최신 변경이다. 실제로 보낼 때 직렬화하도록 함수로 보관한다. */
  private pending: (() => NoteSnapshot) | null = null;
  private inFlight = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay: number;
  private waiters: (() => void)[] = [];
  private disposed = false;
  /** schedule로 보내기를 미뤄 둔 상태인지 여부다. */
  private scheduled = false;

  constructor(private readonly options: SaveClientOptions) {
    this.revision = options.revision;
    this.retryDelay = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  }

  get currentRevision(): number {
    return this.revision;
  }

  get currentState(): SaveState {
    return this.state;
  }

  /** 변경이 발생했음을 알린다. 진행 중인 요청이 없으면 즉시 저장한다. */
  update(getSnapshot: () => NoteSnapshot): void {
    if (this.disposed || this.state === "conflict" || this.state === "gone") return;
    this.pending = getSnapshot;
    this.clearRetryTimer();
    this.setState("saving");
    const { schedule } = this.options;
    if (!schedule || this.inFlight) {
      void this.pump();
      return;
    }
    // 진행 중인 요청이 끝나면 pump가 보류분을 이어서 보내므로, 미루는 것은 쉬고 있을 때만이다.
    if (this.scheduled) return;
    this.scheduled = true;
    schedule(() => {
      this.scheduled = false;
      // 그사이 flush가 보냈거나 실패하여 재시도를 기다리는 중이면 아무것도 하지 않는다.
      if (this.pending && this.state === "saving") void this.pump();
    });
  }

  /**
   * 보류 중인 변경을 즉시 보내고 저장이 끝날 때까지 기다린다. 실패 상태에서는 한 번 재시도한다.
   *
   * 모든 변경이 저장되었으면 `true`를 반환한다. `false`이면 저장하지 못한 변경이 남아 있으므로
   * 호출한 쪽은 창을 닫거나 다른 메모로 넘어가기 전에 사용자에게 알려야 한다.
   */
  async flush(): Promise<boolean> {
    if (this.state === "error" && this.pending) {
      this.clearRetryTimer();
      void this.pump();
    } else if (this.pending && !this.inFlight) {
      // 미뤄 둔 보내기를 기다리지 않는다.
      void this.pump();
    }
    if (this.inFlight || this.pending) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    return this.state === "saved";
  }

  dispose(): void {
    this.disposed = true;
    this.clearRetryTimer();
    this.resolveWaiters();
  }

  private async pump(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      while (this.pending && !this.disposed) {
        const getSnapshot = this.pending;
        this.pending = null;
        const snapshot = getSnapshot();
        try {
          const response = await this.options.save({
            id: this.options.noteId,
            baseRevision: this.revision,
            ...snapshot,
          });
          this.revision = response.revision;
          this.retryDelay = this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
        } catch (error) {
          if (this.options.isConflict(error)) {
            this.pending = null;
            this.setState("conflict");
          } else if (this.options.isGone?.(error)) {
            // 되돌린 뒤에 늦은 재시도가 저장되면 새로 연 편집기와 리비전이 어긋난다. 보류분을 버리고 멈춘다.
            this.pending = null;
            this.setState("gone");
          } else {
            // 실패한 내용을 버리지 않는다. 그동안 더 새로운 변경이 들어왔다면 그것을 보낸다.
            this.pending ??= () => snapshot;
            this.setState("error");
            this.scheduleRetry();
          }
          return;
        }
      }
      if (!this.disposed) this.setState("saved");
    } finally {
      this.inFlight = false;
      this.resolveWaiters();
    }
  }

  private scheduleRetry(): void {
    if (this.disposed) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(
      delay * 2,
      this.options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS,
    );
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.pump();
    }, delay);
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private setState(state: SaveState): void {
    if (this.state === state) return;
    this.state = state;
    this.options.onStateChange(state);
  }

  private resolveWaiters(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const resolve of waiters) resolve();
  }
}
