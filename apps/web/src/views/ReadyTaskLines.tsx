import { useEffect, useId, useRef, useState } from "react";
import type { ConversationEntry, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import type { PendingLandConfirmation } from "../state/m8-checks.js";
import { formatNotReviewedReason, isReadyUnreviewed } from "../state/m8-checks.js";
import { getActiveMergeRebuild, getActiveMergeRefusal } from "../state/m8-tasks.js";
import {
  buildLandLinePayload,
  formatMergeLineDisabledReason,
  formatReadyLineTitle,
  getTaskBuildsOnDisplay,
  groupReadyEntriesIntoLines,
  hasUnsavedCommitInLine,
  isTopOfReadyLine,
  resolveLineMergeProgress,
  resolveOpenMergeLineCandidates,
  type ActiveLineMerge,
  type LandLineFn,
} from "../state/merge-line.js";
import { isCheckedAgain, waitingMergeText } from "../state/pending-merge.js";
import { canEditCommitMessage, resolveReadyCommitSubject } from "../state/commit-message.js";
import { resolveWorkItemMergeNote } from "../state/merge-note.js";
import type { ReadyLine } from "../state/waiting.js";
import {
  CommitSubjectLine,
  LandConfirmationBox,
  MergeNote,
  MergeRebuildNotice,
  MergeRefusalNotice,
  UnsavedCommitEditNotice,
} from "./CheckEvidence.js";
import type { TaskPanelTab } from "./ConversationCardView.js";
import {
  MergeLineDisabledNote,
  MergeLinePreviewList,
  MergeLineStopNotice,
  MergeLineTriggerButton,
  OnTopOfBadge,
} from "./MergeLineControls.js";
import { CheckedAgainLine, MergeFallbackLine, TakeBackButton, type TakeBackMergeFn } from "./PendingMerge.js";
import { WaitingTime } from "./WaitingTime.js";

type ReadyTaskLinesProps = {
  items: readonly ReadyLine[];
  allWorkItems?: readonly WorkItem[];
  activeLineMerge?: ActiveLineMerge | null;
  entries: readonly ConversationEntry[];
  disconnected: boolean;
  landBusyTaskId: string | null;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  confirmation: { workItemId: string; confirmation: PendingLandConfirmation } | null;
  error: { workItemId: string; message: string } | null;
  onOpenTask: (workItemId: string, tab?: TaskPanelTab) => void;
  onLandClick: (workItem: WorkItem) => void;
  onConfirmLand: (confirmation: PendingLandConfirmation, workItem: WorkItem) => void;
  onCancelLand: () => void;
  onLandLine?: LandLineFn;
  onTakeBack?: TakeBackMergeFn;
};

/** One-line folded note before Merge inside a line group; opens in place on click or keyboard. */
function FoldableMergeNote({
  note,
  expanded,
  onToggle,
}: {
  note: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const bodyId = useId();
  const label = STRINGS.checks.review.mergeNoteLabel;
  return (
    <div
      className={`m8-tray-note ${expanded ? "is-expanded" : "is-folded"}`}
      data-merge-note="true"
      data-merge-note-folded={expanded ? "false" : "true"}
    >
      <button
        type="button"
        className="m8-tray-note-toggle"
        aria-expanded={expanded}
        aria-controls={expanded ? bodyId : undefined}
        onClick={onToggle}
      >
        <span className="m8-merge-note-label">{label}</span>
        {!expanded && <span className="m8-tray-note-preview">{note}</span>}
        <span className="m8-tray-note-chevron" aria-hidden="true">
          {expanded ? "▾" : "▸"}
        </span>
      </button>
      {expanded && (
        <p id={bodyId} className="m8-merge-note-text" role="note" aria-label={label}>
          {note}
        </p>
      )}
    </div>
  );
}

/** The Ready Tasks of the tray. Merging goes through the same code as on the Task row. */
export function ReadyTaskLines(props: ReadyTaskLinesProps) {
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const confirmingId = props.confirmation?.workItemId;
  const [openedLine, setOpenedLine] = useState<{
    workItemId: string;
    snapshot: readonly { workItemId: string; candidateSha: string }[];
  } | null>(null);
  const [lineBusyTaskId, setLineBusyTaskId] = useState<string | null>(null);
  const [localActiveLineMerge, setLocalActiveLineMerge] = useState<ActiveLineMerge | null>(null);
  const [lineError, setLineError] = useState<{ workItemId: string; message: string } | null>(null);
  const [expandedNoteIds, setExpandedNoteIds] = useState<ReadonlySet<string>>(() => new Set());
  const effectiveActiveLineMerge = props.activeLineMerge ?? localActiveLineMerge;
  const allWorkItems = props.allWorkItems ?? props.items;

  useEffect(() => {
    confirmRef.current?.scrollIntoView({ block: "nearest" });
  }, [confirmingId]);

  function toggleNote(workItemId: string) {
    setExpandedNoteIds(prev => {
      const next = new Set(prev);
      if (next.has(workItemId)) next.delete(workItemId);
      else next.add(workItemId);
      return next;
    });
  }

  async function handleConfirmMergeLine(
    workItemId: string,
    candidates: readonly { workItemId: string; candidateSha: string }[],
  ) {
    if (!props.onLandLine || props.disconnected || lineBusyTaskId) return;
    const payload = buildLandLinePayload(candidates);
    setLineBusyTaskId(workItemId);
    setLocalActiveLineMerge({ taskIds: candidates.map(c => c.workItemId) });
    setOpenedLine(prev => (prev?.workItemId === workItemId ? null : prev));
    setLineError(null);
    try {
      await props.onLandLine(workItemId, payload.candidates);
    } catch (err) {
      setLineError({
        workItemId,
        message:
          err instanceof Error && err.message.trim()
            ? localizeDraftServerMessage(err.message.trim())
            : STRINGS.conversation.sendFailedGeneric,
      });
    } finally {
      setLineBusyTaskId(prev => (prev === workItemId ? null : prev));
      setLocalActiveLineMerge(null);
    }
  }

  const groups = groupReadyEntriesIntoLines(props.items, item => ({
    id: item.id,
    number: item.number,
    buildsOnWorkItemId: item.buildsOn?.workItemId,
    mergeFirst: item.mergeFirst,
  }));

  return (
    <ul className="m8-tray-ready-list">
      {groups.map(group => {
        if (group.kind === "line") {
          const { items: lineItems, topItem } = group;
          const lineBusy = lineBusyTaskId === topItem.id;
          const anyLanding = lineItems.some(item => item.state === "landing");
          const anyMerging =
            lineBusy ||
            anyLanding ||
            lineItems.some(item => props.landBusyTaskId === item.id);
          const anyPendingOrCheckedAgain = lineItems.some(
            item => Boolean(item.pendingMerge) || isCheckedAgain(item),
          );
          const rawDisabledMergeLine =
            topItem.mergeLine && !topItem.mergeLine.enabled ? topItem.mergeLine : null;
          const lineMergeProgress = resolveLineMergeProgress({
            lineItemIds: lineItems.map(item => item.id),
            allWorkItems,
            activeLineMerge: effectiveActiveLineMerge,
            inFlight: lineBusy || Boolean(props.activeLineMerge),
            anyLanding,
            disabledMergeLine: rawDisabledMergeLine,
          });
          const isLineMerging = lineMergeProgress !== null;
          const activeMergeLine =
            !isLineMerging && !anyMerging && !anyPendingOrCheckedAgain
              ? topItem.mergeLine
              : undefined;
          const enabledMergeLine =
            activeMergeLine?.enabled && props.onLandLine ? activeMergeLine : null;
          const disabledMergeLine =
            !isLineMerging && activeMergeLine && !activeMergeLine.enabled
              ? activeMergeLine
              : null;
          const openLineCandidates =
            !isLineMerging && openedLine?.workItemId === topItem.id
              ? resolveOpenMergeLineCandidates(openedLine.snapshot, activeMergeLine)
              : null;
          const lineBlockedByUnsaved = hasUnsavedCommitInLine(
            activeMergeLine,
            props.unsavedCommitTaskIds,
          );
          const stopResult =
            !isLineMerging && !anyMerging && !lineBusy && topItem.state !== "landed"
              ? (topItem.mergeLineResult?.stopped
                  ? topItem.mergeLineResult
                  : lineItems.find(item => item.state !== "landed" && item.mergeLineResult?.stopped)
                      ?.mergeLineResult)
              : undefined;
          const lineTitleCount = enabledMergeLine
            ? enabledMergeLine.candidates.length
            : lineItems.length;

          return (
            <li
              key={`line-${topItem.id}`}
              className="m8-tray-ready-group"
              data-tray-ready-line={topItem.id}
              data-line-mergeable={enabledMergeLine ? "true" : "false"}
              data-line-merging={isLineMerging ? "true" : undefined}
            >
              <div className="m8-tray-ready-group-head">
                <div className="m8-tray-ready-group-title-wrap">
                  {lineMergeProgress ? (
                    <span
                      className="m8-tray-ready-group-merging"
                      role="status"
                      data-line-merging-status="true"
                      data-line-merge-current={lineMergeProgress.current ?? undefined}
                      data-line-merge-total={lineMergeProgress.total ?? undefined}
                    >
                      <span
                        className={`m8-live-bar-dot ${!props.disconnected ? "is-animated" : ""}`}
                        aria-hidden="true"
                      />
                      <span>{lineMergeProgress.label}</span>
                    </span>
                  ) : (
                    <>
                      <span className="m8-tray-ready-group-title">
                        {formatReadyLineTitle(lineTitleCount)}
                      </span>
                      {!enabledMergeLine && disabledMergeLine && (
                        <span
                          className="m8-tray-ready-group-reason"
                          data-merge-line-disabled={disabledMergeLine.code}
                          data-blocking-task={disabledMergeLine.taskNumber}
                        >
                          {formatMergeLineDisabledReason(disabledMergeLine)}
                        </span>
                      )}
                    </>
                  )}
                </div>
                {!isLineMerging && enabledMergeLine && props.onLandLine && (
                  <MergeLineTriggerButton
                    mergeLine={enabledMergeLine}
                    open={openLineCandidates !== null}
                    busy={lineBusy}
                    disabled={props.disconnected || anyMerging}
                    variant="primary"
                    onToggle={() => {
                      setLineError(null);
                      setOpenedLine(prev =>
                        prev?.workItemId === topItem.id &&
                        resolveOpenMergeLineCandidates(prev.snapshot, enabledMergeLine)
                          ? null
                          : {
                              workItemId: topItem.id,
                              snapshot: enabledMergeLine.candidates.map(
                                ({ workItemId, candidateSha }) => ({ workItemId, candidateSha }),
                              ),
                            },
                      );
                    }}
                  />
                )}
              </div>

              {openLineCandidates && (
                <MergeLinePreviewList
                  candidates={openLineCandidates}
                  busy={lineBusy}
                  disabled={props.disconnected}
                  blockedNote={lineBlockedByUnsaved ? STRINGS.chain.mergeLineUnsavedBlock : null}
                  error={lineError?.workItemId === topItem.id ? lineError.message : null}
                  compact
                  onConfirm={() => void handleConfirmMergeLine(topItem.id, openLineCandidates)}
                  onClose={() => {
                    setOpenedLine(null);
                    setLineError(null);
                  }}
                />
              )}

              {stopResult?.stopped && <MergeLineStopNotice result={stopResult} compact />}

              {!openLineCandidates && (
              <ol className="m8-tray-ready-line-items">
                {lineItems.map(item => {
                  const busy = props.landBusyTaskId === item.id;
                  const merging = busy || item.state === "landing";
                  const refusal = merging ? null : getActiveMergeRefusal(item, props.entries);
                  const rebuild = merging ? null : getActiveMergeRebuild(item, props.entries);
                  const confirmation =
                    confirmingId === item.id ? props.confirmation!.confirmation : null;
                  const pending = merging ? undefined : item.pendingMerge;
                  const checkedAgain = !merging && !pending && isCheckedAgain(item);
                  const unreviewed = !merging && !pending && !checkedAgain && isReadyUnreviewed(item);
                  const unreviewedReason = unreviewed ? formatNotReviewedReason(item.reviewVerdict) : null;
                  const mergeBlockedByCommitEdit = Boolean(props.unsavedCommitTaskIds?.has(item.id));
                  const commitSubject =
                    !merging && !pending && !checkedAgain ? resolveReadyCommitSubject(item) : null;
                  const canEditCommit = !props.disconnected && canEditCommitMessage(item);
                  const mergeNote =
                    !pending && !checkedAgain ? resolveWorkItemMergeNote(item) : null;
                  const mergeFirst = item.mergeFirst ?? null;
                  const isPrimarySingle = !enabledMergeLine && mergeFirst === null;

                  return (
                    <li
                      key={item.id}
                      className="m8-tray-ready-line-item"
                      data-tray-ready={item.id}
                      data-ready-unreviewed={unreviewed ? "true" : undefined}
                      data-merge-waiting={pending || checkedAgain ? "true" : undefined}
                    >
                      <div className="m8-tray-ready-compact-row">
                        <button
                          type="button"
                          className="m8-tray-origin-btn m8-tray-ready-compact-task"
                          title={STRINGS.legibility.taskNumberTitle(item.number, item.title)}
                          onClick={() => props.onOpenTask(item.id, "thread")}
                        >
                          <span className="m8-tray-ready-num">#{item.number}</span>
                          <span className="m8-tray-ready-compact-title">{item.title}</span>
                        </button>
                        {unreviewed && (
                          <span
                            className="m8-tray-ready-unreviewed-badge"
                            data-ready-unreviewed="true"
                            title={unreviewedReason ?? undefined}
                          >
                            {STRINGS.checks.review.outcomes.not_reviewed}
                          </span>
                        )}
                        {commitSubject && (
                          <span
                            className="m8-tray-ready-compact-commit"
                            data-commit-subject-line="true"
                          >
                            <span
                              className="m8-tray-ready-compact-subject"
                              data-commit-subject={commitSubject}
                              title={commitSubject}
                            >
                              {commitSubject}
                            </span>
                            {canEditCommit && !isLineMerging && (
                              <button
                                type="button"
                                className="m8-commit-subject-edit"
                                data-action="open-commit-edit"
                                title={STRINGS.task.commit.editSubjectTitle}
                                aria-label={STRINGS.task.commit.editSubjectTitle}
                                onClick={event => {
                                  event.stopPropagation();
                                  props.onOpenTask(item.id, "land");
                                }}
                              >
                                {STRINGS.task.commit.editButton}
                              </button>
                            )}
                          </span>
                        )}
                        {isLineMerging ? (
                          merging ? (
                            <span className="meta-pill">{STRINGS.legibility.states.merging}</span>
                          ) : null
                        ) : pending ? (
                          <div className="m8-merge-wait">
                            <span role="status">{waitingMergeText(pending)}</span>
                            <TakeBackButton
                              taskId={item.id}
                              onTakeBack={props.onTakeBack}
                              disabled={props.disconnected}
                            />
                          </div>
                        ) : checkedAgain ? (
                          <CheckedAgainLine item={item} />
                        ) : (
                          <div className="m8-tray-ready-compact-actions">
                            <button
                              type="button"
                              className="btn btn-xs btn-subtle m8-tray-diff-btn"
                              data-action="open-diff"
                              onClick={() => props.onOpenTask(item.id, "diff")}
                            >
                              {STRINGS.legibility.diff}
                            </button>
                            <button
                              type="button"
                              className={`btn btn-xs ${
                                isPrimarySingle ? "btn-primary" : "btn-subtle"
                              } m8-tray-merge-btn`}
                              data-ready-unreviewed={unreviewed ? "true" : undefined}
                              data-merge-prominence={isPrimarySingle ? "primary" : "quiet"}
                              disabled={
                                props.disconnected ||
                                merging ||
                                lineBusy ||
                                mergeFirst !== null ||
                                mergeBlockedByCommitEdit ||
                                (item.state === "ready" && Boolean(item.hostCheckRunning))
                              }
                              title={
                                mergeFirst !== null
                                  ? STRINGS.chain.mergeFirst(mergeFirst)
                                  : mergeBlockedByCommitEdit
                                    ? STRINGS.task.commit.unsavedBlocksMerge
                                    : undefined
                              }
                              onClick={() => {
                                if (mergeFirst !== null || mergeBlockedByCommitEdit) return;
                                props.onLandClick(item);
                              }}
                            >
                              {merging
                                ? STRINGS.legibility.states.merging
                                : mergeFirst !== null
                                  ? STRINGS.chain.mergeFirst(mergeFirst)
                                  : STRINGS.legibility.merge}
                            </button>
                          </div>
                        )}
                      </div>

                      {mergeNote && (
                        <FoldableMergeNote
                          note={mergeNote}
                          expanded={expandedNoteIds.has(item.id)}
                          onToggle={() => toggleNote(item.id)}
                        />
                      )}

                      {mergeBlockedByCommitEdit && !merging && !pending && !checkedAgain && (
                        <UnsavedCommitEditNotice
                          compact
                          onOpenEdit={() => props.onOpenTask(item.id, "land")}
                        />
                      )}
                      {!merging && !refusal && <MergeFallbackLine fallback={item.mergeFallback} item={item} />}
                      {refusal && <MergeRefusalNotice refusal={refusal} compact />}
                      {rebuild && <MergeRebuildNotice rebuild={rebuild} compact />}
                      {props.error?.workItemId === item.id && (
                        <div className="form-error" role="alert">
                          {props.error.message}
                        </div>
                      )}
                      {confirmation && (
                        <div ref={confirmRef}>
                          <LandConfirmationBox
                            confirmation={confirmation}
                            busy={busy || props.disconnected}
                            onConfirm={() => props.onConfirmLand(confirmation, item)}
                            onCancel={props.onCancelLand}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              )}
            </li>
          );
        }

        // Single Task outside a line: renders as before, unless it is the final remaining
        // member of a clicked line that is currently being merged.
        const item = group.item;
        const busy = props.landBusyTaskId === item.id;
        const lineBusy = lineBusyTaskId === item.id;
        const merging = busy || item.state === "landing";
        const singleLineMergeProgress = resolveLineMergeProgress({
          lineItemIds: [item.id],
          allWorkItems,
          activeLineMerge: effectiveActiveLineMerge,
          inFlight: lineBusy || Boolean(props.activeLineMerge),
          anyLanding: false,
        });
        if (singleLineMergeProgress) {
          return (
            <li
              key={`line-single-${item.id}`}
              className="m8-tray-ready-group"
              data-tray-ready-line={item.id}
              data-line-mergeable="false"
              data-line-merging="true"
            >
              <div className="m8-tray-ready-group-head">
                <div className="m8-tray-ready-group-title-wrap">
                  <span
                    className="m8-tray-ready-group-merging"
                    role="status"
                    data-line-merging-status="true"
                    data-line-merge-current={singleLineMergeProgress.current ?? undefined}
                    data-line-merge-total={singleLineMergeProgress.total ?? undefined}
                  >
                    <span
                      className={`m8-live-bar-dot ${!props.disconnected ? "is-animated" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{singleLineMergeProgress.label}</span>
                  </span>
                </div>
              </div>
              <ol className="m8-tray-ready-line-items">
                <li className="m8-tray-ready-line-item" data-tray-ready={item.id}>
                  <div className="m8-tray-ready-compact-row">
                    <button
                      type="button"
                      className="m8-tray-origin-btn m8-tray-ready-compact-task"
                      title={STRINGS.legibility.taskNumberTitle(item.number, item.title)}
                      onClick={() => props.onOpenTask(item.id, "thread")}
                    >
                      <span className="m8-tray-ready-num">#{item.number}</span>
                      <span className="m8-tray-ready-compact-title">{item.title}</span>
                    </button>
                    {merging && (
                      <span className="meta-pill">{STRINGS.legibility.states.merging}</span>
                    )}
                  </div>
                </li>
              </ol>
            </li>
          );
        }
        const refusal = merging ? null : getActiveMergeRefusal(item, props.entries);
        const rebuild = merging ? null : getActiveMergeRebuild(item, props.entries);
        const confirmation = confirmingId === item.id ? props.confirmation!.confirmation : null;
        const pending = merging ? undefined : item.pendingMerge;
        const checkedAgain = !merging && !pending && isCheckedAgain(item);
        const unreviewed = !merging && !pending && !checkedAgain && isReadyUnreviewed(item);
        const unreviewedReason = unreviewed ? formatNotReviewedReason(item.reviewVerdict) : null;
        const mergeBlockedByCommitEdit = Boolean(props.unsavedCommitTaskIds?.has(item.id));
        const commitSubject =
          !merging && !pending && !checkedAgain ? resolveReadyCommitSubject(item) : null;
        const canEditCommit = !props.disconnected && canEditCommitMessage(item);
        const mergeNote = !pending && !checkedAgain ? resolveWorkItemMergeNote(item) : null;
        const buildsOn = getTaskBuildsOnDisplay(item);
        const mergeFirst = item.mergeFirst ?? null;
        const topOfLine = isTopOfReadyLine(item.id, props.items);
        const activeMergeLine =
          !merging && !pending && !checkedAgain && topOfLine ? item.mergeLine : undefined;
        const enabledMergeLine = activeMergeLine?.enabled ? activeMergeLine : null;
        const disabledMergeLine =
          activeMergeLine && !activeMergeLine.enabled ? activeMergeLine : null;
        const openLineCandidates =
          openedLine?.workItemId === item.id
            ? resolveOpenMergeLineCandidates(openedLine.snapshot, activeMergeLine)
            : null;
        const lineBlockedByUnsaved = hasUnsavedCommitInLine(
          activeMergeLine,
          props.unsavedCommitTaskIds,
        );
        const stopResult =
          !merging && !lineBusy && item.state !== "landed" ? item.mergeLineResult : undefined;

        const mergeButtons = (
          <div className="m8-tray-ready-buttons">
            <button
              key="diff"
              type="button"
              className="btn btn-xs btn-subtle m8-tray-diff-btn"
              data-action="open-diff"
              onClick={() => props.onOpenTask(item.id, "diff")}
            >
              {STRINGS.legibility.diff}
            </button>
            <button
              key="merge"
              type="button"
              className="btn btn-xs btn-primary m8-tray-merge-btn"
              data-ready-unreviewed={unreviewed ? "true" : undefined}
              disabled={
                props.disconnected ||
                merging ||
                lineBusy ||
                mergeFirst !== null ||
                mergeBlockedByCommitEdit ||
                (item.state === "ready" && Boolean(item.hostCheckRunning))
              }
              title={
                mergeFirst !== null
                  ? STRINGS.chain.mergeFirst(mergeFirst)
                  : mergeBlockedByCommitEdit
                    ? STRINGS.task.commit.unsavedBlocksMerge
                    : undefined
              }
              onClick={() => {
                if (mergeFirst !== null || mergeBlockedByCommitEdit) return;
                props.onLandClick(item);
              }}
            >
              {merging
                ? STRINGS.legibility.states.merging
                : mergeFirst !== null
                  ? STRINGS.chain.mergeFirst(mergeFirst)
                  : STRINGS.legibility.merge}
            </button>
            {enabledMergeLine && props.onLandLine && (
              <MergeLineTriggerButton
                mergeLine={enabledMergeLine}
                open={openLineCandidates !== null}
                busy={lineBusy}
                disabled={props.disconnected || merging}
                onToggle={() => {
                  setLineError(null);
                  setOpenedLine(prev =>
                    prev?.workItemId === item.id &&
                    resolveOpenMergeLineCandidates(prev.snapshot, enabledMergeLine)
                      ? null
                      : {
                          workItemId: item.id,
                          snapshot: enabledMergeLine.candidates.map(
                            ({ workItemId, candidateSha }) => ({ workItemId, candidateSha }),
                          ),
                        },
                  );
                }}
              />
            )}
          </div>
        );
        return (
          <li
            key={item.id}
            className="m8-tray-ready"
            data-tray-ready={item.id}
            data-ready-unreviewed={unreviewed ? "true" : undefined}
            data-merge-waiting={pending || checkedAgain ? "true" : undefined}
          >
            <div className="m8-tray-ready-line">
              <div className="m8-tray-ready-title-group">
                <button
                  type="button"
                  className="m8-tray-origin-btn m8-tray-ready-title"
                  title={STRINGS.legibility.taskNumberTitle(item.number, item.title)}
                  onClick={() => props.onOpenTask(item.id, "thread")}
                >
                  {item.title}
                </button>
                {unreviewed && (
                  <span
                    className="m8-tray-ready-unreviewed-badge"
                    data-ready-unreviewed="true"
                    title={unreviewedReason ?? undefined}
                  >
                    {STRINGS.checks.review.outcomes.not_reviewed}
                  </span>
                )}
                <OnTopOfBadge buildsOn={buildsOn} compact />
              </div>
              {pending ? (
                <div className="m8-merge-wait">
                  <span role="status">{waitingMergeText(pending)}</span>
                  <TakeBackButton
                    taskId={item.id}
                    onTakeBack={props.onTakeBack}
                    disabled={props.disconnected}
                  />
                </div>
              ) : checkedAgain ? (
                <CheckedAgainLine item={item} />
              ) : (
                <>
                  <WaitingTime since={item.state === "ready" ? item.readyAt : undefined} />
                  {!mergeNote && mergeButtons}
                </>
              )}
            </div>
            {mergeNote && (
              <>
                <MergeNote note={mergeNote} compact />
                <div className="m8-tray-ready-note-actions">
                  {commitSubject && (
                    <CommitSubjectLine
                      subject={commitSubject}
                      canEdit={canEditCommit}
                      compact
                      onEdit={() => props.onOpenTask(item.id, "land")}
                    />
                  )}
                  {mergeButtons}
                </div>
              </>
            )}
            {!mergeNote && commitSubject && (
              <CommitSubjectLine
                subject={commitSubject}
                canEdit={canEditCommit}
                compact
                onEdit={() => props.onOpenTask(item.id, "land")}
              />
            )}
            {openLineCandidates && (
              <MergeLinePreviewList
                candidates={openLineCandidates}
                busy={lineBusy}
                disabled={props.disconnected}
                blockedNote={lineBlockedByUnsaved ? STRINGS.chain.mergeLineUnsavedBlock : null}
                error={lineError?.workItemId === item.id ? lineError.message : null}
                compact
                onConfirm={() => void handleConfirmMergeLine(item.id, openLineCandidates)}
                onClose={() => {
                  setOpenedLine(null);
                  setLineError(null);
                }}
              />
            )}
            {disabledMergeLine && <MergeLineDisabledNote mergeLine={disabledMergeLine} compact />}
            {stopResult?.stopped && <MergeLineStopNotice result={stopResult} compact />}
            {mergeBlockedByCommitEdit && !merging && !pending && !checkedAgain && (
              <UnsavedCommitEditNotice
                compact
                onOpenEdit={() => props.onOpenTask(item.id, "land")}
              />
            )}
            {!merging && !refusal && <MergeFallbackLine fallback={item.mergeFallback} item={item} />}
            {refusal && <MergeRefusalNotice refusal={refusal} compact />}
            {rebuild && <MergeRebuildNotice rebuild={rebuild} compact />}
            {props.error?.workItemId === item.id && (
              <div className="form-error" role="alert">
                {props.error.message}
              </div>
            )}
            {confirmation && (
              <div ref={confirmRef}>
                <LandConfirmationBox
                  confirmation={confirmation}
                  busy={busy || props.disconnected}
                  onConfirm={() => props.onConfirmLand(confirmation, item)}
                  onCancel={props.onCancelLand}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
