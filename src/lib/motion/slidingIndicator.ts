import { LIQUID_ORIGIN, liquidKeyframes, type IndicatorBox } from './liquidMotion'
import { prefersReducedMotion } from './prefersReducedMotion'
import { EASE_SOFT } from './ease'

/**
 * horizontal: 가로 위치와 폭 일치 (탭)
 * both: 가로·세로 위치만 일치 (크기가 같은 항목). indicator의 크기는 CSS로 정한다
 * box: 위치와 크기 모두 일치 (높이가 내용에 따라 정해지는 목록 항목). 폭과 높이를 선택이 바뀔 때 한 번 바로 지정
 */
export type IndicatorAxis = 'horizontal' | 'both' | 'box'

/**
 * select: 선택 변경. liquidKeyframes로 늘어났다 붙는다
 * follow: 선택은 그대로이고 항목의 자리가 바뀜(목록 순서 변경). 항목의 자리 이동과 같은 시간·곡선으로 따라간다
 * instant: 크기 변화(resize, 폰트 로드). 즉시 반영
 */
export type PlaceMode = 'select' | 'follow' | 'instant'

const SCROLL_PADDING = 24
const MOVE_DURATION_MILLISECONDS = 640
// 목록 항목의 자리 이동(listFlip)과 같은 시간·곡선
const FOLLOW_DURATION_MILLISECONDS = 420
const FOLLOW_EASING = EASE_SOFT

const isSameBox = (first: IndicatorBox, second: IndicatorBox): boolean =>
  first.left === second.left &&
  first.top === second.top &&
  first.width === second.width &&
  first.height === second.height

/**
 * 그룹 안에서 선택된 항목 위로 indicator를 옮긴다. 기준 코드의 `useSlidingIndicator`를 Svelte용으로 옮긴 것이다.
 *
 * 생명주기 대응
 * - mount: 생성자. 그룹과 indicator가 DOM에 붙은 뒤 만든다
 * - 선택 변경: `place(selector, 'select')`. liquidKeyframes로 애니메이션
 * - 목록 순서 변경: `place(selector, 'follow')`. 항목의 자리 이동을 따라간다
 * - resize, 글꼴 로드: `place(selector, 'instant')`. 즉시 반영
 * - 해제: `destroy()`
 *
 * 메모리: 진행 중인 Animation은 하나만 둔다. 새 이동이 시작되면 이전 것을 취소한다.
 * 상시 will-change를 두지 않는다. 브라우저는 애니메이션 동안에만 별도 레이어를 만든다.
 */
export class SlidingIndicator {
  // 마지막으로 배치한 위치. 숨김 상태면 null
  private placedBox: IndicatorBox | null = null
  private motion: Animation | null = null
  private selector: string | null = null
  private readonly observer: ResizeObserver
  private active = true

  constructor(
    private readonly group: HTMLElement,
    private readonly indicator: HTMLElement,
    private readonly axis: IndicatorAxis,
  ) {
    this.observer = new ResizeObserver(() => this.replace())
    // border-box 기준: 반응형 전환으로 padding만 바뀌면 content-box 크기가 그대로인 경우 존재
    this.observer.observe(group, { box: 'border-box' })
    // 웹폰트 로드로 항목 크기만 바뀌고 그룹 크기는 그대로인 경우 대비. 로드 후 한 번 재배치
    void document.fonts.ready.then(() => this.replace())
  }

