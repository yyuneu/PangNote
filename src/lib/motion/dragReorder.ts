import { tick } from 'svelte'

import { prefersReducedMotion } from './prefersReducedMotion'

/**
 * 목록의 항목을 끌어서 순서를 바꾼다. 라이브러리 없이 포인터 이벤트로 처리한다.
 *
 * 끄는 동안에는 DOM의 순서를 바꾸지 않는다. 끄는 항목은 포인터를 따라가고, 지나간 항목은 그 높이만큼 비켜 선다.
 * 모두 `translate`만 바꾸므로 배치를 다시 계산하지 않는다. 놓으면 새 순서를 알리고, 호출한 쪽이 목록을 그 순서로
 * 다시 그린 뒤에 `translate`를 지운다. 두 일이 같은 프레임에 끝나므로 항목이 튀지 않는다.
 *
 * 항목은 `data-reorder-id`에 ID를 둔다. 항목 안에서 끌기를 시작하지 않을 요소(버튼 등)에는 `data-no-drag`를 둔다.
 * 끄는 동안 목록에는 `data-reordering`이, 끄는 항목에는 `data-dragging`이 붙는다. 모양은 CSS가 정한다(app.css).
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
/** 놓은 항목이 제자리로 들어가는 시간이다. app.css의 전환 시간과 같다. 단위는 밀리초다. */
const SETTLE_DURATION = 180
/** 스크롤 영역의 가장자리에서 이 거리 안으로 끌면 스크롤한다. 단위는 px다. */
const SCROLL_EDGE = 36
/** 가장자리 끝까지 끌었을 때 스크롤하는 속도다. 단위는 초당 px다. */
const SCROLL_SPEED = 840
/** 스크롤 양을 계산할 때 한 프레임으로 보는 가장 긴 시간이다. 화면이 멈췄다가 돌아와도 크게 건너뛰지 않는다. 단위는 밀리초다. */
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
  /** 마지막으로 받은 포인터의 화면 좌표다. 스크롤하는 동안 위치를 다시 계산하는 데 쓴다. */
  clientY: number
  frame: number
  /** 스크롤 양을 마지막으로 계산한 시각이다. */
  scrolledAt: number
}

