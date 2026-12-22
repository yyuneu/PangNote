import { mergeAttributes, Node, type Editor } from "@tiptap/core";
import type { Fragment, Node as ProseNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { ReplaceStep } from "@tiptap/pm/transform";

import { t } from "../i18n";
import { getImageMeta, imageUrl, importImageFile, storeImage } from "../ipc/images";
import { EASE_OUT, EASE_SOFT } from "../motion/ease";
import { glideIntoView } from "../motion/glideScroll";
import { prefersReducedMotion } from "../motion/prefersReducedMotion";
import { slideFrom } from "../motion/transitions";
import { contentBottom, followers, SLIDE_LIMIT, SLIDE_MILLISECONDS } from "./createEditor";
import { fitImage, IMAGE_MAX_BYTES, IMAGE_MAX_PIXELS, readImageSize } from "./imageSize";
import { IMAGE_MIN_WIDTH, imageRoom, refreshImageShare, rememberImageWidth, startWidth } from "./imageStart";
import { imageId, onImageFailed, pendingImage, startImage, watchImage } from "./imageStore";

/**
 * 메모 안의 이미지다. 글자처럼 줄 안에 놓인다. 문서에는 식별자와 크기만 있고 내용은 저장소에 있다.
 * `width`와 `height`는 저장된 이미지의 크기이고, `w`는 사용자가 정한 보이는 폭이다. 정하지 않았으면 `null`이다.
 */
export interface ImageAttrs {
  id: string;
  width: number;
  height: number;
  w: number | null;
  /** 작은 썸네일로 접어 두었는지다. */
  fold: boolean;
}

/** 넣을 이미지다. 보이는 폭과 접힘은 넣을 때 정한다. */
export type ImageSource = Pick<ImageAttrs, "id" | "width" | "height">;

export interface ImageOptions {
  /** 이미지를 넣지 못한 이유를 알린다. */
  onError: ((message: string) => void) | null;
  /** 이미지를 두 번 눌렀을 때 크게 본다. */
  onOpen: ((attrs: ImageAttrs) => void) | null;
  /** 이미지를 오른쪽 클릭했을 때 메뉴를 연다. 좌표는 화면 기준이다. */
  onMenu: ((pos: number, attrs: ImageAttrs, x: number, y: number) => void) | null;
}

interface ImageStorage {
  /** 방금 넣은 이미지의 식별자다. 그 이미지만 나타날 때 떠오른다. 문서를 열 때는 움직이지 않는다. */
  inserted: Set<string>;
  snapshot: { bottom: number; removed: { pos: number; dom: HTMLElement; box: DOMRect }[] } | null;
  before: ((props: { transaction: Transaction }) => void) | null;
  stopFailures: (() => void) | null;
}

declare module "@tiptap/core" {
  interface Storage {
    image: ImageStorage;
  }
  interface Commands<ReturnType> {
    image: {
      /** 커서 자리에 이미지를 넣는다. 이미지를 받지 않는 글(코드 블록)이면 그 글 뒤에 넣는다. 보이는 폭은 마지막으로 정한 크기를 따른다. */
      insertImage: (attrs: ImageSource) => ReturnType;
      /** `pos`의 이미지가 보이는 폭을 정한다. `null`이면 제 크기로 돌린다. 정한 크기는 다음에 넣는 이미지가 따른다. */
      setImageWidth: (pos: number, w: number | null) => ReturnType;
      /** `pos`의 이미지를 작은 썸네일로 접거나 다시 편다. */
      setImageFold: (pos: number, fold: boolean) => ReturnType;
      /** `pos`의 이미지를 지운다. */
      removeImage: (pos: number) => ReturnType;
    };
  }
}

export const IMAGE = "image";
/** 한 번에 붙여 넣는 이미지 수의 한도다. */
const PASTE_LIMIT = 10;
export { IMAGE_MIN_WIDTH };
/** 크기를 끌어 바꾸기 시작하고 끝낼 때 이미지 요소에서 나가는 이벤트다. `detail`은 끄는 중인지다. */
export const RESIZE_EVENT = "pn-image-resize";
/** 끄는 동안 이미지 아래에 두는 여유다. 크기 표시가 들어간다. */
const RESIZE_MARGIN = 34;
/** 지워진 이미지가 사라지는 시간이다. */
const LEAVE_MILLISECONDS = 260;
/** 넣은 이미지가 떠오르는 시간이다. */
const ENTER_MILLISECONDS = 320;
/** 접은 이미지의 높이다. 글 두 줄쯤이다. */
const FOLD_HEIGHT = 44;
/** 접은 이미지의 폭의 범위다. 비율을 따르되 이 안에서 정하고, 넘치는 부분은 잘라 보여 준다. */
const FOLD_MIN_WIDTH = 36;
const FOLD_MAX_WIDTH = 120;
/** 접고 펴는 시간이다. */
const FOLD_MILLISECONDS = 280;
/** 접은 이미지를 눌러 편 뒤 이 시간 안의 두 번 누르기는 같은 동작으로 본다. */
const DOUBLE_CLICK_MILLISECONDS = 600;
/** 한 번에 그림을 남기는 지운 이미지 수의 한도다. */
const LEAVE_LIMIT = 3;
const ID_PATTERN = /^[0-9a-f]{64}$/;

const TOO_BIG = t("이미지가 너무 커서 넣지 못했어요. 파일 링크로 넣어 주세요.");
const FAILED = t("이미지를 넣지 못했어요. 다시 해 주세요.");

function wholeNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

export function imageAttrs(node: { attrs: Record<string, unknown> }): ImageAttrs {
  const w = wholeNumber(node.attrs.w);
  return {
    id: String(node.attrs.id ?? ""),
    width: wholeNumber(node.attrs.width) || 1,
    height: wholeNumber(node.attrs.height) || 1,
    w: w > 0 ? w : null,
    fold: node.attrs.fold === true,
  };
}

/** 접은 이미지의 폭이다. */
function foldWidth(attrs: ImageAttrs): number {
  return Math.round(Math.min(FOLD_MAX_WIDTH, Math.max(FOLD_MIN_WIDTH, (FOLD_HEIGHT * attrs.width) / attrs.height)));
}

function hasImage(fragment: Fragment): boolean {
  let found = false;
  fragment.descendants((node) => {
    if (node.type.name === IMAGE) found = true;
    return !found;
  });
  return found;
}

/** 클립보드에서 이미지를 붙여 넣을지 정한다. 글자가 함께 있으면(표나 문서에서 복사한 경우) 글자를 붙여 넣는다. */
export function pastedImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const images = Array.from(data.files).filter((file) => file.type.startsWith("image/"));
  if (images.length === 0 || data.getData("text/plain").trim() !== "") return [];
  return images;
}

