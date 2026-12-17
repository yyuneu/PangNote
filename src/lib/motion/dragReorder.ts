import { tick } from 'svelte'

import { prefersReducedMotion } from './prefersReducedMotion'

/**
 * 목록의 항목을 끌어서 순서를 바꾼다. 라이브러리 없이 포인터 이벤트로 처리한다.
 *
 * 끄는 동안에는 DOM의 순서를 바꾸지 않는다. 끄는 항목은 포인터를 따라가고, 지나간 항목은 그 높이만큼 비켜 선다.
 * 모두 `translate`만 바꾸므로 배치를 다시 계산하지 않는다.
 *
 * 움직임은 항목마다 둔 스프링 하나로 계산한다. 정해진 시간의 전환을 쓰면 움직이던 중에 갈 곳이 바뀔 때마다 속도가
 * 0에서 다시 시작해 끊겨 보인다. 스프링은 속도를 이어받으므로 빠르게 오르내려도 물처럼 이어지고, 놓은 항목은 손을
 * 떼던 속도로 자리에 들어간다. 화면마다 한 번만 쓰고, 모두 멈추면 계산도 멈춘다.
 *
 * 놓으면 새 순서를 바로 알린다. 목록이 새 순서로 다시 그려지면 자리가 바뀐 만큼 스프링의 값을 옮겨, 보이는 자리는
 * 그대로 두고 남은 거리를 마저 움직인다. 다 들어가기를 기다리지 않고 이어서 끌 수 있다.
 *
 * 항목은 `data-reorder-id`에 ID를 둔다. 항목 안에서 끌기를 시작하지 않을 요소(버튼 등)에는 `data-no-drag`를 둔다.
 * 목록에는 끌기 시작해서 모두 멈출 때까지 `data-reordering`이, 끄는 항목에는 놓을 때까지 `data-dragging`이 붙는다.
 * 놓은 뒤 멈출 때까지 목록과 그 항목에는 `data-settling`이 붙는다. 모양은 CSS가 정한다(app.css).
 * 키보드로는 항목에서 Alt+↑, Alt+↓로 한 칸씩 옮긴다.
 */
export interface DragReorderOptions {
  /** 순서를 바꿀 수 있는 항목의 선택자다. */
  item: string
  /** 스크롤되는 조상의 선택자다. 없으면 목록 자신이 스크롤된다. 가장자리로 끌면 이 요소를 스크롤한다. */
  scroller?: string
  /** 순서를 바꿀 수 없는 상태인지다. */
  disabled?: boolean
  /** 순서가 바뀌었을 때 새 순서의 ID 목록을 받는다. 받은 즉시 목록을 같은 순서로 바꿔야 한다. */
  oncommit: (ids: string[]) => void
}

/** 항목의 위치와 높이다. 스크롤한 양을 더한 목록 안의 좌표다. */
export interface ItemBox {
  top: number
  height: number
}

/** 이만큼 움직여야 끌기로 본다. 누르기와 구분한다. 단위는 px다. */
const DRAG_THRESHOLD = 5
/** 비켜 서는 항목과 놓은 항목이 움직이는 빠르기와 감쇠다. 감쇠가 1보다 작아 자리를 아주 조금 넘었다가 돌아온다. */
const STIFFNESS = 21
const DAMPING = 0.8
/** 잡은 순간의 어긋남을 좁히는 빠르기다. 끌기로 보기까지 움직인 거리만큼 항목이 건너뛰지 않게 한다. */
const CATCH_RATE = 22
/** 잡은 항목이 떠오른 크기다. */
const LIFT = 1.025
/** 한 번에 계산하는 시간이다. 화면의 주사율과 관계없이 같은 움직임이 된다. 단위는 초다. */
const STEP = 1 / 240
/** 자리와 속도가 이보다 작으면 멈춘 것으로 본다. 단위는 px, 초당 px다. */
const STILL_OFFSET = 0.15
const STILL_SPEED = 4
/** 스크롤 영역의 가장자리에서 이 거리 안으로 끌면 스크롤한다. 단위는 px다. */
const SCROLL_EDGE = 36
/** 가장자리 끝까지 끌었을 때 스크롤하는 속도다. 단위는 초당 px다. */
const SCROLL_SPEED = 840
/** 움직임과 스크롤 양을 계산할 때 한 프레임으로 보는 가장 긴 시간이다. 화면이 멈췄다가 돌아와도 크게 건너뛰지 않는다. 단위는 밀리초다. */
const MAX_FRAME = 50
const NO_DRAG = 'input, textarea, select, [contenteditable], [data-no-drag]'

/** 끄는 항목의 가운데가 `center`에 있을 때 놓일 순번이다. 다른 항목의 가운데를 넘으면 그 항목과 자리를 바꾼다. */
export function dropIndex(boxes: readonly ItemBox[], from: number, center: number): number {
  let index = 0
  boxes.forEach((box, at) => {
    if (at !== from && box.top + box.height / 2 < center) index += 1
  })
  return index
}