export function dragReorder(node: HTMLElement, initial: DragReorderOptions): { update: (next: DragReorderOptions) => void; destroy: () => void } {
  let options = initial
  let press: Press | null = null
  let drag: Drag | null = null
  /** 놓은 뒤 제자리로 들어가는 중인지다. 그동안에는 새로 끌지 않는다. */
  let settling = false

  const scroller = (): HTMLElement => (options.scroller ? node.closest<HTMLElement>(options.scroller) : null) ?? node
  const contentY = (clientY: number): number => clientY + scroller().scrollTop
  const translate = (element: HTMLElement, offset: number): void => {
    element.style.translate = offset === 0 ? '' : `0 ${offset.toFixed(1)}px`
  }

  function onPointerDown(event: PointerEvent): void {
    if (options.disabled || settling || drag || event.button !== 0 || !event.isPrimary) return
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
      return { top: rect.top + scrolled, height: rect.height }
    })
    drag = { items, boxes, from, to: from, clientY: event.clientY, frame: 0, scrolledAt: performance.now() }
    node.setAttribute('data-reordering', '')
    pressed.item.setAttribute('data-dragging', '')
    // 포인터가 창 밖으로 나가도 이벤트를 받는다.
    try {
      node.setPointerCapture(event.pointerId)
    } catch {
      // 포인터가 이미 사라졌으면 창의 이벤트만으로 처리한다.
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onPointerCancel)
    drag.frame = requestAnimationFrame(autoScroll)
    return true
  }

  /** 끄는 항목을 포인터의 자리로 옮기고, 지나간 항목을 비켜 세운다. */
  function follow(current: Drag, pressed: Press): void {
    const { boxes, from, items } = current
    const last = boxes[boxes.length - 1]
    const lowest = boxes[0].top - boxes[from].top
    const highest = last.top + last.height - (boxes[from].top + boxes[from].height)
    const moved = contentY(current.clientY) - pressed.startY
    // 항목은 목록 밖으로 나가지 않는다. 놓일 순번은 포인터가 움직인 거리로 정해 맨 끝까지 옮길 수 있게 한다.
    translate(items[from], Math.min(highest, Math.max(lowest, moved)))
    const to = dropIndex(boxes, from, boxes[from].top + moved + boxes[from].height / 2)
    if (to === current.to) return
    current.to = to
    shiftsFor(boxes, from, to).forEach((shift, at) => {
      if (at !== from) translate(items[at], shift)
    })
  }

  /** 포인터가 스크롤 영역의 가장자리에 있으면 스크롤한다. 가장자리에 가까울수록 빠르다. */
  function autoScroll(now: number): void {
    if (!drag || !press) return
    const elapsed = Math.min(MAX_FRAME, now - drag.scrolledAt)
    drag.scrolledAt = now
    const area = scroller()
    const rect = area.getBoundingClientRect()
    const above = rect.top + SCROLL_EDGE - drag.clientY
    const below = drag.clientY - (rect.bottom - SCROLL_EDGE)
    const rate = above > 0 ? -Math.min(1, above / SCROLL_EDGE) : below > 0 ? Math.min(1, below / SCROLL_EDGE) : 0
    if (rate !== 0 && elapsed > 0) {
      const before = area.scrollTop
      area.scrollTop = before + (rate * SCROLL_SPEED * elapsed) / 1000
      if (area.scrollTop !== before) follow(drag, press)
    }
    drag.frame = requestAnimationFrame(autoScroll)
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
    if (!drag) return
    drag.clientY = event.clientY
    follow(drag, press)
  }

  function onPointerUp(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return
    if (drag) void finish(true, false)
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

  /** 끌기를 끝낸다. `commit`이면 놓은 자리로, 아니면 원래 자리로 들어간다. `held`는 버튼을 아직 누르고 있을 때다. */
  async function finish(commit: boolean, held: boolean): Promise<void> {
    const current = drag
    if (!current) return
    drag = null
    settling = true
    cancelAnimationFrame(current.frame)
    release()
    swallowClick(held)
    const { boxes, from, items } = current
    // 끄는 동안 목록이 다시 그려졌으면 잰 자리가 맞지 않는다. 순서를 바꾸지 않고 끝낸다.
    const shown = node.querySelectorAll<HTMLElement>(options.item)
    const intact = shown.length === items.length && items.every((element, at) => element === shown[at])
    const to = commit && intact ? current.to : from
    if (to === from) {
      items.forEach((element, at) => {
        if (at !== from) translate(element, 0)
      })
    }
    items[from].setAttribute('data-settling', '')
    translate(items[from], settleOffset(boxes, from, to))
    if (!prefersReducedMotion()) await new Promise((resolve) => setTimeout(resolve, SETTLE_DURATION))
    if (to !== from) {
      options.oncommit(moveItem(items, from, to).map((element) => element.dataset.reorderId ?? ''))
      // 목록이 새 순서로 다시 그려진 뒤에 지운다. 그 전에 지우면 항목이 옛 자리로 돌아갔다가 옮겨진다.
      await tick()
    }
    node.removeAttribute('data-reordering')
    for (const element of items) {
      element.removeAttribute('data-dragging')
      element.removeAttribute('data-settling')
      translate(element, 0)
    }
    settling = false
  }

  /** 항목에서 Alt+↑, Alt+↓를 누르면 한 칸 옮긴다. 옮긴 항목에 포커스를 둔다. */
  function onListKeyDown(event: KeyboardEvent): void {
    if (options.disabled || settling || drag) return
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
      if (drag) cancelAnimationFrame(drag.frame)
      drag = null
      release()
    },
  }
}