/** 커서 자리에 이미지를 넣는 변경을 만든다. 이미지를 받지 않는 글이면 그 글 뒤에 새 문단으로 넣는다. */
export function insertImageAt(state: EditorState, attrs: ImageSource, w: number | null = null): Transaction | null {
  const type = state.schema.nodes[IMAGE];
  const node = type.create({ ...attrs, w });
  const { $from, $to } = state.selection;
  const tr = state.tr;
  if ($from.parent.isTextblock && !$from.parent.canReplaceWith($from.index(), $to.sameParent($from) ? $to.index() : $from.index(), type)) {
    const after = $from.after();
    tr.insert(after, state.schema.nodes.paragraph.create(null, node));
    return tr.setSelection(TextSelection.create(tr.doc, after + 1 + node.nodeSize)).scrollIntoView();
  }
  tr.replaceSelectionWith(node, false);
  return tr.scrollIntoView();
}

/**
 * 받은 파일을 이미지로 넣는다. 문서에는 바로 넣고, 줄이고 저장하는 일은 뒤에서 한다.
 * 머리말로 크기를 알 수 없는 형식은 저장이 끝난 뒤에 넣는다.
 */
export async function addImageFiles(editor: Editor, files: File[]): Promise<void> {
  const fail = (message: string): void => notify(editor, message);
  await refreshImageShare();
  for (const file of files.slice(0, PASTE_LIMIT)) {
    if (file.size > IMAGE_MAX_BYTES) {
      fail(TOO_BIG);
      continue;
    }
    let attrs: ImageSource;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const size = readImageSize(bytes);
      if (size && size.width * size.height > IMAGE_MAX_PIXELS) {
        fail(TOO_BIG);
        continue;
      }
      if (size) {
        const id = await imageId(bytes);
        // 움직이는 그림은 줄이지 않고 그대로 저장한다.
        const fitted = size.type === "gif" ? size : fitImage(size.width, size.height);
        // 줄이지 않는 이미지는 받은 내용을 그대로 저장하므로 그 내용을 바로 보여 준다.
        // 줄여야 하는 큰 이미지는 화면에서 펼치지 않고 저장이 끝난 것을 보여 준다.
        const preview = fitted.width === size.width ? new Blob([bytes], { type: `image/${size.type}` }) : null;
        startImage(id, () => storeImage(bytes), preview);
        attrs = { id, ...fitted };
      } else {
        const meta = await storeImage(bytes);
        attrs = { id: meta.id, width: meta.width, height: meta.height };
      }
    } catch (cause) {
      fail(typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string" ? cause.message : FAILED);
      continue;
    }
    if (editor.isDestroyed || !editor.isEditable) return;
    editor.commands.insertImage(attrs);
  }
  if (files.length > PASTE_LIMIT) fail(t("한 번에 {0}개까지 넣을 수 있어요. 앞의 {1}개를 넣었어요.", PASTE_LIMIT, PASTE_LIMIT));
}

