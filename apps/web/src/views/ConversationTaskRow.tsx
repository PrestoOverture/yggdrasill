import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import type { TaskRowViewModel } from "../state/m8-legibility.js";
import type { PendingLandConfirmation } from "../state/m8-checks.js";
import { executeTaskContinue } from "../state/m8-tasks.js";
import type { ConnectionStatus } from "../state/reconnect.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import {
  resolveWorkerTooltipPlacement,
  type WorkerTooltipPlacement,
} from "../state/worker-mark.js";
import { canEditCommitMessage, resolveReadyCommitSubject } from "../state/commit-message.js";
import {
  buildLandLinePayload,
  hasUnsavedCommitInLine,
  isMergeLineDisabledBecauseMerging,
  resolveOpenMergeLineCandidates,
  type LandLineFn,
} from "../state/merge-line.js";
import { localizeServerMessage } from "../state/server-messages.js";
import { resolveWorkItemMergeNote } from "../state/merge-note.js";
import {
  CommitSubjectLine,
  LandConfirmationBox,
  MergeNote,
  MergeRebuildNotice,
  MergeRefusalNotice,
  UnsavedCommitEditNotice,
} from "./CheckEvidence.js";
import {
  MergeLineDisabledNote,
  MergeLinePreviewList,
  MergeLineStopNotice,
  MergeLineTriggerButton,
  OnTopOfBadge,
} from "./MergeLineControls.js";
import { WorkerMark } from "./WorkerMark.js";
import { MergeFallbackLine, TakeBackButton, type TakeBackMergeFn } from "./PendingMerge.js";
import { FrozenBindingNote } from "./BoardTruth.js";