  /** 선택된 항목을 가리키는 선택자로 indicator를 배치한다. */
  place(selector: string | null, mode: PlaceMode): void {
    this.selector = selector
    if (!this.active) {
      return
    }
    const { group, indicator, axis } = this
    const button = selector === null ? null : group.querySelector<HTMLElement>(selector)
    if (button === null) {
      this.motion?.cancel()
      this.motion = null
      this.placedBox = null
      indicator.style.opacity = '0'
      indicator.style.scale = axis === 'both' ? '0.4' : ''
      return
    }

    const target = this.measureTarget(button)
    const previous = this.placedBox
    if (previous !== null && isSameBox(previous, target)) {
      return
    }

    // 애니메이션 도중이면 지금 보이는 위치에서 이어서 이동
    const start = this.motion?.playState === 'running' ? this.measureVisible() : previous
    this.motion?.cancel()
    this.motion = null
    this.placedBox = target

    indicator.style.opacity = '1'
    indicator.style.transform = `translate(${target.left}px, ${target.top}px)`
    if (axis === 'horizontal') {
      indicator.style.width = `${target.width}px`
      if (group.scrollWidth > group.clientWidth) {
        group.scrollTo({ left: button.offsetLeft - SCROLL_PADDING, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
    } else if (axis === 'box') {
      indicator.style.width = `${target.width}px`
      indicator.style.height = `${target.height}px`
    } else {
      indicator.style.scale = '1'
    }

    const canAnimate =
      mode !== 'instant' &&
      start !== null &&
      start.width > 0 &&
      start.height > 0 &&
      target.width > 0 &&
      target.height > 0 &&
      !prefersReducedMotion()
    if (canAnimate) {
      // 키프레임이 가정하는 기준점이다. 키프레임에 넣지 않고 여기서 지정해야 합성 스레드에서 실행된다.
      indicator.style.transformOrigin = mode === 'select' ? LIQUID_ORIGIN : FOLLOW_ORIGIN
      const motion =
        mode === 'select'
          ? indicator.animate(liquidKeyframes(start, target), {
              duration: MOVE_DURATION_MILLISECONDS,
              easing: 'linear',
            })
          : indicator.animate(followKeyframes(start, target), {
              duration: FOLLOW_DURATION_MILLISECONDS,
              easing: FOLLOW_EASING,
            })
      // 끝난 애니메이션의 참조를 놓아 바로 해제되게 한다
      motion.onfinish = () => {
        if (this.motion === motion) {
          this.motion = null
        }
      }
      this.motion = motion
    }
  }

  destroy(): void {
    this.active = false
    this.observer.disconnect()
    this.motion?.cancel()
    this.motion = null
  }

  // 크기 변화(resize, 폰트 로드)는 즉시 반영
  private replace(): void {
    if (this.active) {
      this.place(this.selector, 'instant')
    }
  }

  private measureTarget(button: HTMLElement): IndicatorBox {
    const { axis, indicator } = this
    const { left, top } = this.offsetInGroup(button)
    if (axis === 'box') {
      return { left, top, width: button.offsetWidth, height: button.offsetHeight }
    }
    return {
      left,
      top: axis === 'horizontal' ? 0 : top,
      width: axis === 'horizontal' ? button.offsetWidth : indicator.offsetWidth,
      height: indicator.offsetHeight,
    }
  }

  /**
   * 그룹을 기준으로 한 항목의 자리다. 항목과 그룹 사이에 위치를 잡는 요소(예: `position: relative`인 줄)가 있으면
   * `offsetLeft`는 그 요소를 기준으로 하므로, 그룹에 닿을 때까지 거슬러 올라가며 더한다.
   */
  private offsetInGroup(button: HTMLElement): { left: number; top: number } {
    let left = 0
    let top = 0
    let node: HTMLElement | null = button
    while (node !== null && node !== this.group) {
      left += node.offsetLeft
      top += node.offsetTop
      node = node.offsetParent as HTMLElement | null
    }
    // 그룹이 기준 요소가 아니면 항목과 indicator가 같은 기준을 쓴다고 본다
    return node === null ? { left: button.offsetLeft, top: button.offsetTop } : { left, top }
  }

  // 애니메이션 도중의 현재 위치. 이동 중 다시 선택하면 그 위치에서 이어서 이동
  private measureVisible(): IndicatorBox {
    const { group, indicator } = this
    const bounds = indicator.getBoundingClientRect()
    const groupBounds = group.getBoundingClientRect()
    return {
      left: bounds.left - groupBounds.left - group.clientLeft + group.scrollLeft - indicator.offsetLeft,
      top: bounds.top - groupBounds.top - group.clientTop + group.scrollTop - indicator.offsetTop,
      width: bounds.width,
      height: bounds.height,
    }
  }
}

/** `followKeyframes`가 가정하는 기준점이다. */
const FOLLOW_ORIGIN = '0 0'

/** 이전 자리에서 새 자리로 그대로 옮겨 가는 키프레임이다. 늘어나지 않는다. transform만 바꾼다. */
const followKeyframes = (from: IndicatorBox, to: IndicatorBox): Keyframe[] => [
  {
    transform: `translate(${from.left.toFixed(2)}px, ${from.top.toFixed(2)}px) scale(${(from.width / to.width).toFixed(4)}, ${(from.height / to.height).toFixed(4)})`,
  },
  { transform: `translate(${to.left}px, ${to.top}px)` },
]