/** 이름으로 보아 이미지일 수 있는 파일인지다. 실제로 이미지인지는 내용을 읽어 확인한다. */
export function looksLikeImage(path: string): boolean {
  return /\.(png|jpe?g|jfif|gif|webp|bmp)$/i.test(path);
}

/** 파일 경로의 이미지를 저장하기 시작한다. 문서에 넣는 일은 부른 쪽이 한다. */
export function startImageFile(id: string, path: string): void {
  startImage(id, () => importImageFile(path));
}

function notify(editor: Editor, message: string): void {
  const extension = editor.extensionManager.extensions.find((item) => item.name === IMAGE);
  (extension?.options as ImageOptions | undefined)?.onError?.(message);
}

/** 문서에서 식별자가 `id`인 이미지를 모두 뺀다. 저장하지 못한 이미지를 치울 때 쓴다. 뺀 수를 준다. */
export function dropImages(editor: Editor, id: string): number {
  const found: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === IMAGE && node.attrs.id === id) found.push(pos);
  });
  if (found.length === 0) return 0;
  const tr = editor.state.tr;
  for (const pos of found.reverse()) tr.delete(pos, pos + 1);
  editor.view.dispatch(tr.setMeta("addToHistory", false));
  return found.length;
}

/** 지워진 이미지의 그림을 같은 자리에 잠깐 올려 옅어지며 사라지게 한다. */
function leaveGhost(host: HTMLElement, dom: HTMLElement, box: DOMRect): void {
  // 지워진 요소를 그대로 쓴다. 복사하면 그림을 다시 읽느라 사라지는 동안 비어 보일 수 있다.
  const ghost = dom;
  ghost.classList.remove("selected", "resizing");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.cssText = `position:absolute;left:0;top:0;width:${box.width}px;height:${box.height}px;max-width:none;margin:0;pointer-events:none;`;
  host.append(ghost);
  // 붙인 곳의 기준 위치를 모르므로 붙인 뒤의 자리를 재어 원래 자리로 옮긴다.
  const origin = ghost.getBoundingClientRect();
  const place = `translate(${(box.left - origin.left).toFixed(1)}px, ${(box.top - origin.top).toFixed(1)}px)`;
  const animation = ghost.animate(
    [
      { transform: `${place} scale(1)`, opacity: 1 },
      { transform: `${place} scale(0.9)`, opacity: 0 },
    ],
    { duration: LEAVE_MILLISECONDS, easing: EASE_SOFT, fill: "forwards" },
  );
  const remove = (): void => ghost.remove();
  animation.finished.then(remove, remove);
}

