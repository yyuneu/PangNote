import { springPop } from './transitions'

/**
 * 켜고 끄는 버튼(aria-pressed)을 눌러 켜지면 아이콘이 스프링 곡선으로 커졌다가 돌아온다. 꺼질 때는 움직이지 않는다.
 * 눌린 상태는 클릭 처리 뒤에 바뀌므로 다음 프레임에 확인한다.
 */
export function pressPop(node: HTMLElement) {
  let frame = 0

  function onClick(): void {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (node.getAttribute('aria-pressed') === 'true') {
        springPop(node.querySelector('svg'), 0.6)
      }
    })
  }

  node.addEventListener('click', onClick)
  return {
    destroy(): void {
      cancelAnimationFrame(frame)
      node.removeEventListener('click', onClick)
    },
  }
}
