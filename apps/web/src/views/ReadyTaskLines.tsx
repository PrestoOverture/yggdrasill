import { useEffect, useRef, useState } from "react";
import type { ConversationEntry, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import type { PendingLandConfirmation } from "../state/m8-checks.js";
import { getActiveMergeRebuild, getActiveMergeRefusal } from "../state/m8-tasks.js";
import {
  buildLandLinePayload,
  getTaskBuildsOnDisplay,
  hasUnsavedCommitInLine,
  isTopOfReadyLine,
  resolveOpenMergeLineCandidates,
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

/** The Ready Tasks of the tray. Merging goes through the same code as on the Task row. */
export function ReadyTaskLines(props: ReadyTaskLinesProps) {
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const confirmingId = props.confirmation?.workItemId;
  const [openedLine, setOpenedLine] = useState<{
    workItemId: string;
    snapshot: readonly { workItemId: string; candidateSha: string }[];
  } | null>(null);
  const [lineBusyTaskId, setLineBusyTaskId] = useState<string | null>(null);
  const [lineError, setLineError] = useState<{ workItemId: string; message: string } | null>(null);

  useEffect(() => {
    confirmRef.current?.scrollIntoView({ block: "nearest" });
  }, [confirmingId]);

  async function handleConfirmMergeLine(
    workItemId: string,
    candidates: readonly { workItemId: string; candidateSha: string }[],
  ) {
    if (!props.onLandLine || props.disconnected || lineBusyTaskId) return;
    const payload = buildLandLinePayload(candidates);
    setLineBusyTaskId(workItemId);
    setLineError(null);
    try {
      await props.onLandLine(workItemId, payload.candidates);
      setOpenedLine(prev => (prev?.workItemId === workItemId ? null : prev));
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
    }
  }

  return (
    <ul className="m8-tray-ready-list">
      {props.items.map(item => {
        const busy = props.landBusyTaskId === item.id;
        const lineBusy = lineBusyTaskId === item.id;
        const merging = busy || item.state === "landing";
        const refusal = merging ? null : getActiveMergeRefusal(item, props.entries);
        const rebuild = merging ? null : getActiveMergeRebuild(item, props.entries);
        const confirmation = confirmingId === item.id ? props.confirmation!.confirmation : null;
        const pending = merging ? undefined : item.pendingMerge;
        const checkedAgain = !merging && !pending && isCheckedAgain(item);
        const mergeBlockedByCommitEdit = Boolean(props.unsavedCommitTaskIds?.has(item.id));
        const commitSubject = !merging && !pending && !checkedAgain ? resolveReadyCommitSubject(item) : null;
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
              key="merge"
              type="button"
              className="btn btn-xs btn-primary m8-tray-merge-btn"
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
                <OnTopOfBadge buildsOn={buildsOn} compact />
              </div>
              {pending ? (
                <div className="m8-merge-wait">
                  <span role="status">{waitingMergeText(pending)}</span>
                  <TakeBackButton taskId={item.id} onTakeBack={props.onTakeBack} disabled={props.disconnected} />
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
            {!merging && !refusal && <MergeFallbackLine fallback={item.mergeFallback} />}
            {refusal && <MergeRefusalNotice refusal={refusal} compact />}
            {rebuild && <MergeRebuildNotice rebuild={rebuild} compact />}
            {props.error?.workItemId === item.id && (
              <div className="form-error" role="alert">{props.error.message}</div>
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
