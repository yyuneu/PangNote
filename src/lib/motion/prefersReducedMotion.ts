const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

// 운영체제의 reduced-motion 설정 여부
export const systemPrefersReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches

// 모션 축소 여부. 앱 설정(data-motion="reduced")에서 켰거나 운영체제에서 켠 경우
export const prefersReducedMotion = (): boolean =>
  document.documentElement.dataset.motion === 'reduced' || systemPrefersReducedMotion()
