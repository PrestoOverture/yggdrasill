import { useEffect, useRef, type RefObject } from "react";
import {
  attachDialogFocus,
  captureDialogOpener,
  type FocusableElementLike,
} from "../state/focus.js";

export type UseDialogFocusOptions = {
  fallbacks?: readonly string[];
  onRestoreFallback?: () => void;
  focusInitial?: boolean;
};

/**
 * Traps Tab / Shift+Tab inside a modal dialog element and returns focus to its opener on close.
 * Captures the opener on first render before React commits any `autoFocus` child inside the dialog.
 */
export function useDialogFocus(
  dialogRef: RefObject<HTMLElement | null>,
  options: UseDialogFocusOptions = {},
): void {
  const openerRef = useRef<FocusableElementLike | null | undefined>(undefined);
  if (openerRef.current === undefined) {
    openerRef.current = captureDialogOpener();
  }

  const fallbacksRef = useRef(options.fallbacks);
  fallbacksRef.current = options.fallbacks;
  const onRestoreFallbackRef = useRef(options.onRestoreFallback);
  onRestoreFallbackRef.current = options.onRestoreFallback;
  const focusInitial = options.focusInitial;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof document === "undefined") return;
    return attachDialogFocus(dialog, {
      opener: openerRef.current ?? null,
      focusInitial,
      onRestoreFallback: () => {
        onRestoreFallbackRef.current?.();
      },
      fallbacks: fallbacksRef.current,
    });
  }, [dialogRef, focusInitial]);
}
