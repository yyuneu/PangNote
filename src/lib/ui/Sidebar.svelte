<script lang="ts">
  import Calculator from "@lucide/svelte/icons/calculator";
  import Calendar from "@lucide/svelte/icons/calendar";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleQuestionMark from "@lucide/svelte/icons/circle-question-mark";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import NotepadText from "@lucide/svelte/icons/notepad-text";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Plus from "@lucide/svelte/icons/plus";
  import Settings from "@lucide/svelte/icons/settings";
  import Star from "@lucide/svelte/icons/star";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { tick } from "svelte";

  import { t } from "../i18n";
  import { MAX_FOLDER_NAME_CHARS, type Folder, type NoteColor, type NoteCounts } from "../ipc/notes";
  import { dragReorder } from "../motion/dragReorder";
  import { SlidingIndicator } from "../motion/slidingIndicator";
  import { listFlip, popIn, popOut } from "../motion/transitions";
  import ColorSwatches from "./ColorSwatches.svelte";
  import PopoverMenu from "./PopoverMenu.svelte";

  let {
    selected,
    counts,
    folders,
    busy,
    onselect,
    onnew,
    onhelp,
    onsettings,
    onseneca,
    oncreatefolder,
    onrenamefolder,
    oncolorfolder,
    ondeletefolder,
    onreorderfolders,
  }: {
    /** 선택된 보기다. 폴더는 `folder:{id}` 형식이고 캘린더는 `calendar`다. */
    selected: string;
    counts: NoteCounts;
    folders: Folder[];
    busy: boolean;
    onselect: (key: string) => void;
    onnew: () => void;
    onhelp: () => void;
    onsettings: () => void;
    /** 세네카 계산기 창을 연다. */
    onseneca: () => void;
    oncreatefolder: (name: string, color: NoteColor) => Promise<void>;
    onrenamefolder: (id: string, name: string) => Promise<void>;
    oncolorfolder: (id: string, color: NoteColor) => Promise<void>;
    ondeletefolder: (folder: Folder) => void;
    /** 폴더를 끌어 놓았을 때 새 순서의 폴더 ID를 받는다. */
    onreorderfolders: (ids: string[]) => void;
  } = $props();

  /** 시안의 사이드바 항목이다. 시안에서 개수가 붙는 항목만 개수를 표시한다. 캘린더는 메모 목록이 아닌 화면이다. */
  const VIEWS = [
    { id: "all", label: t("모든 메모"), icon: NotepadText, count: true },
    { id: "tasks", label: t("할 일"), icon: CircleCheck, count: true },
    { id: "scheduled", label: t("예정된 항목"), icon: Calendar, count: true },
    { id: "calendar", label: t("캘린더"), icon: CalendarDays, count: false },
    { id: "favorites", label: t("즐겨찾기"), icon: Star, count: false },
  ] as const;

  /** 폴더 메뉴의 대략적인 높이다. 아래 공간이 이보다 좁으면 위로 연다. */
  const MENU_HEIGHT = 190;

  /** 새 폴더에 차례로 붙이는 색상이다. */
  const NEW_FOLDER_COLORS: NoteColor[] = ["lavender", "sage", "butter", "rose", "sky"];

  let sidebar: HTMLElement;
  let group: HTMLElement;
  let indicator: HTMLElement;
  let slider: SlidingIndicator | undefined;
  /** 직전에 배치한 보기다. 바뀌었을 때만 이동 애니메이션을 준다. */
  let placedKey: string | undefined;

  /** 새 폴더 이름을 입력하는 중인지 여부다. */
  let adding = $state(false);
  /** 이름을 바꾸는 중인 폴더다. */
  let renamingId = $state<string | null>(null);
  let draft = $state("");
  /** 더보기 메뉴를 연 폴더와 메뉴의 높이다. 메뉴는 스크롤 영역 밖에 두어 잘리지 않게 한다. */
  let menuFolderId = $state<string | null>(null);
  const menuFolder = $derived(folders.find((folder) => folder.id === menuFolderId) ?? null);
  let menuTop = $state(0);
  /** 창 아래쪽에 가까우면 메뉴를 버튼 위로 연다. */
  let menuAbove = $state(false);
  let menuOpen = $state(false);
  /** 메뉴가 닫힌 시각이다. 메뉴를 연 버튼을 다시 눌러 닫을 때 곧바로 다시 열리지 않게 한다. */
  let menuClosedAt = 0;

  // 선택 표시를 만들고, 사이드바가 사라질 때 해제한다.
  $effect(() => {
    const created = new SlidingIndicator(group, indicator, "both");
    slider = created;
    return () => {
      created.destroy();
      slider = undefined;
    };
  });

  // 선택 변경. 폴더가 추가되거나 지워져 자리가 바뀌면 바로 맞춘다.
  /** 끌어 놓은 순서를 반영할 때다. 폴더가 이미 새 자리에 있으므로 선택 표시도 움직임 없이 옮긴다. */
  let dropped = false;

  function commitOrder(ids: string[]): void {
    dropped = group.hasAttribute("data-reordering");
    onreorderfolders(ids);
  }

  $effect(() => {
    const current = selected;
    void folders;
    void renamingId;
    const changed = placedKey !== undefined && placedKey !== current;
    placedKey = current;
    // 선택이 같고 폴더의 자리만 바뀌었으면 폴더의 자리 이동(listFlip)을 따라간다.
    const mode = changed ? "select" : dropped ? "instant" : "follow";
    dropped = false;
    slider?.place(`[data-view="${CSS.escape(current)}"]`, mode);
  });

  $effect(() => {
    if (!menuOpen) menuClosedAt = performance.now();
  });

  function focusInput(node: HTMLInputElement): void {
    node.focus();
    node.select();
  }

  async function startAdding(): Promise<void> {
    renamingId = null;
    draft = "";
    adding = true;
    await tick();
  }

  /** 입력을 마친다. Enter로 마치면 입력칸이 사라지며 blur도 일어나므로 한 번만 처리한다. */
  async function commitAdd(): Promise<void> {
    if (!adding) return;
    const name = draft.trim();
    adding = false;
    if (name === "") return;
    await oncreatefolder(name, NEW_FOLDER_COLORS[folders.length % NEW_FOLDER_COLORS.length]);
  }

  function startRename(folder: Folder): void {
    menuOpen = false;
    adding = false;
    draft = folder.name;
    renamingId = folder.id;
  }

  async function commitRename(folder: Folder): Promise<void> {
    if (renamingId !== folder.id) return;
    const name = draft.trim();
    renamingId = null;
    if (name === "" || name === folder.name) return;
    await onrenamefolder(folder.id, name);
  }

  function onInputKeydown(event: KeyboardEvent, commit: () => void): void {
    if (event.key === "Enter") {
      event.preventDefault();
      // IME 조합 중의 Enter는 조합을 끝내는 키이므로 저장하지 않는다
      if (!event.isComposing) commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      adding = false;
      renamingId = null;
    }
  }

  function openMenu(folder: Folder, button: HTMLElement): void {
    if (menuFolder?.id === folder.id && performance.now() - menuClosedAt < 250) return;
    const bounds = button.getBoundingClientRect();
    const top = sidebar.getBoundingClientRect().top;
    menuAbove = bounds.bottom + MENU_HEIGHT > window.innerHeight;
    menuTop = menuAbove ? bounds.top - top - 4 : bounds.bottom - top + 4;
    menuFolderId = folder.id;
    menuOpen = true;
  }