/** `from`번째 항목을 `to`번째로 옮긴 목록이다. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/** 끄는 항목이 차지하는 높이다. 항목 사이의 간격을 포함한다. */
function extentOf(boxes: readonly ItemBox[], from: number): number {
  const gap = boxes.length > 1 ? boxes[1].top - boxes[0].top - boxes[0].height : 0
  return boxes[from].height + gap
}

/** `from`번째 항목을 `to`번째로 끄는 동안 항목마다 비켜 서는 거리다. 끄는 항목은 0이다. */
export function shiftsFor(boxes: readonly ItemBox[], from: number, to: number): number[] {
  const extent = extentOf(boxes, from)
  return boxes.map((_, at) => {
    if (at > from && at <= to) return -extent
    if (at < from && at >= to) return extent
    return 0
  })
}

/** `from`번째 항목을 `to`번째에 놓았을 때 원래 자리에서 움직인 거리다. */
export function settleOffset(boxes: readonly ItemBox[], from: number, to: number): number {
  if (to > from) return boxes[to].top + boxes[to].height - (boxes[from].top + boxes[from].height)
  if (to < from) return boxes[to].top - boxes[from].top
  return 0
}

/** 항목 하나의 움직임이다. 원래 자리에서 떨어진 거리와 속도, 갈 곳이다. */
export interface Spring {
  offset: number
  speed: number
  target: number
}

/** 스프링을 `seconds`만큼 움직인다. 멈췄으면 `true`다. */
export function advanceSpring(spring: Spring, seconds: number): boolean {
  for (let left = seconds; left > 1e-6; left -= STEP) {
    const step = Math.min(STEP, left)
    spring.speed += (STIFFNESS * STIFFNESS * (spring.target - spring.offset) - 2 * DAMPING * STIFFNESS * spring.speed) * step
    spring.offset += spring.speed * step
  }
  if (Math.abs(spring.target - spring.offset) > STILL_OFFSET || Math.abs(spring.speed) > STILL_SPEED) return false
  spring.offset = spring.target
  spring.speed = 0
  return true
}

interface Press {
  pointerId: number
  /** 누른 곳의 목록 안 좌표다. */
  startY: number
  item: HTMLElement
}

interface Drag {
  items: HTMLElement[]
  boxes: ItemBox[]
  from: number
  to: number
  /** 마지막으로 받은 포인터의 화면 좌표다. 화면을 그릴 때 이 값으로 자리를 정한다. */
  clientY: number
  /** 잡은 순간의 어긋남이다. 금방 0이 된다. */
  slip: number
}

