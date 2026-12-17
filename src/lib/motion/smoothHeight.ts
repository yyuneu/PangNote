import { prefersReducedMotion } from './prefersReducedMotion'
import { EASE_SOFT } from './ease'

/** 높이가 바뀌는 시간과 곡선이다. 펼침(expand)과 같은 느낌이 되도록 맞춘다. */
const DURATION = 280
const EASING = EASE_SOFT

/**
 * 안의 내용이 늘거나 줄면 요소의 높이가 한 번에 바뀌지 않고 미끄러지듯 따라간다.
 *
 * 첫째 자식의 높이를 지켜본다. 크기를 잰 뒤 그리기 전에 애니메이션을 걸므로 새 높이가 한 프레임 먼저 보이지 않는다.
 * 움직이는 도중에 또 바뀌면 지금 보이는 높이에서 이어 간다. 움직이지 않을 때는 아무것도 계산하지 않는다.
 */
export function smoothHeight(node: HTMLElement): { destroy: () => void } {
  const inner = node.firstElementChild
  if (!(inner instanceof HTMLElement) || typeof ResizeObserver === 'undefined') return { destroy: () => {} }
  let height = inner.offsetHeight
  let running: Animation | null = null
  const observer = new ResizeObserver(() => {
    const next = inner.offsetHeight
    if (Math.abs(next - height) < 0.5) return
    const from = running ? node.getBoundingClientRect().height : height
    height = next
    running?.cancel()
    running = null
    if (prefersReducedMotion() || typeof node.animate !== 'function') return
    const animation = node.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${next}px`, overflow: 'hidden' }], {
      duration: DURATION,
      easing: EASING,
    })
    running = animation
    const done = (): void => {
      if (running === animation) running = null
    }
    animation.finished.then(done, done)
  })
  observer.observe(inner)
  return {
    destroy() {
      observer.disconnect()
      running?.cancel()
    },
  }
}