</script>

<aside class="sidebar" bind:this={sidebar}>
  <button type="button" class="pn-button-primary new" data-help="new-note" disabled={busy} onclick={onnew}>
    <Plus size={18} />
    {t("새 메모")}
  </button>

  <!-- 폴더는 끌어서 순서를 바꾼다. 이름을 고치거나 새 폴더를 만드는 중에는 끌지 않는다. -->
  <nav
    class="views"
    aria-label={t("메모 보기")}
    onscroll={() => (menuOpen = false)}
    bind:this={group}
    use:dragReorder={{
      item: ".folder-row[data-reorder-id]",
      disabled: busy || adding || renamingId !== null || folders.length < 2,
      oncommit: commitOrder,
    }}
  >
    <!-- 선택 표시다. 선택이 바뀌면 물방울처럼 늘어났다가 새 항목에 붙는다. 보기와 폴더를 함께 오간다. -->
    <span class="indicator" aria-hidden="true" bind:this={indicator}></span>
    <!-- 사용법 안내가 보기 항목만 두르도록 묶는다. 위치가 없는 요소라 선택 표시의 기준은 nav 그대로다. -->
    <div class="view-list" data-help="views">
      {#each VIEWS as item, index (item.id)}
        {@const Icon = item.icon}
        {@const count = item.count ? counts[item.id] : 0}
        <button
          type="button"
          class="item view"
          data-view={item.id}
          aria-current={selected === item.id ? "page" : undefined}
          style:animation-delay="{50 + index * 60}ms"
          onclick={() => onselect(item.id)}
        >
          <span class="content">
            <Icon size={18} />
            <span class="label">{item.label}</span>
          </span>
          {#if count > 0}
            <!-- 개수가 바뀌면 배지가 커지며 다시 나타난다. -->
            <span class="count-slot" in:popIn={{ y: 0, scale: 0.5 }} out:popOut={{ y: 0, scale: 0.6 }}>
              {#key count}
                <span class="count" in:popIn={{ y: 0, scale: 0.7, duration: 320 }}><span class="pn-digits">{count}</span></span>
              {/key}
            </span>
          {/if}
        </button>
      {/each}
    </div>

    <div class="section" data-help="folders">
      <span>{t("폴더|묶음")}</span>
      <button type="button" class="pn-icon-button small" aria-label={t("폴더 추가")} title={t("폴더 추가")} onclick={startAdding}>
        <Plus size={16} />
      </button>
    </div>

    {#each folders as folder (folder.id)}
      {@const key = `folder:${folder.id}`}
      <div
        class="folder-row"
        data-reorder-id={folder.id}
        animate:listFlip
        in:popIn={{ y: -4, scale: 0.96 }}
        out:popOut={{ y: 0, scale: 0.96 }}
      >
        {#if renamingId === folder.id}
          <input
            class="folder-input"
            aria-label={t("폴더 이름")}
            maxlength={MAX_FOLDER_NAME_CHARS}
            bind:value={draft}
            use:focusInput
            onkeydown={(event) => onInputKeydown(event, () => void commitRename(folder))}
            onblur={() => void commitRename(folder)}
          />
        {:else}
          <button
            type="button"
            class="item view folder"
            data-view={key}
            aria-current={selected === key ? "page" : undefined}
            ondblclick={() => startRename(folder)}
            onclick={() => onselect(key)}
          >
            <span class="content">
              <span class="swatch" data-note-color={folder.color} aria-hidden="true"></span>
              <span class="label">{folder.name}</span>
            </span>
          </button>
          <button
            type="button"
            class="pn-icon-button tiny folder-more"
            class:open={menuOpen && menuFolder?.id === folder.id}
            aria-label={t("{0} 폴더 메뉴", folder.name)}
            aria-haspopup="menu"
            data-no-drag
            onclick={(event) => openMenu(folder, event.currentTarget)}
          >
            <Ellipsis size={15} />
          </button>
        {/if}
      </div>
    {/each}

    {#if adding}
      <div class="folder-row" in:popIn={{ y: -4, scale: 0.96 }}>
        <input
          class="folder-input"
          placeholder={t("새 폴더 이름")}
          aria-label={t("새 폴더 이름")}
          maxlength={MAX_FOLDER_NAME_CHARS}
          bind:value={draft}
          use:focusInput
          onkeydown={(event) => onInputKeydown(event, () => void commitAdd())}
          onblur={() => void commitAdd()}
        />
      </div>
    {:else if folders.length === 0}
      <p class="hint">{t("+를 눌러 폴더를 만들어요")}</p>
    {/if}
  </nav>

  {#if menuFolder}
    {@const target = menuFolder}
    <div class="folder-menu" class:above={menuAbove} style:top="{menuTop}px">
      <PopoverMenu
        bind:open={menuOpen}
        placement={menuAbove ? "above" : "below"}
        align="start"
        label={t("{0} 폴더 메뉴", target.name)}
      >
        <div class="menu-label">{t("폴더 색상")}</div>
        <ColorSwatches value={target.color} customizable={false} onselect={(color) => void oncolorfolder(target.id, color)} />
        <div class="menu-separator"></div>
        <button type="button" class="menu-item" role="menuitem" onclick={() => startRename(target)}>
          <Pencil size={16} />
          {t("이름 바꾸기")}
        </button>
        <button type="button" class="menu-item danger" role="menuitem" onclick={() => ondeletefolder(target)}>
          <Trash2 size={16} />
          {t("폴더 지우기")}
        </button>
      </PopoverMenu>
    </div>
  {/if}

  <div class="footer">
    <button type="button" class="item settings" data-help="settings" onclick={onsettings}>
      <span class="content">
        <Settings size={18} />
        <span class="label">{t("설정")}</span>
      </span>
    </button>
    <button type="button" class="pn-icon-button" data-help="seneca" aria-label={t("세네카 계산기")} title={t("세네카 계산기 (책등 두께)")} onclick={onseneca}>
      <Calculator size={18} />
    </button>
    <button type="button" class="pn-icon-button" data-help="help" aria-label={t("사용법")} title={t("사용법 (F1)")} onclick={onhelp}>
      <CircleQuestionMark size={18} />
    </button>
  </div>
</aside>

<style>
  .sidebar {
    position: relative;
    display: flex;
    flex: none;
    flex-direction: column;
    width: 208px;
    min-height: 0;
    padding: 14px 12px 12px;
    border-right: 1px solid var(--pn-border);
    background: var(--pn-app-sidebar);
  }

  .new {
    animation: pop-pill 0.8s var(--pn-ease-spring) backwards;
    flex: none;
    width: 100%;
    height: 42px;
    margin-bottom: 14px;
    border-radius: 11px;
    font-size: 15px;
  }

  /*
   * 항목의 offsetTop이 이 요소 기준이 되도록 relative로 둔다. 폴더가 많으면 이 안에서 스크롤한다.
   * 끄는 폴더의 그림자가 옆에서 잘리지 않게 사이드바의 양 끝까지 넓힌다.
   */
  .views {
    position: relative;
    margin-inline: -12px;
    padding-inline: 12px;
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .view-list {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
  }

  /* 위치는 transform으로 둔다. 그래서 등장 애니메이션은 transform이 아니라 scale을 쓴다. */
  .indicator {
    position: absolute;
    top: 0;
    left: 0;
    width: calc(100% - 24px);
    height: 38px;
    border-radius: 10px;
    background: var(--pn-app-selected);
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 300ms var(--pn-ease-soft),
      scale 400ms var(--pn-ease-spring);
    animation: indicator-in 0.7s var(--pn-ease-spring) 0.55s backwards;
  }

  .view {
    position: relative;
    z-index: 1;
    animation: slide-right 0.6s var(--pn-ease-soft) backwards;
  }

  /* 누르면 줄고, 선택되지 않은 항목은 올리면 커진다. 행 전체가 아니라 아이콘과 이름만 키워 옆으로 넘치지 않게 한다. */
  .content {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    transform-origin: left center;
    transition:
      scale 300ms var(--pn-ease-spring),
      color 200ms var(--pn-ease-soft);
  }

  .view:not([aria-current="page"]):hover .content,
  .settings:hover .content {
    scale: 1.08;
  }

  .view:active .content,
  .settings:active .content {
    scale: 0.9;
  }

  .item {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 38px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pn-text);
    font-size: 14.5px;
    text-align: left;
    cursor: pointer;
  }

  .item[aria-current="page"] {
    font-weight: 600;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count-slot {
    display: inline-flex;
  }

  .count {
    display: inline-grid;
    place-items: center;
    transition: background-color 200ms var(--pn-ease-soft);
    min-width: 22px;
    height: 19px;
    padding: 0 7px;
    border-radius: var(--pn-radius-sm);
    background: var(--pn-app-badge);
    color: var(--pn-text);
    font-size: 12.5px;
    font-weight: 500;
    text-align: center;
  }

  .item[aria-current="page"] .count {
    background: var(--pn-app-badge-active);
  }

  .section {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    margin-top: 12px;
    padding: 10px 4px 4px 10px;
    border-top: 1px solid var(--pn-border);
    color: var(--pn-text);
    font-size: 14px;
    font-weight: 600;
  }

  .small {
    width: 28px;
    height: 28px;
  }

  /* 폴더 행이다. 더보기 버튼은 올렸을 때만 보인다. 버튼 자체는 늘 자리를 차지해 행이 흔들리지 않는다. */
  .folder-row {
    display: flex;
    flex: none;
    align-items: center;
    border-radius: 10px;
    transition:
      background-color 200ms var(--pn-ease-soft),
      box-shadow 260ms var(--pn-ease-soft),
      scale 320ms var(--pn-ease-spring);
  }

  /* 끄는 폴더는 떠 있는 것처럼 보인다. */
  .folder-row:global([data-dragging]) {
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-md);
  }

  /* 끄는 동안 선택 표시는 항목을 따라가지 못한다. 표시를 숨기고 선택한 항목에 같은 바탕을 준다. 폴더는 행 전체가 바탕이다. */
  .views:global([data-reordering]) .indicator {
    visibility: hidden;
  }

  .views:global([data-reordering]) .item[aria-current="page"]:not(.folder),
  .views:global([data-reordering]) .folder-row:has([aria-current="page"]) {
    background: var(--pn-app-selected);
    /* 표시와 바탕이 같은 순간에 바뀌어야 깜빡이지 않는다. */
    transition:
      box-shadow 260ms var(--pn-ease-soft),
      scale 320ms var(--pn-ease-spring);
  }

  .folder {
    flex: 1;
    min-width: 0;
    padding-right: 4px;
    animation: none;
  }

  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0 1px;
    border: 1px solid var(--note-line);
    border-radius: 4px;
    background: var(--note-dot);
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .tiny {
    position: relative;
    z-index: 1;
    flex: none;
    width: 26px;
    height: 26px;
    margin-right: 4px;
    opacity: 0;
    transition: opacity 160ms var(--pn-ease-soft);
  }

  .folder-row:hover .tiny,
  .tiny:focus-visible,
  .tiny.open {
    opacity: 1;
  }

  .folder-input {
    flex: 1;
    min-width: 0;
    height: 34px;
    margin: 2px 4px 2px 0;
    padding: 0 10px;
    border: 1.5px solid var(--pn-accent);
    border-radius: 9px;
    outline: 0;
    background: var(--pn-surface);
    font-size: 14px;
  }

  .hint {
    margin: 4px 10px;
    color: var(--pn-text-secondary);
    font-size: 12.5px;
  }

  /* 폴더 메뉴는 스크롤 영역 밖에 두어 잘리지 않게 한다. 메뉴가 사이드바보다 넓으므로 왼쪽 끝을 맞추고 오른쪽으로 펼친다. */
  .folder-menu {
    position: absolute;
    left: 12px;
    z-index: 30;
    width: 0;
    height: 0;
  }

  .sidebar .folder-menu :global(.menu) {
    top: 0;
  }

  .sidebar .folder-menu.above :global(.menu) {
    top: auto;
    bottom: 0;
  }

  .footer {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--pn-border);
  }

  .footer .item {
    flex: 1;
    min-width: 0;
  }
</style>
