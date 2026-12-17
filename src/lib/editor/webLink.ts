import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/**
 * 웹 링크를 누르면 열고, 마우스를 올리면 주소를 보여 준다. 링크 자체는 StarterKit의 링크 마크다.
 *
 * WebView 안에서 주소로 이동하지 않는다. 누른 주소를 화면에 넘기고, 화면은 Rust를 거쳐 기본 브라우저로 연다.
 * 문서를 바꾸지 않으므로 저장이 일어나지 않는다.
 */
export interface WebLinkOptions {
  /** 링크를 눌렀을 때 부른다. `href`는 문서에 적힌 그대로다. */
  onOpen: ((href: string) => void) | null;
  /** 마우스를 올린 링크가 바뀌면 부른다. 링크에서 벗어나거나 누르거나 글이 바뀌면 `null`이다. */
  onHover: ((link: HTMLAnchorElement | null) => void) | null;
}

/**
 * 기본 브라우저로 열 주소를 표준 형식으로 바꾼다. 한글과 공백은 퍼센트 인코딩으로 바뀐다.
 * `http`와 `https`가 아니거나 주소로 읽을 수 없으면 `null`이다. 실제로 열 때는 Rust가 다시 검사한다.
 */
export function webUrl(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function linkAt(root: HTMLElement, target: EventTarget | null): HTMLAnchorElement | null {
  const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  const link = element?.closest<HTMLAnchorElement>("a[href]") ?? null;
  return link && root.contains(link) ? link : null;
}

export const WebLink = Extension.create<WebLinkOptions>({
  name: "webLink",

  addOptions() {
    return { onOpen: null, onHover: null };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    let hovered: HTMLAnchorElement | null = null;
    const hover = (link: HTMLAnchorElement | null): void => {
      if (link === hovered) return;
      hovered = link;
      options.onHover?.(link);
    };

    return [
      new Plugin({
        key: new PluginKey("webLink"),
        props: {
          // 끌어서 글을 고르면 ProseMirror가 부르지 않는다. 그래서 링크의 글자를 골라도 열리지 않는다.
          handleClick(view, _pos, event) {
            // Shift를 누른 클릭은 선택을 늘린다.
            if (event.button !== 0 || event.shiftKey || !options.onOpen) return false;
            const href = linkAt(view.dom, event.target)?.getAttribute("href");
            if (!href) return false;
            options.onOpen(href);
            return true;
          },
          handleDOMEvents: {
            mouseover(view, event) {
              // 단추를 누른 채 지나가면 글을 고르는 중이다.
              hover(event.buttons === 0 ? linkAt(view.dom, event.target) : null);
              return false;
            },
            mouseleave() {
              hover(null);
              return false;
            },
            mousedown() {
              hover(null);
              return false;
            },
            // 편집이 꺼진 본문에서는 브라우저가 링크의 주소로 화면을 옮긴다. 여는 일은 handleClick이 맡는다.
            click(view, event) {
              if (linkAt(view.dom, event.target)) event.preventDefault();
              return false;
            },
            // 가운데 단추로 누르면 WebView가 새 창을 열려고 한다.
            auxclick(view, event) {
              if (linkAt(view.dom, event.target)) event.preventDefault();
              return false;
            },
          },
        },
        view: () => ({
          update(view, previous) {
            if (hovered && !view.state.doc.eq(previous.doc)) hover(null);
          },
          destroy: () => hover(null),
        }),
      }),
    ];
  },
});
