// indicator의 위치와 크기 (그룹 요소 기준)
export interface IndicatorBox {
  left: number
  top: number
  width: number
  height: number
}

interface Span {
  start: number
  length: number
}

// 키프레임 수. 키프레임 사이는 브라우저가 보간
const SAMPLE_COUNT = 24

// 진행 방향 edge의 stiffness. 클수록 빠른 도착
const LEAD_STIFFNESS = 10
const LEAD_DAMPING = 1
// 반대쪽 edge의 stiffness와 damping. damping < 1이면 overshoot 후 복귀
const TRAIL_STIFFNESS = 6.5
const TRAIL_DAMPING = 0.78

// 진행 방향 최대 늘어남 (원래 길이의 배수)과 그때의 수직 방향 수축 비율
const MAX_STRETCH = 1.9
const MAX_SQUASH = 0.14

// 감쇠 스프링의 진행도 (time 0 → 1에서 0 → 1). overshoot는 damping이 1 미만일 때만 발생
export const springProgress = (time: number, stiffness: number, damping: number): number => {
  if (damping >= 1) {
    return 1 - (1 + stiffness * time) * Math.exp(-stiffness * time)
  }
  const decay = damping * stiffness
  const frequency = stiffness * Math.sqrt(1 - damping ** 2)
  return 1 - Math.exp(-decay * time) * (Math.cos(frequency * time) + (decay / frequency) * Math.sin(frequency * time))
}

// from → to로 스프링처럼 변하는 scale 키프레임. 마지막 값은 to와 동일
export const springScaleKeyframes = (from: number, to: number, stiffness: number, damping: number): Keyframe[] => {
  const frames = Array.from({ length: SAMPLE_COUNT }, (_, index): Keyframe => {
    const value = from + (to - from) * springProgress(index / SAMPLE_COUNT, stiffness, damping)
    return { scale: value.toFixed(4) }
  })
  return [...frames, { scale: String(to) }]
}

// 한 축의 time 시점 위치와 길이. 진행 방향 edge가 먼저 이동하고 반대쪽 edge가 뒤따라 그 사이가 늘어남
const spanAt = (from: Span, to: Span, time: number): Span => {
  const lead = springProgress(time, LEAD_STIFFNESS, LEAD_DAMPING)
  const trail = springProgress(time, TRAIL_STIFFNESS, TRAIL_DAMPING)
  const direction = Math.sign(to.start + to.length / 2 - (from.start + from.length / 2))
  const fromEnd = from.start + from.length
  const toEnd = to.start + to.length

  let start = from.start + (to.start - from.start) * (direction > 0 ? trail : lead)
  let end = fromEnd + (toEnd - fromEnd) * (direction < 0 ? trail : lead)

  const maxLength = Math.max(from.length, to.length) * MAX_STRETCH
  if (end - start > maxLength) {
    if (direction > 0) {
      start = end - maxLength
    } else {
      end = start + maxLength
    }
  }
  return { start, length: end - start }
}

// 다른 축이 늘어난 비율만큼 이 축을 중심 기준으로 수축
const squash = (span: Span, otherLength: number, otherRestLength: number): Span => {
  const extra = Math.min(Math.max(otherLength / otherRestLength - 1, 0), MAX_STRETCH - 1) / (MAX_STRETCH - 1)
  const length = span.length * (1 - MAX_SQUASH * extra)
  return { start: span.start + (span.length - length) / 2, length }
}

// to 위치의 요소를 주어진 span 모양으로 보이게 하는 transform. transform-origin은 center 기준
const transformOf = (horizontal: Span, vertical: Span, to: IndicatorBox): string => {
  const translateX = horizontal.start + (horizontal.length - to.width) / 2
  const translateY = vertical.start + (vertical.length - to.height) / 2
  const scaleX = horizontal.length / to.width
  const scaleY = vertical.length / to.height
  return `translate(${translateX.toFixed(2)}px, ${translateY.toFixed(2)}px) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`
}

/** `liquidKeyframes`가 가정하는 기준점이다. 애니메이션을 실행하기 전에 요소의 style에 지정한다. */
export const LIQUID_ORIGIN = 'center'

// from → to로 늘어났다 붙는 이동의 키프레임이다. transform만 바꾸므로 합성 스레드에서 실행된다.
// 기준점은 키프레임에 넣지 않는다. 넣으면 메인 스레드에서 실행된다. 실행하는 쪽이 LIQUID_ORIGIN을 지정한다.
export const liquidKeyframes = (from: IndicatorBox, to: IndicatorBox): Keyframe[] => {
  const fromHorizontal: Span = { start: from.left, length: from.width }
  const fromVertical: Span = { start: from.top, length: from.height }
  const toHorizontal: Span = { start: to.left, length: to.width }
  const toVertical: Span = { start: to.top, length: to.height }

  const frames = Array.from({ length: SAMPLE_COUNT }, (_, index): Keyframe => {
    const time = index / SAMPLE_COUNT
    const lead = springProgress(time, LEAD_STIFFNESS, LEAD_DAMPING)
    const horizontal = spanAt(fromHorizontal, toHorizontal, time)
    const vertical = spanAt(fromVertical, toVertical, time)
    const restWidth = from.width + (to.width - from.width) * lead
    const restHeight = from.height + (to.height - from.height) * lead
    return {
      transform: transformOf(
        squash(horizontal, vertical.length, restHeight),
        squash(vertical, horizontal.length, restWidth),
        to,
      ),
    }
  })

  return [...frames, { transform: transformOf(toHorizontal, toVertical, to) }]
}
