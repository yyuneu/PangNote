import { flip } from 'svelte/animate'
import { backOut, quintOut } from 'svelte/easing'
import type { AnimationConfig } from 'svelte/animate'
import type { TransitionConfig } from 'svelte/transition'

import { springScaleKeyframes } from './liquidMotion'
import { prefersReducedMotion } from './prefersReducedMotion'

/**
 * 화면 요소의 등장과 퇴장이다. Svelte의 전환은 Web Animations API로 실행되므로
 * CSS의 움직임 줄이기 규칙이 적용되지 않는다. 함수마다 직접 확인한다.
 *
 * 곡선은 app.css의 토큰과 맞춘다.
 * - backOut: --pn-ease-spring (살짝 넘쳤다 돌아옴)에 해당. 등장에 쓴다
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

/** 살짝 커지며 나타난다. 메뉴, 대화 상자, 안내 문구, 배지에 쓴다. */
export function popIn(
  _node: Element,
  { y = 6, scale = 0.94, duration = 280, delay = 0, origin = 'center' }: PopParams = {},
): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  return {
    duration,
    delay,
    easing: backOut,
    css: (t, u) =>
      `opacity: ${Math.min(t, 1)}; transform-origin: ${origin}; transform: translateY(${(u * y).toFixed(2)}px) scale(${(scale + (1 - scale) * t).toFixed(4)})`,
  }
}

/** 작아지며 사라진다. popIn보다 짧게 끝난다. */
export function popOut(
  _node: Element,
  { y = 4, scale = 0.96, duration = 160, origin = 'center' }: PopParams = {},
): TransitionConfig {
  if (prefersReducedMotion()) return NONE
  return {
    duration,
    easing: quintOut,
    css: (t, u) =>
      `opacity: ${t}; transform-origin: ${origin}; transform: translateY(${(u * y).toFixed(2)}px) scale(${(scale + (1 - scale) * t).toFixed(4)})`,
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

/** 주변 요소의 자리 이동과 같은 시간이다. 기준 지시의 420ms, --pn-ease-soft를 따른다. */
export const LIST_MOVE_DURATION = 420

/**
 * 목록 항목의 자리 이동이다. 저장 뒤 순서가 바뀌거나 항목이 추가·삭제될 때 미끄러지듯 옮긴다.
 * 이동 전후가 모두 화면 밖인 항목은 애니메이션을 만들지 않는다. 긴 목록에서 보이지 않는 항목에
 * 레이어가 생기지 않게 하기 위함이다.
 */
export function listFlip(node: Element, fromTo: { from: DOMRect; to: DOMRect }): AnimationConfig {
  const offscreen = (rect: DOMRect) => rect.bottom < 0 || rect.top > window.innerHeight
  if (prefersReducedMotion() || (offscreen(fromTo.from) && offscreen(fromTo.to))) {
    return { duration: 0 }
  }
  return flip(node, fromTo, { duration: LIST_MOVE_DURATION, easing: quintOut })
}

/**
 * 자리가 바뀐 요소를 이전 자리에서 새 자리로 미끄러지게 한다. 이미 새 자리에 그려진 요소에 쓴다.
 * 체크박스가 생겨 본문 글자가 옆으로 밀릴 때 글자가 툭 튀지 않게 한다.
 */
export function slideFrom(element: Element | null | undefined, dx: number, dy = 0): void {
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) return
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
  element.animate(
    [{ transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` }, { transform: 'none' }],
    { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  )
}

/**
 * 켜졌을 때 통통 튀는 반응이다. 기준 지시의 springScaleKeyframes를 쓴다.
 * 즐겨찾기 별, 핀, 체크박스처럼 켜고 끄는 요소에 쓴다. 끝나면 스타일이 남지 않는다.
 */
export function springPop(element: Element | null | undefined, from = 0.5): void {
  // 애니메이션을 지원하지 않는 환경(테스트의 jsdom)에서는 건너뛴다
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) return
  element.animate(springScaleKeyframes(from, 1, 6.5, 0.78), { duration: 520, easing: 'linear' })
}
