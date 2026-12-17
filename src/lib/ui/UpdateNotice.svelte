<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { onMount, untrack } from "svelte";

  import { describeError } from "../ipc/notes";
  import {
    claimUpdateNotice,
    finishUpdateNotice,
    openUpdate,
    snoozeUpdate,
    UPDATE_AVAILABLE,
    updateLabel,
  } from "../ipc/update";
  import { dropBusy } from "./dropTurn.svelte";
  import WaterDrop, { type DropNote } from "./WaterDrop.svelte";

  let {
    away = false,
    anchor = null,
  }: {
    /** 알림을 보일 수 없는 때다. 창이 접혀 있거나 다른 화면이 창을 덮었다. */
    away?: boolean;
    /** 이 요소의 아래 가운데에서 솟는다. 없으면 창의 가운데다. */
    anchor?: (() => HTMLElement | null) | null;
  } = $props();

  /** 누르지 않으면 스스로 사라지는 시간이다. 설정과 알림 영역의 메뉴에는 계속 남는다. */
  const NOTICE_MS = 20_000;
  const RESULT_MS = 2_400;
  /** 창을 덮은 화면이 닫힌 뒤 다시 묻기까지의 시간이다. 닫히는 움직임이 끝나기를 기다린다. */
  const BACK_MS = 500;

  let drop = $state<WaterDrop | null>(null);
  let note = $state.raw<DropNote | null>(null);
  let asking = false;
  let opening = false;

  // 방금 한 일을 알리는 물방울이 있으면 비켜 있다가, 그 물방울이 사라지면 다시 솟는다.
  $effect(() => {
    if (note && !away && !dropBusy()) void drop?.show(note);
    else drop?.hide();
  });

  // 다른 화면이 덮으면 차례를 돌려놓아 다른 창이 알리게 한다. 덮은 화면이 사라지면 다시 묻는다.
  $effect(() => {
    if (away) {
      untrack(() => finish(false));
      return;
    }
    const timer = setTimeout(askIfUsed, BACK_MS);
    return () => clearTimeout(timer);
  });

  function finish(seen: boolean): void {
    if (!note) return;
    note = null;
    void finishUpdateNotice(seen).catch(() => {});
  }

  const close = (): void => finish(true);

  function askIfUsed(): void {
    if (document.hasFocus()) void ask();
  }

  /** 사용자가 이 창을 쓰고 있을 때만 차례를 얻는다. 보지 않는 창에 떠서 놓치지 않게 한다. */
  async function ask(): Promise<void> {
    if (asking || note || away || document.querySelector('[aria-modal="true"]')) return;
    asking = true;
    try {
      const update = await claimUpdateNotice();
      if (!update) return;
      // 차례를 얻는 사이에 다른 화면이 덮었다.
      if (away) {
        void finishUpdateNotice(false).catch(() => {});
        return;
      }
      note = {
        id: "update",
        text: updateLabel(update),
        icon: "new",
        duration: NOTICE_MS,
        actions: [
          { label: "업데이트", run: () => void start() },
          { label: "나중에", icon: "close", run: later },
        ],
        onexpire: close,
      };
    } catch {
      // 알리지 못해도 앱은 그대로 쓸 수 있다. 다음에 창을 쓸 때 다시 묻는다.
    } finally {
      asking = false;
    }
  }

  function later(): void {
    close();
    void snoozeUpdate().catch(() => {});
  }

  async function start(): Promise<void> {
    if (opening) return;
    opening = true;
    let result: DropNote;
    try {
      await openUpdate();
      result = { id: "update-opened", text: "받는 곳을 열었어요", duration: RESULT_MS, onexpire: close };
    } catch (cause) {
      result = { id: "update-failed", text: describeError(cause), icon: "warn", duration: RESULT_MS * 2, onexpire: close };
    } finally {
      opening = false;
    }
    // 여는 사이에 알림이 사라졌으면 결과도 띄우지 않는다.
    if (note) note = result;
  }

  onMount(() => {
    const onUse = (): void => void ask();
    askIfUsed();
    const unlisten = listen(UPDATE_AVAILABLE, askIfUsed);
    window.addEventListener("focus", onUse);
    // 위젯은 포커스 없이 보기만 할 때가 많다. 마우스를 올린 것도 쓰는 것으로 본다.
    document.documentElement.addEventListener("pointerenter", onUse);
    return () => {
      void unlisten.then((stop) => stop());
      window.removeEventListener("focus", onUse);
      document.documentElement.removeEventListener("pointerenter", onUse);
    };
  });
</script>

<WaterDrop bind:this={drop} place="window" yields {anchor} />
