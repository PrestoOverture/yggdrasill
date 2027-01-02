import { focusIfLost } from "./board-truth.js";
import { resolveDrawerTabWrapIndex } from "./m8-layout.js";

/** The coordinator's pill in the header, or what is there without a project. */
export const AFTER_SETTINGS = [".m8-coordinator-pill", ".m8-composer-box textarea", ".m8-settings-btn"];
export const AFTER_ADD_PROJECT = [".m8-sidebar-mini-btn", ".m8-empty-actions button", ".m8-settings-btn"];

const TABBABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Gives the focus back to what opened a dialog, or else to the first of `fallbacks` that is there. */
export function restoreFocus(
  opener: Pick<HTMLElement, "isConnected" | "focus"> | null,
  fallbacks: readonly string[],
  doc: Pick<ParentNode, "querySelector"> & { activeElement: unknown; body: unknown } = document,
): void {
  if (opener?.isConnected) {
    opener.focus({ preventScroll: true });
    if (doc.activeElement === opener) return;
  }
  focusIfLost(doc, fallbacks, doc);
}

/** Keeps Tab / Shift+Tab inside `dialog` and returns focus to its opener (or fallback) on cleanup. */
export function trapDialogFocus(
  dialog: HTMLElement,
  opts: { opener?: HTMLElement | null; fallbacks?: readonly string[]; onFallback?: () => void } = {},
  doc: Document = document,
): () => void {
  const active = doc.activeElement as HTMLElement | null;
  const raw = opts.opener !== undefined ? opts.opener : active && active !== doc.body && typeof active.focus === "function" ? active : null;
  const opener = raw && !dialog.contains(raw) ? raw : null;
  if (!dialog.contains(doc.activeElement)) dialog.focus({ preventScroll: true });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(
      el => !el.closest("[hidden], [inert]") && el.getClientRects().length > 0,
    );
    const next = items.length === 0
      ? -1
      : resolveDrawerTabWrapIndex({ count: items.length, currentIndex: items.indexOf(doc.activeElement as HTMLElement), shiftKey: event.shiftKey });
    if (next === null) return;
    event.preventDefault();
    (next === -1 ? dialog : items[next])?.focus({ preventScroll: true });
  };
  doc.addEventListener("keydown", onKeyDown, true);

  return () => {
    doc.removeEventListener("keydown", onKeyDown, true);
    if (opener?.isConnected) {
      opener.focus({ preventScroll: true });
      if (doc.activeElement === opener) return;
    }
    opts.onFallback?.();
    if (opts.fallbacks?.length) restoreFocus(null, opts.fallbacks, doc);
  };
}
