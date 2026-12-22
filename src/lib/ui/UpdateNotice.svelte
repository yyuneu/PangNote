<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { describeError } from "../ipc/notes";
  import {
    availableUpdate,
    claimUpdatedNotice,
    dismissUpdate,
    INSTALLING,
    installUpdate,
    openUpdate,
    type Settled,
    type Update,
    UPDATE_NOTICE,
    UPDATE_PROGRESS,
    UPDATE_SAVE_NOW,
    UPDATE_START,
    updateLabel,
    updateNotice,
    updateSettled,
  } from "../ipc/update";
  import { dropBusy } from "./dropTurn.svelte";
  import WaterDrop, { type DropNote } from "./WaterDrop.svelte";

  let {
    away = false,
    anchor = null,
    view = null,
    settle,
    onnotes = null,
  }: {
    /** 업데이트한 뒤의 알림에서 패치노트를 고르면 부른다. 없으면 그 단추를 두지 않는다. */
    onnotes?: ((version: string) => void) | null;
    /** 알림을 보일 수 없는 때다. 창이 접혀 있거나 다른 화면이 창을 덮었다. */
    away?: boolean;
    /** 이 요소의 아래 가운데에서 솟는다. 없으면 창의 가운데다. */
    anchor?: (() => HTMLElement | null) | null;
    /** 창에 보이는 화면이다. 바뀌면 `anchor`의 자리를 다시 잰다. */
    view?: string | null;
    /** 업데이트하려고 앱을 닫기 전에 부른다. 미뤄 둔 저장을 마치고 이 창을 닫아도 되는지 답한다. */
    settle: () => Settled | Promise<Settled>;
  } = $props();

  const RESULT_MS = 2_400;

  /** 업데이트한 버전을 이 창에 적어 두는 이름이다. 창을 닫으면 사라진다. */
  const UPDATED_KEY = "pangnote.updated";

  let drop = $state<WaterDrop | null>(null);
  let note = $state.raw<DropNote | null>(null);
  /** 마지막으로 시작한 `sync`의 번호다. 늦게 온 앞의 대답이 새 대답을 덮지 않게 한다. */
  let asked = 0;
  let opening = false;
  /** 방금 업데이트한 버전이다. 사용자가 알림을 다 볼 때까지 들고 있는다. 창이 가려져 있으면 보일 수 있을 때 알린다. */
  let updated = $state<string | null>(null);

  // 업데이트했음은 열려 있는 창마다 알린다. 쓰고 있는 창 하나에만 알리면 다른 창을 보던 사용자가 놓친다.
  $effect(() => {
    if (updated === null || away || (note && note.id !== "update")) return;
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
    void view;
    if (note && !away && !dropBusy()) void drop?.show(note);
    else drop?.hide();
  });

  /** 떠 있는 알림을 끝낸다. 새 버전을 아직 알려야 하면 다시 솟는다. */
  function close(): void {
    if (!note) return;
    if (note.id === "updated") {
      updated = null;
      sessionStorage.removeItem(UPDATED_KEY);
    }
    note = null;
    void sync();
  }

  /** 새 버전 알림을 지금 상태에 맞춘다. 다른 창에서 닫았으면 이 창에서도 사라진다. */
  async function sync(): Promise<void> {
    const turn = ++asked;
    let found: Update | null;
    try {
      found = await updateNotice();
    } catch {
      // 알리지 못해도 앱은 그대로 쓸 수 있다. 다음에 상태가 바뀔 때 다시 읽는다.
      return;
    }
    // 이 창이 업데이트를 진행하거나 다른 결과를 알리는 중이면 그 알림이 끝난 뒤에 맞춘다.
    if (turn !== asked || opening || (note && note.id !== "update")) return;
    if (found) offer(found);
    else note = null;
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
        { label: t("나중에"), icon: "close", run: dismiss },
      ],
    };
  }

  /** 모든 창의 알림을 닫는다. */
  function dismiss(): void {
    asked += 1;
    note = null;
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
      opening = false;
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
          { label: t("닫기"), icon: "close", run: dismiss },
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
    void claimUpdatedNotice().then(
      (version) => {
        // Rust는 창마다 한 번만 답한다. 알림을 다 보기 전에 언어를 바꿔 창을 다시 불러와도 이어서 알리게 창에 적어 둔다.
        updated = version ?? sessionStorage.getItem(UPDATED_KEY);
        if (updated !== null) sessionStorage.setItem(UPDATED_KEY, updated);
      },
      () => {},
    );
    const available = listen(UPDATE_NOTICE, () => void sync());
    // 듣기 시작한 뒤에 읽어야 그사이 바뀐 상태를 놓치지 않는다.
    void available.then(sync, sync);
    const listening = [
      available,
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
    return () => {
      for (const unlisten of listening) void unlisten.then((stop) => stop());
    };
  });
</script>

<WaterDrop bind:this={drop} place="window" yields {anchor} />
