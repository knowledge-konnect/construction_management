import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useCallback, useEffect } from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

/**
 * Focus handling shared by every modal dialog.
 * - On open, moves focus into the dialog: an element marked `data-autofocus`, otherwise the first
 *   control that is not the close button (`data-dialog-close`), otherwise the dialog itself.
 * - Keeps Tab / Shift+Tab inside the dialog (spread the returned handler on the dialog element).
 * - On close, returns focus to the element that had it before the dialog opened.
 * The dialog element needs `tabIndex={-1}`.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controls = getFocusable(root);
    const target =
      root.querySelector<HTMLElement>('[data-autofocus]') ??
      controls.find((el) => !el.hasAttribute('data-dialog-close')) ??
      controls[0] ??
      root;
    target.focus({ preventScroll: true });

    return () => {
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [active, ref]);

  return useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Tab') return;
      const root = ref.current;
      if (!root) return;
      const controls = getFocusable(root);
      if (controls.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = controls[0];
      const last = controls[controls.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || current === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      } else if (!root.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    },
    [ref],
  );
}
