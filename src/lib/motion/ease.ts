/**
 * 움직임 곡선의 원본이다. app.css의 --pn-ease-* 토큰과 같은 값이며, Web Animations처럼
 * CSS 변수를 바로 쓸 수 없는 곳이 가져다 쓴다. 값을 바꿀 때는 app.css의 토큰과 함께 바꾼다.
 */
export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'
export const EASE_SOFT = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const EASE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
