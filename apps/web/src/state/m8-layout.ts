import { BOARD_RAIL_WIDTH_PX } from "./board-scene.js";
import type { ViewMode } from "./preferences.js";

export const SHELL_SIDEBAR_WIDTH_PX = 220;
export const SHELL_RAIL_WIDTH_PX = 48;
export const SHELL_RIGHT_PANEL_WIDTH_PX = BOARD_RAIL_WIDTH_PX;
export const SHELL_BOARD_EXPAND_MIN_WIDTH_PX = 1440;
export const SHELL_CHAT_EXPAND_MIN_WIDTH_PX = 1100;
export const SHELL_RIGHT_PANEL_DRAWER_MAX_WIDTH_PX = 760;

export type SidebarDisplayMode = "expanded" | "rail";

export type ShellLayoutMetrics = {
  viewportWidthPx: number;
  mode: ViewMode;
  sidebarMode: SidebarDisplayMode;
  sidebarWidthPx: number;
  rightPanelDocked: boolean;
  rightPanelVisible: boolean;
  rightPanelIsDrawer: boolean;
  rightPanelWidthPx: number;
  boardContainerWidthPx: number;
  boardMapWidthPx: number;
  middleWidthPx: number;
  fitsWithoutHorizontalScroll: boolean;
};

/**
 * Returns true when the viewport width places the standalone Conversation right panel
 * in overlay drawer mode (760 px and below). Above 760 px it sits side-by-side.
 */
export function isRightPanelDrawerViewport(viewportWidthPx: number): boolean {
  return Math.max(0, Math.floor(viewportWidthPx)) <= SHELL_RIGHT_PANEL_DRAWER_MAX_WIDTH_PX;
}

/**
 * Reconciles the right Task panel's widened state when switching view mode.
 * Switching to the Board always returns a widened panel to its normal width
 * so the Board tree stays laid out beside the panel instead of covered by it.
 * Returning to Conversation keeps the current width.
 */
export function resolveRightPanelWideForModeSwitch(
  currentWide: boolean,
  nextMode: ViewMode,
): boolean {
  return nextMode === "board" ? false : currentWide;
}

/**
 * Computes deterministic pane dimensions for the M8 3-pane shell.
 * - On the Board, the sidebar collapses to a 48 px icon rail below 1440 px and the
 *   340 px right panel is always docked so Board map coordinates never move when opening
 *   or closing a Task or File in the panel.
 * - In Conversation mode, the sidebar collapses to a rail below 1100 px (or when toggled)
 *   and the 340 px right panel opens on demand without overflowing 1280 px viewports.
 *   At 760 px and below, the open right panel becomes an overlay drawer over the dimmed
 *   conversation so a strip of conversation stays visible beside it.
 */
export function computeShellLayout(
  viewportWidthPx: number,
  mode: ViewMode,
  rightPanelOpen: boolean,
  options?: { sidebarCollapsedInChat?: boolean },
): ShellLayoutMetrics {
  const safeViewport = Math.max(0, Math.floor(viewportWidthPx));

  const sidebarMode: SidebarDisplayMode =
    mode === "board"
      ? safeViewport < SHELL_BOARD_EXPAND_MIN_WIDTH_PX
        ? "rail"
        : "expanded"
      : safeViewport < SHELL_CHAT_EXPAND_MIN_WIDTH_PX || options?.sidebarCollapsedInChat
        ? "rail"
        : "expanded";

  const sidebarWidthPx =
    sidebarMode === "expanded" ? SHELL_SIDEBAR_WIDTH_PX : SHELL_RAIL_WIDTH_PX;

  const rightPanelDocked = mode === "board";
  const rightPanelVisible = rightPanelDocked || rightPanelOpen;
  const rightPanelIsDrawer =
    mode === "chat" && rightPanelOpen && isRightPanelDrawerViewport(safeViewport);
  const rightPanelWidthPx = rightPanelVisible ? SHELL_RIGHT_PANEL_WIDTH_PX : 0;

  const boardContainerWidthPx = Math.max(0, safeViewport - sidebarWidthPx);
  const boardMapWidthPx = Math.max(0, boardContainerWidthPx - SHELL_RIGHT_PANEL_WIDTH_PX);
  const middleWidthPx =
    mode === "board"
      ? boardContainerWidthPx
      : rightPanelIsDrawer
        ? Math.max(0, safeViewport - sidebarWidthPx)
        : Math.max(0, safeViewport - sidebarWidthPx - rightPanelWidthPx);

  const fitsWithoutHorizontalScroll =
    mode === "board"
      ? sidebarWidthPx + boardMapWidthPx + SHELL_RIGHT_PANEL_WIDTH_PX <= safeViewport &&
        boardMapWidthPx >= 760
      : rightPanelIsDrawer
        ? sidebarWidthPx + middleWidthPx <= safeViewport
        : sidebarWidthPx + middleWidthPx + rightPanelWidthPx <= safeViewport &&
          middleWidthPx >= 420;

  return {
    viewportWidthPx: safeViewport,
    mode,
    sidebarMode,
    sidebarWidthPx,
    rightPanelDocked,
    rightPanelVisible,
    rightPanelIsDrawer,
    rightPanelWidthPx,
    boardContainerWidthPx,
    boardMapWidthPx,
    middleWidthPx,
    fitsWithoutHorizontalScroll,
  };
}

