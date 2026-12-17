import { flip } from 'svelte/animate'
import { backOut, quintOut } from 'svelte/easing'
import type { AnimationConfig } from 'svelte/animate'
import type { TransitionConfig } from 'svelte/transition'

import { springScaleKeyframes } from './liquidMotion'
import { prefersReducedMotion } from './prefersReducedMotion'
import { EASE_SOFT, EASE_SPRING } from './ease'

/**
 * 화면 요소의 등장과 퇴장이다. Svelte의 전환은 Web Animations API로 실행되므로
 * CSS의 움직임 줄이기 규칙이 적용되지 않는다. 함수마다 직접 확인한다.
 *
 * 곡선은 app.css의 토큰과 맞춘다.
 * - backOut: --pn-ease-spring (끝값을 조금 넘었다가 돌아옴)에 해당. 등장에 쓴다
 * - quintOut: --pn-ease-soft, cubic-bezier(0.22, 1, 0.36, 1)에 해당. 자리 이동과 퇴장에 쓴다
 */

const NONE: TransitionConfig = { duration: 0 }

export interface PopParams {
  /** 아래에서 올라오는 거리다. 음수이면 위에서 내려온다. */
  y?: number
  /** 시작 크기다. */
  scale?: number
  duration?: number
  delay?: number
  /** 크기가 변하는 기준점이다. 메뉴처럼 버튼에서 펼쳐지는 요소는 버튼 쪽 모서리를 준다. */
  origin?: string
}

/**
 * 크기가 변하는 기준점을 요소의 style에 지정한다. 키프레임에는 넣지 않는다.
 *
 * 키프레임에 opacity와 transform 말고 다른 속성이 있으면 Chromium은 그 애니메이션을 합성 스레드에 넘기지 못하고
 * 메인 스레드에서 실행한다. 창들이 화면 프로세스 하나를 함께 쓰므로, 메인 스레드에서 도는 애니메이션은 다른 창이
 * 바쁠 때 끊긴다. `restore`이면 등장이 끝난 뒤 이전 값으로 되돌려 요소의 다른 transform에 영향을 주지 않는다.
 */
function pinOrigin(node: Element, origin: string, restore: boolean): void {
  if (!(node instanceof HTMLElement) && !(node instanceof SVGElement)) return
  // 등장이 끝나기 전에 다시 불리면 처음의 값을 유지한다.
  if (!pinnedOrigins.has(node)) pinnedOrigins.set(node, node.style.transformOrigin)
  node.style.transformOrigin = origin
  if (!restore) return
  node.addEventListener(
    'introend',
    () => {
      node.style.transformOrigin = pinnedOrigins.get(node) ?? ''
      pinnedOrigins.delete(node)
    },
    { once: true },
  )
}

/** 기준점을 지정하기 전의 값이다. 요소가 사라지면 함께 해제된다. */
const pinnedOrigins = new WeakMap<Element, string>()

/** 조금 커지며 나타난다. 메뉴, 대화 상자, 안내 문구, 배지에 쓴다. */
export function popIn(
  node: Element,
  { y = 6, scale = 0.94, duration = 280, delay = 0, origin = 'center' }: PopParams = {},
): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  pinOrigin(node, origin, true)
  return {
    duration,
    delay,
    easing: backOut,
    css: (t, u) =>
      `opacity: ${Math.min(t, 1)}; transform: translateY(${(u * y).toFixed(2)}px) scale(${(scale + (1 - scale) * t).toFixed(4)})`,
  }
}

/** 작아지며 사라진다. popIn보다 짧게 끝난다. */
export function popOut(
  node: Element,
  { y = 4, scale = 0.96, duration = 160, origin = 'center' }: PopParams = {},
): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  // 사라진 요소는 DOM에서 빠지므로 기준점을 되돌리지 않는다.
  pinOrigin(node, origin, false)
  return {
    duration,
    easing: quintOut,
    css: (t, u) =>
      `opacity: ${t}; transform: translateY(${(u * y).toFixed(2)}px) scale(${(scale + (1 - scale) * t).toFixed(4)})`,
  }
}

/** 아래에서 떠오른다. 편집 영역처럼 넓은 요소에 쓴다. 넓은 면적에 blur는 비싸므로 쓰지 않는다. */
export function riseIn(
  _node: Element,
  { y = 10, duration = 360, delay = 0 }: { y?: number; duration?: number; delay?: number } = {},
): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  return {
    duration,
    delay,
    easing: quintOut,
    css: (t, u) => `opacity: ${t}; transform: translateY(${(u * y).toFixed(2)}px)`,
  }
}

/**
 * 위치를 바꾸지 않고 나타난다. 클릭에 대한 응답으로 바뀌는 내용에 쓴다.
 * 내용이 아래에서 올라오면 글씨가 밀려 보이고, 고를 때마다 버벅이는 느낌을 준다.
 */
