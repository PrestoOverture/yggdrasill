/**
 * Scrolls to and focuses the pending approval card `cardId`, wherever it is rendered:
 * the Board rail decision card first, then the pending-decisions tray, then the conversation card.
 * Returns false when no such card is on screen.
 */
export function jumpToApprovalCard(cardId: string, root: ParentNode = document): boolean {
  const id = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(cardId) : cardId.replace(/["\\]/g, "\\$&");
  const el =
    root.querySelector<HTMLElement>(`.board-m8-decision-card[data-card-id="${id}"]`) ??
    root.querySelector<HTMLElement>(`[data-tray-decision="${id}"]`) ??
    root.querySelector<HTMLElement>(`[id="m8-card-${id}"]`);
  if (!el) return false;
  if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
  const target = el.querySelector<HTMLElement>("button:not([disabled])") ?? el;
  if (typeof target.focus === "function") target.focus({ preventScroll: true });
  return true;
}
