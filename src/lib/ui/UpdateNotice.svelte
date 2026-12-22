<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, untrack } from "svelte";

  import { t } from "../i18n";
  import { describeError } from "../ipc/notes";
  import {
    availableUpdate,
    claimUpdatedNotice,
    claimUpdateNotice,
    dismissUpdate,
    finishUpdateNotice,
    INSTALLING,
    installUpdate,
    openUpdate,
    type Settled,
    type Update,
    UPDATE_AVAILABLE,
    UPDATE_PROGRESS,
    UPDATE_SAVE_NOW,
    UPDATE_START,
    updateLabel,
    updateSettled,
  } from "../ipc/update";
  import { dropBusy } from "./dropTurn.svelte";
  import WaterDrop, { type DropNote } from "./WaterDrop.svelte";

  let {
    away = false,
    anchor = null,
    settle,
    onnotes = null,
  }: {
    /** 업데이트한 뒤의 알림에서 패치노트를 고르면 부른다. 없으면 그 단추를 두지 않는다. */
    onnotes?: ((version: string) => void) | null;
    /** 알림을 보일 수 없는 때다. 창이 접혀 있거나 다른 화면이 창을 덮었다. */
    away?: boolean;
    /** 이 요소의 아래 가운데에서 솟는다. 없으면 창의 가운데다. */
    anchor?: (() => HTMLElement | null) | null;
    /** 업데이트하려고 앱을 닫기 전에 부른다. 미뤄 둔 저장을 마치고 이 창을 닫아도 되는지 답한다. */
    settle: () => Settled | Promise<Settled>;
  } = $props();

  const RESULT_MS = 2_400;
  /** 창을 덮은 화면이 닫힌 뒤 다시 묻기까지의 시간이다. 닫히는 움직임이 끝나기를 기다린다. */
  const BACK_MS = 500;

  /** 업데이트한 버전을 이 창에 적어 두는 이름이다. 창을 닫으면 사라진다. */
  const UPDATED_KEY = "pangnote.updated";

  let drop = $state<WaterDrop | null>(null);
  let note = $state.raw<DropNote | null>(null);
  let asking = false;
  let opening = false;
  /** 방금 업데이트한 버전이다. 사용자가 알림을 다 볼 때까지 들고 있는다. 창이 가려져 있으면 보일 수 있을 때 알린다. */
  let updated = $state<string | null>(null);

  // 업데이트했음은 열려 있는 창마다 알린다. 쓰고 있는 창 하나에만 알리면 다른 창을 보던 사용자가 놓친다.
  $effect(() => {
    if (updated === null || away || note) return;
    const version = updated;
    const notes = onnotes;
    note = {
      id: "updated",
      text: t("{0} 버전으로 업데이트했어요", version),
      duration: notes ? RESULT_MS * 4 : RESULT_MS * 2,
      actions: notes
        ? [
            {
              label: t("패치노트"),
              run: () => {
                close();
                notes(version);
              },
            },
          ]
        : undefined,
      onexpire: close,
    };
  });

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
    // 업데이트했다는 알림이 다 보이기 전에 가려졌으면 버전을 남겨 두어 가린 화면이 닫힌 뒤 다시 알린다.
    if (note.id === "updated" && seen) {
      updated = null;
      sessionStorage.removeItem(UPDATED_KEY);
    }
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
      const found = await claimUpdateNotice();
      if (!found) return;
      // 차례를 얻는 사이에 다른 화면이 덮었다.
      if (away) {
        void finishUpdateNotice(false).catch(() => {});
        return;
      }
      offer(found);
    } catch {
      // 알리지 못해도 앱은 그대로 쓸 수 있다. 다음에 창을 쓸 때 다시 묻는다.
    } finally {
      asking = false;
    }
  }

  /** 새 버전을 알린다. 놓치지 않도록 사용자가 닫을 때까지 떠 있다. */
  function offer(update: Update): void {
    note = {
      id: "update",
      text: updateLabel(update),
      icon: "new",
      duration: null,
      actions: [
        { label: t("업데이트"), run: () => void start(update) },
        { label: t("나중에"), icon: "close", run: later },
      ],
    };
  }

  /** 새로 확인한 결과를 알린다. 이미 떠 있는 알림은 그사이 더 새로운 버전이 나왔을 수 있으므로 내용만 고친다. */
  async function onAvailable(): Promise<void> {
    if (note?.id !== "update") {
      askIfUsed();
      return;
    }
    const update = await availableUpdate();
    if (update && note?.id === "update") offer(update);
  }

  function later(): void {
    close();
    void dismissUpdate().catch(() => {});
  }

  /** 앱 안에서 받아 설치한다. 설치할 수 없으면 받는 곳을 연다. */
  async function start(update: Update): Promise<void> {
    if (opening) return;
    if (!update.installable) {
      await openPage();
      return;
    }
    opening = true;
    note = { id: "update-download", text: t("새 버전을 받고 있어요"), icon: "new", duration: null };
    try {
      await installUpdate();
      // 앱이 닫히지 않고 돌아왔다. 사용자가 스토어의 확인 창에서 취소한 것이다.
      close();
    } catch (cause) {
      // 받는 사이에 알림이 가려졌어도 실패는 알린다.
      note = {
        id: "update-failed",
        text: describeError(cause),
        icon: "warn",
        duration: null,
        actions: [
          { label: t("직접 받기"), run: () => void openPage() },
          { label: t("닫기"), icon: "close", run: close },
        ],
      };
    } finally {
      opening = false;
    }
  }

  async function answer(): Promise<void> {
    let reply: Settled = "unsaved";
    try {
      reply = await settle();
    } catch {
      // 저장했는지 알 수 없으면 닫지 않게 한다.
    }
    await updateSettled(reply);
  }

  /** 알림 영역의 메뉴에서 고른 업데이트를 이 창이 맡아 진행과 실패를 보인다. */
  async function startHere(): Promise<void> {
    const update = await availableUpdate();
    if (update) await start(update);
  }

  async function openPage(): Promise<void> {
    if (opening) return;
    opening = true;
    let result: DropNote;
    try {
      await openUpdate();
      result = { id: "update-opened", text: t("받는 곳을 열었어요"), duration: RESULT_MS, onexpire: close };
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
    void claimUpdatedNotice().then(
      (version) => {
        // Rust는 창마다 한 번만 답한다. 알림을 다 보기 전에 언어를 바꿔 창을 다시 불러와도 이어서 알리게 창에 적어 둔다.
        updated = version ?? sessionStorage.getItem(UPDATED_KEY);
        if (updated !== null) sessionStorage.setItem(UPDATED_KEY, updated);
      },
      () => {},
    );
    askIfUsed();
    const listening = [
      listen(UPDATE_AVAILABLE, () => void onAvailable().catch(() => {})),
      listen(UPDATE_SAVE_NOW, () => void answer().catch(() => {})),
      listen<string>(UPDATE_START, ({ payload }) => {
        if (payload === getCurrentWindow().label) void startHere().catch(() => {});
      }),
      listen<number | null>(UPDATE_PROGRESS, ({ payload }) => {
        if (payload === INSTALLING && note?.id === "update-download") {
          note = { id: "update-install", text: t("다 받았어요. 곧 다시 열려요"), duration: null };
        }
      }),
    ];
    window.addEventListener("focus", onUse);
    // 위젯은 포커스 없이 보기만 할 때가 많다. 마우스를 올린 것도 쓰는 것으로 본다.
    document.documentElement.addEventListener("pointerenter", onUse);
    return () => {
      for (const unlisten of listening) void unlisten.then((stop) => stop());
      window.removeEventListener("focus", onUse);
      document.documentElement.removeEventListener("pointerenter", onUse);
    };
  });
</script>

<WaterDrop bind:this={drop} place="window" yields {anchor} />