export function dragReorder(node: HTMLElement, initial: DragReorderOptions): { update: (next: DragReorderOptions) => void; destroy: () => void } {
  let options = initial
  let press: Press | null = null
  let drag: Drag | null = null
  /** 움직이고 있는 항목이다. 멈춘 항목은 남기지 않는다. 비켜 선 채로 멈춘 항목은 끄는 동안 남는다. */
  const springs = new Map<HTMLElement, Spring>()
  let frame = 0
  let drawnAt = 0
  /** 놓은 순서를 목록이 다시 그리기를 기다리는 중인지다. */
  let committing = false
  /** 움직임을 줄이는지다. 끌기를 시작할 때 한 번 확인한다. */
  let still = false

  const scroller = (): HTMLElement => (options.scroller ? node.closest<HTMLElement>(options.scroller) : null) ?? node
  const contentY = (clientY: number): number => clientY + scroller().scrollTop
  const translate = (element: HTMLElement, offset: number): void => {
    element.style.translate = offset === 0 ? '' : `0 ${offset.toFixed(2)}px`
  }
  const springOf = (element: HTMLElement): Spring => {
    let spring = springs.get(element)
    if (!spring) springs.set(element, (spring = { offset: 0, speed: 0, target: 0 }))
    return spring
  }

  function run(): void {
    if (frame !== 0) return
    drawnAt = performance.now()
    frame = requestAnimationFrame(draw)
  }

  /** 화면마다 한 번 부른다. 끄는 동안과 움직임이 남은 동안에만 이어진다. */
  function draw(now: number): void {
    frame = 0
    const seconds = Math.min(MAX_FRAME, Math.max(0, now - drawnAt)) / 1000
    drawnAt = now
    if (drag && press) {
      autoScroll(drag, seconds)
      follow(drag, press, seconds)
    }
    const held = drag?.items[drag.from]
    for (const [element, spring] of springs) {
      if (element === held) continue
      if (still) {
        spring.offset = spring.target
        spring.speed = 0
      }
      const done = advanceSpring(spring, seconds)
      translate(element, spring.offset)
      if (!done || spring.target !== 0) continue
      springs.delete(element)
      element.removeAttribute('data-settling')
    }
    if (drag || committing || [...springs.values()].some((spring) => spring.offset !== spring.target)) run()
    else rest()
  }

  /** 모두 멈췄다. 끌기가 남긴 표시를 지운다. */
  function rest(): void {
    cancelAnimationFrame(frame)
    frame = 0
    for (const element of springs.keys()) {
      translate(element, 0)
      element.removeAttribute('data-settling')
    }
    springs.clear()
    node.removeAttribute('data-reordering')
    node.removeAttribute('data-settling')
  }

  function onPointerDown(event: PointerEvent): void {
    if (options.disabled || committing || drag || event.button !== 0 || !event.isPrimary) return
    const target = event.target
    if (!(target instanceof Element)) return
    const item = target.closest<HTMLElement>(options.item)
    if (!item || !node.contains(item)) return
    const blocked = target.closest(NO_DRAG)
    if (blocked && item.contains(blocked)) return
    press = { pointerId: event.pointerId, startY: contentY(event.clientY), item }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
  }

  function begin(event: PointerEvent, pressed: Press): boolean {
    const items = [...node.querySelectorAll<HTMLElement>(options.item)]
    const from = items.indexOf(pressed.item)
    if (from === -1 || items.length < 2) return false
    const scrolled = scroller().scrollTop
    const boxes = items.map((element) => {
      const rect = element.getBoundingClientRect()
      const height = element.offsetHeight
      // 앞서 놓은 항목이 아직 들어가는 중이면 움직인 거리와 커진 만큼을 빼고 잰다.
      const top = rect.top + (rect.height - height) / 2 - (springs.get(element)?.offset ?? 0)
      return { top: top + scrolled, height }
    })
    still = prefersReducedMotion()
    const spring = springOf(pressed.item)
    drag = { items, boxes, from, to: from, clientY: event.clientY, slip: contentY(event.clientY) - pressed.startY - spring.offset }
    node.setAttribute('data-reordering', '')
    node.removeAttribute('data-settling')
    pressed.item.removeAttribute('data-settling')
    pressed.item.setAttribute('data-dragging', '')
    pressed.item.style.scale = String(LIFT)
    // 포인터가 창 밖으로 나가도 이벤트를 받는다.
    try {
      node.setPointerCapture(event.pointerId)
    } catch {
      // 포인터가 이미 사라졌으면 창의 이벤트만으로 처리한다.
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onPointerCancel)
    run()
    return true
  }

  /** 끄는 항목을 포인터의 자리로 옮기고, 지나간 항목이 비켜 설 곳을 정한다. */
  function follow(current: Drag, pressed: Press, seconds: number): void {
    const { boxes, from, items } = current
    const last = boxes[boxes.length - 1]
    const lowest = boxes[0].top - boxes[from].top
    const highest = last.top + last.height - (boxes[from].top + boxes[from].height)
    const moved = contentY(current.clientY) - pressed.startY
    current.slip = still || Math.abs(current.slip) < 0.1 ? 0 : current.slip * Math.exp(-CATCH_RATE * seconds)
    // 항목은 목록 밖으로 나가지 않는다. 놓일 순번은 포인터가 움직인 거리로 정해 맨 끝까지 옮길 수 있게 한다.
    const offset = Math.min(highest, Math.max(lowest, moved - current.slip))
    const held = springOf(items[from])
    // 놓을 때 이어받을 속도다. 포인터의 좌표는 고르지 않으므로 앞의 값과 섞는다.
    if (seconds > 0) held.speed += ((offset - held.offset) / seconds - held.speed) * Math.min(1, seconds * 30)
    held.offset = offset
    translate(items[from], offset)
    const to = dropIndex(boxes, from, boxes[from].top + moved + boxes[from].height / 2)
    if (to === current.to) return
    current.to = to
    shiftsFor(boxes, from, to).forEach((shift, at) => {
      if (at !== from && (shift !== 0 || springs.has(items[at]))) springOf(items[at]).target = shift
    })
  }

  /** 포인터가 스크롤 영역의 가장자리에 있으면 스크롤한다. 가장자리에 가까울수록 빠르다. */
  function autoScroll(current: Drag, seconds: number): void {
    const area = scroller()
    const rect = area.getBoundingClientRect()
    const above = rect.top + SCROLL_EDGE - current.clientY
    const below = current.clientY - (rect.bottom - SCROLL_EDGE)
    const rate = above > 0 ? -Math.min(1, above / SCROLL_EDGE) : below > 0 ? Math.min(1, below / SCROLL_EDGE) : 0
    if (rate !== 0 && seconds > 0) area.scrollTop += rate * SCROLL_SPEED * seconds
  }

  function onPointerMove(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return
    if (!drag) {
      if (Math.abs(contentY(event.clientY) - press.startY) < DRAG_THRESHOLD) return
      if (options.disabled || !begin(event, press)) {
        release()
        return
      }
    }
    if (drag) drag.clientY = event.clientY
  }

  function onPointerUp(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return
    if (drag) void finish(true, false, event.clientY)
    else release()
  }

  function onPointerCancel(): void {
    if (drag) void finish(false, false)
    else release()
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag) return
    event.preventDefault()
    event.stopPropagation()
    void finish(false, true)
  }

  /** 누르기와 끌기에 건 이벤트를 모두 푼다. */
  function release(): void {
    const pointerId = press?.pointerId
    press = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('blur', onPointerCancel)
    if (pointerId !== undefined && node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId)
  }

  /**
   * 끌고 난 뒤의 누르기(click)는 항목을 여는 동작으로 처리하지 않는다.
   * `held`는 버튼을 누른 채 Esc로 취소했을 때다. 버튼을 뗄 때까지 기다린다.
   */
  function swallowClick(held: boolean): void {
    const stop = (event: MouseEvent): void => {
      event.preventDefault()
      event.stopPropagation()
    }
    const clear = (): void => void setTimeout(() => window.removeEventListener('click', stop, true), 0)
    window.addEventListener('click', stop, { capture: true, once: true })
    if (held) window.addEventListener('pointerup', clear, { once: true })
    else clear()
  }

  /**
   * 끌기를 끝낸다. `commit`이면 놓은 자리로, 아니면 원래 자리로 들어간다. `held`는 버튼을 아직 누르고 있을 때다.
   * `clientY`는 놓은 곳이다. 마지막 화면을 그린 뒤에 움직인 거리까지 따라간 뒤에 놓는다.
   */
  async function finish(commit: boolean, held: boolean, clientY?: number): Promise<void> {
    const current = drag
    if (!current || !press) return
    if (clientY !== undefined) {
      current.clientY = clientY
      follow(current, press, 0)
    }
    drag = null
    release()
    swallowClick(held)
    const { boxes, from, items } = current
    // 끄는 동안 목록이 다시 그려졌으면 잰 자리가 맞지 않는다. 순서를 바꾸지 않고 끝낸다.
    const shown = node.querySelectorAll<HTMLElement>(options.item)
    const intact = shown.length === items.length && items.every((element, at) => element === shown[at])
    const to = commit && intact ? current.to : from
    node.setAttribute('data-settling', '')
    items[from].removeAttribute('data-dragging')
    items[from].setAttribute('data-settling', '')
    items[from].style.scale = ''
    if (to !== from) {
      committing = true
      try {
        options.oncommit(moveItem(items, from, to).map((element) => element.dataset.reorderId ?? ''))
        // 목록이 새 순서로 다시 그려지면 항목의 자리가 바뀐다. 그만큼 값을 옮겨 보이는 자리를 그대로 둔다.
        await tick()
      } finally {
        committing = false
      }
      shiftsFor(boxes, from, to).forEach((shift, at) => {
        const moved = at === from ? settleOffset(boxes, from, to) : shift
        if (moved !== 0) springOf(items[at]).offset -= moved
      })
    }
    for (const [element, spring] of springs) {
      spring.target = 0
      translate(element, spring.offset)
    }
    run()
  }

  /** 항목에서 Alt+↑, Alt+↓를 누르면 한 칸 옮긴다. 옮긴 항목에 포커스를 둔다. */
  function onListKeyDown(event: KeyboardEvent): void {
    if (options.disabled || committing || drag) return
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const target = event.target
    if (!(target instanceof HTMLElement) || target.closest(NO_DRAG)) return
    const item = target.closest<HTMLElement>(options.item)
    if (!item || !node.contains(item)) return
    event.preventDefault()
    const items = [...node.querySelectorAll<HTMLElement>(options.item)]
    const from = items.indexOf(item)
    const to = from + (event.key === 'ArrowUp' ? -1 : 1)
    if (from === -1 || to < 0 || to >= items.length) return
    options.oncommit(moveItem(items, from, to).map((element) => element.dataset.reorderId ?? ''))
    void tick().then(() => {
      if (target.isConnected) target.focus({ preventScroll: true })
      item.scrollIntoView({ block: 'nearest' })
    })
  }

  node.addEventListener('pointerdown', onPointerDown)
  node.addEventListener('keydown', onListKeyDown)

  return {
    update(next: DragReorderOptions): void {
      options = next
      if (next.disabled && drag) void finish(false, true)
    },
    destroy(): void {
      node.removeEventListener('pointerdown', onPointerDown)
      node.removeEventListener('keydown', onListKeyDown)
      drag = null
      release()
      rest()
    },
  }
}
