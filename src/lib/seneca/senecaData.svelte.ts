import {
  KEEP_RECENTS,
  senecaAddHistory,
  senecaDeleteHistory,
  senecaDeletePaper,
  senecaDeletePreset,
  senecaLoad,
  senecaRenameHistory,
  senecaSavePaper,
  senecaSavePreset,
  senecaSetFavorite,
  senecaSetHistoryFavorite,
  senecaTouchRecent,
  type CustomPaper,
  type CustomPaperInput,
  type HistoryEntry,
  type HistoryInput,
  type PaperRef,
  type PrinterPreset,
  type PrinterPresetInput,
} from "../ipc/seneca";
import { customPaperId, sameFavorite } from "./state";

function sameRef(first: PaperRef, second: PaperRef): boolean {
  return first.paper === second.paper && first.gsm === second.gsm;
}

/**
 * 계산기가 저장해 두는 자료다. 사용자 용지, 인쇄소별 프리셋, 즐겨찾기, 최근 사용, 계산 기록을 창을 열 때 한 번 읽는다.
 * 바꿀 때는 저장소에 먼저 쓰고, 성공하면 화면의 목록을 같은 내용으로 고친다. 계산할 때는 저장소를 부르지 않는다.
 */
export class SenecaData {
  papers = $state.raw<CustomPaper[]>([]);
  presets = $state.raw<PrinterPreset[]>([]);
  favorites = $state.raw<PaperRef[]>([]);
  /** 최근에 쓴 차례다. */
  recents = $state.raw<PaperRef[]>([]);
  /** 새로 저장한 차례다. */
  history = $state.raw<HistoryEntry[]>([]);

  async load(): Promise<void> {
    const data = await senecaLoad();
    this.papers = data.papers;
    this.presets = data.presets;
    this.favorites = data.favorites;
    this.recents = data.recents;
    this.history = data.history;
  }

  isFavorite(target: PaperRef): boolean {
    return this.favorites.some((item) => sameFavorite(item, target));
  }

  /** 즐겨찾기에 넣거나 뺀다. 사용자 용지는 지금 평량으로 넣고, 뺄 때는 옛 평량으로 저장된 것까지 모두 뺀다. */
  async setFavorite(target: PaperRef, favorite: boolean): Promise<void> {
    if (!favorite) {
      // 저장소는 한 번에 한 평량만 지운다. 중간에 실패해도 화면이 저장소와 맞도록 하나씩 뺀다.
      for (const saved of this.favorites.filter((item) => sameFavorite(item, target))) {
        await senecaSetFavorite(saved, false);
        this.favorites = this.favorites.filter((item) => !sameRef(item, saved));
      }
      return;
    }
    const customId = customPaperId(target.paper);
    const gsm = this.papers.find((paper) => paper.id === customId)?.gsm ?? target.gsm;
    const added = { paper: target.paper, gsm };
    await senecaSetFavorite(added, true);
    this.favorites = [...this.favorites.filter((item) => !sameRef(item, added)), added];
  }

  /** 용지를 최근에 쓴 것으로 기록한다. 이미 맨 앞이면 저장소를 부르지 않는다. */
  async touchRecent(target: PaperRef): Promise<void> {
    if (this.recents[0] && sameRef(this.recents[0], target)) return;
    await senecaTouchRecent(target);
    this.recents = [target, ...this.recents.filter((item) => !sameRef(item, target))].slice(0, KEEP_RECENTS);
  }

  async savePaper(id: string | null, input: CustomPaperInput): Promise<CustomPaper> {
    const saved = await senecaSavePaper(id, input);
    if (id !== null) {
      // 저장소와 같이, 평량을 고치면 이 용지를 가리키는 즐겨찾기와 최근 기록도 새 평량을 가리킨다.
      const key = `custom:${saved.id}`;
      const moved = (items: PaperRef[]): PaperRef[] => {
        const next: PaperRef[] = [];
        for (const item of items) {
          const ref = item.paper === key ? { paper: key, gsm: saved.gsm } : item;
          if (!next.some((kept) => sameRef(kept, ref))) next.push(ref);
        }
        return next;
      };
      this.favorites = moved(this.favorites);
      this.recents = moved(this.recents);
    }
    const rest = this.papers.filter((paper) => paper.id !== saved.id);
    // 저장소와 같은 차례다. 이름, 평량의 순서다.
    this.papers = [...rest, saved].sort(
      (a, b) => a.name.localeCompare(b.name, "ko") || a.gsm - b.gsm || a.id.localeCompare(b.id),
    );
    return saved;
  }

  /** 사용자 용지를 지운다. 저장소가 그 용지의 즐겨찾기와 최근 사용도 함께 지운다. */
  async deletePaper(id: string): Promise<void> {
    await senecaDeletePaper(id);
    const key = `custom:${id}`;
    this.papers = this.papers.filter((paper) => paper.id !== id);
    this.favorites = this.favorites.filter((item) => item.paper !== key);
    this.recents = this.recents.filter((item) => item.paper !== key);
  }

  async savePreset(id: string | null, input: PrinterPresetInput): Promise<PrinterPreset> {
    const saved = await senecaSavePreset(id, input);
    this.presets = this.presets.some((preset) => preset.id === saved.id)
      ? this.presets.map((preset) => (preset.id === saved.id ? saved : preset))
      : [...this.presets, saved];
    return saved;
  }

  async deletePreset(id: string): Promise<void> {
    await senecaDeletePreset(id);
    this.presets = this.presets.filter((preset) => preset.id !== id);
  }

  /** 계산 기록을 저장한다. 저장소가 오래된 기록을 정리하므로 목록을 다시 읽는다. */
  async addHistory(input: HistoryInput): Promise<HistoryEntry> {
    const saved = await senecaAddHistory(input);
    try {
      this.history = (await senecaLoad()).history;
    } catch {
      // 기록은 이미 저장됐다. 실패로 알리면 다시 눌러 같은 기록이 쌓이므로 돌려받은 기록만 목록에 더한다.
      this.history = [saved, ...this.history];
    }
    return saved;
  }

  async renameHistory(id: string, title: string): Promise<void> {
    await senecaRenameHistory(id, title);
    this.history = this.history.map((entry) => (entry.id === id ? { ...entry, title: title.trim() } : entry));
  }

  async setHistoryFavorite(id: string, favorite: boolean): Promise<void> {
    await senecaSetHistoryFavorite(id, favorite);
    this.history = this.history.map((entry) => (entry.id === id ? { ...entry, favorite } : entry));
  }

  async deleteHistory(id: string): Promise<void> {
    await senecaDeleteHistory(id);
    this.history = this.history.filter((entry) => entry.id !== id);
  }
}
