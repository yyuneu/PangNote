const FOCUSABLE = "button, input, select, textarea, a[href], [tabindex]";

/**
 * 대화 상자 안에서만 Tab으로 포커스를 옮기게 한다. 닫으면 열기 전에 포커스가 있던 곳으로 돌려놓는다.
 * 방향키로 옮겨 다니는 묶음(`tabindex="-1"`)은 건너뛴다.
 */
export function trapFocus(node: HTMLElement): { destroy: () => void } {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  function targets(): HTMLElement[] {
    return [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.closest("[inert]") === null,
    );
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Tab") return;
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

  node.addEventListener("keydown", onKeydown);
  return {
    destroy() {
      node.removeEventListener("keydown", onKeydown);
      if (previous?.isConnected) previous.focus();
    },
  };
}