/** 이미지가 든 글 블록의 요소다. */
function blockOf(editor: Editor, doc: ProseNode, pos: number): Element | null {
  const $pos = doc.resolve(Math.min(pos, doc.content.size));
  if ($pos.depth === 0) return null;
  const dom = editor.view.nodeDOM($pos.before());
  return dom instanceof Element ? dom : null;
}

export const Image = Node.create<ImageOptions, ImageStorage>({
  name: IMAGE,
  group: "inline",
  inline: true,
  // 글자 하나처럼 커서가 앞뒤로 지나가는 덩어리다.
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { onError: null, onOpen: null, onMenu: null };
  },

  addStorage() {
    return { inserted: new Set<string>(), snapshot: null, before: null, stopFailures: null };
  },

  addAttributes() {
    /** 숫자 속성이다. `key`는 문서의 이름이고 `name`은 HTML의 이름이다. */
    const number = (key: string, name: string) => ({
      default: null,
      parseHTML: (element: HTMLElement) => wholeNumber(element.getAttribute(name)) || null,
      renderHTML: (attributes: Record<string, unknown>) => (attributes[key] ? { [name]: attributes[key] } : {}),
    });
    return {
      id: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-pn-image") ?? "",
        renderHTML: (attributes) => ({ "data-pn-image": attributes.id }),
      },
      width: number("width", "width"),
      height: number("height", "height"),
      w: number("w", "data-w"),
      fold: {
        default: false,
        parseHTML: (element) => element.hasAttribute("data-fold"),
        renderHTML: (attributes) => (attributes.fold === true ? { "data-fold": "" } : {}),
      },
    };
  },

  parseHTML() {
    // 이 앱에서 복사한 이미지만 받는다. 다른 곳의 <img>는 주소를 받아 오지 않으므로 이미지로 만들지 않는다.
    return [
      {
        tag: "img[data-pn-image]",
        getAttrs: (element) =>
          ID_PATTERN.test(element.getAttribute("data-pn-image") ?? "") && wholeNumber(element.getAttribute("width")) > 0 && wholeNumber(element.getAttribute("height")) > 0
            ? null
            : false,
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["img", mergeAttributes({ src: imageUrl(String(node.attrs.id)), alt: "" }, HTMLAttributes)];
  },

  renderText() {
    return "";
  },

  addCommands() {
    return {
      insertImage:
        (attrs) =>
        ({ state, view, dispatch }) => {
          const tr = insertImageAt(state, attrs, startWidth(imageRoom(view.dom), attrs));
          if (!tr) return false;
          if (dispatch) dispatch(tr);
          return true;
        },

      setImageWidth:
        (pos, w) =>
        ({ tr, state, view, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) {
            const picked = state.selection instanceof NodeSelection && state.selection.from === pos;
            const next = w === null ? null : Math.max(IMAGE_MIN_WIDTH, Math.round(w));
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, w: next });
            rememberImageWidth(next, imageRoom(view.dom), imageAttrs(node));
            // 고른 이미지의 크기를 바꿔도 고른 채로 둔다.
            if (picked) tr.setSelection(NodeSelection.create(tr.doc, pos));
          }
          return true;
        },

      setImageFold:
        (pos, fold) =>
        ({ tr, state, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) {
            const picked = state.selection instanceof NodeSelection && state.selection.from === pos;
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, fold });
            if (picked) tr.setSelection(NodeSelection.create(tr.doc, pos));
          }
          return true;
        },

      removeImage:
        (pos) =>
        ({ tr, state, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) tr.delete(pos, pos + node.nodeSize);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    // 커서 옆의 이미지는 글자 하나처럼 한 번에 지운다. 브라우저에 맡기면 화면이 먼저 바뀌어 사라지는 움직임을 만들 수 없다.
    const remove =
      (key: "Backspace" | "Delete") =>
      ({ editor }: { editor: Editor }): boolean => {
        const { selection } = editor.state;
        if (!selection.empty) return false;
        const node = key === "Backspace" ? selection.$from.nodeBefore : selection.$from.nodeAfter;
        if (node?.type.name !== this.name) return false;
        return editor.commands.removeImage(key === "Backspace" ? selection.from - 1 : selection.from);
      };
    return { Backspace: remove("Backspace"), Delete: remove("Delete") };
  },

  onCreate() {
    const { editor, storage } = this;
    storage.stopFailures = onImageFailed((id, message) => {
      // 같은 이미지가 전부터 저장되어 있으면 문서의 것은 멀쩡하다. 저장소에 없다고 확인된 때에만 뺀다.
      getImageMeta(id).then(
        (meta) => {
          if (meta === null && !editor.isDestroyed && dropImages(editor, id) > 0) this.options.onError?.(message);
        },
        () => {},
      );
    });
    // 이미지를 넣고 지울 때 아래 글이 한 번에 건너뛰지 않게 한다. 변경 직전에 내용의 아래 끝과 지워질 이미지를 재 둔다.
    storage.before = ({ transaction }) => {
      storage.snapshot = null;
      const { view } = editor;
      if (!transaction.docChanged || typeof view.dom.animate !== "function") return;
      let touched = false;
      const removed: NonNullable<ImageStorage["snapshot"]>["removed"] = [];
      const added = new Set<string>();
      const taken = new Set<string>();
      transaction.steps.forEach((step, index) => {
        if (!(step instanceof ReplaceStep)) return;
        const before = transaction.docs[index];
        // 문서 전체를 갈아 끼우는 변경(내용 다시 불러오기)은 편집이 아니므로 움직이지 않는다.
        if (step.from === 0 && step.to === before.content.size) return;
        if (step.slice.size > 0 && hasImage(step.slice.content)) {
          touched = true;
          step.slice.content.descendants((node) => {
            if (node.type.name === IMAGE) added.add(String(node.attrs.id));
          });
        }
        if (step.to <= step.from) return;
        const back = transaction.mapping.slice(0, index).invert();
        before.nodesBetween(step.from, step.to, (node, pos) => {
          if (node.type.name !== IMAGE || pos < step.from || pos + node.nodeSize > step.to) return;
          touched = true;
          taken.add(String(node.attrs.id));
          const drawn = back.map(pos);
          const dom = removed.length < LEAVE_LIMIT ? view.nodeDOM(drawn) : null;
          if (dom instanceof HTMLElement && dom.isConnected) removed.push({ pos: drawn, dom, box: dom.getBoundingClientRect() });
        });
      });
      // 이 변경으로 새로 들어오는 이미지는 화면에 그려질 때 떠오른다. 붙여넣기, 끌어 놓기, 단추, 실행 취소가 모두 여기를 지난다.
      // 같은 변경에서 빠졌다가 다시 들어오는 이미지(크기 조절, 옮기기)는 새로 들어온 것이 아니다.
      for (const id of added) if (!taken.has(id)) storage.inserted.add(id);
      if (touched) storage.snapshot = { bottom: contentBottom(view.dom), removed };
    };
    editor.on("beforeTransaction", storage.before);
  },

  onDestroy() {
    this.storage.stopFailures?.();
    this.storage.stopFailures = null;
    if (this.storage.before) this.editor.off("beforeTransaction", this.storage.before);
    this.storage.before = null;
    this.storage.snapshot = null;
  },

  onTransaction({ transaction }) {
    const snapshot = this.storage.snapshot;
    this.storage.snapshot = null;
    this.storage.inserted.clear();
    if (!snapshot || !transaction.docChanged) return;
    const { view } = this.editor;
    const root = view.dom;
    const host = root.parentElement;
    const delta = contentBottom(root) - snapshot.bottom;

    // 같은 이미지를 다른 것으로 바꾼 변경(크기 조절)은 지운 것이 아니다. 그 자리에 이미지가 없을 때만 그림을 남긴다.
    const gone = snapshot.removed.filter((item) => transaction.doc.nodeAt(Math.min(transaction.mapping.map(item.pos), transaction.doc.content.size - 1))?.type.name !== IMAGE);
    if (host && gone.length > 0 && !prefersReducedMotion()) for (const item of gone) leaveGhost(host, item.dom, item.box);
    if (Math.abs(delta) < 1) return;

    // 바뀐 글 블록 뒤의 글을 이전 자리에서 미끄러지게 한다. 가장 위의 블록부터다.
    let first: { element: Element; top: number } | null = null;
    const consider = (pos: number): void => {
      const element = blockOf(this.editor, transaction.doc, pos);
      if (!element) return;
      const top = element.getBoundingClientRect().top;
      if (!first || top < first.top) first = { element, top };
    };
    for (const item of snapshot.removed) consider(transaction.mapping.map(item.pos));
    transaction.steps.forEach((step, index) => {
      if (!(step instanceof ReplaceStep) || step.slice.size === 0 || !hasImage(step.slice.content)) return;
      consider(transaction.mapping.slice(index + 1).map(step.from, -1) + 1);
    });
    const start = first as { element: Element; top: number } | null;
    if (!start) return;
    const bottom = (host ?? root).getBoundingClientRect().bottom + Math.max(delta, 0);
    let count = 0;
    for (const element of followers(start.element, root)) {
      if (count >= SLIDE_LIMIT || element.getBoundingClientRect().top > bottom) break;
      slideFrom(element, 0, -delta, SLIDE_MILLISECONDS);
      count += 1;
    }
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          handlePaste(_view, event) {
            const files = pastedImages(event.clipboardData);
            if (files.length === 0 || !editor.isEditable) return false;
            event.preventDefault();
            void addImageFiles(editor, files);
            return true;
          },
        },
      }),
    ];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      let current = imageAttrs(node);
      let unwatch: (() => void) | null = null;
      /** 지금 보여 주는 것이 저장하는 동안의 미리보기인지다. */
      let previewing = false;

      const dom = document.createElement("span");
      dom.className = "pn-image";
      dom.contentEditable = "false";
      dom.setAttribute("role", "img");
      dom.setAttribute("aria-label", t("이미지"));
      const img = document.createElement("img");
      img.alt = "";
      img.draggable = false;
      img.decoding = "async";
      dom.append(img);
      // 고른 이미지의 네 모서리를 끌어 보이는 폭을 바꾼다. 비율은 그대로다.
      const grips = (["nw", "ne", "sw", "se"] as const).map((corner) => {
        const grip = document.createElement("span");
        grip.className = "pn-image-grip";
        grip.dataset.corner = corner;
        grip.setAttribute("aria-hidden", "true");
        dom.append(grip);
        return grip;
      });
      // 끄는 동안 지금 크기를 보여 준다.
      const size = document.createElement("span");
      size.className = "pn-image-size";
      size.setAttribute("aria-hidden", "true");
      dom.append(size);

      const layout = (): void => {
        dom.classList.toggle("folded", current.fold);
        dom.style.setProperty("--pn-image-ratio", String(current.width / current.height));
        if (current.fold) {
          dom.style.width = `${foldWidth(current)}px`;
          dom.style.height = `${FOLD_HEIGHT}px`;
          dom.style.aspectRatio = "auto";
          dom.title = t("눌러서 펼치기");
          return;
        }
        dom.style.width = `${current.w ?? current.width}px`;
        dom.style.height = "";
        dom.style.aspectRatio = `${current.width} / ${current.height}`;
        dom.removeAttribute("title");
      };

      /** 접거나 펼 때 이전 크기에서 새 크기로 이어지게 한다. 뒤의 글은 크기를 따라 밀린다. */
      let morphing: Animation | null = null;
      const morph = (before: DOMRect): void => {
        morphing?.cancel();
        morphing = null;
        if (typeof dom.animate !== "function" || prefersReducedMotion()) return;
        const after = dom.getBoundingClientRect();
        if (Math.abs(after.width - before.width) < 1 && Math.abs(after.height - before.height) < 1) return;
        const opening = !current.fold;
        // 움직이는 동안에는 그림이 상자를 채운다. 비율이 바뀌는 사이에 빈 띠가 보이지 않는다.
        img.style.objectFit = "cover";
        dom.dispatchEvent(new CustomEvent(RESIZE_EVENT, { bubbles: true, detail: true }));
        const animation = dom.animate(
          [
            { width: `${before.width}px`, height: `${before.height}px` },
            { width: `${after.width}px`, height: `${after.height}px` },
          ],
          { duration: FOLD_MILLISECONDS, easing: EASE_SOFT },
        );
        morphing = animation;
        const done = (): void => {
          if (morphing !== animation) return;
          morphing = null;
          img.style.objectFit = "";
          if (opening && dom.isConnected) glideIntoView(dom, this.editor.view.dom.parentElement);
          dom.dispatchEvent(new CustomEvent(RESIZE_EVENT, { bubbles: true, detail: false }));
        };
        animation.finished.then(done, done);
      };

      const show = (src: string, reveal: boolean): void => {
        img.onload = () => {
          dom.dataset.state = "ready";
          if (reveal && typeof img.animate === "function" && !prefersReducedMotion()) {
            img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: EASE_OUT });
          }
        };
        img.onerror = () => {
          dom.dataset.state = "missing";
        };
        img.src = src;
      };

      const load = (): void => {
        unwatch?.();
        unwatch = null;
        const pending = pendingImage(current.id);
        if (pending && !pending.stored) {
          unwatch = watchImage(current.id, load);
          if (pending.preview) {
            previewing = true;
            dom.dataset.state = "loading";
            show(pending.preview, false);
          } else {
            dom.dataset.state = "storing";
          }
          return;
        }
        const src = imageUrl(current.id);
        if (previewing) {
          // 같은 그림이므로 저장된 주소의 것을 다 읽은 뒤에 갈아 끼운다. 그 사이에 깜빡이지 않는다.
          previewing = false;
          const next = new window.Image();
          next.src = src;
          const id = current.id;
          next.decode().then(
            () => {
              if (current.id === id) show(src, false);
            },
            () => {},
          );
          return;
        }
        const reveal = dom.dataset.state === "storing";
        if (!reveal) dom.dataset.state = "loading";
        show(src, reveal);
      };

      layout();
      load();

      /** 끄는 동안 이미지의 아래 끝이 보이도록 본문을 넘긴다. 키울 때 손잡이가 화면 밖으로 나가지 않는다. */
      const keepInView = (): void => {
        const scroller = this.editor.view.dom.parentElement;
        if (!scroller) return;
        const inset = parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0;
        const over = dom.getBoundingClientRect().bottom + RESIZE_MARGIN - (scroller.getBoundingClientRect().bottom - inset);
        if (over > 0) scroller.scrollTop += over;
      };

      const startResize = (event: PointerEvent, grip: HTMLElement, towardRight: boolean): void => {
        if (event.button !== 0 || !this.editor.isEditable) return;
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        const fromX = event.clientX;
        const fromWidth = dom.getBoundingClientRect().width;
        let width = fromWidth;
        const show = (): void => {
          size.textContent = `${Math.round(width)} × ${Math.round((width * current.height) / current.width)} px`;
        };
        show();
        dom.classList.add("resizing");
        dom.dispatchEvent(new CustomEvent(RESIZE_EVENT, { bubbles: true, detail: true }));
        const move = (moved: PointerEvent): void => {
          const by = (moved.clientX - fromX) * (towardRight ? 1 : -1);
          // 제 크기보다 키우지 않는다. 본문 폭과 높이 한도는 스타일이 지키므로 실제로 그려진 폭을 다시 읽는다.
          dom.style.width = `${Math.min(current.width, Math.max(IMAGE_MIN_WIDTH, fromWidth + by))}px`;
          width = dom.getBoundingClientRect().width;
          show();
          keepInView();
        };
        const end = (): void => {
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", end);
          grip.removeEventListener("pointercancel", end);
          dom.classList.remove("resizing");
          const pos = getPos();
          const changed = Math.abs(width - fromWidth) >= 1;
          layout();
          if (changed && typeof pos === "number" && this.editor.isEditable) {
            this.editor.commands.setImageWidth(pos, width >= current.width ? null : width);
          }
          keepInView();
          dom.dispatchEvent(new CustomEvent(RESIZE_EVENT, { bubbles: true, detail: false }));
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", end);
        grip.addEventListener("pointercancel", end);
      };
      for (const grip of grips) {
        const towardRight = grip.dataset.corner === "ne" || grip.dataset.corner === "se";
        grip.addEventListener("pointerdown", (event) => startResize(event, grip, towardRight));
      }

      // 접은 이미지는 누르면 펴진다. 고칠 수 없는 메모에서는 크게 본다.
      // 두 번 누른 것의 둘째 누름은 다루지 않는다. 한 번 누른 일이 두 번 일어나지 않는다.
      let unfoldedAt = -Infinity;
      dom.addEventListener("click", (event) => {
        if (!current.fold || event.button !== 0 || event.detail > 1) return;
        const pos = getPos();
        if (typeof pos !== "number") return;
        if (this.editor.isEditable) {
          unfoldedAt = performance.now();
          this.editor.commands.setImageFold(pos, false);
        } else this.options.onOpen?.(current);
      });
      dom.addEventListener("dblclick", (event) => {
        event.preventDefault();
        // 접은 이미지를 두 번 누른 것은 첫 누름이 이미 펴거나 크게 보았다. 창까지 따로 열지 않는다.
        if (current.fold || performance.now() - unfoldedAt < DOUBLE_CLICK_MILLISECONDS) return;
        this.options.onOpen?.(current);
      });
      dom.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const pos = getPos();
        if (typeof pos === "number") this.options.onMenu?.(pos, current, event.clientX, event.clientY);
      });

      if (this.storage.inserted.has(current.id) && typeof dom.animate === "function" && !prefersReducedMotion()) {
        dom.animate(
          [
            { opacity: 0, transform: "translateY(8px) scale(0.92)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: ENTER_MILLISECONDS, easing: EASE_OUT },
        );
      }

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false;
          const next = imageAttrs(updated);
          const changed = next.id !== current.id;
          const before = next.fold !== current.fold ? dom.getBoundingClientRect() : null;
          current = next;
          layout();
          if (before) morph(before);
          if (changed) {
            previewing = false;
            load();
          }
          return true;
        },
        // 크기를 바꾸는 손잡이를 누른 것은 편집기가 글 고르기로 다루지 않게 한다.
        stopEvent: (event) =>
          event.type === "dblclick" || event.type === "contextmenu" || grips.includes(event.target as HTMLElement),
        ignoreMutation: () => true,
        selectNode: () => dom.classList.add("selected"),
        deselectNode: () => dom.classList.remove("selected"),
        destroy: () => {
          unwatch?.();
          unwatch = null;
          morphing?.cancel();
          morphing = null;
          img.onload = null;
          img.onerror = null;
          // 주소는 그대로 둔다. 지워진 이미지가 사라지는 동안 이 요소를 그대로 보여 준다.
        },
      };
    };
  },
});

/** 선택한 것이 이미지 하나이면 그 위치와 속성을 준다. */
export function selectedImage(state: EditorState): { pos: number; attrs: ImageAttrs } | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== IMAGE) return null;
  return { pos: selection.from, attrs: imageAttrs(selection.node) };
}
