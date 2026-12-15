const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

// 운영체제에서 동작 줄이기를 켰는지 여부다
export const systemPrefersReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches

// 움직임을 줄일지 여부다. 앱 설정(data-motion="reduced")이나 운영체제에서 켰으면 참이다
export const prefersReducedMotion = (): boolean =>
  document.documentElement.dataset.motion === 'reduced' || systemPrefersReducedMotion()
