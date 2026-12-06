import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SaveClient, type SaveRequest, type SaveResponse, type SaveState } from "./saveClient";

class Conflict extends Error {}
class Gone extends Error {}

interface PendingCall {
  request: SaveRequest;
  resolve: (response: SaveResponse) => void;
  reject: (error: unknown) => void;
}

/** 응답 시점을 테스트가 직접 제어하는 가짜 저장소다. */
function createBackend() {
  const calls: PendingCall[] = [];
  const save = (request: SaveRequest) =>
    new Promise<SaveResponse>((resolve, reject) => {
      calls.push({ request, resolve, reject });
    });
  /** n번째 요청에 성공으로 응답한다. 리비전은 기준 리비전보다 1 크다. */
  const succeed = (index: number) => {
    const call = calls[index];
    call.resolve({ revision: call.request.baseRevision + 1, savedAt: "2026-11-29T00:00:00.000Z" });
  };
  return { calls, save, succeed };
}

function snapshot(text: string) {
  return () => ({ title: text, doc: JSON.stringify({ text }) });
}

/** 대기 중인 마이크로태스크를 모두 처리한다. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

let states: SaveState[];

function createClient(backend: ReturnType<typeof createBackend>, revision = 0) {
  states = [];
  return new SaveClient({
    noteId: "note-1",
    revision,
    save: backend.save,
    isConflict: (error) => error instanceof Conflict,
    isGone: (error) => error instanceof Gone,
    onStateChange: (state) => states.push(state),
    retryDelayMs: 1000,
    maxRetryDelayMs: 4000,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SaveClient", () => {
  it("변경이 발생하면 기다리지 않고 바로 저장한다", async () => {
    const backend = createBackend();
    const client = createClient(backend, 3);

    client.update(snapshot("가"));

    expect(backend.calls).toHaveLength(1);
    expect(backend.calls[0].request).toMatchObject({
      id: "note-1",
      baseRevision: 3,
      title: "가",
    });
    expect(client.currentState).toBe("saving");

    backend.succeed(0);
    await settle();

    expect(client.currentState).toBe("saved");
    expect(client.currentRevision).toBe(4);
    expect(states).toEqual(["saving", "saved"]);
  });

  it("저장 중에 발생한 여러 변경은 가장 최신의 것 하나만 보낸다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    client.update(snapshot("가나"));
    client.update(snapshot("가나다"));
    client.update(snapshot("가나다라"));

    // 진행 중인 요청은 하나뿐이다.
    expect(backend.calls).toHaveLength(1);

    backend.succeed(0);
    await settle();

    // 보류분은 최신 내용 하나이며 직전 응답의 리비전을 기준으로 한다.
    expect(backend.calls).toHaveLength(2);
    expect(backend.calls[1].request).toMatchObject({ baseRevision: 1, title: "가나다라" });
    expect(client.currentState).toBe("saving");

    backend.succeed(1);
    await settle();

    expect(backend.calls).toHaveLength(2);
    expect(client.currentState).toBe("saved");
    expect(client.currentRevision).toBe(2);
  });

  it("보류된 변경은 실제로 보낼 때 직렬화한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);
    const serialize = vi.fn(() => ({ title: "", doc: "{}" }));

    client.update(snapshot("가"));
    client.update(serialize);
    client.update(serialize);
    expect(serialize).not.toHaveBeenCalled();

    backend.succeed(0);
    await settle();

    expect(serialize).toHaveBeenCalledTimes(1);
  });

  describe("보내는 시점을 미루는 경우", () => {
    function createDeferred(backend: ReturnType<typeof createBackend>) {
      const runs: (() => void)[] = [];
      states = [];
      const client = new SaveClient({
        noteId: "note-1",
        revision: 0,
        save: backend.save,
        isConflict: (error) => error instanceof Conflict,
        onStateChange: (state) => states.push(state),
        schedule: (run) => runs.push(run),
      });
      return { client, runs };
    }

    it("정해진 시점에 최신 변경 하나를 보낸다", async () => {
      const backend = createBackend();
      const { client, runs } = createDeferred(backend);

      client.update(snapshot("가"));
      client.update(snapshot("가나"));
      // 미루는 동안에는 보내지 않고 상태는 저장 중이다
      expect(backend.calls).toHaveLength(0);
      expect(runs).toHaveLength(1);
      expect(client.currentState).toBe("saving");

      runs[0]();
      expect(backend.calls).toHaveLength(1);
      expect(backend.calls[0].request.title).toBe("가나");
      backend.succeed(0);
      await settle();
      expect(client.currentState).toBe("saved");
    });

    it("flush는 미뤄 둔 시점을 기다리지 않고 바로 보낸다", async () => {
      const backend = createBackend();
      const { client, runs } = createDeferred(backend);

      client.update(snapshot("가"));
      const flushed = client.flush();
      expect(backend.calls).toHaveLength(1);
      backend.succeed(0);
      expect(await flushed).toBe(true);

      // 늦게 도착한 시점에는 보낼 것이 없다
      runs[0]();
      expect(backend.calls).toHaveLength(1);
      expect(client.currentState).toBe("saved");
    });

    it("저장 중에 생긴 변경은 미루지 않고 앞 요청이 끝나면 이어서 보낸다", async () => {
      const backend = createBackend();
      const { client, runs } = createDeferred(backend);

      client.update(snapshot("가"));
      runs[0]();
      client.update(snapshot("가나"));
      expect(runs).toHaveLength(1);
      backend.succeed(0);
      await settle();
      expect(backend.calls).toHaveLength(2);
      expect(backend.calls[1].request.title).toBe("가나");
    });
  });

  it("저장에 실패하면 내용을 유지하고 간격을 늘려 가며 재시도한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Error("디스크 오류"));
    await settle();

    expect(client.currentState).toBe("error");
    expect(backend.calls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(backend.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    // 같은 내용을 같은 기준 리비전으로 다시 보낸다.
    expect(backend.calls).toHaveLength(2);
    expect(backend.calls[1].request).toMatchObject({ baseRevision: 0, title: "가" });

    backend.calls[1].reject(new Error("디스크 오류"));
    await settle();
    await vi.advanceTimersByTimeAsync(1999);
    expect(backend.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(backend.calls).toHaveLength(3);

    backend.succeed(2);
    await settle();

    expect(client.currentState).toBe("saved");
    expect(client.currentRevision).toBe(1);
  });

  it("재시도 간격은 상한을 넘지 않는다", async () => {
    const backend = createBackend();
    const client = createClient(backend);
    client.update(snapshot("가"));

    for (const delay of [1000, 2000, 4000, 4000]) {
      backend.calls[backend.calls.length - 1].reject(new Error("실패"));
      await settle();
      const before = backend.calls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(backend.calls).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(backend.calls).toHaveLength(before + 1);
    }
  });

  it("실패 상태에서 새 변경이 들어오면 최신 내용으로 즉시 재시도한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Error("실패"));
    await settle();

    client.update(snapshot("가나"));

    expect(backend.calls).toHaveLength(2);
    expect(backend.calls[1].request).toMatchObject({ baseRevision: 0, title: "가나" });

    backend.succeed(1);
    await settle();
    // 예약되어 있던 재시도는 취소되어 추가 요청이 발생하지 않는다.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(backend.calls).toHaveLength(2);
    expect(client.currentState).toBe("saved");
  });

  it("저장 중 실패했을 때 더 새로운 변경이 있으면 그것을 재시도한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    client.update(snapshot("가나"));
    backend.calls[0].reject(new Error("실패"));
    await settle();
    await vi.advanceTimersByTimeAsync(1000);

    expect(backend.calls[1].request).toMatchObject({ baseRevision: 0, title: "가나" });
  });

  it("리비전 충돌이 발생하면 재시도하지 않고 이후의 변경도 보내지 않는다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Conflict());
    await settle();

    expect(client.currentState).toBe("conflict");

    client.update(snapshot("가나"));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(backend.calls).toHaveLength(1);
    expect(client.currentState).toBe("conflict");
  });

  it("메모가 없어서 실패하면 재시도하지 않고 flush는 false를 반환한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Gone());
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(backend.calls).toHaveLength(1);
    expect(client.currentState).toBe("gone");
    expect(await client.flush()).toBe(false);
    expect(backend.calls).toHaveLength(1);

    // 이후의 변경도 보내지 않는다
    client.update(snapshot("나"));
    expect(await client.flush()).toBe(false);
    expect(backend.calls).toHaveLength(1);
  });

  it("flush는 진행 중인 요청과 보류분이 모두 저장될 때까지 기다린다", async () => {
    const backend = createBackend();
    const client = createClient(backend);
    let flushed = false;

    client.update(snapshot("가"));
    client.update(snapshot("가나"));
    let result: boolean | undefined;
    void client.flush().then((saved) => {
      flushed = true;
      result = saved;
    });

    backend.succeed(0);
    await settle();
    expect(flushed).toBe(false);

    backend.succeed(1);
    await settle();
    expect(flushed).toBe(true);
    expect(result).toBe(true);
    expect(client.currentRevision).toBe(2);
  });

  it("저장할 것이 없으면 flush는 바로 끝난다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    expect(await client.flush()).toBe(true);

    expect(backend.calls).toHaveLength(0);
  });

  it("실패 상태에서 flush하면 대기 없이 한 번 재시도한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Error("실패"));
    await settle();

    const flushing = client.flush();
    expect(backend.calls).toHaveLength(2);

    backend.succeed(1);
    expect(await flushing).toBe(true);
    expect(client.currentState).toBe("saved");
  });

  it("flush의 재시도도 실패하면 false를 반환하고 내용을 계속 재시도한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Error("실패"));
    await settle();

    const flushing = client.flush();
    backend.calls[1].reject(new Error("실패"));

    // 호출한 쪽은 저장하지 못한 변경이 남았음을 알 수 있다.
    expect(await flushing).toBe(false);
    expect(client.currentState).toBe("error");

    // 내용은 버려지지 않고 이후에도 재시도된다.
    await vi.advanceTimersByTimeAsync(4000);
    expect(backend.calls).toHaveLength(3);
    expect(backend.calls[2].request).toMatchObject({ baseRevision: 0, title: "가" });
  });

  it("저장 중인 요청이 실패하면 flush는 false를 반환한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    const flushing = client.flush();
    backend.calls[0].reject(new Error("실패"));

    expect(await flushing).toBe(false);
  });

  it("충돌 상태에서 flush는 false를 반환한다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Conflict());
    await settle();

    expect(await client.flush()).toBe(false);
    expect(backend.calls).toHaveLength(1);
  });

  it("dispose 이후에는 저장 요청을 보내지 않는다", async () => {
    const backend = createBackend();
    const client = createClient(backend);

    client.update(snapshot("가"));
    backend.calls[0].reject(new Error("실패"));
    await settle();
    client.dispose();

    client.update(snapshot("가나"));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(backend.calls).toHaveLength(1);
  });
});