/**
 * CSS selector matching modal dialogs, menus, listboxes, native open dialogs, and inline
 * confirmations that must consume Escape before the Task panel closes.
 */
export const RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  "dialog[open]",
  "[data-confirm-kind]",
  '[data-always-confirm="true"]',
  '[data-merge-line-list="true"]',
  '[data-discard-confirm="true"]',
].join(", ");

/**
 * Decides whether a keydown Escape event should close the open right Task panel
 * (whether rendered as a narrow-window drawer or docked side-by-side / widened in
 * Conversation or Board view).
 * Escape closes only the topmost layer: dialogs, menus, inline confirmations, and the
 * sidebar drawer take Escape first, and IME composition or native `<select>` popups are ignored.
 */
export function shouldCloseRightPanelOnEscape(params: {
  rightPanelIsDrawer: boolean;
  rightPanelOpen?: boolean;
  eventKey: string;
  eventDefaultPrevented: boolean;
  eventIsComposing?: boolean;
  modalOpen: boolean;
  sidebarDrawerOpen?: boolean;
  hasOpenOverlayAbove?: boolean;
  hasOpenConfirmation?: boolean;
  targetTagName?: string | null;
}): boolean {
  const isOpen = params.rightPanelOpen ?? params.rightPanelIsDrawer;
  if (!isOpen) return false;
  if (params.eventKey !== "Escape") return false;
  if (params.eventDefaultPrevented || params.eventIsComposing) return false;
  if (
    params.modalOpen ||
    params.sidebarDrawerOpen ||
    params.hasOpenOverlayAbove ||
    params.hasOpenConfirmation
  ) {
    return false;
  }
  if (params.targetTagName?.toUpperCase() === "SELECT") return false;
  return true;
}

/**
 * Fallback selectors used to place focus into the conversation after Escape closes a
 * docked Task panel (when the opener was outside the conversation or is no longer connected).
 */
export const CONVERSATION_FOCUS_FALLBACKS: readonly string[] = [
  ".m8-conversation .m8-composer-box textarea:not(:disabled)",
  ".m8-conversation .m8-transcript",
  ".m8-conversation button:not(:disabled)",
];

/**
 * Fallback selectors used to restore focus onto the Board after Escape closes a docked
 * Task panel when the opener is no longer connected.
 */
export const BOARD_FOCUS_FALLBACKS: readonly string[] = [
  ".board-rail-pane",
  ".board-canvas",
  ".board-composer-dock textarea:not(:disabled)",
];

/**
 * Computes which focusable index inside a drawer should receive focus on Tab / Shift+Tab,
 * returning `null` when normal browser Tab movement inside the drawer should proceed.
 */
export function resolveDrawerTabWrapIndex(params: {
  count: number;
  currentIndex: number;
  shiftKey: boolean;
}): number | null {
  const { count, currentIndex, shiftKey } = params;
  if (count <= 0) return null;
  if (currentIndex < 0 || currentIndex >= count) {
    return shiftKey ? count - 1 : 0;
  }
  if (!shiftKey && currentIndex === count - 1) {
    return 0;
  }
  if (shiftKey && currentIndex === 0) {
    return count - 1;
  }
  return null;
}

/**
 * Pure updater for per-Task unsent message drafts so closing and reopening a Task drawer
 * preserves the draft for that Task without leaking it to other Tasks.
 */
export function updateTaskMessageDraft(
  drafts: Readonly<Record<string, string>>,
  taskId: string,
  text: string,
): Record<string, string> {
  if (text.length === 0) {
    if (!(taskId in drafts)) return { ...drafts };
    const next = { ...drafts };
    delete next[taskId];
    return next;
  }
  if (drafts[taskId] === text) return { ...drafts };
  return { ...drafts, [taskId]: text };
}