export function fadeIn(_node: Element, { duration = 140 }: { duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  return { duration, easing: quintOut, css: (t) => `opacity: ${t}` }
}

/**
 * 높이가 0에서 제 높이로 펼쳐진다. 접었다 펴는 영역에 쓴다. 안의 내용은 그 자리에 그대로 있고 잘린 부분이 드러난다.
 */
export function expand(node: Element, { duration = 280 }: { duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  const height = (node as HTMLElement).offsetHeight
  return {
    duration,
    easing: quintOut,
    css: (t) => `overflow: hidden; height: ${(t * height).toFixed(1)}px; opacity: ${Math.min(1, t * 1.6).toFixed(3)}`,
  }
}

/** 투명도만 바뀐다. 화면 전체를 덮는 막처럼 넓은 요소의 등장과 퇴장에 쓴다. */
export function fadeSoft(_node: Element, { duration = 180 }: { duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  return { duration, easing: quintOut, css: (t) => `opacity: ${t}` }
}

/** 목록 항목이 자리를 옮기는 시간이다. 선택 표시가 항목을 따라가는 시간(slidingIndicator)과 같다. 단위는 밀리초다. */
export const LIST_MOVE_DURATION = 420

/**
 * 목록 항목의 자리 이동이다. 저장 뒤 순서가 바뀌거나 항목이 추가·삭제될 때 미끄러지듯 옮긴다.
 * 이동 전후가 모두 화면 밖인 항목은 애니메이션을 만들지 않는다. 긴 목록에서 보이지 않는 항목에
 * 레이어가 생기지 않게 하기 위함이다.
 */
export function listFlip(node: Element, fromTo: { from: DOMRect; to: DOMRect }): AnimationConfig {
  const offscreen = (rect: DOMRect) => rect.bottom < 0 || rect.top > window.innerHeight
  // 끌어서 놓은 항목들은 이미 새 자리에 그려져 있다(dragReorder). 다시 옮기지 않는다.
  const dropped = node.closest('[data-reordering]') !== null
  if (dropped || prefersReducedMotion() || (offscreen(fromTo.from) && offscreen(fromTo.to))) {
    return { duration: 0 }
  }
  return flip(node, fromTo, { duration: LIST_MOVE_DURATION, easing: quintOut })
}

/**
 * 자리가 바뀐 요소를 이전 자리에서 새 자리로 미끄러지게 한다. 이미 새 자리에 그려진 요소에 쓴다.
 * 체크박스가 생겨 본문 글자가 옆으로 밀릴 때 글자의 자리가 한 번에 바뀌어 보이지 않게 한다.
 */
export function slideFrom(element: Element | null | undefined, dx: number, dy = 0, duration = 280): void {
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) return
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
  element.animate(
    [{ transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` }, { transform: 'none' }],
    { duration, easing: EASE_SOFT },
  )
}

/**
 * 선을 가운데에서 양옆으로 긋는다. 구분선을 새로 넣었을 때 쓴다.
 * 길이는 끝값을 넘었다가 돌아오는 곡선으로 늘고, 투명도는 부드러운 곡선으로 바뀐다(색과 투명도에 넘치는 곡선을 쓰면 깜빡인다).
 */
export function drawLine(element: Element | null | undefined, delay = 0): void {
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) return
  element.animate([{ transform: 'scaleX(0.08)' }, { transform: 'scaleX(1)' }], {
    duration: 560,
    delay,
    fill: 'backwards',
    easing: EASE_SPRING,
  })
  element.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 240,
    delay,
    fill: 'backwards',
    easing: EASE_SOFT,
  })
}

/** 화면에서의 선의 자리와 크기다. */
export interface LineBox {
  left: number
  top: number
  width: number
  height: number
}

/**
 * 지워진 선이 가운데로 줄어들며 사라진다. 선은 이미 문서에서 빠졌으므로 같은 자리에 같은 모양의 그림을 잠깐 올린다.
 * `host`는 그림을 붙일 곳이고 `rect`는 지워지기 전 선의 화면 위치다. 끝나면 그림을 치운다.
 */
export function eraseLine(host: HTMLElement, rect: LineBox, color: string): void {
  if (typeof host.animate !== 'function' || prefersReducedMotion()) return
  const ghost = document.createElement('div')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = `position:absolute;left:0;top:0;width:${rect.width}px;height:${rect.height}px;border-radius:999px;background:${color};pointer-events:none;`
  host.append(ghost)
  // 붙인 곳의 기준 위치를 모르므로 붙인 뒤의 자리를 재어 원래 선의 자리로 옮긴다.
  const origin = ghost.getBoundingClientRect()
  const place = `translate(${(rect.left - origin.left).toFixed(1)}px, ${(rect.top - origin.top).toFixed(1)}px)`
  const animation = ghost.animate(
    [
      { transform: `${place} scaleX(1)`, opacity: 1 },
      { transform: `${place} scaleX(0.08)`, opacity: 0 },
    ],
    { duration: 220, easing: EASE_SOFT, fill: 'forwards' },
  )
  const remove = () => ghost.remove()
  animation.finished.then(remove, remove)
}

/**
 * 켜졌을 때 스프링 곡선으로 커졌다가 돌아오는 반응이다. liquidMotion의 springScaleKeyframes를 쓴다.
 * 즐겨찾기 별, 핀, 체크박스처럼 켜고 끄는 요소에 쓴다. 끝나면 스타일이 남지 않는다.
 * 누르는 영역을 그대로 두고 그림만 움직이려면 그림을 그리는 의사 요소를 `pseudo`로 넘긴다.
 */
export function springPop(element: Element | null | undefined, from = 0.5, pseudo?: string): void {
  // 애니메이션을 지원하지 않는 환경(테스트의 jsdom)에서는 건너뛴다
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) return
  element.animate(springScaleKeyframes(from, 1, 6.5, 0.78), { duration: 520, easing: 'linear', pseudoElement: pseudo })
}
