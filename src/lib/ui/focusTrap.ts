const FOCUSABLE = "button, input, select, textarea, a[href], [tabindex]";

/** 포커스를 가두고 있는 대화 상자다. 겹쳐 열리면 맨 뒤의 것이 맨 위에 있다. */
const open: HTMLElement[] = [];

/**
 * 대화 상자 안에서만 Tab으로 포커스를 옮기게 한다. 닫으면 열기 전에 포커스가 있던 곳으로 돌려놓는다.
 * 방향키로 옮겨 다니는 묶음(`tabindex="-1"`)은 건너뛴다.
 *
 * 키는 창에서 받는다. 대화 상자의 빈 곳이나 바깥을 눌러 포커스가 밖에 있을 때도 Tab이 뒤의 화면으로 가지 않는다.
 * 대화 상자가 겹쳐 열리면 맨 위의 것만 가두고, 다른 창에 가려 `inert`가 된 동안에는 가두지 않는다.
 */
export function trapFocus(node: HTMLElement): { destroy: () => void } {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  function targets(): HTMLElement[] {
    return [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.closest("[inert]") === null,
    );
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    if (open[open.length - 1] !== node || node.closest("[inert]") !== null) return;
    const items = targets();
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !node.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !node.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  open.push(node);
  window.addEventListener("keydown", onKeydown);
  return {
    destroy() {
      window.removeEventListener("keydown", onKeydown);
      const index = open.indexOf(node);
      if (index !== -1) open.splice(index, 1);
      if (previous?.isConnected) previous.focus();
    },
  };
}
