import { prefersReducedMotion } from './prefersReducedMotion'

/** 등장 애니메이션을 주는 최대 항목 수다. 긴 목록에서 뒤쪽 항목까지 애니메이션을 만들지 않는다. */
export const ENTER_LIMIT = 10
/** 항목 사이의 등장 간격이다. 기준 지시의 60ms를 따른다. */
const STAGGER_MILLISECONDS = 60

const EASE_SOFT = 'cubic-bezier(0.22, 1, 0.36, 1)'

const KEYFRAMES = {
  // 아래에서 떠오른다. 기준 지시의 rise에서 blur를 뺐다. 항목마다 blur를 그리면 저사양 PC에서 느려진다
  rise: { opacity: 0, transform: 'translateY(12px)' },
  // 왼쪽에서 밀려 들어온다 (기준 지시의 slide-right)
  'slide-right': { opacity: 0, transform: 'translateX(-26px)' },
} satisfies Record<string, Keyframe>

export interface EnterOptions {
  index: number
  kind?: keyof typeof KEYFRAMES
  /** 첫 항목이 나타나기 전의 지연이다. */
  baseDelay?: number
}

/**
 * 요소가 처음 DOM에 붙을 때 한 번 등장 애니메이션을 준다.
 *
 * CSS 클래스로 주면 목록 순서가 바뀔 때 클래스가 다시 붙어 이미 있던 항목이 다시 등장할 수 있다.
 * 붙는 순간에만 Web Animations API로 실행하여 이를 막는다. fill은 backwards라 끝난 뒤 스타일이 남지 않는다.
 * CSS의 움직임 줄이기 규칙은 Web Animations API에 적용되지 않으므로 직접 확인한다.
 */
export function enter(node: HTMLElement, options: EnterOptions): void {
  const { index, kind = 'rise', baseDelay = 0 } = options
  if (index >= ENTER_LIMIT || prefersReducedMotion()) {
    return
  }
  node.animate([KEYFRAMES[kind], {}], {
    duration: 600,
    delay: baseDelay + index * STAGGER_MILLISECONDS,
    easing: EASE_SOFT,
    fill: 'backwards',
  })
}