function TaskRowStatusIcon({
  tone,
  animated,
  hasWarningMark,
  unreviewed = false,
}: {
  tone: TaskRowViewModel["tone"];
  animated: boolean;
  hasWarningMark: boolean;
  unreviewed?: boolean;
}) {
  if (tone === "working") {
    return (
      <span
        className={`m8-task-row-icon ${animated ? "is-animated" : ""}`}
        data-tone="working"
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" width="14" height="14">
          <circle
            cx="8"
            cy="8"
            r="5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={animated ? "20 12" : undefined}
          />
          <circle cx="8" cy="8" r="2.2" fill="currentColor" />
        </svg>
      </span>
    );
  }
  if (tone === "needs_you") {
    return (
      <span className="m8-task-row-icon" data-tone="needs_you" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path
            d="M8 2L14 13H2L8 2Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M8 6.2V9.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="8" cy="11.4" r="0.9" fill="currentColor" />
        </svg>
      </span>
    );
  }
  if (tone === "stalled") {
    return (
      <span className="m8-task-row-icon" data-tone="stalled" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M6.4 5.6V10.4M9.6 5.6V10.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  if (tone === "ready") {
    return (
      <span
        className="m8-task-row-icon"
        data-tone="ready"
        data-ready-unreviewed={unreviewed ? "true" : undefined}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" width="14" height="14">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path
            d={hasWarningMark ? "M8 5.2V8.8" : "M5.3 8.1L7.1 9.9L10.9 6.1"}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {hasWarningMark && <circle cx="8" cy="10.9" r="0.85" fill="currentColor" />}
        </svg>
      </span>
    );
  }
  if (tone === "merged") {
    return (
      <span className="m8-task-row-icon" data-tone="merged" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path
            d="M4.2 8.2L6.9 10.9L12 5.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  if (tone === "failed") {
    return (
      <span className="m8-task-row-icon" data-tone="failed" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path
            d="M5 5L11 11M11 5L5 11"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }
  if (tone === "queued") {
    return (
      <span className="m8-task-row-icon" data-tone="queued" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <circle
            cx="8"
            cy="8"
            r="5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2.5 2"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className="m8-task-row-icon" data-tone="stopped" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="14" height="14">
        <rect x="5" y="5" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </span>
  );
}

export type ConversationTaskRowProps = {
  row: TaskRowViewModel;
  workItem?: WorkItem;
  allWorkItems?: readonly WorkItem[];
  /** Set when the Ready candidate was checked with an older binding. */
  frozenBindingRev?: number;
  disconnected: boolean;
  connectionStatus?: ConnectionStatus;
  landBusy: boolean;
  mergeBlockedByCommitEdit?: boolean;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  isTopOfLine?: boolean;
  hideLineMergeButton?: boolean;
  hideLineStopNotice?: boolean;
  landConfirmation: PendingLandConfirmation | null;
  onOpenTask: (workItemId: string, tab?: "thread" | "diff" | "checks" | "land") => void;
  onShowApproval?: (cardId: string) => void;
  onContinueTask?: (taskId: string, text: string) => Promise<void>;
  onLandClick: (workItem: WorkItem) => void;
  onConfirmLand: (confirmation: PendingLandConfirmation, workItem: WorkItem) => void;
  onCancelLand: () => void;
  onLandLine?: LandLineFn;
  onTakeBack?: TakeBackMergeFn;
};

export function ConversationTaskRow({
  row,
  workItem,
  allWorkItems,
  frozenBindingRev,
  disconnected,
  connectionStatus,
  landBusy,
  mergeBlockedByCommitEdit = false,
  unsavedCommitTaskIds,
  isTopOfLine = true,
  hideLineMergeButton = false,
  hideLineStopNotice = false,
  landConfirmation,
  onOpenTask,
  onShowApproval,
  onContinueTask,
  onLandClick,
  onConfirmLand,
  onCancelLand,
  onLandLine,
  onTakeBack,
}: ConversationTaskRowProps) {
  const uiLocale = useUiLocale();
  const [continueBusy, setContinueBusy] = useState(false);
  const [continueError, setContinueError] = useState<string | null>(null);
  const continueInFlightRef = useRef(false);
  const [openedLineSnapshot, setOpenedLineSnapshot] = useState<
    readonly { workItemId: string; candidateSha: string }[] | null
  >(null);
  const [lineBusy, setLineBusy] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  useEffect(() => {
    setContinueError(null);
  }, [row.workItemId, row.state]);

  useEffect(() => {
    setOpenedLineSnapshot(null);
    setLineError(null);
  }, [row.workItemId]);

  async function handleContinue() {
    if (!workItem || !onContinueTask || disconnected || continueInFlightRef.current) return;
    setContinueBusy(true);
    setContinueError(null);
    try {
      const result = await executeTaskContinue({
        taskId: workItem.id,
        disconnected,
        inFlight: continueInFlightRef,
        onSendMessage: onContinueTask,
        connectionStatus,
        locale: uiLocale,
      });
      if (!result.ok && !result.skipped) {
        setContinueError(result.error);
      }
    } finally {
      setContinueBusy(false);
    }
  }
  const showConfirmation = landConfirmation !== null && workItem !== undefined;
  const displayAttempt = row.showAttempt && row.attemptLabel ? row.attemptLabel : null;
  const visibleMergeRefusal = !landBusy && !row.isMerging ? row.mergeRefusal : null;
  const visibleMergeRebuild = !landBusy && !row.isMerging ? row.mergeRebuild : null;
  const displayedStatusLabel =
    landBusy && row.canMerge
      ? STRINGS.legibility.states.merging
      : row.statusLabel;
  const commitSubject =
    (row.canMerge || row.isMerging) && !row.pendingMerge
      ? resolveReadyCommitSubject(workItem)
      : null;
  const mergeNote =
    (row.canMerge || row.isMerging) && !row.pendingMerge
      ? resolveWorkItemMergeNote(workItem)
      : null;
  const canEditCommit = Boolean(
    row.canMerge &&
      !landBusy &&
      !row.isMerging &&
      !disconnected &&
      workItem &&
      canEditCommitMessage(workItem),
  );
  const activeMergeLine =
    row.canMerge && !row.isMerging && isTopOfLine ? workItem?.mergeLine : undefined;
  const enabledMergeLine =
    !hideLineMergeButton && activeMergeLine?.enabled ? activeMergeLine : null;
  const rawDisabledMergeLine =
    activeMergeLine && !activeMergeLine.enabled ? activeMergeLine : null;
  const disabledMergeLine = isMergeLineDisabledBecauseMerging(rawDisabledMergeLine, allWorkItems)
    ? null
    : rawDisabledMergeLine;
  const openLineCandidates = enabledMergeLine
    ? resolveOpenMergeLineCandidates(openedLineSnapshot, enabledMergeLine)
    : null;
  const lineBlockedByUnsaved = hasUnsavedCommitInLine(activeMergeLine, unsavedCommitTaskIds);
  const stopResult =
    !hideLineStopNotice && isTopOfLine && !row.isMerging && !lineBusy && workItem?.state !== "landed"
      ? workItem?.mergeLineResult
      : undefined;

  async function handleConfirmMergeLine() {
    if (!workItem || !onLandLine || !openLineCandidates || disconnected || lineBusy || lineBlockedByUnsaved) {
      return;
    }
    const payload = buildLandLinePayload(openLineCandidates);
    setLineBusy(true);
    setLineError(null);
    try {
      await onLandLine(workItem.id, payload.candidates);
      setOpenedLineSnapshot(null);
    } catch (err) {
      setLineError(
        err instanceof Error && err.message.trim()
          ? localizeServerMessage(err.message.trim(), uiLocale)
          : STRINGS.conversation.sendFailedGeneric,
      );
    } finally {
      setLineBusy(false);
    }
  }
  const timeRef = useRef<HTMLSpanElement | null>(null);
  const [timeTooltipPlacement, setTimeTooltipPlacement] =
    useState<WorkerTooltipPlacement>("above");

  const updateTimeTooltipPlacement = useCallback(() => {
    const el = timeRef.current;
    if (!el) return;
    const triggerRect = el.getBoundingClientRect();
    const scrollContainer = el.closest(".m8-transcript");
    const containerRect = scrollContainer?.getBoundingClientRect();
    const containerTop = containerRect ? containerRect.top : 0;
    const containerBottom = containerRect
      ? containerRect.bottom
      : typeof window !== "undefined"
        ? window.innerHeight
        : triggerRect.bottom + 100;
    setTimeTooltipPlacement(
      resolveWorkerTooltipPlacement({
        preferred: "above",
        triggerTop: triggerRect.top,
        containerTop,
        triggerBottom: triggerRect.bottom,
        containerBottom,
      }),
    );
  }, []);

  return (
    <div
      className="m8-live-task-row-wrap"
      data-task-row={row.workItemId}
      data-task-number={row.taskNumber}
      data-task-state={row.state}
      data-task-tone={row.tone}
      data-review-stopped={row.reviewStopped ? "true" : undefined}
      data-ready-unreviewed={row.unreviewedReady ? "true" : undefined}
      data-conflict-repair={row.conflictRepair || row.mergeConflict?.retrying ? "true" : undefined}
      data-merge-refused={visibleMergeRefusal ? "true" : undefined}
      data-merge-rebuilding={visibleMergeRebuild ? "true" : undefined}
      data-merge-waiting={(row.pendingMerge || row.checkedAgain) && !row.isMerging ? "true" : undefined}
      data-has-activity={row.activityLabel ? "true" : undefined}
      data-task-animated={row.animated && !disconnected ? "true" : "false"}
    >
      <div className="m8-live-task-row">
        <WorkerMark
          worker={row.worker}
          size="md"
          interactive
          tooltipId={`m8-worker-tip-${row.workItemId}`}
          tooltipPlacement="above"
          onActivate={() => onOpenTask(row.workItemId, "thread")}
        />
        <button
          type="button"
          className="m8-live-task-row-btn"
          title={row.tooltip}
          onClick={() => onOpenTask(row.workItemId, "thread")}
        >
          <span className="m8-live-task-main">
            <TaskRowStatusIcon
              tone={row.tone}
              animated={row.animated && !disconnected}
              hasWarningMark={row.hasWarningMark}
              unreviewed={row.unreviewedReady}
            />
            <span className="m8-live-task-title">{row.title}</span>
            {row.duplicateTitle && (
              <span className="m8-live-task-number-secondary">
                {STRINGS.legibility.shortNumber(row.taskNumber)}
              </span>
            )}
            <span className="m8-live-task-sep" aria-hidden="true">
              ·
            </span>
            <span
              className="m8-live-task-status"
              data-tone={row.tone}
              data-review-stopped={row.reviewStopped ? "true" : undefined}
              data-ready-unreviewed={row.unreviewedReady ? "true" : undefined}
              data-conflict-repair={row.conflictRepair ? "true" : undefined}
              data-merge-conflict={row.mergeConflict ? "true" : undefined}
              data-merge-refused={visibleMergeRefusal ? "true" : undefined}
              title={displayedStatusLabel}
            >
              {displayedStatusLabel}
            </span>
            <OnTopOfBadge buildsOn={row.buildsOn} compact />
            {row.needsYouLabel && row.statusLabel !== row.needsYouLabel && (
              <span className="m8-live-task-needs-badge" data-needs-kind={row.needsYouKind ?? undefined}>
                {row.needsYouLabel}
              </span>
            )}
            {displayAttempt && (
              <span
                className="m8-live-task-attempt"
                data-task-attempt={row.attempt}
                data-attempt-reason={row.attemptReason ?? undefined}
                title={displayAttempt}
              >
                {displayAttempt}
              </span>
            )}
          </span>
          {row.activityLabel ? (
            <span className="m8-live-task-meta" title={row.activitySummary ?? row.activityLabel}>
              <span
                className="m8-live-task-activity"
                data-task-activity={row.activity ?? undefined}
                title={row.activityLabel}
              >
                {row.activityLabel}
              </span>
              {row.changedFilesLabel && (
                <span
                  className="m8-live-task-files"
                  data-changed-files={row.changedFiles ?? undefined}
                >
                  <span className="m8-live-task-meta-sep" aria-hidden="true"> · </span>
                  <span>{row.changedFilesLabel}</span>
                </span>
              )}
              {row.lastStepLabel && (
                <span
                  className="m8-live-task-last-step"
                  data-last-step={row.lastStepKind ?? undefined}
                >
                  <span className="m8-live-task-meta-sep" aria-hidden="true"> · </span>
                  <span>{row.lastStepLabel}</span>
                </span>
              )}
              {row.timeLabel && (
                <span
                  ref={timeRef}
                  className="m8-live-task-elapsed"
                  data-time-kind={row.timeKind ?? undefined}
                  data-tooltip-placement={timeTooltipPlacement}
                  data-time-tooltip={row.timeTitle ?? undefined}
                  title={row.timeTitle ?? undefined}
                  onMouseEnter={updateTimeTooltipPlacement}
                >
                  <span className="m8-live-task-meta-sep m8-live-task-elapsed-sep" aria-hidden="true"> · </span>
                  <span>{row.timeLabel}</span>
                </span>
              )}
              {row.thinkingSignLabel && (
                <span
                  className="m8-live-task-sign"
                  data-thinking-sign={row.thinkingSignKind ?? undefined}
                >
                  <span className="m8-live-task-meta-sep" aria-hidden="true"> · </span>
                  <span>{row.thinkingSignLabel}</span>
                </span>
              )}
            </span>
          ) : (
            row.timeLabel && (
              <span
                ref={timeRef}
                className="m8-live-task-elapsed"
                data-time-kind={row.timeKind ?? undefined}
                data-tooltip-placement={timeTooltipPlacement}
                data-time-tooltip={row.timeTitle ?? undefined}
                title={row.timeTitle ?? undefined}
                onMouseEnter={updateTimeTooltipPlacement}
              >
                {row.timeLabel}
              </span>
            )
          )}
        </button>

        {row.canContinue && workItem && onContinueTask && (
          <div className="m8-live-task-actions">
            <button
              type="button"
              className="btn btn-xs btn-primary m8-live-task-continue-btn"
              data-action="continue-task"
              disabled={disconnected || continueBusy}
              onClick={event => {
                event.stopPropagation();
                void handleContinue();
              }}
            >
              {continueBusy ? STRINGS.task.actions.continuing : STRINGS.task.actions.continue}
            </button>
          </div>
        )}

        {(row.canMerge || row.isMerging) && workItem && (
          <div className="m8-live-task-actions">
            {row.canMerge && (
              <>
                <button
                  type="button"
                  className="btn btn-xs btn-subtle m8-live-task-diff-btn"
                  data-action="open-diff"
                  onClick={event => {
                    event.stopPropagation();
                    onOpenTask(row.workItemId, "diff");
                  }}
                >
                  {STRINGS.legibility.diff}
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-primary m8-live-task-merge-btn"
                  data-ready-unreviewed={row.unreviewedReady ? "true" : undefined}
                  disabled={
                    row.mergeFirst !== null ||
                    landBusy ||
                    lineBusy ||
                    mergeBlockedByCommitEdit ||
                    (workItem.state === "ready" && Boolean(workItem.hostCheckRunning))
                  }
                  title={
                    row.mergeFirst !== null
                      ? STRINGS.chain.mergeFirst(row.mergeFirst)
                      : mergeBlockedByCommitEdit
                        ? STRINGS.task.commit.unsavedBlocksMerge
                        : undefined
                  }
                  onClick={event => {
                    event.stopPropagation();
                    if (row.mergeFirst !== null || mergeBlockedByCommitEdit) return;
                    onLandClick(workItem);
                  }}
                >
                  {landBusy
                    ? STRINGS.legibility.states.merging
                    : row.mergeFirst !== null
                      ? STRINGS.chain.mergeFirst(row.mergeFirst)
                      : STRINGS.legibility.merge}
                </button>
              </>
            )}
            {enabledMergeLine && onLandLine && (
              <MergeLineTriggerButton
                mergeLine={enabledMergeLine}
                open={openLineCandidates !== null}
                busy={lineBusy}
                disabled={disconnected || landBusy}
                onToggle={() => {
                  setLineError(null);
                  setOpenedLineSnapshot(prev =>
                    resolveOpenMergeLineCandidates(prev, enabledMergeLine)
                      ? null
                      : enabledMergeLine.candidates.map(({ workItemId, candidateSha }) => ({
                          workItemId,
                          candidateSha,
                        })),
                  );
                }}
              />
            )}
            {row.isMerging && (
              <span className="meta-pill">{STRINGS.legibility.states.merging}</span>
            )}
          </div>
        )}

        {row.pendingMerge && !row.isMerging && (
          <div className="m8-live-task-actions">
            <TakeBackButton taskId={row.workItemId} onTakeBack={onTakeBack} disabled={disconnected} />
          </div>
        )}

        {row.reviewBlockedByCardId && (
          <div className="m8-live-task-actions">
            <button
              type="button"
              className="btn btn-xs m8-live-task-approval-link"
              data-review-blocked-by={row.reviewBlockedByCardId}
              title={STRINGS.approvalContext.reviewWaitingForApproval}
              onClick={event => {
                event.stopPropagation();
                if (row.reviewBlockedByCardId) onShowApproval?.(row.reviewBlockedByCardId);
              }}
            >
              {STRINGS.approvalContext.showApproval}
            </button>
          </div>
        )}
      </div>

      {continueError && (
        <div
          className="inline-error m8-live-task-continue-error"
          role="alert"
          onClick={event => event.stopPropagation()}
        >
          {continueError}
        </div>
      )}

      {mergeNote && (
        <div
          className="m8-live-task-merge-note"
          onClick={event => event.stopPropagation()}
        >
          <MergeNote note={mergeNote} compact />
        </div>
      )}

      {commitSubject && (
        <div
          className="m8-live-task-commit"
          onClick={event => event.stopPropagation()}
        >
          <CommitSubjectLine
            subject={commitSubject}
            canEdit={canEditCommit}
            compact
            onEdit={() => onOpenTask(row.workItemId, "land")}
          />
        </div>
      )}

      {frozenBindingRev !== undefined && (row.canMerge || row.isMerging) && (
        <div className="m8-live-task-binding">
          <FrozenBindingNote rev={frozenBindingRev} />
        </div>
      )}

      {mergeBlockedByCommitEdit && row.canMerge && !row.isMerging && (
        <div
          className="m8-live-task-commit-blocked"
          onClick={event => event.stopPropagation()}
        >
          <UnsavedCommitEditNotice
            compact
            onOpenEdit={() => onOpenTask(row.workItemId, "land")}
          />
        </div>
      )}

      {row.unreviewedReady && row.notReviewedReason && !row.isMerging && (
        <div className="m8-live-task-unreviewed-reason" data-not-reviewed-reason="true">
          {row.notReviewedReason}
        </div>
      )}

      {row.mergeFallback && !row.isMerging && !visibleMergeRefusal && (
        <div className="m8-live-task-fallback">
          <MergeFallbackLine
            fallback={row.mergeFallback}
            item={workItem}
            inConflictRepair={Boolean(row.conflictRepair)}
          />
        </div>
      )}

      {visibleMergeRefusal && (
        <div
          className="m8-live-task-refusal"
          onClick={event => event.stopPropagation()}
        >
          <MergeRefusalNotice refusal={visibleMergeRefusal} compact />
        </div>
      )}

      {visibleMergeRebuild && (
        <div
          className="m8-live-task-rebuild"
          onClick={event => event.stopPropagation()}
        >
          <MergeRebuildNotice rebuild={visibleMergeRebuild} compact />
        </div>
      )}

      {showConfirmation && workItem && (
        <div
          className="m8-live-task-confirm"
          onClick={event => event.stopPropagation()}
        >
          <LandConfirmationBox
            confirmation={landConfirmation}
            busy={landBusy}
            onConfirm={() => onConfirmLand(landConfirmation, workItem)}
            onCancel={onCancelLand}
          />
        </div>
      )}

      {openLineCandidates && (
        <div className="m8-live-task-merge-line" onClick={event => event.stopPropagation()}>
          <MergeLinePreviewList
            candidates={openLineCandidates}
            busy={lineBusy}
            disabled={disconnected}
            blockedNote={lineBlockedByUnsaved ? STRINGS.chain.mergeLineUnsavedBlock : null}
            error={lineError}
            compact
            onConfirm={() => void handleConfirmMergeLine()}
            onClose={() => {
              setOpenedLineSnapshot(null);
              setLineError(null);
            }}
          />
        </div>
      )}

      {disabledMergeLine && (
        <div className="m8-live-task-merge-line" onClick={event => event.stopPropagation()}>
          <MergeLineDisabledNote mergeLine={disabledMergeLine} compact />
        </div>
      )}

      {stopResult?.stopped && (
        <div className="m8-live-task-merge-line" onClick={event => event.stopPropagation()}>
          <MergeLineStopNotice result={stopResult} compact />
        </div>
      )}
    </div>
  );
}
