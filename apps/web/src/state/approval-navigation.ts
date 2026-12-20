import type { BoardScene } from "@ygg/protocol";
import type { BoardNavState } from "./board.js";
import type { DecisionsTrayViewModel } from "./m8-legibility.js";

export type ApprovalNavigationInput = {
  mode: "chat" | "board";
  cardId: string;
  rightPanelOpen: boolean;
  rightPanelIsDrawer: boolean;
  boardNav?: BoardNavState;
  boardScene?: BoardScene | null;
  tray?: Pick<DecisionsTrayViewModel, "primary" | "rest"> | null;
};

export type ApprovalNavigationPlan = {
  /** Close the right panel (Board right-panel override or narrow Chat drawer) before focusing. */
  closeRightPanel: boolean;
  /** Target Board navigation level when the current Board rail does not render `cardId`; null keeps current nav. */
  boardTargetNav: BoardNavState | null;
  /** Expand the Chat pending-decisions tray (`showAll = true`) when `cardId` is hidden in `tray.rest`. */
  expandTray: boolean;
  /** Approval card ID to scroll to and focus after the view commits. */
  focusCardId: string;
};

export type ApprovalJumpReadinessInput = {
  mode: "chat" | "board";
  rightPanelOpen: boolean;
  rightPanelIsDrawer: boolean;
  activeBoardNav: BoardNavState;
  expectedBoardNav: BoardNavState | null;
  closeRightPanel: boolean;
  expandTray: boolean;
  trayShowAll: boolean;
};

/**
 * Returns true when `scene`'s L1 rail for `featureId` renders decision card `cardId`.
 */
export function l1RailContainsDecision(
  scene: BoardScene | null | undefined,
  featureId: string,
  cardId: string,
): boolean {
  if (!scene?.m8) return false;
  if (!scene.m8.decisions.some(decision => decision.cardId === cardId)) return false;
  const feature = scene.rail.features.find(item => item.featureId === featureId);
  if (!feature?.waitingForYou) return false;
  return feature.waitingForYou.items.some(
    item => item.kind === "decision" && item.cardId === cardId,
  );
}

/**
 * Structural equality for `BoardNavState`.
 */
export function boardNavEquals(a: BoardNavState, b: BoardNavState): boolean {
  if (a.level !== b.level) return false;
  switch (a.level) {
    case "L0":
      return true;
    case "branch":
      return b.level === "branch" && a.branchId === b.branchId;
    case "L1":
      return b.level === "L1" && a.featureId === b.featureId;
    case "L2":
      return b.level === "L2" && a.featureId === b.featureId && a.sampleId === b.sampleId;
  }
}

/**
 * Plans the UI state transitions needed to bring pending approval card `cardId` on screen
 * before scrolling to and focusing it:
 * - Board mode: close any open right panel (which replaces the rail), then keep L0/L1 if
 *   its rail already contains the card, zoom L2 -> L1 when that feature's L1 rail contains
 *   the card, or otherwise zoom to L0 where every pending decision is rendered.
 * - Chat mode: close the right panel when it is a narrow modal drawer (`inert`s the main
 *   pane), and expand the pending-decisions tray when the card is collapsed in `tray.rest`.
 */
export function planApprovalNavigation(input: ApprovalNavigationInput): ApprovalNavigationPlan {
  if (input.mode === "board") {
    const nav = input.boardNav ?? { level: "L0" };
    let boardTargetNav: BoardNavState | null = null;
    if (nav.level === "L1") {
      if (!l1RailContainsDecision(input.boardScene, nav.featureId, input.cardId)) {
        boardTargetNav = { level: "L0" };
      }
    } else if (nav.level === "L2") {
      boardTargetNav = l1RailContainsDecision(input.boardScene, nav.featureId, input.cardId)
        ? { level: "L1", featureId: nav.featureId }
        : { level: "L0" };
    } else if (nav.level === "branch") {
      boardTargetNav = { level: "L0" };
    }
    return {
      closeRightPanel: input.rightPanelOpen,
      boardTargetNav,
      expandTray: false,
      focusCardId: input.cardId,
    };
  }

  const inCollapsedTray = Boolean(
    input.tray &&
      input.tray.primary?.entry.id !== input.cardId &&
      input.tray.rest.some(item => item.entry.id === input.cardId),
  );

  return {
    closeRightPanel: input.rightPanelOpen && input.rightPanelIsDrawer,
    boardTargetNav: null,
    expandTray: inCollapsedTray,
    focusCardId: input.cardId,
  };
}

/**
 * Returns true once the planned UI transitions have committed and the approval card is
 * mounted and interactive in the DOM.
 */
export function isApprovalJumpReady(input: ApprovalJumpReadinessInput): boolean {
  if (input.mode === "board") {
    if (input.closeRightPanel && input.rightPanelOpen) return false;
    if (input.expectedBoardNav && !boardNavEquals(input.activeBoardNav, input.expectedBoardNav)) {
      return false;
    }
    return true;
  }

  if (input.closeRightPanel && input.rightPanelIsDrawer) return false;
  if (input.expandTray && !input.trayShowAll) return false;
  return true;
}
