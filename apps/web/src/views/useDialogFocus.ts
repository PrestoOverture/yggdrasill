import { useEffect, useRef, type RefObject } from "react";
import { trapDialogFocus } from "../state/focus.js";

export function useDialogFocus(
  dialogRef: RefObject<HTMLElement | null>,
  opts: { fallbacks?: readonly string[]; onRestoreFallback?: () => void } = {},
): void {
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined && typeof document !== "undefined") {
    const el = document.activeElement;
    opener.current = el instanceof HTMLElement && el !== document.body ? el : null;
  }
  const latest = useRef(opts);
  latest.current = opts;
  useEffect(() => {
    if (!dialogRef.current || typeof document === "undefined") return;
    return trapDialogFocus(dialogRef.current, {
      opener: opener.current ?? null,
      fallbacks: latest.current.fallbacks,
      onFallback: () => latest.current.onRestoreFallback?.(),
    });
  }, [dialogRef]);
}
