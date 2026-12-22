<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import DatabaseBackup from "@lucide/svelte/icons/database-backup";
  import Folder from "@lucide/svelte/icons/folder";
  import Info from "@lucide/svelte/icons/info";
  import Keyboard from "@lucide/svelte/icons/keyboard";
  import Menu from "@lucide/svelte/icons/menu";
  import Palette from "@lucide/svelte/icons/palette";
  import PanelBottom from "@lucide/svelte/icons/panel-bottom";
  import Settings from "@lucide/svelte/icons/settings";
  import X from "@lucide/svelte/icons/x";
  import { emit } from "@tauri-apps/api/event";
  import { onMount } from "svelte";

  import { t } from "../i18n";
  import { currentDefaultFont, onDefaultFontChange, saveDefaultFont } from "../defaultFont";
  import { cachedFonts, findFont, loadFonts } from "../fonts";
  import { SHORTCUT_GROUPS } from "../help/items";
  import {
    appInfo,
    createBackup,
    deletedNotes,
    describeError,
    getAutostart,
    getSetting,
    getTaskbarPolicy,
    LANGUAGE_KEY,
    listBackups,
    purgeDeletedNotes,
    restoreBackup,
    restoreDeletedNotes,
    setAutostart,
    setLanguage,
    setSetting,
    setTaskbarPolicy,
    type AppInfo,
    type BackupInfo,
    type DeletedNotes,
    type FontFamily,
    type LanguageChoice,
    type TaskbarPolicy,
  } from "../ipc/notes";
  import { getImageUsage, type ImageUsage } from "../ipc/images";
  import { UPDATE_NOTICE, UPDATE_NOTIFY_KEY } from "../ipc/update";
  import { enter } from "../motion/enter";
  import { motionEnabled, onMotionChange, saveMotion } from "../motion/preference";
  import { systemPrefersReducedMotion } from "../motion/prefersReducedMotion";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { fadeIn, fadeSoft, popIn, popOut } from "../motion/transitions";
  import { formatDateTime } from "../time";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import { trapFocus } from "./focusTrap";
  import FontPicker from "./FontPicker.svelte";
  import SelectMenu from "./SelectMenu.svelte";
  import TaskbarSettings from "./TaskbarSettings.svelte";
  import ThemeColorEditor from "./ThemeColorEditor.svelte";
  import Toggle from "./Toggle.svelte";
  import UpdateRow from "./UpdateRow.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const SECTIONS = [
    { id: "general", label: t("일반"), icon: Menu },
    { id: "theme", label: t("테마"), icon: Palette },
    { id: "taskbar", label: t("작업표시줄"), icon: PanelBottom },
    { id: "shortcuts", label: t("단축키"), icon: Keyboard },
    { id: "backup", label: t("백업"), icon: DatabaseBackup },
    { id: "about", label: t("정보"), icon: Info },
  ] as const;
  type SectionId = (typeof SECTIONS)[number]["id"];

  let section = $state<SectionId>("general");
  const sectionLabel = $derived(SECTIONS.find((item) => item.id === section)?.label ?? "");
  let info = $state<AppInfo | null>(null);
  let autostart = $state<boolean | null>(null);
  let taskbar = $state<TaskbarPolicy | null>(null);
  /** 새 버전을 확인하고 알릴지 여부다. */
  let updateNotify = $state<boolean | null>(null);
  /** 고른 화면의 언어다. 읽기 전에는 `null`이다. */
  let languageChoice = $state<LanguageChoice | null>(null);
  const LANGUAGES: { value: LanguageChoice; label: string }[] = [
    { value: "", label: t("Windows 언어") },
    { value: "ko", label: "한국어" },
    { value: "en", label: "English" },
  ];
  /** 움직임을 보이는지다. */
  let motion = $state(motionEnabled());
  /** Windows에서 애니메이션을 꺼 두었는지다. */
  let systemStill = $state(systemPrefersReducedMotion());
  let backups = $state<BackupInfo[] | null>(null);
  /** 메모의 이미지가 차지하는 용량이다. 읽기 전에는 `null`이다. */
  let imageUsage = $state<ImageUsage | null>(null);
  let working = $state(false);
  let message = $state<string | null>(null);
  let error = $state<string | null>(null);
  let restoreTarget = $state<BackupInfo | null>(null);
  /** 보관 중인 지운 메모의 수다. */
  let deleted = $state<DeletedNotes | null>(null);
  /** 보관 중인 지운 메모를 완전히 지울지 묻고 있는지다. */
  let purgeAsking = $state(false);
  /** 라이선스 문안이다. 길어서 "라이선스 보기"를 누를 때 불러온다. 구분선 단위로 나누어 화면 밖은 그리지 않는다. */
  let licenseBlocks = $state<string[] | null>(null);
  let licenseOpen = $state(false);
  /** 설정에서 고른 기본 글꼴이다. `null`이면 앱의 글꼴이다. */
  let defaultFont = $state<string | null>(currentDefaultFont());
  /** 일반 항목 대신 글꼴을 고르는 화면을 보이는지다. */
  let fontPage = $state(false);
  /** 고른 글꼴의 한국어 이름을 보이는 데 쓰는 목록이다. */
  let fonts = $state<FontFamily[] | null>(cachedFonts());
  const defaultFontLabel = $derived(
    defaultFont === null ? "Pretendard" : ((fonts && findFont(fonts, defaultFont)?.name) ?? defaultFont),
  );

  let dialog: HTMLElement;
  let nav: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  let placed: SectionId | undefined;

  const regular = $derived(backups?.filter((backup) => backup.kind === "regular") ?? []);
  const lastBackup = $derived(regular[0] ?? null);
  const BACKUP_KIND_LABEL: Record<BackupInfo["kind"], string> = {
    regular: t("백업"),
    beforeRestore: t("복원 전"),
    beforeUpdate: t("업데이트 전"),
  };

  function report(cause: unknown): void {
    message = null;
    error = describeError(cause);
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  async function toggleLicenses(): Promise<void> {
    if (licenseOpen) {
      licenseOpen = false;
      return;
    }
    error = null;
    try {
      if (licenseBlocks === null) {
        const [license, notices] = await Promise.all([
          import("../../../LICENSE?raw"),
          import("../../../THIRD-PARTY-NOTICES.txt?raw"),
        ]);
        // 고지 파일은 "=" 구분선으로 시작하는 덩어리로 이어진다. 구분선 두 줄(패키지 목록의 위아래) 가운데 위에서만 나눈다.
        licenseBlocks = [license.default, ...notices.default.split(/\r?\n(?=={78}\r?\n(?!\r?\n))/)];
      }
      licenseOpen = true;
    } catch (cause) {
      report(cause);
    }
  }

  function choose(next: SectionId): void {
    licenseOpen = false;
    fontPage = false;
    section = next;
    message = null;
    error = null;
  }

  async function toggleAutostart(next: boolean): Promise<void> {
    const before = autostart;
    autostart = next;
    error = null;
    try {
      await setAutostart(next);
    } catch (cause) {
      autostart = before;
      report(cause);
    }
  }

  async function toggleUpdateNotify(next: boolean): Promise<void> {
    const before = updateNotify;
    updateNotify = next;
    error = null;
    try {
      await setSetting(UPDATE_NOTIFY_KEY, next ? "1" : "0");
      // 다른 창에 떠 있는 알림도 바로 맞춘다.
      void emit(UPDATE_NOTICE).catch(() => {});
    } catch (cause) {
      updateNotify = before;
      report(cause);
    }
  }

  /** 화면의 언어를 바꾼다. 언어가 달라지면 이 창도 다시 불러온다. */
  async function chooseLanguage(next: LanguageChoice): Promise<void> {
    const before = languageChoice;
    languageChoice = next;
    error = null;
    try {
      await setLanguage(next);
    } catch (cause) {
      languageChoice = before;
      report(cause);
    }
  }

  /** 움직임 설정을 저장하는 줄이다. 잇달아 바꿔도 바꾼 차례대로 저장한다. */
  let motionSaving: Promise<void> = Promise.resolve();

  /** 움직임을 켜거나 끈다. 저장하면 열려 있는 모든 창에 바로 적용된다. 저장하지 못하면 저장된 값으로 되돌린다. */
  function toggleMotion(next: boolean): void {
    motion = next;
    error = null;
    motionSaving = motionSaving.then(async () => {
      try {
        await saveMotion(next);
      } catch (cause) {
        report(cause);
        motion = motionEnabled();
      }
    });
  }

  /** 기본 글꼴을 저장하는 줄이다. 잇달아 골라도 고른 차례대로 저장해 마지막에 고른 글꼴이 남는다. */
  let fontSaving: Promise<void> = Promise.resolve();

  /** 기본 글꼴을 바꾼다. 저장하면 열려 있는 모든 메모에 바로 적용된다. 저장하지 못하면 저장된 값으로 되돌린다. */
  function chooseDefaultFont(next: string | null): void {
    if (next === defaultFont) return;
    defaultFont = next;
    error = null;
    fontSaving = fontSaving.then(async () => {
      try {
        await saveDefaultFont(next);
      } catch (cause) {
        report(cause);
        defaultFont = currentDefaultFont();
      }
    });
  }

  /** 작업표시줄 설정을 저장하는 줄이다. 잇달아 바꿔도 바꾼 차례대로 저장한다. */
  let taskbarSaving: Promise<void> = Promise.resolve();

  /**
   * 작업표시줄 설정을 바꾼다. 화면에 먼저 반영하고 차례대로 저장한다.
   * 저장하지 못하면 저장된 값을 다시 읽어 화면에 넣는다. 잇달아 바꾼 것 가운데 일부만 실패해도 화면과 저장된 값이 같아진다.
   */
  function changeTaskbar(next: TaskbarPolicy): Promise<void> {
    if (taskbar === null) return Promise.resolve();
    taskbar = next;
    error = null;
    taskbarSaving = taskbarSaving.then(async () => {
      try {
        await setTaskbarPolicy(next);
      } catch (cause) {
        report(cause);
        taskbar = await getTaskbarPolicy().catch(() => taskbar);
      }
    });
    return taskbarSaving;
  }

  async function backupNow(): Promise<void> {
    if (working) return;
    working = true;
    error = null;
    message = null;
    try {
      await createBackup();
      backups = await listBackups();
      message = t("백업을 만들었어요.");
    } catch (cause) {
      report(cause);
    } finally {
      working = false;
    }
  }

  /** 백업으로 되돌린다. 성공하면 저장소가 알리고 메모 관리 창이 처음부터 다시 불러온다. */
  async function restoreConfirmed(): Promise<void> {
    const target = restoreTarget;
    restoreTarget = null;
    if (target === null || working) return;
    working = true;
    error = null;
    message = null;
    try {
      await restoreBackup(target.fileName);
    } catch (cause) {
      report(cause);
      backups = await listBackups().catch(() => backups);
    } finally {
      working = false;
    }
  }

  /** 보관 중인 지운 메모를 모두 되돌린다. 메모 관리 창의 목록은 저장소의 알림을 받아 다시 읽는다. */
  async function restoreDeleted(): Promise<void> {
    if (working) return;
    working = true;
    error = null;
    message = null;
    try {
      const count = await restoreDeletedNotes();
      deleted = await deletedNotes();
      message = t("메모 {0}개를 되돌렸어요.", count);
    } catch (cause) {
      report(cause);
    } finally {
      working = false;
    }
  }

  /** 보관 중인 지운 메모를 완전히 지운다. 확인 창에서 고른 뒤에만 부른다. */
  async function purgeConfirmed(): Promise<void> {
    purgeAsking = false;
    if (working) return;
    working = true;
    error = null;
    message = null;
    try {
      const count = await purgeDeletedNotes();
      deleted = await deletedNotes();
      message = t("지운 메모 {0}개를 완전히 지웠어요.", count);
    } catch (cause) {
      report(cause);
    } finally {
      working = false;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    // 펼친 선택 목록은 Esc를 스스로 받아 닫는다.
    if (event.key === "Escape" && event.target instanceof Element && event.target.closest("[data-popover]")) return;
    // 확인 창이 열려 있으면 그 창이 Esc를 받는다.
    // 패치노트 창도 Esc를 스스로 받는다.
    if (event.key === "Escape" && restoreTarget === null && !purgeAsking && !document.querySelector("[data-patch-notes]")) {
      event.preventDefault();
      event.stopPropagation();
      // 글꼴을 고르는 화면에서는 일반 항목으로 돌아간다.
      if (fontPage) fontPage = false;
      else onclose();
    }
  }

  $effect(() => {
    const created = new SlidingIndicator(nav, indicator, "both");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  $effect(() => {
    const current = section;
    const changed = placed !== undefined && placed !== current;
    placed = current;
    slider?.place(`[data-section="${current}"]`, changed ? "select" : "instant");
  });

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.focus();
    window.addEventListener("keydown", onKeydown, true);
    // 하나를 읽지 못해도 나머지는 보인다.
    // 이미지가 차지하는 용량은 백업 탭에만 보인다. 읽지 못하면 그 줄을 보이지 않는다.
    void getImageUsage().then(
      (usage) => (imageUsage = usage),
      () => (imageUsage = null),
    );
    void Promise.allSettled([
      appInfo(),
      getAutostart(),
      listBackups(),
      getTaskbarPolicy(),
      getSetting(UPDATE_NOTIFY_KEY),
      getSetting(LANGUAGE_KEY),
    ]).then((results) => {
      const [nextInfo, nextAutostart, nextBackups, nextTaskbar, nextNotify, nextLanguage] = results;
      if (nextLanguage.status === "fulfilled") {
        const saved = nextLanguage.value;
        languageChoice = saved === "ko" || saved === "en" ? saved : "";
      }
      if (nextNotify.status === "fulfilled") updateNotify = nextNotify.value !== "0";
      if (nextInfo.status === "fulfilled") info = nextInfo.value;
      if (nextAutostart.status === "fulfilled") autostart = nextAutostart.value;
      if (nextBackups.status === "fulfilled") backups = nextBackups.value;
      if (nextTaskbar.status === "fulfilled") taskbar = nextTaskbar.value;
      const failed = results.find((result) => result.status === "rejected");
      if (failed) report(failed.reason);
    });
    void deletedNotes()
      .then((next) => (deleted = next))
      .catch(report);
    // 고른 글꼴의 한국어 이름을 보이려면 목록이 필요하다. 앱의 글꼴이면 글꼴 화면을 열 때 읽는다.
    if (defaultFont !== null && fonts === null) {
      void loadFonts()
        .then((list) => (fonts = list))
        .catch(() => {});
    }
    // 다른 창에서 바꾸면 여기에도 반영한다.
    const stopFont = onDefaultFontChange((font) => (defaultFont = font));
    const stopMotion = onMotionChange(() => {
      motion = motionEnabled();
      systemStill = systemPrefersReducedMotion();
    });
    return () => {
      stopFont();
      stopMotion();
      window.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus();
    };
  });
</script>

<!-- 시안의 설정 창이다. 왼쪽에서 항목을 고르면 오른쪽 내용이 바뀐다. 실제로 동작하는 항목만 둔다. -->
<div class="backdrop" in:fadeSoft={{ duration: 200 }} out:fadeSoft>
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-title"
    tabindex="-1"
    bind:this={dialog}
    use:trapFocus
    in:popIn={{ y: 14, scale: 0.94, duration: 360 }}
    out:popOut={{ scale: 0.96 }}
  >
    <aside class="side">
      <h2 id="settings-title">
        <Settings size={20} />
        {t("설정")}
      </h2>
      <nav class="sections" aria-label={t("설정 항목")} bind:this={nav}>
        <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
        {#each SECTIONS as item (item.id)}
          {@const Icon = item.icon}
          <button
            type="button"
            class="section"
            data-section={item.id}
            aria-current={section === item.id ? "page" : undefined}
            onclick={() => choose(item.id)}
          >
            <span class="content">
              <Icon size={18} />
              {item.label}
            </span>
          </button>
        {/each}
      </nav>
    </aside>

    <div class="main">
      <!-- 제목과 닫기 버튼은 스크롤해도 제자리에 있다. -->
      <header class="head">
        {#key section}
          <h3 in:fadeIn>{sectionLabel}</h3>
        {/key}
        <button type="button" class="pn-icon-button close" aria-label={t("닫기")} onclick={onclose}>
          <X size={18} />
        </button>
      </header>

      {#key section}
        <div class="page" in:fadeIn>
          {#if section === "general" && fontPage}
            <FontPicker
              scope="default"
              value={defaultFont}
              onselect={chooseDefaultFont}
              onback={() => {
                fontPage = false;
                fonts = cachedFonts();
              }}
            />
          {:else if section === "general"}
            <div class="row" use:enter={{ index: 0 }}>
              <div class="label">
                <strong>{t("앱 시작 시 실행")}</strong>
                <span>
                  {#if info && !info.autostartManaged}
                    {t("개발 중에는 시작 프로그램에 등록하지 않아요.")}
                  {:else}
                    {t("Windows를 켜면 pangnote를 자동으로 실행해요. 띄워 둔 메모도 함께 나타나요.")}
                  {/if}
                </span>
              </div>
              <Toggle
                checked={autostart ?? false}
                disabled={autostart === null || (info !== null && !info.autostartManaged)}
                label={t("앱 시작 시 실행")}
                onchange={(next) => void toggleAutostart(next)}
              />
            </div>
            <div class="row" use:enter={{ index: 1 }}>
              <div class="label">
                <!-- 읽을 수 없는 언어로 바뀌었을 때도 찾을 수 있게 두 언어로 적는다. -->
                <strong id="settings-language">{t("언어 (Language)")}</strong>
                <span>{t("화면에 쓰는 언어예요. 바꾸면 열려 있는 창을 다시 불러와요. 메모의 내용은 그대로예요.")}</span>
              </div>
              <div class="language">
                <SelectMenu
                  options={LANGUAGES}
                  value={languageChoice ?? ""}
                  labelledby="settings-language"
                  disabled={languageChoice === null}
                  onchange={(next) => void chooseLanguage(next)}
                />
              </div>
            </div>
            <div class="row" use:enter={{ index: 2 }}>
              <div class="label">
                <strong>{t("움직임 효과")}</strong>
                <span>
                  {#if systemStill}
                    {t("Windows의 애니메이션이 꺼져 있어요. 켜면 pangnote만 움직여요.")}
                  {:else}
                    {t("메뉴와 목록, 버튼이 부드럽게 움직여요. 끄면 움직임 없이 바로 바뀌어요.")}
                  {/if}
                </span>
              </div>
              <Toggle checked={motion} label={t("움직임 효과")} onchange={toggleMotion} />
            </div>
            <div class="row" use:enter={{ index: 3 }}>
              <div class="label">
                <strong>{t("새 버전 알림")}</strong>
                <span>{t("앱을 켤 때와 그 뒤 하루에 한 번 새 버전을 확인해요. 메모 내용은 보내지 않아요.")}</span>
              </div>
              <Toggle
                checked={updateNotify ?? false}
                disabled={updateNotify === null}
                label={t("새 버전 알림")}
                onchange={(next) => void toggleUpdateNotify(next)}
              />
            </div>
            <div class="row" use:enter={{ index: 4 }}>
              <UpdateRow version={info?.version ?? ""} />
            </div>
            <div class="row" use:enter={{ index: 5 }}>
              <div class="label">
                <strong>{t("자동 저장")}</strong>
                <span>{t("입력하는 내용을 바로 저장해요. 끌 수 없어요.")}</span>
              </div>
              <span class="always">{t("항상 켜짐")}</span>
            </div>
            <div class="row" use:enter={{ index: 6 }}>
              <div class="label">
                <strong>{t("기본 글꼴")}</strong>
                <span>{t("메모 본문에 쓰는 글꼴이에요. 이 PC에 설치된 글꼴에서 골라요. 메모마다 다른 글꼴은 메모의 더보기 메뉴에서 골라요.")}</span>
              </div>
              <button type="button" class="pn-button font-button" aria-haspopup="true" onclick={() => (fontPage = true)}>
                <span class="font-name">{defaultFontLabel}</span>
                <ChevronRight size={14} />
              </button>
            </div>
          {:else if section === "theme"}
            <div class="block first" use:enter={{ index: 0 }}>
              <strong class="block-title">{t("앱 색")}</strong>
              <span class="muted">{t("사이드바, 목록, 버튼, 메뉴와 작업표시줄 아이콘의 색이에요. 고르면 바로 미리 보여요.")}</span>
              <div class="theme-editor">
                <ThemeColorEditor kind="app" />
              </div>
            </div>
            <p class="text" use:enter={{ index: 1 }}>
              {t("메모마다 다른 색은 메모의 더보기 메뉴에서 골라요. 거기서 색을 직접 바꿀 수도 있어요.")}
            </p>
          {:else if section === "taskbar"}
            <TaskbarSettings policy={taskbar} onchange={(next) => void changeTaskbar(next)} />
          {:else if section === "shortcuts"}
            <!-- 사용법 안내의 단축키 목록과 같은 묶음이다. 위젯에서만 쓰는 단축키도 함께 보인다. -->
            {#each SHORTCUT_GROUPS as group, index (group.title)}
              <section class="key-group" use:enter={{ index: Math.min(index, 8) }}>
                <strong class="block-title">{group.title}</strong>
                <ul class="keys">
                  {#each group.items as item (item.name)}
                    <li>
                      <span>{item.name}</span>
                      <kbd class="pn-kbd">{item.keys}</kbd>
                    </li>
                  {/each}
                </ul>
              </section>
            {/each}
          {:else if section === "backup"}
            <div class="row" use:enter={{ index: 0 }}>
              <div class="label">
                <strong>{t("자동 백업")}</strong>
                <span>
                  {t("하루에 한 번 자동으로 만들고 최근 7일치를 남겨요.")}
                  {#if backups !== null}
                    {lastBackup ? t("마지막 백업: {0}", formatDateTime(new Date(lastBackup.createdMs))) : t("아직 백업이 없어요.")}
                  {/if}
                  {#if imageUsage !== null && imageUsage.count > 0}
                    {t("메모의 이미지 {0}개({1})도 백업마다 함께 들어가요.", imageUsage.count, formatSize(imageUsage.bytes))}
                  {/if}
                </span>
              </div>
              <button type="button" class="pn-button" disabled={working} onclick={backupNow}>{t("지금 백업")}</button>
            </div>

            <div class="block" use:enter={{ index: 1 }}>
              <strong class="block-title">{t("백업으로 되돌리기")}</strong>
              {#if backups === null}
                <p class="muted">{t("백업을 불러오고 있어요.")}</p>
              {:else if backups.length === 0}
                <p class="muted">{t("되돌릴 백업이 없어요.")}</p>
              {:else}
                <ul class="backups">
                  {#each backups as backup (backup.fileName)}
                    <li in:popIn={{ y: -4, scale: 0.98 }} out:popOut={{ y: 0, scale: 0.98 }}>
                      <span class="backup-when">{formatDateTime(new Date(backup.createdMs))}</span>
                      <span class="backup-kind" class:before={backup.kind !== "regular"}>
                        {BACKUP_KIND_LABEL[backup.kind]}
                      </span>
                      <span class="backup-size">{formatSize(backup.size)}</span>
                      <button
                        type="button"
                        class="pn-button small"
                        disabled={working}
                        onclick={() => (restoreTarget = backup)}
                      >
                        {t("되돌리기")}
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>

            <!-- 휴지통 화면 대신 두는 자리다. 목록을 보여 주지 않고 한꺼번에 되돌리거나 지운다. -->
            <div class="row deleted-row" use:enter={{ index: 2 }}>
              <div class="label">
                <strong>{t("지운 메모")}</strong>
                <span>
                  {#if deleted === null}
                    {t("불러오고 있어요.")}
                  {:else if deleted.total === 0}
                    {t("보관 중인 메모가 없어요. 지운 메모는 {0}일 동안 보관한 뒤 완전히 지워요.", deleted.keepDays)}
                  {:else}
                    {t("지운 메모 {0}개를 보관하고 있어요. 지운 지 {1}일이 지나면 완전히 지워요.", deleted.total, deleted.keepDays)}
                    {#if deleted.kept > 0}
                      {t("이 가운데 {0}개는 휴지통에 있던 메모라서 자동으로 지우지 않아요.", deleted.kept)}
                    {/if}
                  {/if}
                </span>
              </div>
              <button
                type="button"
                class="pn-button"
                disabled={working || deleted === null || deleted.total === 0}
                onclick={restoreDeleted}
              >
                {t("모두 되돌리기")}
              </button>
              <button
                type="button"
                class="pn-button purge"
                disabled={working || deleted === null || deleted.total === 0}
                onclick={() => (purgeAsking = true)}
              >
                {t("완전히 지우기")}
              </button>
            </div>

            <div class="block" use:enter={{ index: 3 }}>
              <strong class="block-title">{t("저장 위치")}</strong>
              <div class="path">
                <Folder size={16} />
                <span>{info?.backupDir ?? ""}</span>
              </div>
            </div>
          {:else}
            <div class="about" use:enter={{ index: 0 }}>
              <strong>pangnote</strong>
              <span class="muted">{t("버전 {0}", info?.version ?? "")}</span>
            </div>
            <p class="text" use:enter={{ index: 1 }}>
              {t("모든 메모는 이 PC에만 저장되고 어디로도 보내지 않아요. 인터넷은 새 버전을 확인하고 받을 때와 패치노트를 볼 때만 써요.")}
            </p>
            <div class="block" use:enter={{ index: 2 }}>
              <strong class="block-title">{t("백업 위치")}</strong>
              <div class="path">
                <Folder size={16} />
                <span>{info?.backupDir ?? ""}</span>
              </div>
            </div>
            <div class="row license-row" use:enter={{ index: 3 }}>
              <div class="label">
                <strong>{t("라이선스")}</strong>
                <span>{t("pangnote는 MIT 라이선스의 무료 오픈소스예요. 함께 쓰는 오픈소스의 라이선스도 볼 수 있어요.")}</span>
              </div>
              <button type="button" class="pn-button" aria-expanded={licenseOpen} onclick={toggleLicenses}>
                {licenseOpen ? t("라이선스 닫기") : t("라이선스 보기")}
              </button>
            </div>
            {#if licenseOpen && licenseBlocks}
              <div class="licenses" in:fadeIn>
                {#each licenseBlocks as block, index (index)}
                  <pre>{block}</pre>
                {/each}
              </div>
            {/if}
          {/if}

          {#if error}
            <p class="error" role="alert" in:popIn={{ y: -4 }}>{error}</p>
          {:else if message}
            <p class="done" role="status" in:popIn={{ y: -4 }}>{message}</p>
          {/if}
        </div>
      {/key}
    </div>
  </div>
</div>

{#if restoreTarget}
  <ConfirmDialog
    title={t("이 백업으로 되돌릴까요?")}
    message={t("{0} 백업의 내용으로 모두 바뀌어요. 지금 내용은 '복원 전' 백업으로 따로 남아요.", formatDateTime(new Date(restoreTarget.createdMs)))}
    confirmLabel={t("되돌리기")}
    onconfirm={restoreConfirmed}
    oncancel={() => (restoreTarget = null)}
  />
{/if}

{#if purgeAsking && deleted}
  <ConfirmDialog
    title={t("지운 메모 {0}개를 완전히 지울까요?", deleted.total)}
    message={t("보관 중인 메모가 모두 완전히 지워져요. 되돌릴 수 없어요. 지우지 않은 메모는 그대로 남아요.")}
    confirmLabel={t("완전히 지우기")}
    onconfirm={() => void purgeConfirmed()}
    oncancel={() => (purgeAsking = false)}
  />
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--pn-scrim);
  }

  .dialog {
    display: flex;
    width: min(720px, 100%);
    height: min(520px, 100%);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    outline: 0;
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
    overflow: hidden;
  }

  .side {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 188px;
    padding: 18px 12px;
    border-right: 1px solid var(--pn-border);
    background: var(--pn-app-sidebar);
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 16px;
    padding: 0 8px;
    font-size: 17px;
    font-weight: 700;
  }

  .sections {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  /* 시안처럼 고른 항목은 진한 보라 바탕에 흰 글씨다. */
  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 38px;
    border-radius: 10px;
    background: var(--pn-accent);
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 300ms var(--pn-ease-soft),
      scale 400ms var(--pn-ease-spring);
  }

  .section {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    width: 100%;
    height: 38px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font-size: 14.5px;
    text-align: left;
    cursor: pointer;
    transition: color 220ms var(--pn-ease-soft);
  }

  .section[aria-current="page"] {
    color: var(--pn-on-accent);
    font-weight: 600;
  }

  .content {
    display: flex;
    align-items: center;
    gap: 12px;
    transform-origin: left center;
    transition: scale 300ms var(--pn-ease-spring);
  }

  .section:not([aria-current="page"]):hover .content {
    scale: 1.06;
  }

  .section:active .content {
    scale: 0.92;
  }

  .main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    padding: 14px 12px 8px 26px;
  }

  .close {
    flex: none;
  }

  /* 내용만 스크롤한다. 바탕을 불투명하게 두어 스크롤할 때 다시 그리지 않고 밀어 올린다. */
  .page {
    flex: 1;
    min-height: 0;
    padding: 2px 26px 26px;
    background: var(--pn-surface);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }

  h3 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 0;
    border-bottom: 1px solid var(--pn-border);
  }

  .label {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .label strong,
  .block-title {
    font-size: 14px;
    font-weight: 600;
  }

  .label span,
  .muted {
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-wrap: pretty;
  }

  /* 고른 언어가 바뀌어도 칸의 폭이 그대로다. */
  .language {
    flex: none;
    width: 150px;
  }

  :global(html:lang(en)) .language {
    width: 184px;
  }

  .always {
    color: var(--pn-accent-text);
    font-size: 12.5px;
    font-weight: 600;
  }

  .row .pn-button {
    flex: none;
    height: 34px;
    padding: 0 14px;
  }

  /* 고른 글꼴의 이름을 보이는 단추다. 이름이 길면 줄인다. */
  .row .font-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 200px;
    padding-right: 10px;
  }

  .font-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 버튼 두 개가 붙어 놓인다. 목록 아래에 오므로 위에 구분선을 둔다. */
  .deleted-row {
    gap: 8px;
    margin-top: 16px;
    border-top: 1px solid var(--pn-border);
  }

  .deleted-row .label {
    margin-right: 8px;
  }

  .purge:not(:disabled) {
    color: var(--pn-danger);
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px 0 0;
  }

  .block.first {
    padding-top: 6px;
  }

  .muted {
    margin: 0;
  }

  .backups {
    margin: 0;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
    list-style: none;
  }

  .backups li {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 8px 0 14px;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .backups li + li {
    border-top: 1px solid var(--pn-border);
  }

  .backups li:hover {
    background: var(--pn-hover);
  }

  .backup-when {
    flex: 1;
    min-width: 0;
    font-size: 13.5px;
  }

  .backup-kind {
    padding: 1px 8px;
    border-radius: 7px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-size: 12px;
  }

  .backup-kind.before {
    background: var(--pn-warning-soft);
    color: var(--pn-warning);
  }

  .backup-size {
    width: 62px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-align: right;
    white-space: nowrap;
  }

  .small {
    height: 30px;
    padding: 0 12px;
    font-size: 13px;
  }

  .path {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 8px 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    user-select: text;
  }

  .path span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .key-group + .key-group {
    margin-top: 18px;
  }

  .keys {
    margin: 2px 0 0;
    padding: 0;
    list-style: none;
  }

  .keys li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 0;
    border-bottom: 1px solid var(--pn-border);
    font-size: 13.5px;
  }

  .about {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 10px 0 4px;
    font-size: 15px;
  }

  .text {
    margin: 8px 0 0;
    color: var(--pn-text-subtle);
    font-size: 13.5px;
    text-wrap: pretty;
  }

  .license-row {
    margin-top: 6px;
  }

  .licenses {
    max-height: 220px;
    margin-top: 12px;
    padding: 4px 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    overflow: auto;
    user-select: text;
  }

  /* 문안이 길어 화면 밖의 덩어리는 배치와 그리기를 건너뛴다. */
  .licenses pre {
    margin: 10px 0;
    color: var(--pn-text-subtle);
    font: 11.5px/1.5 ui-monospace, Consolas, monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    content-visibility: auto;
    contain-intrinsic-size: auto 300px;
  }

  .theme-editor {
    max-width: 380px;
    margin-top: 4px;
    padding: 14px;
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-md);
  }

  .error,
  .done {
    margin: 16px 0 0;
    padding: 10px 14px;
    border-radius: var(--pn-radius-md);
    font-size: 13px;
  }

  .error {
    background: var(--pn-danger-soft);
    color: var(--pn-danger);
  }

  .done {
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
  }
</style>
