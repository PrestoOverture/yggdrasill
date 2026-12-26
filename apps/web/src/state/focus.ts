import { focusIfLost } from "./board-truth.js";

/** The coordinator's pill in the header, or what is there without a project. */
export const AFTER_SETTINGS = [".m8-coordinator-pill", ".m8-composer-box textarea", ".m8-settings-btn"];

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
