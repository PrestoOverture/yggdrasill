import { BOARD_RAIL_WIDTH_PX } from "./board-scene.js";
import type { ViewMode } from "./preferences.js";

export const SHELL_SIDEBAR_WIDTH_PX = 220;
export const SHELL_RAIL_WIDTH_PX = 48;
export const SHELL_RIGHT_PANEL_WIDTH_PX = BOARD_RAIL_WIDTH_PX;
export const SHELL_BOARD_EXPAND_MIN_WIDTH_PX = 1440;
export const SHELL_CHAT_EXPAND_MIN_WIDTH_PX = 1100;

export type SidebarDisplayMode = "expanded" | "rail";

export type ShellLayoutMetrics = {
  viewportWidthPx: number;
  mode: ViewMode;
  sidebarMode: SidebarDisplayMode;
  sidebarWidthPx: number;
  rightPanelDocked: boolean;
  rightPanelVisible: boolean;
  rightPanelWidthPx: number;
  boardContainerWidthPx: number;
  boardMapWidthPx: number;
  middleWidthPx: number;
  fitsWithoutHorizontalScroll: boolean;
};

/**
 * Computes deterministic pane dimensions for the M8 3-pane shell.
 * - On the Board, the sidebar collapses to a 48 px icon rail below 1440 px and the
 *   340 px right panel is always docked so Board map coordinates never move when opening
 *   or closing a Task or File in the panel.
 * - In Conversation mode, the sidebar collapses to a rail below 1100 px (or when toggled)
 *   and the 340 px right panel opens on demand without overflowing 1280 px viewports.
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
  const rightPanelWidthPx = rightPanelVisible ? SHELL_RIGHT_PANEL_WIDTH_PX : 0;

  const boardContainerWidthPx = Math.max(0, safeViewport - sidebarWidthPx);
  const boardMapWidthPx = Math.max(0, boardContainerWidthPx - SHELL_RIGHT_PANEL_WIDTH_PX);
  const middleWidthPx =
    mode === "board"
      ? boardContainerWidthPx
      : Math.max(0, safeViewport - sidebarWidthPx - rightPanelWidthPx);

  const fitsWithoutHorizontalScroll =
    mode === "board"
      ? sidebarWidthPx + boardMapWidthPx + SHELL_RIGHT_PANEL_WIDTH_PX <= safeViewport &&
        boardMapWidthPx >= 760
      : sidebarWidthPx + middleWidthPx + rightPanelWidthPx <= safeViewport &&
        middleWidthPx >= 420;

  return {
    viewportWidthPx: safeViewport,
    mode,
    sidebarMode,
    sidebarWidthPx,
    rightPanelDocked,
    rightPanelVisible,
    rightPanelWidthPx,
    boardContainerWidthPx,
    boardMapWidthPx,
    middleWidthPx,
    fitsWithoutHorizontalScroll,
  };
}
