import { useEffect, useState } from "react";
import type { BoardScene } from "@ygg/protocol";
import { candidateFrozenBindingRev } from "../state/board-truth.js";
import { FrozenBindingNote } from "./BoardTruth.js";
import {
  ApprovalDecisionPanel,
  ApprovalResolvedPanel,
  QuestionAnswerForm,
  ScrollableQuestionText,
  type AnswerOutcome,
} from "./M8DecisionControls.js";
import { questionCardText } from "../state/task-confirmation.js";
import { isCoordinatorChanged } from "../state/coordinator-confirm.js";
import { ConfirmChangedCoordinator, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";
import type { ConversationCardEntry, TaskOutcome, WorkItem, WorkItemDetailResponse } from "@ygg/protocol";
import { wasForceLanded } from "../state/m8-acceptance.js";
import { MergeFallbackLine, WaitingMergeLine, type TakeBackMergeFn } from "./PendingMerge.js";
import { findDependentTasksBuildingOn, formatTaskRebuildingDetail } from "../state/m8-tasks.js";
import { canEditCommitMessage, resolveReadyCommitSubject } from "../state/commit-message.js";
import type { LandLineFn } from "../state/merge-line.js";
import { resolveReadyCardMergeNote } from "../state/merge-note.js";
import { stripCheckOutput } from "../state/terminal-text.js";
import { localizeServerMessage } from "../state/server-messages.js";
import { STRINGS } from "../i18n/strings.js";
import { formatDiffStat } from "../state/diff-stat.js";
import { WaitingTime } from "./WaitingTime.js";
import { formatBoardTimestamp, formatShortSha } from "../state/board.js";
import {
  formatLocalizedDateTime,
  resolveApprovalOptionLabels,
  resolveMergeConflictDisplay,
} from "../state/m8-legibility.js";
import {
  deriveCardActions,
  formatConflictMarkersFailure,
  formatMergeRefusalReason,
  getActiveMergeRebuild,
  getActiveMergeRefusal,
  getQuestionResolutionLabel,
  getReassignOptions,
  isConflictMarkersCard,
  isLandRefusedCard,
  isSelfTaskCard,
  isSupersededCoordinatorQuestion,
  resolveReassignSelection,
  toReassignRouteTarget,
  type DeriveCardActionsOptions,
  type ReassignRouteTarget,
} from "../state/m8-cards.js";
import {
  createHostCheckConfirmation,
  executeLandAttempt,
  executeLandConfirmation,
  getInitialLandConfirmation,
  resolveFailedCheckEvidence,
  resolveVisibleHostCheckConfirmation,
  resolveVisibleLandConfirmation,
  type LandTaskFn,
  type PendingHostCheckConfirmation,
  type PendingLandConfirmation,
  type RunHostCheckFn,
} from "../state/m8-checks.js";
import {
  AcceptanceEvidence,
  CheckStatusPill,
  CommitSubjectLine,
  ConflictMarkersEvidence,
  DiffFlagChips,
  FailedCheckEvidenceRow,
  FalsificationEvidence,
  HostCheckConfirmationBox,
  HostCheckDetailBlock,
  HostCheckRunningPill,
  HostCheckStatusPill,
  LandConfirmationBox,
  MergeNote,
  MergeRebuildNotice,
  MergeRefusalNotice,
  ReviewVerdictLine,
  UnsavedCommitEditNotice,
} from "./CheckEvidence.js";

export type TaskPanelTab = "thread" | "diff" | "checks" | "land";

export type CardActionCallbacks = {
  onOpenTask: (taskId: string, tab?: TaskPanelTab) => void;
  onResolveApproval: (cardId: string, optionId: string) => Promise<void>;
  onAnswerQuestion: (cardId: string, text: string) => Promise<void>;
  onReassignRoute: (
    currentWorkItemId: string,
    routeCardId: string,
    target: ReassignRouteTarget,
  ) => Promise<void>;
  onLandTask: LandTaskFn;
  onLandLine?: LandLineFn;
  onTakeBackMerge?: TakeBackMergeFn;
  onRunHostCheckTask: RunHostCheckFn;
  onRebaseRetestTask: (taskId: string, candidateSha: string) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onDiscardTask: (taskId: string) => Promise<void>;
};

export function ConversationCardView({
  entry,
  workItemsById,
  taskOutcomes = [],
  showAcceptance = true,
  taskDetailsByWorkItemId,
  latestReadyCardIdByWorkItem,
  cardSuperseding,
  openTaskId = null,
  highlighted = false,
  boardScene,
  mergeBlockedByCommitEdit = false,
  callbacks,
}: {
  entry: ConversationCardEntry;
  workItemsById: ReadonlyMap<string, WorkItem>;
  taskOutcomes?: readonly TaskOutcome[];
  showAcceptance?: boolean;
  taskDetailsByWorkItemId?: ReadonlyMap<string, WorkItemDetailResponse>;
  latestReadyCardIdByWorkItem?: ReadonlyMap<string, string>;
  cardSuperseding?: DeriveCardActionsOptions;
  openTaskId?: string | null;
  highlighted?: boolean;
  boardScene?: BoardScene | null;
  mergeBlockedByCommitEdit?: boolean;
  callbacks: CardActionCallbacks;
}) {
  const mergedSuperseding: DeriveCardActionsOptions | undefined =
    cardSuperseding || latestReadyCardIdByWorkItem || openTaskId !== null
      ? {
          ...cardSuperseding,
          ...(latestReadyCardIdByWorkItem && !cardSuperseding?.latestReadyCardIdByWorkItem
            ? { latestReadyCardIdByWorkItem }
            : {}),
          ...(openTaskId !== null ? { openTaskId } : {}),
        }
      : undefined;
  const actions = deriveCardActions(entry, workItemsById, mergedSuperseding);
  const { card } = entry;
  const isSelfTask = isSelfTaskCard(card, openTaskId);

  const [busy, setBusy] = useState(false);
  const [landBusy, setLandBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [redirectRefused, setRedirectRefused] = useState(false);
  const redirectKey = `redirect:${entry.id}`;
  const redirectConfirm = useCoordinatorConfirm(redirectKey);
  const [pendingLandConfirm, setPendingLandConfirm] = useState<PendingLandConfirmation | null>(
    null,
  );
  const [pendingHostCheckConfirm, setPendingHostCheckConfirm] =
    useState<PendingHostCheckConfirmation | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const liveWorkItem =
    "workItemId" in card && card.workItemId ? workItemsById.get(card.workItemId) : undefined;
  const readyAcceptance = card.kind === "task_ready"
    ? (liveWorkItem?.candidateSha === card.candidate.candidateSha
      ? liveWorkItem.acceptance ?? card.candidate.acceptance
      : card.candidate.acceptance)
    : undefined;
  const landRefused = isLandRefusedCard(card);
  const conflictMarkers = isConflictMarkersCard(card);
  const activeMergeRefusal =
    card.kind === "task_ready" && !actions.isSettled
      ? getActiveMergeRefusal(liveWorkItem, undefined, {
          candidateSha: card.candidate.candidateSha,
          inFlight: landBusy,
          latestLandRefusedByWorkItem: mergedSuperseding?.latestLandRefusedByWorkItem,
        })
      : null;
  const activeMergeRebuild =
    card.kind === "task_ready"
      ? getActiveMergeRebuild(liveWorkItem, undefined, {
          candidateSha: card.candidate.candidateSha,
          isLatestReadyCard: !(
            mergedSuperseding?.latestReadyCardIdByWorkItem &&
            mergedSuperseding.latestReadyCardIdByWorkItem.get(card.workItemId) !== entry.id
          ),
          latestTaskRebuildingByWorkItem: mergedSuperseding?.latestTaskRebuildingByWorkItem,
        })
      : null;
  const cardPendingMerge =
    card.kind === "task_ready" &&
    (mergedSuperseding?.latestReadyCardIdByWorkItem?.get(card.workItemId) ?? entry.id) === entry.id
      ? liveWorkItem?.pendingMerge
      : undefined;
  const readyHeaderRebuilding = card.kind === "task_ready" && activeMergeRebuild !== null;
  const refusalMergedLater =
    landRefused && actions.kind === "task_failed" && actions.mergedLater === true;
  const activeLandConfirm =
    card.kind === "task_ready" && !actions.isSettled
      ? resolveVisibleLandConfirmation(
          pendingLandConfirm,
          liveWorkItem,
          card.candidate.candidateSha,
          { isCardSettled: actions.isSettled },
        )
      : null;
  const activeHostCheckConfirm =
    card.kind === "task_ready" && !actions.isSettled
      ? resolveVisibleHostCheckConfirmation(
          pendingHostCheckConfirm,
          liveWorkItem,
          card.candidate.candidateSha,
          { isCardSettled: actions.isSettled },
        )
      : null;
  const failedCheckEvidence =
    card.kind === "task_failed" && !landRefused && !conflictMarkers
      ? resolveFailedCheckEvidence(card.checks, liveWorkItem?.checks, {
          isSettled: actions.isSettled,
        })
      : null;
  const reassignOptions =
    card.kind === "task_routed"
      ? getReassignOptions(card, workItemsById, {
          formatTaskLabel: target => `#${target.number} ${target.title}`,
        })
      : [];
  const effectiveReassignTargetId =
    actions.kind === "task_routed"
      ? resolveReassignSelection(reassignTargetId, reassignOptions)
      : "";
  const readyPersonInstructionCount =
    card.kind === "task_ready"
      ? (card.candidate.personInstructionCount ??
          (liveWorkItem?.candidateSha === card.candidate.candidateSha
            ? liveWorkItem.personInstructionCount
            : undefined) ??
          0)
      : 0;
  const readyMergeNote =
    card.kind === "task_ready"
      ? resolveReadyCardMergeNote(card, liveWorkItem)
      : null;

  const taskNumberById = (workItemId: string): number | string =>
    workItemsById.get(workItemId)?.number ?? workItemId;

  const taskTitleById = (workItemId: string): string | null =>
    workItemsById.get(workItemId)?.title ?? null;

  const cardMergeConflict =
    card.kind === "task_failed"
      ? resolveMergeConflictDisplay({ card, item: liveWorkItem })
      : null;

  const hasCardOverlayOpen = Boolean(
    confirmDiscardOpen || activeLandConfirm || activeHostCheckConfirm || reassignOpen,
  );
  useEffect(() => {
    if (!hasCardOverlayOpen || typeof window === "undefined") return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || busy) return;
      if (confirmDiscardOpen) {
        event.preventDefault();
        event.stopPropagation();
        setConfirmDiscardOpen(false);
        return;
      }
      if (activeLandConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPendingLandConfirm(null);
        return;
      }
      if (activeHostCheckConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPendingHostCheckConfirm(null);
        return;
      }
      if (reassignOpen) {
        event.preventDefault();
        event.stopPropagation();
        setReassignOpen(false);
        setRedirectRefused(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [activeHostCheckConfirm, activeLandConfirm, busy, confirmDiscardOpen, hasCardOverlayOpen, reassignOpen]);

  async function runBusy(fn: () => Promise<void>, opts?: { isLand?: boolean }) {
    setBusy(true);
    if (opts?.isLand) setLandBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof Error && err.message.trim()
          ? localizeServerMessage(err.message.trim())
          : STRINGS.conversation.sendFailedGeneric,
      );
    } finally {
      setBusy(false);
      if (opts?.isLand) setLandBusy(false);
    }
  }

  async function redirect() {
    if (card.kind !== "task_routed") return;
    const target = toReassignRouteTarget(effectiveReassignTargetId);
    if (!target) return;
    redirectConfirm?.clear();
    await runBusy(async () => {
      try {
        await callbacks.onReassignRoute(card.workItemId, entry.id, target);
      } catch (err) {
        setRedirectRefused(isCoordinatorChanged(err));
        if (isCoordinatorChanged(err)) return;
        throw err;
      }
      setRedirectRefused(false);
      setReassignOpen(false);
    });
  }

  return (
    <article
      id={`m8-card-${entry.id}`}
      data-card-id={entry.id}
      data-card-kind={card.kind}
      data-card-variant={landRefused ? "land_refused" : conflictMarkers ? "conflict_markers" : undefined}
      data-settled={actions.isSettled ? "true" : "false"}
      data-merged-later={refusalMergedLater ? "true" : undefined}
      className={`m8-card m8-card-${card.kind} ${landRefused ? "m8-card-land-refused" : ""} ${
        conflictMarkers ? "m8-card-conflict-markers" : ""
      } ${actions.isSettled ? "is-settled" : ""} ${highlighted ? "is-highlighted" : ""}`}
    >
      <header className="m8-card-header">
        <div className="m8-card-title-row">
          {card.kind !== "task_rebuilding" && (
            <span
              className="m8-card-kind-label"
              data-merge-rebuilding={readyHeaderRebuilding ? "true" : undefined}
            >
              {landRefused
                ? STRINGS.cards.landRefusedTitle
                : cardPendingMerge
                  ? STRINGS.mergeWait.status
                  : readyHeaderRebuilding
                  ? STRINGS.task.status.rebuilding
                  : STRINGS.cards.kinds[card.kind]}
            </span>
          )}
          {refusalMergedLater && (
            <span className="meta-pill m8-merged-later-pill">
              {STRINGS.cards.landRefusedMergedLater}
            </span>
          )}
          {"taskNumber" in card &&
            (isSelfTask ? (
              <span className="m8-task-chip is-static" title={`#${card.taskNumber}`}>
                {taskTitleById(card.workItemId) && (
                  <span className="m8-task-chip-title">{taskTitleById(card.workItemId)}</span>
                )}
                <span className="m8-task-chip-num">#{card.taskNumber}</span>
              </span>
            ) : (
              <button
                type="button"
                className="m8-task-chip"
                title={`#${card.taskNumber}`}
                onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
              >
                {taskTitleById(card.workItemId) && (
                  <span className="m8-task-chip-title">{taskTitleById(card.workItemId)}</span>
                )}
                <span className="m8-task-chip-num">#{card.taskNumber}</span>
              </button>
            ))}
          {!("taskNumber" in card) &&
            card.workItemId &&
            (isSelfTask ? (
              <span className="m8-task-chip is-static" title={`#${taskNumberById(card.workItemId)}`}>
                {taskTitleById(card.workItemId) && (
                  <span className="m8-task-chip-title">{taskTitleById(card.workItemId)}</span>
                )}
                <span className="m8-task-chip-num">#{taskNumberById(card.workItemId)}</span>
              </span>
            ) : (
              <button
                type="button"
                className="m8-task-chip"
                title={`#${taskNumberById(card.workItemId)}`}
                onClick={() => callbacks.onOpenTask(card.workItemId!, "thread")}
              >
                {taskTitleById(card.workItemId) && (
                  <span className="m8-task-chip-title">{taskTitleById(card.workItemId)}</span>
                )}
                <span className="m8-task-chip-num">#{taskNumberById(card.workItemId)}</span>
              </button>
            ))}
          {!("taskNumber" in card) && !card.workItemId && (
            <span className="m8-origin-label" data-card-origin="coordinator">
              {STRINGS.conversation.coordinatorLabel}
            </span>
          )}
          {card.kind === "task_rebuilding" && (
            <span className="muted-note" data-rebuilding-event="true">
              {formatTaskRebuildingDetail(card.detail)}
            </span>
          )}
        </div>
        {(card.kind === "approval" || card.kind === "question") && !card.resolution && (
          <WaitingTime since={entry.createdAt} />
        )}
        {(() => {
          const timeTooltip = formatLocalizedDateTime(entry.createdAt) ?? undefined;
          return (
            <span className="m8-card-time" title={timeTooltip} data-time-tooltip={timeTooltip}>
              {formatBoardTimestamp(entry.createdAt)}
            </span>
          );
        })()}
      </header>
      {card.kind === "acceptance_blocked" && <p>{stripCheckOutput(card.detail)}</p>}

      {card.kind === "task_created" && actions.kind === "task_created" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{card.title}</div>
          {card.overlappingWorkItemIds.length > 0 && (
            <div className="m8-card-warn">
              {STRINGS.cards.overlapWarning}:{" "}
              {card.overlappingWorkItemIds.map(id => `#${taskNumberById(id)}`).join(", ")}
            </div>
          )}
          {!isSelfTask && (
            <div className="m8-card-actions">
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={!actions.canInspect}
                onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
              >
                {STRINGS.cards.inspectTask}
              </button>
            </div>
          )}
        </div>
      )}

      {card.kind === "task_routed" && actions.kind === "task_routed" && (
        <div className="m8-card-body">
          <div className="m8-routing-row">
            {card.reassignedTo === "coordinator" ? (
              <span
                className="m8-routing-chip is-coordinator"
                data-reassigned-to="coordinator"
              >
                {STRINGS.cards.routedChipPrefix} {STRINGS.conversation.coordinatorLabel}
              </span>
            ) : isSelfTask ? (
              <span className="m8-routing-chip is-static">
                {STRINGS.cards.routedChipPrefix} #{card.taskNumber}
              </span>
            ) : (
              <button
                type="button"
                className="m8-routing-chip"
                onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
              >
                {STRINGS.cards.routedChipPrefix} #{card.taskNumber}
              </button>
            )}
            <span className="meta-pill" data-delivery={card.delivery}>
              {STRINGS.cards.deliveryLabels[card.delivery]}
            </span>
            {card.previousWorkItemId && (
              <span className="muted-note">
                {STRINGS.cards.reassignedFrom} #{taskNumberById(card.previousWorkItemId)}
              </span>
            )}
            {actions.canReassign && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={busy}
                onClick={() => {
                  setReassignOpen(open => !open);
                  setRedirectRefused(false);
                  setReassignTargetId(reassignOptions[0]?.value ?? "");
                }}
              >
                {STRINGS.cards.reassignButton}
              </button>
            )}
          </div>

          {reassignOpen && actions.canReassign && (
            <div className="m8-inline-reassign">
              <label className="m8-inline-label" htmlFor={`reassign-${entry.id}`}>
                {STRINGS.cards.reassignToLabel}
              </label>
              <select
                id={`reassign-${entry.id}`}
                className="select"
                value={effectiveReassignTargetId}
                onChange={event => {
                  setReassignTargetId(event.target.value);
                  setRedirectRefused(false);
                }}
              >
                {reassignOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy || redirectConfirm?.confirming || !effectiveReassignTargetId}
                onClick={() => void redirect()}
              >
                {STRINGS.cards.confirmReassign}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => {
                  setReassignOpen(false);
                  setRedirectRefused(false);
                }}
              >
                {STRINGS.cards.cancelReassign}
              </button>
              {redirectRefused && <ConfirmChangedCoordinator requestKey={redirectKey} repeat={redirect} />}
            </div>
          )}
        </div>
      )}

      {card.kind === "task_ready" && actions.kind === "task_ready" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <code className="board-sha" title={card.candidate.candidateSha}>
              {formatShortSha(card.candidate.candidateSha)}
            </code>
            <CheckStatusPill
              checks={card.candidate.checks}
              targetBranch={liveWorkItem?.targetBranch}
            />
            {actions.hostCheckRunning ? (
              <HostCheckRunningPill />
            ) : (
              card.candidate.hostCheck && (
                <HostCheckStatusPill hostCheck={card.candidate.hostCheck} />
              )
            )}
          </div>
          {!actions.hostCheckRunning && card.candidate.hostCheck && (
            <HostCheckDetailBlock hostCheck={card.candidate.hostCheck} />
          )}
          {!actions.isSettled &&
            card.candidate.checks.outcome === "partial" &&
            actions.hostCheckPassedForCandidate && (
              <div className="m8-host-check-passed-text">
                {STRINGS.checks.hostPassedWaivesPartial(
                  formatShortSha(card.candidate.candidateSha),
                )}
              </div>
            )}
          <FrozenBindingNote
            rev={actions.isSettled
              ? undefined
              : candidateFrozenBindingRev(liveWorkItem, card.candidate.candidateSha, boardScene)}
          />
          <ReviewVerdictLine
            verdict={card.candidate.reviewVerdict}
            reworkCount={card.candidate.reworkCount}
          />
          {readyPersonInstructionCount > 0 && (
            <div className="m8-person-instructions-row">
              {isSelfTask ? (
                <span
                  className="m8-person-instructions-link is-static"
                  data-person-instructions={readyPersonInstructionCount}
                >
                  {STRINGS.cards.personInstructionsCount(readyPersonInstructionCount)}
                </span>
              ) : (
                <button
                  type="button"
                  className="m8-person-instructions-link"
                  data-person-instructions={readyPersonInstructionCount}
                  onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
                >
                  {STRINGS.cards.personInstructionsCount(readyPersonInstructionCount)}
                </button>
              )}
            </div>
          )}
          {showAcceptance && <AcceptanceEvidence acceptance={readyAcceptance} />}
          <DiffFlagChips diffFlags={card.candidate.diffFlags} />
          <FalsificationEvidence
            falsification={card.candidate.falsification}
            isLanded={
              liveWorkItem?.state === "landed" &&
              liveWorkItem.candidateSha === card.candidate.candidateSha
            }
            diff={(() => {
              const detail = taskDetailsByWorkItemId?.get(card.workItemId);
              return detail && detail.workItem.candidateSha === card.candidate.candidateSha
                ? detail.diff
                : null;
            })()}
            diffStat={card.candidate.diffStat}
            diffFlags={card.candidate.diffFlags}
            compact
          />
          {card.candidate.diffStat && (
            <pre className="m8-diffstat-box">{formatDiffStat(card.candidate.diffStat)}</pre>
          )}
          {actions.disabledReason && (
            <div className="muted-note">{actions.disabledReason}</div>
          )}
          {!actions.isSettled && (
            <MergeFallbackLine fallback={liveWorkItem?.mergeFallback} item={liveWorkItem} />
          )}
          {cardPendingMerge && (
            <WaitingMergeLine
              taskId={card.workItemId}
              pendingMerge={cardPendingMerge}
              onTakeBack={callbacks.onTakeBackMerge}
            />
          )}

          {!actions.isSettled && !cardPendingMerge && (
            <CommitSubjectLine
              subject={
                resolveReadyCommitSubject(liveWorkItem) ??
                card.candidate.commit?.subject ??
                null
              }
              canEdit={Boolean(
                actions.canLand &&
                  !busy &&
                  liveWorkItem &&
                  canEditCommitMessage(liveWorkItem),
              )}
              compact
              onEdit={() => callbacks.onOpenTask(card.workItemId, "land")}
            />
          )}

          {mergeBlockedByCommitEdit && actions.canLand && !cardPendingMerge && (
            <UnsavedCommitEditNotice
              compact
              onOpenEdit={() => callbacks.onOpenTask(card.workItemId, "land")}
            />
          )}

          {!cardPendingMerge && <MergeNote note={readyMergeNote} compact />}

          <div className="m8-card-actions">
            {!cardPendingMerge && <button
              key="merge"
              type="button"
              className={`btn btn-sm ${actions.canLand ? "btn-primary" : "btn-subtle"}`}
              disabled={!actions.canLand || busy || mergeBlockedByCommitEdit}
              title={
                mergeBlockedByCommitEdit
                  ? STRINGS.task.commit.unsavedBlocksMerge
                  : (actions.disabledReason ?? undefined)
              }
              onClick={() => {
                if (mergeBlockedByCommitEdit) return;
                setPendingHostCheckConfirm(null);
                const effectiveHostCheck = liveWorkItem?.hostCheck ?? card.candidate.hostCheck;
                const initialConfirm = getInitialLandConfirmation(
                  card.candidate.checks,
                  actions.candidateSha,
                  card.candidate.diffFlags,
                  effectiveHostCheck,
                  liveWorkItem?.state,
                  readyAcceptance,
                  liveWorkItem?.targetBranch,
                );
                if (initialConfirm) {
                  setPendingLandConfirm(initialConfirm);
                  return;
                }
                void runBusy(
                  async () => {
                    const { pendingConfirmation } = await executeLandAttempt({
                      workItemId: card.workItemId,
                      candidateSha: actions.candidateSha,
                      checks: card.candidate.checks,
                      diffFlags: card.candidate.diffFlags,
                      hostCheck: effectiveHostCheck,
                      acceptance: readyAcceptance,
                      liveWorkItem,
                      onLand: callbacks.onLandTask,
                    });
                    setPendingLandConfirm(pendingConfirmation);
                  },
                  { isLand: true },
                );
              }}
            >
              {landBusy || liveWorkItem?.state === "landing"
                ? STRINGS.task.actions.landing
                : actions.mergeFirst !== undefined
                  ? STRINGS.chain.mergeFirst(actions.mergeFirst)
                  : STRINGS.cards.landButton}
            </button>}
            {actions.canRunHostCheck && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={busy}
                onClick={() => {
                  setPendingLandConfirm(null);
                  const confirm = createHostCheckConfirmation(
                    liveWorkItem,
                    actions.candidateSha,
                    card.candidate.diffFlags,
                  );
                  setPendingHostCheckConfirm(confirm);
                }}
              >
                {STRINGS.checks.runHostCheckButton}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "diff")}
            >
              {STRINGS.cards.diffButton}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "checks")}
            >
              {STRINGS.cards.checksButton}
            </button>
            {actions.canRebaseRetest && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={busy}
                onClick={() =>
                  void runBusy(() =>
                    callbacks.onRebaseRetestTask(card.workItemId, actions.candidateSha),
                  )
                }
              >
                {STRINGS.cards.rebaseRetestButton}
              </button>
            )}
          </div>

          <MergeRefusalNotice refusal={activeMergeRefusal} />
          <MergeRebuildNotice rebuild={activeMergeRebuild} />

          {activeHostCheckConfirm && (
            <HostCheckConfirmationBox
              confirmation={activeHostCheckConfirm}
              busy={busy}
              onOpenDiff={() => callbacks.onOpenTask(card.workItemId, "diff")}
              onConfirm={() =>
                void runBusy(async () => {
                  await callbacks.onRunHostCheckTask(
                    card.workItemId,
                    activeHostCheckConfirm.candidateSha,
                  );
                  setPendingHostCheckConfirm(null);
                })
              }
              onCancel={() => setPendingHostCheckConfirm(null)}
            />
          )}

          {activeLandConfirm && (
            <LandConfirmationBox
              confirmation={activeLandConfirm}
              busy={busy}
              onConfirm={() =>
                void runBusy(
                  async () => {
                    const { pendingConfirmation } = await executeLandConfirmation({
                      workItemId: card.workItemId,
                      pending: activeLandConfirm,
                      liveWorkItem,
                      fallbackDiffFlags: card.candidate.diffFlags,
                      fallbackAcceptance: readyAcceptance,
                      onLand: callbacks.onLandTask,
                    });
                    setPendingLandConfirm(pendingConfirmation);
                  },
                  { isLand: true },
                )
              }
              onCancel={() => setPendingLandConfirm(null)}
            />
          )}
        </div>
      )}

      {card.kind === "task_failed" && actions.kind === "task_failed" && (
        <div className="m8-card-body">
          {landRefused ? (
            <>
              <div className="m8-card-meta-row">
                <span className="m8-inline-label">{STRINGS.cards.landRefusedCandidateLabel}</span>
                <code className="board-sha" title={card.failure.candidateSha}>
                  {formatShortSha(card.failure.candidateSha)}
                </code>
              </div>
              <div className="m8-card-error-text">
                {stripCheckOutput(formatMergeRefusalReason({
                  refusal: card.failure.refusal,
                  reason: card.detail,
                }))}
              </div>
              {!refusalMergedLater && (
                <div className="m8-card-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    disabled={!actions.canInspectLand}
                    onClick={() => callbacks.onOpenTask(card.workItemId, "land")}
                  >
                    {STRINGS.cards.openLandButton}
                  </button>
                </div>
              )}
            </>
          ) : conflictMarkers ? (
            <>
              <ConflictMarkersEvidence
                summary={formatConflictMarkersFailure(card.failure)}
                detail={card.detail}
              />
              {(!isSelfTask || actions.canDiscard) && (
                <div className="m8-card-actions">
                  {!isSelfTask && (
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
                    >
                      {STRINGS.cards.inspectTask}
                    </button>
                  )}
                  {actions.canDiscard && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-subtle"
                      disabled={busy}
                      aria-expanded={confirmDiscardOpen}
                      onClick={() => setConfirmDiscardOpen(true)}
                    >
                      {STRINGS.cards.discardButton}
                    </button>
                  )}
                </div>
              )}
              {confirmDiscardOpen && actions.canDiscard && (
                <div
                  className="m8-confirm-box m8-discard-confirm-box"
                  role="alertdialog"
                  data-discard-confirm="true"
                  aria-label={STRINGS.task.discardConfirmTitle(card.taskNumber)}
                >
                  <strong>{STRINGS.task.discardConfirmTitle(card.taskNumber)}</strong>
                  <p>
                    {STRINGS.task.discardConfirmBody(
                      findDependentTasksBuildingOn(card.workItemId, [...workItemsById.values()]),
                    )}
                  </p>
                  <div className="m8-card-actions">
                    <button
                      type="button"
                      className="btn btn-sm m8-btn-danger-solid"
                      data-action="confirm-discard"
                      disabled={busy}
                      onClick={() =>
                        void runBusy(async () => {
                          await callbacks.onDiscardTask(card.workItemId);
                          setConfirmDiscardOpen(false);
                        })
                      }
                    >
                      {STRINGS.task.discardConfirmProceed}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      data-action="cancel-discard"
                      disabled={busy}
                      onClick={() => setConfirmDiscardOpen(false)}
                    >
                      {STRINGS.task.discardConfirmCancel}
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <FailedCheckEvidenceRow evidence={failedCheckEvidence} />
              <div
                className="m8-card-error-text"
                data-merge-conflict={cardMergeConflict ? "true" : undefined}
              >
                {cardMergeConflict
                  ? cardMergeConflict.label
                  : localizeServerMessage(stripCheckOutput(card.detail))}
              </div>
              {(!isSelfTask || actions.canDiscard) && (
                <div className="m8-card-actions">
                  {!isSelfTask && (
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      onClick={() => callbacks.onOpenTask(card.workItemId, "checks")}
                    >
                      {STRINGS.cards.inspectTask}
                    </button>
                  )}
                  {actions.canDiscard && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-subtle"
                      disabled={busy}
                      aria-expanded={confirmDiscardOpen}
                      onClick={() => setConfirmDiscardOpen(true)}
                    >
                      {STRINGS.cards.discardButton}
                    </button>
                  )}
                </div>
              )}
              {confirmDiscardOpen && actions.canDiscard && (
                <div
                  className="m8-confirm-box m8-discard-confirm-box"
                  role="alertdialog"
                  data-discard-confirm="true"
                  aria-label={STRINGS.task.discardConfirmTitle(card.taskNumber)}
                >
                  <strong>{STRINGS.task.discardConfirmTitle(card.taskNumber)}</strong>
                  <p>
                    {STRINGS.task.discardConfirmBody(
                      findDependentTasksBuildingOn(card.workItemId, [...workItemsById.values()]),
                    )}
                  </p>
                  <div className="m8-card-actions">
                    <button
                      type="button"
                      className="btn btn-sm m8-btn-danger-solid"
                      data-action="confirm-discard"
                      disabled={busy}
                      onClick={() =>
                        void runBusy(async () => {
                          await callbacks.onDiscardTask(card.workItemId);
                          setConfirmDiscardOpen(false);
                        })
                      }
                    >
                      {STRINGS.task.discardConfirmProceed}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      data-action="cancel-discard"
                      disabled={busy}
                      onClick={() => setConfirmDiscardOpen(false)}
                    >
                      {STRINGS.task.discardConfirmCancel}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {card.kind === "task_stalled" && actions.kind === "task_stalled" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{STRINGS.cards.stallReasons[card.reason]}</div>
          <div className="muted-note">
            {STRINGS.cards.stallSince(formatBoardTimestamp(card.since))}
            {card.clearedAt ? ` · ${STRINGS.cards.stallCleared} ${formatBoardTimestamp(card.clearedAt)}` : ""}
          </div>
          {(!isSelfTask || actions.canCancel) && (
            <div className="m8-card-actions">
              {!isSelfTask && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
                >
                  {STRINGS.cards.inspectTask}
                </button>
              )}
              {actions.canCancel && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-subtle"
                  disabled={busy}
                  onClick={() => void runBusy(() => callbacks.onCancelTask(card.workItemId))}
                >
                  {STRINGS.cards.cancelTaskButton}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {card.kind === "task_base_behind" && actions.kind === "task_base_behind" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">
            {STRINGS.cards.baseBehindSummary(card.targetBranch, card.commitsBehind)} (
            <code className="board-sha">{formatShortSha(card.targetSha)}</code>)
          </div>
          {(!isSelfTask || (actions.canRebaseRetest && actions.rebaseCandidateSha)) && (
            <div className="m8-card-actions">
              {actions.canRebaseRetest && actions.rebaseCandidateSha && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() =>
                    void runBusy(() =>
                      callbacks.onRebaseRetestTask(card.workItemId, actions.rebaseCandidateSha!),
                    )
                  }
                >
                  {STRINGS.cards.rebaseRetestButton}
                </button>
              )}
              {!isSelfTask && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => callbacks.onOpenTask(card.workItemId, "land")}
                >
                  {STRINGS.cards.inspectTask}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {card.kind === "approval" && actions.kind === "approval" && (
        <div className="m8-card-body">
          {card.resolution ? (
            (() => {
              const chosenOptionId = card.resolution.optionId;
              if (chosenOptionId === null) {
                return (
                  <ApprovalResolvedPanel
                    commandText={card.title}
                    toolKind={card.toolKind}
                    resolutionLabel={STRINGS.cards.approvalCancelled}
                  />
                );
              }
              const resolvedOptions = resolveApprovalOptionLabels(card.options);
              const chosen = resolvedOptions.find(opt => opt.optionId === chosenOptionId);
              const label = chosen?.label ?? chosenOptionId;
              return (
                <ApprovalResolvedPanel
                  commandText={card.title}
                  toolKind={card.toolKind}
                  resolutionLabel={`${STRINGS.cards.approvalResolved}: ${label}`}
                  resolutionTooltip={chosen?.tooltip}
                />
              );
            })()
          ) : (
            <ApprovalDecisionPanel
              approvalKey={entry.id}
              commandText={card.title}
              purpose={card.purpose}
              touchesCheckout={card.touchesCheckout}
              toolKind={card.toolKind}
              options={card.options}
              busy={busy}
              canResolve={actions.canResolve}
              onSelectOption={optionId =>
                void runBusy(() => callbacks.onResolveApproval(entry.id, optionId))
              }
            />
          )}
        </div>
      )}

      {card.kind === "question" && actions.kind === "question" && (
        <div className="m8-card-body">
          <ScrollableQuestionText
            id={`card-question-text-${entry.id}`}
            text={questionCardText(card)}
            className="m8-card-main-text m8-question-text"
          />
          {card.resolution ? (
            <div className="m8-card-resolved">
              <span
                className="meta-pill"
                data-question-resolution={
                  isSupersededCoordinatorQuestion(card) ? "superseded" : card.resolution.status
                }
              >
                {getQuestionResolutionLabel(card)}
              </span>
            </div>
          ) : (
            <QuestionAnswerForm
              requestKey={entry.id}
              taskConfirmation={Boolean(card.taskConfirmation)}
              shortAnswer={card.shortAnswer}
              canDecline={!card.workItemId}
              ariaLabelledBy={`card-question-text-${entry.id}`}
              busy={busy}
              canAnswer={actions.canAnswer}
              onSubmitAnswer={async trimmed => {
                let outcome: AnswerOutcome = true;
                await runBusy(async () => {
                  try {
                    await callbacks.onAnswerQuestion(entry.id, trimmed);
                  } catch (err) {
                    if (isCoordinatorChanged(err)) {
                      outcome = "coordinator_changed";
                      return;
                    }
                    outcome = false;
                    throw err;
                  }
                });
                return outcome;
              }}
            />
          )}
        </div>
      )}

      {card.kind === "task_worker_finished" && actions.kind === "task_worker_finished" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <code className="board-sha" title={card.tipSha}>{formatShortSha(card.tipSha)}</code>
          </div>
          <pre className="m8-diffstat-box">{formatDiffStat(card.diffStat)}</pre>
          {!isSelfTask && (
            <div className="m8-card-actions">
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={!actions.canInspect}
                onClick={() => callbacks.onOpenTask(card.workItemId, "diff")}
              >
                {STRINGS.cards.inspectTask}
              </button>
            </div>
          )}
        </div>
      )}

      {card.kind === "task_landed" && actions.kind === "task_landed" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <span>{STRINGS.cards.landedSummary(card.targetBranch)}</span>
            {wasForceLanded(card, taskOutcomes) && (
              <span className="m8-force-landed">{STRINGS.acceptance.forceLanded}</span>
            )}
            <code className="board-sha" title={card.candidateSha}>
              {formatShortSha(card.candidateSha)}
            </code>
          </div>
          {!isSelfTask && (
            <div className="m8-card-actions">
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={!actions.canInspect}
                onClick={() => callbacks.onOpenTask(card.workItemId, "land")}
              >
                {STRINGS.cards.inspectTask}
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="inline-error m8-card-error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}
