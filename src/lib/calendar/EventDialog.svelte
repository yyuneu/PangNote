<script lang="ts">
  import ArrowUpRight from "@lucide/svelte/icons/arrow-up-right";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import Check from "@lucide/svelte/icons/check";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import NotepadText from "@lucide/svelte/icons/notepad-text";
  import Repeat from "@lucide/svelte/icons/repeat";
  import SquareCheck from "@lucide/svelte/icons/square-check";
  import X from "@lucide/svelte/icons/x";
  import { onMount, tick } from "svelte";

  import type { DateString } from "../editor/dday";
  import {
    addTask,
    createEvent,
    deleteEvent,
    getEvent,
    MAX_EVENT_DESCRIPTION_CHARS,
    MAX_EVENT_TITLE_CHARS,
    MAX_REPEAT_COUNT,
    MAX_REPEAT_INTERVAL,
    setTaskDone,
    setTaskDue,
    updateEvent,
    type CalendarEvent,
    type EventInput,
    type EventScope,
  } from "../ipc/calendar";
  import {
    describeError,
    listNotes,
    NOTE_COLOR_NAMES,
    PRESET_COLORS,
    type NoteSummary,
    type PresetColor,
  } from "../ipc/notes";
  import { expand, fadeIn, fadeSoft, popIn, popOut } from "../motion/transitions";
  import { weekdayOf } from "../ui/calendar";
  import ConfirmDialog from "../ui/ConfirmDialog.svelte";
  import { trapFocus } from "../ui/focusTrap";
  import Toggle from "../ui/Toggle.svelte";
  import DateField from "./DateField.svelte";
  import type { DialogTarget } from "./items";
  import {
    clampsToMonthEnd,
    describeRepeat,
    FREQ_OPTIONS,
    INTERVAL_UNITS,
    repeatForm,
    repeatOf,
    ruleDateOf,
    sameRepeat,
    WEEKDAY_BITS,
    weekdayBit,
    type RepeatForm,
  } from "./repeat";
  import ScopeDialog from "./ScopeDialog.svelte";
  import { rememberedTaskNote, rememberTaskNote } from "./taskTarget";

  let {
    target,
    today,
    onclose,
    onchanged,
    onopennote,
  }: {
    target: DialogTarget;
    today: DateString;
    onclose: () => void;
    /** 저장하거나 지운 뒤에 부른다. 캘린더가 다시 읽는다. */
    onchanged: () => void;
    /** 메모를 연다. 없으면 메모를 여는 버튼을 보이지 않는다. */
    onopennote?: (noteId: string) => void;
  } = $props();

  /** 한 번에 불러오는 메모의 수다. 메모를 고르는 목록에 쓴다. */
  const NOTE_LIMIT = 200;
  const ALL_WEEKDAYS = 0b111_1111;

  // 창을 여는 동안 대상은 바뀌지 않는다. 처음 값만 읽는다.
  // svelte-ignore state_referenced_locally
  const editing = target.type === "edit" ? target.item : null;
  // svelte-ignore state_referenced_locally
  const initialDate = target.type === "edit" ? target.item.date : target.date;
  /** 무엇을 하는 창인지다. 새로 더하기, 메모의 할 일 고치기, 일정 고치기다. */
  const mode: "new" | "task" | "event" = editing === null ? "new" : editing.kind;

  // svelte-ignore state_referenced_locally
  let kind = $state<"task" | "event">(target.type === "new" ? target.kind : target.item.kind);
  let title = $state(editing?.title ?? "");
  let date = $state<DateString>(initialDate);
  let allDay = $state(true);
  let startTime = $state("09:00");
  let endTime = $state("10:00");
  let repeat = $state<RepeatForm>(repeatForm(null, initialDate));
  let repeatOpen = $state(false);
  /** 반복 설정을 건드렸는지다. 건드리지 않았으면 날짜만 옮겨도 규칙이 바뀐 것으로 보지 않는다. */
  let repeatTouched = $state(false);
  let color = $state<PresetColor>("lavender");
  /** 일정에 연결할 메모다. 빈 값이면 연결하지 않는다. */
  let linkNote = $state("");
  /** 할 일을 넣을 메모다. 빈 값이면 새 메모를 만든다. */
  let taskNote = $state("");
  let description = $state("");
  let done = $state(editing?.done === true);
  let notes = $state<NoteSummary[]>([]);
  /** 고치는 일정의 저장된 값이다. 불러온 뒤에 채운다. */
  let original = $state<CalendarEvent | null>(null);
  let loading = $state(mode === "event");
  let saving = $state(false);
  let error = $state<string | null>(null);
  /** 반복 일정의 어느 범위에 적용할지 묻는 중이다. */
  let scopeAsk = $state<"save" | "delete" | null>(null);
  let confirmDelete = $state(false);

  let dialog: HTMLElement;
  let titleInput = $state<HTMLInputElement | null>(null);

  const eventForm = $derived(mode === "event" || (mode === "new" && kind === "event"));
  /** 반복 규칙의 기준 날짜다. 그 일정만 옮겨 둔 날짜를 고치는 중이어도 규칙이 정한 날짜를 따른다. */
  const ruleDate = $derived(original === null ? date : ruleDateOf(original.occurrence, original.date, date));
  const rule = $derived(repeatOf(repeat, ruleDate));
  const timeError = $derived.by(() => {
    if (!eventForm || allDay) return null;
    if (startTime === "") return "시작 시각을 정해 주세요.";
    return endTime !== "" && endTime < startTime ? "끝 시각은 시작 시각보다 늦어야 해요." : null;
  });
  const canSave = $derived(!saving && !loading && (mode === "task" || title.trim() !== "") && timeError === null);
  const ruleChanged = $derived(repeatTouched && original !== null && !sameRepeat(original.repeat, rule));
  const linkChanged = $derived(original !== null && (original.noteId ?? "") !== linkNote);
  /** 고칠 때 "이 일정만"을 고를 수 없는 이유다. 반복 규칙과 연결한 메모는 반복 일정 전체의 값이다. */
  const oneBlocked = $derived(
    ruleChanged
      ? "반복 규칙은 한 번의 일정에만 바꿀 수 없어요"
      : linkChanged
        ? "연결할 메모는 한 번의 일정에만 바꿀 수 없어요"
        : null,
  );
  /** 반복 일정 가운데 한 날의 일정을 고치는 중이다. 저장하거나 지울 때 범위를 묻는다. */
  const inSeries = $derived(original !== null && original.repeat !== null && original.occurrence !== null);
  const heading = $derived(mode === "new" ? "일정 추가" : mode === "task" ? "할 일" : "일정 수정");
  /** 저장된 연결이 목록에 없을 때도 고른 값이 사라지지 않게 한다. */
  const linkMissing = $derived(linkNote !== "" && !notes.some((note) => note.id === linkNote));

  function noteName(note: NoteSummary): string {
    return note.title.trim() || "제목 없음";
  }

  /**
   * 날짜를 바꾼다. 매주 반복의 요일은 시작일을 따라 함께 옮긴다.
   * 금요일의 일정을 토요일로 옮기면 "매주 금요일"이 "매주 토요일"이 된다.
   */
  function setDate(next: DateString): void {
    const shift = (weekdayOf(next) - weekdayOf(date) + 7) % 7;
    if (shift !== 0) {
      const mask = repeat.weekdays;
      repeat.weekdays = ((mask << shift) | (mask >> (7 - shift))) & ALL_WEEKDAYS;
    }
    date = next;
    if (repeat.until < ruleDate) repeat.until = ruleDate;
  }

  function touchRepeat(change: Partial<RepeatForm>): void {
    repeat = { ...repeat, ...change };
    repeatTouched = true;
  }

  function toggleWeekday(bit: number): void {
    touchRepeat({ weekdays: repeat.weekdays ^ bit });
  }

  function input(): EventInput {
    return {
      title: title.trim(),
      description: description.trim(),
      date,
      startTime: allDay ? null : startTime,
      endTime: allDay || endTime === "" ? null : endTime,
      color,
      noteId: linkNote === "" ? null : linkNote,
      repeat: rule,
    };
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (saving) return;
    saving = true;
    error = null;
    try {
      await action();
      onchanged();
      onclose();
    } catch (cause) {
      error = describeError(cause);
    } finally {
      saving = false;
    }
  }

  function save(scope?: EventScope): void {
    if (!canSave) return;
    if (mode === "event" && inSeries && scope === undefined) {
      scopeAsk = "save";
      return;
    }
    void run(async () => {
      if (mode === "new" && kind === "task") {
        const patch = await addTask(taskNote === "" ? null : taskNote, title.trim(), date);
        rememberTaskNote(patch.noteId);
      } else if (mode === "new") {
        await createEvent(input());
      } else if (mode === "event" && original !== null) {
        await updateEvent(original.id, original.occurrence, scope ?? "all", input());
      } else if (editing !== null && editing.noteId !== null && editing.blockId !== null) {
        // 메모의 할 일이다. 바뀐 값만 메모에 반영한다.
        if (date !== editing.date) await setTaskDue(editing.noteId, editing.blockId, date);
        if (editing.done !== null && done !== editing.done) await setTaskDone(editing.noteId, editing.blockId, done);
      }
    });
  }

  function remove(scope?: EventScope): void {
    if (original === null) return;
    const { id, occurrence } = original;
    if (inSeries && scope === undefined) {
      scopeAsk = "delete";
      return;
    }
    if (!inSeries && !confirmDelete) {
      confirmDelete = true;
      return;
    }
    confirmDelete = false;
    void run(() => deleteEvent(id, occurrence, scope ?? "all"));
  }

  /** 마감일만 지워 캘린더에서 뺀다. 메모의 문단은 그대로 남는다. */
  function removeFromCalendar(): void {
    if (editing === null || editing.noteId === null || editing.blockId === null) return;
    const { noteId, blockId } = editing;
    void run(async () => {
      await setTaskDue(noteId, blockId, null);
    });
  }

  function chooseScope(scope: EventScope): void {
    const action = scopeAsk;
    scopeAsk = null;
    if (action === "delete") remove(scope);
    else if (action === "save") save(scope);
  }

  function openNote(noteId: string): void {
    onclose();
    onopennote?.(noteId);
  }

  function onTitleKeydown(event: KeyboardEvent): void {
    // IME 조합 중의 Enter는 조합을 끝내는 키이므로 저장하지 않는다.
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    save();
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || scopeAsk !== null || confirmDelete) return;
    event.preventDefault();
    onclose();
  }

  async function load(): Promise<void> {
    if (mode === "task") return;
    const noteList = listNotes({ view: "all" }, NOTE_LIMIT, 0).then((list) => (notes = list));
    if (mode === "new") {
      const [, remembered] = await Promise.all([noteList, rememberedTaskNote()]);
      if (remembered !== null && notes.some((note) => note.id === remembered)) taskNote = remembered;
      return;
    }
    if (editing === null || editing.eventId === null) return;
    const [event] = await Promise.all([getEvent(editing.eventId, editing.occurrence), noteList]);
    original = event;
    title = event.title;
    description = event.description;
    date = event.date;
    allDay = event.startTime === null;
    if (event.startTime !== null) {
      startTime = event.startTime;
      endTime = event.endTime ?? "";
    }
    color = event.color;
    linkNote = event.noteId ?? "";
    repeat = repeatForm(event.repeat, event.occurrence ?? event.date);
    loading = false;
  }

  onMount(() => {
    window.addEventListener("keydown", onWindowKeydown);
    (titleInput ?? dialog.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
    load()
      .then(tick)
      .then(() => {
        // 불러오는 동안 막혀 있던 제목 칸에 포커스를 둔다.
        if (mode === "event" && document.activeElement?.closest(".dialog") !== dialog) titleInput?.focus();
      })
      .catch((cause) => {
        error = describeError(cause);
        // 불러오지 못해 제목 칸이 막혀 있다. 닫을 수 있게 버튼에 포커스를 둔다.
        if (!dialog.contains(document.activeElement)) {
          dialog.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
        }
      });
    return () => window.removeEventListener("keydown", onWindowKeydown);
  });
</script>

<div class="backdrop" inert={scopeAsk !== null || confirmDelete} in:fadeSoft={{ duration: 200 }} out:fadeSoft>
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="event-dialog-title"
    bind:this={dialog}
    use:trapFocus
    in:popIn={{ y: 12, scale: 0.94, duration: 340 }}
    out:popOut={{ scale: 0.96 }}
  >
    <header class="head">
      <span class="head-icon" aria-hidden="true"><CalendarDays size={17} /></span>
      <h2 id="event-dialog-title">{heading}</h2>
      <button type="button" class="pn-icon-button close" aria-label="닫기" onclick={onclose}>
        <X size={18} />
      </button>
    </header>

    <div class="body">
      {#if mode === "new"}
        <!-- 할 일은 메모에 저장되고 일반 일정은 캘린더에만 저장된다. -->
        <div class="tabs" role="group" aria-label="종류">
          <button type="button" class="tab" aria-pressed={kind === "task"} onclick={() => (kind = "task")}>
            <SquareCheck size={16} />
            할 일
          </button>
          <button type="button" class="tab" aria-pressed={kind === "event"} onclick={() => (kind = "event")}>
            <CalendarDays size={16} />
            일반 일정
          </button>
        </div>
      {/if}

      {#if mode === "task" && editing}
        <!-- 할 일의 글은 메모에 있다. 여기에서는 날짜와 완료 여부만 바꾼다. -->
        <div class="task-card" class:done>
          <p class="task-title">{editing.title.trim() || "내용 없는 할 일"}</p>
          <div class="task-source">
            <NotepadText size={14} />
            <span class="source-name">{editing.noteTitle?.trim() || "제목 없음"}</span>
            {#if onopennote && editing.noteId}
              {@const noteId = editing.noteId}
              <button type="button" class="link" onclick={() => openNote(noteId)}>
                메모 열기
                <ArrowUpRight size={14} />
              </button>
            {/if}
          </div>
        </div>
      {:else}
        <input
          class="input"
          placeholder={kind === "task" ? "할 일" : "일정 제목"}
          aria-label="제목"
          maxlength={MAX_EVENT_TITLE_CHARS}
          disabled={loading}
          bind:this={titleInput}
          bind:value={title}
          onkeydown={onTitleKeydown}
        />
      {/if}

      <DateField value={date} {today} label="날짜" disabled={loading} onchange={setDate} />

      {#if mode === "task" && editing && editing.done !== null}
        <div class="row">
          <span class="row-label">완료</span>
          <Toggle checked={done} label="완료" onchange={(next) => (done = next)} />
        </div>
      {/if}

      {#if mode === "new" && kind === "task"}
        <div class="group" in:fadeIn>
          <label class="group-label" for="event-task-note">저장할 메모</label>
          <div class="select">
            <NotepadText size={16} />
            <select id="event-task-note" bind:value={taskNote}>
              <option value="">새 메모</option>
              {#each notes as note (note.id)}
                <option value={note.id}>{noteName(note)}</option>
              {/each}
            </select>
            <span class="select-chevron" aria-hidden="true"><ChevronDown size={15} /></span>
          </div>
          <p class="hint">고른 메모의 끝에 할 일로 들어가요. 내용은 메모에서 고칠 수 있어요.</p>
        </div>
      {/if}

      {#if eventForm}
        <div class="event-fields" in:fadeIn>
          <div class="row">
            <span class="row-label">종일</span>
            <Toggle checked={allDay} label="종일" disabled={loading} onchange={(next) => (allDay = next)} />
          </div>
          {#if !allDay}
            <div class="times" transition:expand>
              <label class="time">
                <span>시작</span>
                <input type="time" class="input" disabled={loading} bind:value={startTime} />
              </label>
              <label class="time">
                <span>끝</span>
                <input type="time" class="input" disabled={loading} bind:value={endTime} />
              </label>
            </div>
            {#if timeError}
              <p class="field-error" role="alert">{timeError}</p>
            {/if}
          {/if}

          <!-- 반복 설정은 필요할 때만 펼친다. 접혀 있을 때는 지금 규칙을 한 줄로 보인다. -->
          <div class="repeat" class:open={repeatOpen}>
            <button
              type="button"
              class="repeat-toggle"
              aria-expanded={repeatOpen}
              disabled={loading}
              onclick={() => (repeatOpen = !repeatOpen)}
            >
              <Repeat size={16} />
              <span class="repeat-label">반복</span>
              <span class="repeat-value">{describeRepeat(rule, ruleDate)}</span>
              <span class="chevron"><ChevronDown size={15} /></span>
            </button>
            {#if repeatOpen}
              <div class="repeat-panel" transition:expand>
                <div class="repeat-inner">
                  <div class="segments" role="group" aria-label="반복 주기">
                    {#each FREQ_OPTIONS as option (option.value)}
                      <button
                        type="button"
                        class="segment"
                        aria-pressed={repeat.freq === option.value}
                        onclick={() => touchRepeat({ freq: option.value })}
                      >
                        {option.label}
                      </button>
                    {/each}
                  </div>

                  {#if repeat.freq !== "none"}
                    {@const freq = repeat.freq}
                    {#if freq === "weekly"}
                      <div class="group">
                        <span class="group-label" id="event-weekdays">반복 요일</span>
                        <div class="weekdays" role="group" aria-labelledby="event-weekdays">
                          {#each WEEKDAY_BITS as day (day.bit)}
                            {@const start = day.bit === weekdayBit(ruleDate)}
                            <!-- 시작일의 요일은 늘 반복하는 날이다. -->
                            <button
                              type="button"
                              class="weekday"
                              aria-label={`${day.label}요일`}
                              aria-pressed={start || (repeat.weekdays & day.bit) !== 0}
                              disabled={start}
                              title={start ? "일정이 있는 날의 요일이에요" : undefined}
                              onclick={() => toggleWeekday(day.bit)}
                            >
                              {day.label}
                            </button>
                          {/each}
                        </div>
                      </div>
                    {/if}

                    <div class="row">
                      <label class="row-label" for="event-interval">반복 간격</label>
                      <span class="number">
                        <input
                          id="event-interval"
                          type="number"
                          class="input"
                          min="1"
                          max={MAX_REPEAT_INTERVAL}
                          inputmode="numeric"
                          value={repeat.interval}
                          oninput={(event) => touchRepeat({ interval: event.currentTarget.valueAsNumber })}
                        />
                        <span>{INTERVAL_UNITS[freq]}마다</span>
                      </span>
                    </div>

                    <div class="group">
                      <span class="group-label" id="event-end">종료 조건</span>
                      <div class="ends" role="radiogroup" aria-labelledby="event-end">
                        <label class="end">
                          <input
                            type="radio"
                            name="event-end"
                            checked={repeat.end === "never"}
                            onchange={() => touchRepeat({ end: "never" })}
                          />
                          <span>계속 반복</span>
                        </label>
                        <div class="end">
                          <label>
                            <input
                              type="radio"
                              name="event-end"
                              checked={repeat.end === "until"}
                              onchange={() => touchRepeat({ end: "until" })}
                            />
                            <span>특정 날짜까지</span>
                          </label>
                          {#if repeat.end === "until"}
                            <div class="end-value" in:fadeIn>
                              <DateField
                                value={repeat.until}
                                {today}
                                label="반복을 끝내는 날짜"
                                onchange={(next) => touchRepeat({ until: next < date ? date : next })}
                              />
                            </div>
                          {/if}
                        </div>
                        <div class="end">
                          <label>
                            <input
                              type="radio"
                              name="event-end"
                              checked={repeat.end === "count"}
                              onchange={() => touchRepeat({ end: "count" })}
                            />
                            <span>정해진 횟수만큼</span>
                          </label>
                          {#if repeat.end === "count"}
                            <span class="number end-value" in:fadeIn>
                              <input
                                type="number"
                                class="input"
                                aria-label="반복 횟수"
                                min="1"
                                max={MAX_REPEAT_COUNT}
                                inputmode="numeric"
                                value={repeat.count}
                                oninput={(event) => touchRepeat({ count: event.currentTarget.valueAsNumber })}
                              />
                              <span>회</span>
                            </span>
                          {/if}
                        </div>
                      </div>
                    </div>

                    {#if clampsToMonthEnd(freq, ruleDate)}
                      <p class="hint">그 날이 없는 달에는 그 달의 마지막 날에 보여요.</p>
                    {/if}
                  {/if}
                </div>
              </div>
            {/if}
          </div>

          <div class="group">
            <label class="group-label" for="event-link-note">연결할 메모</label>
            <div class="link-row">
              <div class="select">
                <NotepadText size={16} />
                <select id="event-link-note" disabled={loading} bind:value={linkNote}>
                  <option value="">연결 안 함</option>
                  {#if linkMissing}
                    <option value={linkNote}>연결된 메모</option>
                  {/if}
                  {#each notes as note (note.id)}
                    <option value={note.id}>{noteName(note)}</option>
                  {/each}
                </select>
                <span class="select-chevron" aria-hidden="true"><ChevronDown size={15} /></span>
              </div>
              {#if onopennote && original?.noteId && linkNote === original.noteId}
                {@const noteId = original.noteId}
                <button type="button" class="pn-button open-note" onclick={() => openNote(noteId)}>
                  메모 열기
                  <ArrowUpRight size={14} />
                </button>
              {/if}
            </div>
          </div>

          <div class="group">
            <span class="group-label" id="event-color">색상</span>
            <div class="colors" role="group" aria-labelledby="event-color">
              {#each PRESET_COLORS as option (option)}
                <button
                  type="button"
                  class="color"
                  data-note-color={option}
                  aria-label={NOTE_COLOR_NAMES[option]}
                  aria-pressed={color === option}
                  title={NOTE_COLOR_NAMES[option]}
                  disabled={loading}
                  onclick={() => (color = option)}
                >
                  {#if color === option}
                    <span class="tick" in:popIn={{ y: 0, scale: 0.3, duration: 320 }}><Check size={13} strokeWidth={3} /></span>
                  {/if}
                </button>
              {/each}
            </div>
          </div>

          <div class="group">
            <label class="group-label" for="event-description">설명</label>
            <textarea
              id="event-description"
              class="input area"
              rows="3"
              maxlength={MAX_EVENT_DESCRIPTION_CHARS}
              disabled={loading}
              bind:value={description}
            ></textarea>
          </div>
        </div>
      {/if}

      {#if error}
        <p class="error" role="alert" in:popIn={{ y: -4, duration: 220 }}>{error}</p>
      {/if}
    </div>

    <footer class="foot">
      {#if mode === "event"}
        <button type="button" class="pn-button danger-text" disabled={saving || loading} onclick={() => remove()}>
          삭제
        </button>
      {:else if mode === "task"}
        <button
          type="button"
          class="pn-button"
          title="마감일만 지워요. 할 일은 메모에 그대로 남아요."
          disabled={saving}
          onclick={removeFromCalendar}
        >
          캘린더에서 빼기
        </button>
      {/if}
      <span class="spacer"></span>
      <button type="button" class="pn-button" onclick={onclose}>취소</button>
      <button type="button" class="pn-button-primary" disabled={!canSave} onclick={() => save()}>저장</button>
    </footer>
  </div>
</div>

{#if scopeAsk}
  <ScopeDialog
    action={scopeAsk}
    oneBlocked={scopeAsk === "save" ? oneBlocked : null}
    onchoose={chooseScope}
    oncancel={() => (scopeAsk = null)}
  />
{/if}

{#if confirmDelete}
  <ConfirmDialog
    title="일정을 지울까요?"
    message={`"${original?.title ?? ""}" 일정이 지워져요. 되돌릴 수 없어요.`}
    confirmLabel="삭제"
    onconfirm={() => remove()}
    oncancel={() => (confirmDelete = false)}
  />
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    /* 범위를 묻는 창과 확인 창(90)의 아래에 둔다. */
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--pn-scrim);
  }

  /* 작은 위젯 창에서도 들어가도록 창보다 커지지 않고, 넘치는 내용은 안에서 스크롤한다. */
  .dialog {
    display: flex;
    flex-direction: column;
    width: min(400px, 100%);
    max-height: calc(100vh - 32px);
    border: 1px solid var(--pn-border);
    border-radius: var(--pn-radius-lg);
    background: var(--pn-surface);
    box-shadow: var(--pn-shadow-lg);
  }

  .head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 16px 12px 10px 20px;
  }

  .head-icon {
    display: inline-flex;
    color: var(--pn-accent-text);
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    padding: 4px 20px 6px;
    overflow-y: auto;
  }

  .event-fields {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /* 종류를 고르는 두 칸이다. 고른 칸만 강조색으로 채운다. */
  .tabs {
    display: grid;
    flex: none;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    border-radius: 12px;
    background: var(--pn-accent-soft);
  }

  .tab {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 220ms var(--pn-ease-soft),
      color 220ms var(--pn-ease-soft);
  }

  .tab:hover:not([aria-pressed="true"]) {
    color: var(--pn-text);
  }

  .tab[aria-pressed="true"] {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .input {
    box-sizing: border-box;
    width: 100%;
    height: 38px;
    padding: 0 12px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    outline: 0;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  .input::placeholder {
    color: var(--pn-text-secondary);
  }

  .input:focus-visible {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  .input:disabled {
    opacity: 0.6;
  }

  .area {
    height: auto;
    min-height: 68px;
    padding: 9px 12px;
    line-height: 1.5;
    resize: vertical;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
  }

  .row-label,
  .group-label {
    color: var(--pn-text-subtle);
    font-size: 13px;
    font-weight: 600;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .hint {
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    text-wrap: pretty;
  }

  .times {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .time {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    font-weight: 600;
  }

  .field-error,
  .error {
    margin: 0;
    color: var(--pn-danger);
    font-size: 12.5px;
  }

  .error {
    padding: 9px 12px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-danger-soft);
    font-size: 13px;
  }

  /* 메모의 할 일이다. 글은 여기에서 고치지 않으므로 입력칸처럼 보이지 않게 한다. */
  .task-card {
    padding: 12px 14px;
    border-radius: var(--pn-radius-md);
    background: var(--pn-accent-soft);
  }

  .task-title {
    margin: 0 0 6px;
    font-size: 14.5px;
    font-weight: 600;
    overflow-wrap: anywhere;
    transition: color 200ms var(--pn-ease-soft);
  }

  .task-card.done .task-title {
    color: var(--pn-text-done);
    text-decoration: line-through;
  }

  .task-source {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
  }

  .source-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .link {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    height: 26px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--pn-radius-sm);
    background: transparent;
    color: var(--pn-accent-text);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 160ms var(--pn-ease-soft);
  }

  .link:hover {
    background: var(--pn-hover);
  }

  /* 메모를 고르는 칸이다. 화살표와 아이콘은 위에 겹쳐 그린다. */
  .select {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    min-width: 0;
  }

  .select > :global(svg) {
    position: absolute;
    left: 12px;
    color: var(--pn-accent-text);
    pointer-events: none;
  }

  select {
    box-sizing: border-box;
    width: 100%;
    height: 38px;
    padding: 0 32px 0 36px;
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    outline: 0;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    text-overflow: ellipsis;
    appearance: none;
    cursor: pointer;
    transition:
      border-color 200ms var(--pn-ease-soft),
      box-shadow 200ms var(--pn-ease-soft);
  }

  select:focus-visible {
    border-color: var(--pn-accent);
    box-shadow: 0 0 0 3px var(--pn-accent-soft);
  }

  select:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .select-chevron {
    position: absolute;
    right: 10px;
    display: inline-flex;
    color: var(--pn-text-subtle);
    pointer-events: none;
  }

  .link-row {
    display: flex;
    gap: 6px;
  }

  .open-note {
    flex: none;
    height: 38px;
    border-radius: 10px;
    font-size: 13px;
  }

  /* 반복 설정이다. 접혀 있으면 한 줄이고, 펼치면 같은 테두리 안에서 아래로 늘어난다. */
  .repeat {
    border: 1px solid var(--pn-border);
    border-radius: 10px;
    transition: border-color 200ms var(--pn-ease-soft);
  }

  .repeat.open {
    border-color: var(--pn-accent-line);
  }

  .repeat-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 38px;
    padding: 0 10px 0 12px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--pn-text);
    font: inherit;
    font-size: 13.5px;
    text-align: left;
    cursor: pointer;
    transition: background-color 200ms var(--pn-ease-soft);
  }

  .repeat-toggle > :global(svg) {
    flex: none;
    color: var(--pn-accent-text);
  }

  .repeat-toggle:hover:not(:disabled) {
    background: var(--pn-hover);
  }

  .repeat-toggle:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .repeat-label {
    flex: none;
    font-weight: 600;
  }

  .repeat-value {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--pn-text-subtle);
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    display: inline-flex;
    flex: none;
    color: var(--pn-text-subtle);
    transition: rotate 320ms var(--pn-ease-spring);
  }

  .repeat-toggle[aria-expanded="true"] .chevron {
    rotate: 180deg;
  }

  .repeat-inner {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 8px 12px 12px;
  }

  .segments {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 2px;
    padding: 3px;
    border-radius: 10px;
    background: var(--pn-accent-soft);
  }

  .segment {
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--pn-text-subtle);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 220ms var(--pn-ease-soft),
      color 220ms var(--pn-ease-soft);
  }

  .segment:hover:not([aria-pressed="true"]) {
    color: var(--pn-text);
  }

  .segment[aria-pressed="true"] {
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .weekdays {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
  }

  /* 요일 버튼의 크기는 늘 같다. 고르면 색만 바뀌고 글자만 통통 튄다. */
  .weekday {
    display: grid;
    place-items: center;
    height: 32px;
    padding: 0;
    border: 1px solid var(--pn-border);
    border-radius: 999px;
    background: var(--pn-surface);
    color: var(--pn-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--pn-ease-soft),
      border-color 200ms var(--pn-ease-soft),
      color 200ms var(--pn-ease-soft);
  }

  .weekday:hover:not(:disabled):not([aria-pressed="true"]) {
    background: var(--pn-hover);
  }

  .weekday[aria-pressed="true"] {
    border-color: var(--pn-accent);
    background: var(--pn-accent);
    color: var(--pn-on-accent);
  }

  .weekday:disabled {
    cursor: default;
  }

  .number {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--pn-text);
    font-size: 13.5px;
  }

  .number .input {
    width: 68px;
    height: 34px;
    padding: 0 8px;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .ends {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .end {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
    min-height: 36px;
    font-size: 13.5px;
  }

  .end label,
  label.end {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    cursor: pointer;
  }

  .end input[type="radio"] {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--pn-accent);
  }

  .end-value {
    flex: 1;
    min-width: 150px;
    max-width: 210px;
  }

  .number.end-value {
    flex: none;
    min-width: 0;
  }

  .colors {
    display: flex;
    gap: 10px;
  }

  .color {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--note-line);
    border-radius: 999px;
    background: var(--note-dot);
    color: var(--pn-text);
    cursor: pointer;
    transition:
      scale 300ms var(--pn-ease-spring),
      border-color 200ms var(--pn-ease-soft);
  }

  .color:hover:not(:disabled) {
    scale: 1.12;
  }

  .color:active:not(:disabled) {
    scale: 0.92;
  }

  .color[aria-pressed="true"] {
    border-color: var(--pn-accent);
  }

  .tick {
    display: grid;
    place-items: center;
  }

  .foot {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 12px 20px 18px;
  }

  .spacer {
    flex: 1;
  }

  .foot .pn-button,
  .foot .pn-button-primary {
    height: 36px;
    padding: 0 16px;
  }

  .danger-text {
    color: var(--pn-danger);
  }
</style>
