/**
 * Lightweight modal helpers: Escape-to-close, backdrop-click-to-close,
 * and a minimal focus trap. All three of our modals (edit notebook,
 * new notebook, settings, image viewer) use the same pattern, so this
 * keeps the behavior consistent and accessible without a framework.
 */

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Wire Escape + backdrop dismissal and a focus trap onto an overlay
 * element. Returns a close function. The overlay is removed from the
 * DOM and listeners detached on close.
 */
export function bindModal(overlay, { onClose } = {}) {
  const previouslyFocused = document.activeElement;

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
    onClose?.();
  };

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') trapFocus(overlay, e);
  }

  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);

  // Focus the first focusable element once the overlay is in the DOM.
  queueMicrotask(() => {
    const first = overlay.querySelector(FOCUSABLE);
    first?.focus?.();
  });

  return close;
}

function trapFocus(container, e) {
  const nodes = container.querySelectorAll(FOCUSABLE);
  if (!nodes.length) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
