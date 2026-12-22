const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

// 운영체제에서 동작 줄이기를 켰는지 여부다
export const systemPrefersReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches

// 운영체제의 동작 줄이기가 바뀌면 부른다
export const onSystemMotionChange = (listener: () => void): void =>
  window.matchMedia(REDUCED_MOTION_QUERY).addEventListener('change', listener)

// 움직임을 줄일지 여부다. 앱 설정을 반영한 data-motion을 보고, 아직 없으면 운영체제를 따른다(preference.ts)
export const prefersReducedMotion = (): boolean => {
  const motion = document.documentElement.dataset.motion
  return motion === undefined ? systemPrefersReducedMotion() : motion === 'reduced'
}
