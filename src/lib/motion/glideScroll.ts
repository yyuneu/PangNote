import { prefersReducedMotion, systemPrefersReducedMotion } from './prefersReducedMotion'

/**
 * 부드러운 스크롤이다. 움직임을 줄였으면 바로 옮긴다.
 *
 * Windows의 애니메이션이 꺼져 있으면 브라우저는 `behavior: 'smooth'`를 받아도 바로 옮긴다. 앱에서만 움직임을 켰을 때는
 * 직접 나누어 옮긴다. 그 밖에는 브라우저에 맡긴다.
 */
const DURATION_MILLISECONDS = 320
/** 넣은 값과 읽은 값의 차이가 이보다 크면 사용자가 넘긴 것으로 본다. 브라우저는 스크롤 위치를 화면 픽셀에 맞춘다. 단위는 px다. */
const TOLERANCE = 1.5

interface Position {
  left: number
  top: number
}

/** 요소마다 도는 움직임의 프레임 번호다. 새로 옮기면 앞의 움직임을 멈춘다. */
const running = new WeakMap<Element, number>()

function stop(element: Element): void {
  const frame = running.get(element)
  if (frame !== undefined) cancelAnimationFrame(frame)
  running.delete(element)
}

export function glideTo(element: Element, to: Partial<Position>): void {
  stop(element)
  if (prefersReducedMotion()) {
    element.scrollTo({ ...to, behavior: 'auto' })
    return
  }
  if (!systemPrefersReducedMotion()) {
    element.scrollTo({ ...to, behavior: 'smooth' })
    return
  }
  const from: Position = { left: element.scrollLeft, top: element.scrollTop }
  const clamp = (value: number, max: number): number => Math.max(0, Math.min(value, max))
  const target: Position = {
    left: clamp(to.left ?? from.left, element.scrollWidth - element.clientWidth),
    top: clamp(to.top ?? from.top, element.scrollHeight - element.clientHeight),
  }
  const started = performance.now()
  let written = from
  const step = (now: number): void => {
    running.delete(element)
    const moved = Math.abs(element.scrollLeft - written.left) > TOLERANCE || Math.abs(element.scrollTop - written.top) > TOLERANCE
    if (moved || !element.isConnected) return
    const progress = Math.max(0, Math.min(1, (now - started) / DURATION_MILLISECONDS))
    const eased = 1 - (1 - progress) ** 3
    element.scrollLeft = from.left + (target.left - from.left) * eased
    element.scrollTop = from.top + (target.top - from.top) * eased
    written = { left: element.scrollLeft, top: element.scrollTop }
    if (progress < 1) running.set(element, requestAnimationFrame(step))
  }
  running.set(element, requestAnimationFrame(step))
}

/** 요소가 보일 만큼만 `scroller`를 넘긴다. */
export function glideIntoView(element: Element, scroller: Element | null): void {
  const nearest: ScrollIntoViewOptions = { block: 'nearest', inline: 'nearest' }
  if (!scroller || prefersReducedMotion() || !systemPrefersReducedMotion()) {
    element.scrollIntoView({ ...nearest, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    return
  }
  // 브라우저가 정한 자리를 먼저 구하고 되돌린 뒤, 화면에 그리기 전에 그 자리로 움직이기 시작한다.
  const { scrollLeft, scrollTop } = scroller
  element.scrollIntoView(nearest)
  const target: Position = { left: scroller.scrollLeft, top: scroller.scrollTop }
  scroller.scrollLeft = scrollLeft
  scroller.scrollTop = scrollTop
  glideTo(scroller, target)
}
