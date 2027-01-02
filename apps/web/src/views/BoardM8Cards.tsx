import type { MergeFallback } from "@ygg/protocol";
import { CheckedAgainLine, MergeFallbackLine } from "./PendingMerge.js";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { FrozenBindingNote } from "./BoardTruth.js";
import type { BoardIntent, BoardM8Decision, BoardM8Intent, BoardM8Ready, WorkItem } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import {
  buildConfirmLandOptions,
  formatCheckCounts,
  formatCleanPartialCheckSummary,
  formatNotReviewedReason,
  getLandConfirmationFromResponse,
  isCleanPartialCheck,
  type LandConfirmOptions,
  type PendingLandConfirmation,
} from "../state/m8-checks.js";
import {
  executeBoardDecisionOptionClick,
  executeBoardDecisionReviewTaskClick,
  hasAcceptedAllBoardConfirmations,
  localizeBoardDisabledReason,
  type BoardFeatureLinkViewModel,
  type BoardInterruptedTaskViewModel,
  type BoardM8ConfirmationFlag,
  type DispatchBoardM8IntentResult,
  type L1ComingUpViewModel,
} from "../state/board-m8.js";
import { localizeServerMessage } from "../state/server-messages.js";
import { decodeBasicHtmlEntities } from "../state/markdown.js";
import { formatDiffStat } from "../state/diff-stat.js";
import {
  buildLandLinePayload,
  formatDependencyWait,
  formatReadyLineTitle,
  getTaskBuildsOnDisplay,
  hasUnsavedCommitInLine,
  resolveLineMergeProgress,
  resolveOpenMergeLineCandidates,
  type ActiveLineMerge,
  type LandLineFn,
} from "../state/merge-line.js";
import { normalizeMergeNote } from "../state/merge-note.js";
import { executeTaskContinue, type ActiveMergeRebuild, type ActiveMergeRefusal } from "../state/m8-tasks.js";
import type { ConnectionStatus } from "../state/reconnect.js";
import {
  CheckSkipsEvidence,
  CommitSubjectLine,
  DiffFlagChips,
  LandConfirmationBox,
  MergeNote,
  MergeRebuildNotice,
  MergeRefusalNotice,
  UnsavedCommitEditNotice,
} from "./CheckEvidence.js";
import {
  ApprovalDecisionPanel,
  QuestionAnswerForm,
  ScrollableQuestionText,
} from "./M8DecisionControls.js";
import {
  MergeLineDisabledNote,
  MergeLinePreviewList,
  MergeLineStopNotice,
  MergeLineTriggerButton,
  OnTopOfBadge,
} from "./MergeLineControls.js";
import { WaitingTime } from "./WaitingTime.js";

export type BoardM8DispatchFn = (opts: {
  intent: BoardM8Intent;
  answerText?: string;
  acceptedConfirmations?: Partial<Record<BoardM8ConfirmationFlag, boolean>>;
  requiredConfirmations?: readonly BoardM8Ready["requiredConfirmations"][number][];
  extraConfirm?: LandConfirmOptions;
}) => Promise<DispatchBoardM8IntentResult>;

/** Titles of the Tasks the open confirmation cards ask about, by card ID. */
export const TaskConfirmationsContext = createContext<ReadonlyMap<string, string>>(new Map());
/** Optional one-click short answers for open question cards, by card ID. */
export const QuestionShortAnswersContext = createContext<ReadonlyMap<string, string>>(new Map());

/** Its own line, held from the start: a card doesn't grow when the time appears. */
function BoardWaitingRow({ since, locale }: { since: string | undefined; locale?: UiLocale }) {
  if (!since) return null;
  return (
    <div className="board-m8-waiting-row">
      <WaitingTime since={since} locale={locale} />
    </div>
  );
}

function BoardM8FeatureChips({
  features,
  prefix,
  showUnscoped,
  projectWideTitle,
  boardLocale,
  onDispatchIntent,
}: {
  features: readonly BoardFeatureLinkViewModel[];
  prefix?: string;
  showUnscoped?: boolean;
  projectWideTitle?: string;
  boardLocale?: UiLocale;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  const strings = getStrings(boardLocale);
  if (features.length === 0) {
    if (!showUnscoped) return null;
    return (
      <div className="board-m8-feature-row">
        <span className="board-m8-feature-chip is-unscoped">
          {projectWideTitle || strings.board.m8.unscopedLabel}
        </span>
      </div>
    );
  }
  return (
    <div className="board-m8-feature-row">
      {prefix && <span className="board-m8-feature-prefix">{prefix}</span>}
      {features.map(feature =>
        feature.intent ? (
          <button
            key={feature.featureId}
            type="button"
            className="board-m8-feature-chip"
            disabled={!feature.intent.enabled}
            title={
              feature.intent.disabledReason ??
              `${strings.board.m8.zoomToFeatureLabel}: ${feature.label}`
            }
            onClick={() => feature.intent && onDispatchIntent(feature.intent)}
          >
            {feature.label}
          </button>
        ) : (
          <span key={feature.featureId} className="board-m8-feature-chip is-static">
            {feature.label}
          </span>
        ),
      )}
    </div>
  );
}

function BoardM8TaskRefLink({
  task,
  busy,
  onDispatchM8,
}: {
  task: NonNullable<BoardM8Decision["task"]>;
  busy: boolean;
  onDispatchM8: BoardM8DispatchFn;
}) {
  return (
    <button
      type="button"
      className="board-m8-task-link"
      disabled={busy || !task.openIntent.enabled}
      title={task.openIntent.disabledReason ?? task.title}
      onClick={() => void onDispatchM8({ intent: task.openIntent })}
    >
      <span className="board-m8-task-title">{task.title}</span>
      <span className="board-m8-task-number">{task.label}</span>
    </button>
  );
}

export function BoardM8DecisionCard({
  decision,
  features,
  featurePrefix,
  needsYouTitle,
  projectWideTitle,
  coordinatorTitle,
  boardLocale,
  showUnscoped = false,
  mutationBusy,
  onDispatchIntent,
  onDispatchM8,
  shortAnswer,
}: {
  decision: BoardM8Decision;
  features: readonly BoardFeatureLinkViewModel[];
  featurePrefix?: string;
  needsYouTitle?: string;
  projectWideTitle?: string;
  coordinatorTitle?: string;
  boardLocale?: UiLocale;
  showUnscoped?: boolean;
  mutationBusy: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
  shortAnswer?: string;
}) {
  const strings = getStrings(boardLocale);
  const headlineId = useId();
  const confirmationTitle = useContext(TaskConfirmationsContext).get(decision.cardId);
  const contextShortAnswer = useContext(QuestionShortAnswersContext).get(decision.cardId);
  const resolvedShortAnswer = shortAnswer ?? contextShortAnswer;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [decision.cardId]);

  const disabledAll = busy || mutationBusy;

  async function handleSelectOption(optionId: string) {
    if (disabledAll) return;
    setBusy(true);
    setError(null);
    try {
      const res = await executeBoardDecisionOptionClick({
        decision,
        optionId,
        disabled: disabledAll,
        dispatch: onDispatchM8,
      });
      if (res.error) setError(res.error);
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenReviewTask() {
    const res = await executeBoardDecisionReviewTaskClick({
      decision,
      disabled: disabledAll,
      dispatch: onDispatchM8,
    });
    if (res.error) setError(res.error);
  }

  async function handleAnswerSubmit(text: string): Promise<boolean | "coordinator_changed"> {
    if (decision.kind !== "question" || disabledAll) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await onDispatchM8({ intent: decision.intent, answerText: text });
      if (!res.ok) {
        if (res.coordinatorChanged) return "coordinator_changed";
        setError(res.error);
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  }

  const headline = decision.kind === "approval"
    ? decision.title
    : confirmationTitle !== undefined
      ? strings.cards.taskConfirmationQuestion(confirmationTitle)
      : decision.question;
  const badgeLabel = needsYouTitle ?? strings.board.attentionTags.pending_decision;
  const coordinatorOriginLabel = coordinatorTitle || strings.conversation.coordinatorLabel;

  return (
    <article
      className="board-m8-card board-m8-decision-card"
      data-board-m8-card="decision"
      data-card-kind={decision.kind}
      data-card-id={decision.cardId}
    >
      <div className="board-m8-card-top">
        <span className="board-attention-tag" data-attention-code="pending_decision">
          {badgeLabel}
        </span>
        {decision.task ? (
          <BoardM8TaskRefLink
            task={decision.task}
            busy={disabledAll}
            onDispatchM8={onDispatchM8}
          />
        ) : (
          <span className="board-m8-origin-label" data-card-origin="coordinator">
            {coordinatorOriginLabel}
          </span>
        )}
      </div>
      <BoardWaitingRow since={decision.since} locale={boardLocale} />

      <BoardM8FeatureChips
        features={features}
        prefix={featurePrefix}
        showUnscoped={showUnscoped}
        projectWideTitle={projectWideTitle}
        boardLocale={boardLocale}
        onDispatchIntent={onDispatchIntent}
      />

      {decision.kind === "approval" && decision.reviewTask && (
        <button
          type="button"
          className="board-m8-review-task-line"
          data-review-task={decision.reviewTask.workItemId}
          disabled={disabledAll || !decision.reviewTask.openIntent.enabled}
          title={decision.reviewTask.openIntent.disabledReason ?? decision.reviewTask.title}
          onClick={() => void handleOpenReviewTask()}
        >
          {strings.approvalContext.reviewTaskWaiting(decision.reviewTask.number)}
        </button>
      )}

      {decision.kind === "approval" ? (
        <ApprovalDecisionPanel
          approvalKey={decision.cardId}
          commandText={decision.title}
          purpose={decision.purpose}
          touchesCheckout={decision.touchesCheckout}
          toolKind={decision.toolKind}
          headlineId={headlineId}
          headlineClassName="board-m8-card-title"
          options={decision.options.map(opt => ({
            optionId: opt.optionId,
            name: opt.name,
            kind: opt.kind,
            disabled: !opt.intent.enabled,
            title: opt.intent.disabledReason ?? undefined,
          }))}
          busy={disabledAll}
          canResolve={true}
          locale={boardLocale}
          onSelectOption={optionId => void handleSelectOption(optionId)}
        />
      ) : (
        <div className="board-m8-question-body">
          <ScrollableQuestionText
            id={headlineId}
            text={headline}
            className="board-m8-card-title board-m8-question-text"
            locale={boardLocale}
          />
          <QuestionAnswerForm
            requestKey={decision.cardId}
            taskConfirmation={confirmationTitle !== undefined}
            shortAnswer={resolvedShortAnswer}
            canDecline={!decision.task}
            ariaLabelledBy={headlineId}
            busy={disabledAll}
            canAnswer={decision.intent.enabled}
            locale={boardLocale}
            disabledReason={decision.intent.disabledReason ?? undefined}
            onSubmitAnswer={handleAnswerSubmit}
          />
        </div>
      )}

      {error && (
        <div className="form-error board-m8-error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}

export function BoardM8InterruptedCard({
  task,
  featurePrefix,
  needsYouTitle,
  projectWideTitle,
  boardLocale,
  showUnscoped = false,
  disconnected = false,
  connectionStatus,
  mutationBusy,
  onDispatchIntent,
  onDispatchM8,
  onContinueTask,
}: {
  task: BoardInterruptedTaskViewModel;
  featurePrefix?: string;
  needsYouTitle?: string;
  projectWideTitle?: string;
  boardLocale?: UiLocale;
  showUnscoped?: boolean;
  disconnected?: boolean;
  connectionStatus?: ConnectionStatus;
  mutationBusy: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
  onContinueTask?: (taskId: string, text: string) => Promise<void>;
}) {
  const strings = getStrings(boardLocale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setError(null);
    inFlightRef.current = false;
  }, [task.workItemId]);

  const disabledAll = busy || mutationBusy;

  async function handleContinue() {
    if (!onContinueTask || disconnected || disabledAll || inFlightRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const result = await executeTaskContinue({
        taskId: task.workItemId,
        disconnected,
        inFlight: inFlightRef,
        onSendMessage: onContinueTask,
        connectionStatus,
        locale: boardLocale,
      });
      if (!result.ok && !result.skipped) {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className="board-m8-card board-m8-interrupted-card"
      data-board-m8-card="interrupted"
      data-work-item-id={task.workItemId}
    >
      <div className="board-m8-card-top">
        <span className="board-attention-tag" data-attention-code="pending_decision">
          {needsYouTitle ?? strings.board.attentionTags.pending_decision}
        </span>
        <button
          type="button"
          className="board-m8-task-link"
          disabled={disabledAll || !task.openIntent.enabled}
          title={task.openIntent.disabledReason ?? task.title}
          onClick={() => void onDispatchM8({ intent: task.openIntent })}
        >
          <span className="board-m8-task-title">{task.title}</span>
          <span className="board-m8-task-number">{task.label}</span>
        </button>
      </div>

      <BoardM8FeatureChips
        features={task.features}
        prefix={featurePrefix}
        showUnscoped={showUnscoped}
        projectWideTitle={projectWideTitle}
        boardLocale={boardLocale}
        onDispatchIntent={onDispatchIntent}
      />

      <div className="board-m8-status-rows">
        <div className="board-m8-status-line" data-task-state="interrupted">
          {strings.task.status.interrupted}
        </div>
        {task.detail && <div className="board-m8-status-note">{task.detail}</div>}
      </div>

      {onContinueTask && (
        <div className="board-m8-ready-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            data-action="continue-task"
            disabled={disconnected || disabledAll}
            onClick={() => void handleContinue()}
          >
            {busy ? strings.task.actions.continuing : strings.task.actions.continue}
          </button>
        </div>
      )}

      {error && (
        <div className="form-error board-m8-error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}

export function BoardM8ReadyCard({
  item,
  liveWorkItem,
  features,
  featurePrefix,
  boardLocale,
  mutationBusy,
  mergeRefusal = null,
  mergeRebuild = null,
  mergeFallback,
  mergeNote = null,
  isLanding = false,
  isTopOfLine = true,
  hideMergeLineControls = false,
  quietMergeButton = false,
  commitSubject = null,
  canEditCommit = false,
  mergeBlockedByCommitEdit = false,
  unsavedCommitTaskIds,
  onOpenCommitEdit,
  onLandLine,
  onDispatchIntent,
  onDispatchM8,
}: {
  mergeFallback?: MergeFallback;
  mergeNote?: string | null;
  item: BoardM8Ready;
  liveWorkItem?: WorkItem;
  features: readonly BoardFeatureLinkViewModel[];
  featurePrefix?: string;
  boardLocale?: UiLocale;
  mutationBusy: boolean;
  mergeRefusal?: ActiveMergeRefusal | null;
  mergeRebuild?: ActiveMergeRebuild | null;
  isLanding?: boolean;
  isTopOfLine?: boolean;
  hideMergeLineControls?: boolean;
  quietMergeButton?: boolean;
  commitSubject?: string | null;
  canEditCommit?: boolean;
  mergeBlockedByCommitEdit?: boolean;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  onOpenCommitEdit?: () => void;
  onLandLine?: LandLineFn;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
}) {
  const strings = getStrings(boardLocale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Partial<Record<BoardM8ConfirmationFlag, boolean>>>({});
  const [serverConfirmation, setServerConfirmation] = useState<PendingLandConfirmation | null>(null);
  const [openedLineSnapshot, setOpenedLineSnapshot] = useState<
    readonly { workItemId: string; candidateSha: string }[] | null
  >(null);
  const [lineBusy, setLineBusy] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  useEffect(() => {
    setAccepted({});
    setServerConfirmation(null);
    setOpenedLineSnapshot(null);
    setLineError(null);
    setError(null);
  }, [item.workItemId, item.candidateSha]);

  const isMerging = busy || isLanding;
  const disabledAll = isMerging || lineBusy || mutationBusy;
  const allConfirmed = hasAcceptedAllBoardConfirmations(item.requiredConfirmations, accepted);
  const visibleRefusal =
    !isMerging && !mergeRebuild && mergeRefusal && mergeRefusal.candidateSha === item.candidateSha
      ? mergeRefusal
      : null;
  const visibleRebuild = !isMerging ? mergeRebuild : null;
  const effectiveMergeNote = normalizeMergeNote(mergeNote ?? item.reviewVerdict?.mergeNote);
  const buildsOn = getTaskBuildsOnDisplay(liveWorkItem ?? item);
  const mergeFirst = liveWorkItem?.mergeFirst ?? item.mergeFirst ?? null;
  const activeMergeLine =
    !hideMergeLineControls && !isMerging && !visibleRebuild && isTopOfLine
      ? (liveWorkItem?.mergeLine ?? item.mergeLine)
      : undefined;
  const enabledMergeLine = activeMergeLine?.enabled ? activeMergeLine : null;
  const disabledMergeLine = activeMergeLine && !activeMergeLine.enabled ? activeMergeLine : null;
  const openLineCandidates = resolveOpenMergeLineCandidates(openedLineSnapshot, activeMergeLine);
  const lineBlockedByUnsaved =
    mergeBlockedByCommitEdit || hasUnsavedCommitInLine(activeMergeLine, unsavedCommitTaskIds);
  const stopResult =
    !hideMergeLineControls && !isMerging && !lineBusy && liveWorkItem?.state !== "landed"
      ? (liveWorkItem?.mergeLineResult ?? item.mergeLineResult)
      : undefined;
  const useQuietSingleMerge =
    quietMergeButton || Boolean(enabledMergeLine && onLandLine) || mergeFirst !== null;

  async function handleConfirmMergeLine() {
    if (!onLandLine || !openLineCandidates || disabledAll || lineBlockedByUnsaved) return;
    const payload = buildLandLinePayload(openLineCandidates);
    setLineBusy(true);
    setLineError(null);
    try {
      await onLandLine(item.workItemId, payload.candidates);
      setOpenedLineSnapshot(null);
    } catch (err) {
      setLineError(
        localizeServerMessage(
          err instanceof Error ? err.message : strings.board.m8.actionFailedFallback,
          boardLocale,
        ),
      );
    } finally {
      setLineBusy(false);
    }
  }

  async function runMerge(extraConfirm?: LandConfirmOptions) {
    if (disabledAll || mergeBlockedByCommitEdit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onDispatchM8({
        intent: item.mergeIntent,
        acceptedConfirmations: accepted,
        requiredConfirmations: item.requiredConfirmations,
        extraConfirm,
      });
      if (!res.ok) {
        if (res.confirmation) {
          setServerConfirmation(
            getLandConfirmationFromResponse(
              res.confirmation,
              item.candidateSha,
              liveWorkItem,
              item.diffFlags,
            ),
          );
        } else {
          setError(res.error);
        }
      } else {
        setServerConfirmation(null);
      }
    } finally {
      setBusy(false);
    }
  }

  const unreviewedReady = item.reviewVerdict?.code === "not_reviewed";
  const localizedNotReviewedReason =
    unreviewedReady && item.reviewVerdict
      ? formatNotReviewedReason(
          liveWorkItem?.reviewVerdict?.outcome === "not_reviewed"
            ? liveWorkItem.reviewVerdict
            : { outcome: "not_reviewed", summary: item.reviewVerdict.summary },
          boardLocale,
        )
      : null;

  return (
    <article
      className="board-m8-card board-m8-ready-card"
      data-board-m8-card="ready"
      data-work-item-id={item.workItemId}
      data-ready-unreviewed={unreviewedReady ? "true" : undefined}
      data-merge-refused={visibleRefusal ? "true" : undefined}
      data-merge-rebuilding={visibleRebuild ? "true" : undefined}
    >
      <div className="board-m8-card-top">
        <button
          type="button"
          className="board-m8-task-link"
          disabled={disabledAll || !item.openIntent.enabled}
          title={item.openIntent.disabledReason ?? item.title}
          onClick={() => void onDispatchM8({ intent: item.openIntent })}
        >
          <span className="board-m8-task-number">{item.label}</span>
          <span className="board-m8-task-title">{item.title}</span>
        </button>
        {item.diffStat && (
          <span className="board-m8-diff-stat">{formatDiffStat(item.diffStat, boardLocale)}</span>
        )}
      </div>
      <BoardWaitingRow since={item.since} locale={boardLocale} />
      {buildsOn && (
        <div className="board-m8-on-top-row">
          <OnTopOfBadge
            buildsOn={buildsOn}
            locale={boardLocale}
            compact
            onOpenTask={
              buildsOn.workItemId
                ? workItemId =>
                    void onDispatchM8({
                      intent: {
                        code: "open_task",
                        params: { workItemId },
                        enabled: true,
                        disabledReason: null,
                      },
                    })
                : undefined
            }
          />
        </div>
      )}

      <BoardM8FeatureChips
        features={features}
        prefix={featurePrefix}
        boardLocale={boardLocale}
        onDispatchIntent={onDispatchIntent}
      />

      <div className="board-m8-status-rows">
        {visibleRefusal && (
          <div className="board-m8-status-line" data-merge-refused="true">
            {strings.task.status.readyMergeRefused}
          </div>
        )}
        {(() => {
          const checkObj = {
            outcome: item.checks.code,
            counts: item.checks.counts,
            skips: item.checks.skips,
          };
          const cleanPartial = isCleanPartialCheck(checkObj);
          const targetBranch = liveWorkItem?.targetBranch;
          const checksDisplayText = cleanPartial
            ? formatCleanPartialCheckSummary(checkObj.counts, targetBranch, boardLocale)
            : item.checks.text;
          if (cleanPartial && item.checks.skips) {
            return (
              <CheckSkipsEvidence
                skips={item.checks.skips}
                targetBranch={targetBranch}
                clean
                compact
                summaryLabel={checksDisplayText}
                locale={boardLocale}
              />
            );
          }
          return (
            <>
              <div
                className="board-m8-status-line"
                data-checks-code={cleanPartial ? "passed" : item.checks.code}
                data-clean-check={cleanPartial ? "true" : undefined}
              >
                <span>{checksDisplayText}</span>
                {item.checks.counts && !cleanPartial && (
                  <span className="board-m8-counts">
                    {formatCheckCounts(item.checks.counts, boardLocale)}
                  </span>
                )}
              </div>
              {item.checks.skips && (
                <CheckSkipsEvidence
                  skips={item.checks.skips}
                  targetBranch={targetBranch}
                  clean={cleanPartial}
                  compact
                  locale={boardLocale}
                />
              )}
            </>
          );
        })()}
        {item.reviewVerdict && (
          <div
            className="board-m8-status-line"
            data-review-verdict={item.reviewVerdict.code}
            title={
              localizedNotReviewedReason ??
              (item.reviewVerdict.summary
                ? decodeBasicHtmlEntities(item.reviewVerdict.summary)
                : undefined)
            }
          >
            {item.reviewVerdict.text}
            {localizedNotReviewedReason && (
              <span className="board-m8-counts">{localizedNotReviewedReason}</span>
            )}
          </div>
        )}
        <FrozenBindingNote rev={item.frozenBindingRev} locale={boardLocale} />
        {item.acceptance && (
          <div className="board-m8-status-line" data-acceptance-outcome={item.acceptance.outcome}>
            {item.acceptance.text}
          </div>
        )}
        {(item.personInstructionCount ?? 0) > 0 && (
          <div className="board-m8-status-line">
            <button
              type="button"
              className="board-m8-instructions-link"
              data-person-instructions={item.personInstructionCount}
              disabled={disabledAll || !item.openIntent.enabled}
              title={item.openIntent.disabledReason ?? item.title}
              onClick={() => void onDispatchM8({ intent: item.openIntent })}
            >
              {strings.cards.personInstructionsCount(item.personInstructionCount!)}
            </button>
          </div>
        )}
        {item.baseBehind && <div className="board-m8-status-note">{item.baseBehind.text}</div>}
        {item.overdue && <div className="board-m8-status-note">{item.overdue.text}</div>}
      </div>

      <DiffFlagChips diffFlags={item.diffFlags} locale={boardLocale} />

      {item.requiredConfirmations.length > 0 && (
        <div
          className="board-m8-confirmations"
          role="group"
          aria-label={strings.board.m8.confirmationsHeading}
        >
          {item.requiredConfirmations.map(conf => (
            <label key={conf.flag} className="board-m8-confirmation-row">
              <input
                type="checkbox"
                checked={Boolean(accepted[conf.flag])}
                disabled={disabledAll}
                onChange={event =>
                  setAccepted(prev => ({
                    ...prev,
                    [conf.flag]: event.target.checked,
                  }))
                }
              />
              <span>{conf.text}</span>
            </label>
          ))}
        </div>
      )}

      {serverConfirmation && (
        <LandConfirmationBox
          confirmation={serverConfirmation}
          busy={disabledAll}
          locale={boardLocale}
          onConfirm={() => void runMerge(buildConfirmLandOptions(serverConfirmation))}
          onCancel={() => setServerConfirmation(null)}
        />
      )}

      {!isMerging && !visibleRefusal && (
        <MergeFallbackLine
          fallback={mergeFallback}
          item={liveWorkItem ?? { state: "ready", readyAt: item.since, candidateSha: item.candidateSha }}
          locale={boardLocale}
        />
      )}

      {commitSubject && (
        <CommitSubjectLine
          subject={commitSubject}
          canEdit={Boolean(canEditCommit && !disabledAll && !visibleRebuild && onOpenCommitEdit)}
          compact
          locale={boardLocale}
          onEdit={onOpenCommitEdit}
        />
      )}

      {mergeBlockedByCommitEdit && !isMerging && !visibleRebuild && (
        <UnsavedCommitEditNotice
          locale={boardLocale}
          compact
          onOpenEdit={
            onOpenCommitEdit ??
            (() => void onDispatchM8({ intent: item.openIntent }))
          }
        />
      )}

      {!visibleRebuild && (
        <MergeNote note={effectiveMergeNote} locale={boardLocale} compact />
      )}

      <div className="board-m8-ready-actions">
        {enabledMergeLine && onLandLine && (
          <MergeLineTriggerButton
            mergeLine={enabledMergeLine}
            open={openLineCandidates !== null}
            busy={lineBusy}
            disabled={isMerging || mutationBusy}
            locale={boardLocale}
            size="sm"
            variant="primary"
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
        <button
          type="button"
          className={`btn btn-sm ${useQuietSingleMerge ? "btn-subtle" : "btn-primary"}`}
          data-merge-prominence={useQuietSingleMerge ? "quiet" : "primary"}
          disabled={
            disabledAll ||
            Boolean(visibleRebuild) ||
            mergeFirst !== null ||
            mergeBlockedByCommitEdit ||
            !item.mergeIntent.enabled ||
            !allConfirmed
          }
          title={
            mergeFirst !== null
              ? strings.chain.mergeFirst(mergeFirst)
              : mergeBlockedByCommitEdit
                ? strings.task.commit.unsavedBlocksMerge
                : (localizeBoardDisabledReason(item.mergeIntent.disabledReason, boardLocale) ??
                  (!allConfirmed ? strings.board.m8.acceptConfirmationsHint : undefined))
          }
          onClick={() => {
            if (mergeFirst !== null) return;
            void runMerge();
          }}
        >
          {isMerging
            ? strings.task.actions.landing
            : mergeFirst !== null
              ? strings.chain.mergeFirst(mergeFirst)
              : strings.task.actions.land}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={disabledAll || !item.diffIntent.enabled}
          title={localizeBoardDisabledReason(item.diffIntent.disabledReason, boardLocale) ?? undefined}
          onClick={() => void onDispatchM8({ intent: item.diffIntent })}
        >
          {strings.board.m8.diffLinkLabel}
        </button>
      </div>

      {openLineCandidates && (
        <MergeLinePreviewList
          candidates={openLineCandidates}
          busy={lineBusy}
          disabled={mutationBusy}
          blockedNote={lineBlockedByUnsaved ? strings.chain.mergeLineUnsavedBlock : null}
          error={lineError}
          locale={boardLocale}
          compact
          onConfirm={() => void handleConfirmMergeLine()}
          onClose={() => {
            setOpenedLineSnapshot(null);
            setLineError(null);
          }}
        />
      )}
      {disabledMergeLine && (
        <MergeLineDisabledNote mergeLine={disabledMergeLine} locale={boardLocale} compact />
      )}
      {stopResult?.stopped && (
        <MergeLineStopNotice result={stopResult} locale={boardLocale} compact />
      )}

      <MergeRefusalNotice refusal={visibleRefusal} locale={boardLocale} compact />
      <MergeRebuildNotice rebuild={visibleRebuild} locale={boardLocale} compact />

      {error && (
        <div className="form-error board-m8-error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}

export type BoardM8ReadyLineEntry = {
  item: BoardM8Ready;
  liveWorkItem?: WorkItem;
  features: readonly BoardFeatureLinkViewModel[];
  featurePrefix?: string;
  mergeRefusal?: ActiveMergeRefusal | null;
  mergeRebuild?: ActiveMergeRebuild | null;
  mergeFallback?: MergeFallback;
  mergeNote?: string | null;
  isLanding?: boolean;
  commitSubject?: string | null;
  canEditCommit?: boolean;
  mergeBlockedByCommitEdit?: boolean;
  onOpenCommitEdit?: () => void;
};

/**
 * Groups several Board Ready cards that form a line so the line's Merge button (or why it can't
 * merge at once) appears BEFORE the single entries' cards and buttons.
 */
export function BoardM8ReadyLineGroup({
  entries,
  allWorkItems,
  activeLineMerge = null,
  isTopOfLine = true,
  boardLocale,
  mutationBusy,
  unsavedCommitTaskIds,
  onLandLine,
  onDispatchIntent,
  onDispatchM8,
}: {
  entries: readonly BoardM8ReadyLineEntry[];
  allWorkItems?: readonly WorkItem[];
  activeLineMerge?: ActiveLineMerge | null;
  isTopOfLine?: boolean;
  boardLocale?: UiLocale;
  mutationBusy: boolean;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  onLandLine?: LandLineFn;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
}) {
  const strings = getStrings(boardLocale);
  const topEntry = entries[entries.length - 1]!;
  const [openedLineSnapshot, setOpenedLineSnapshot] = useState<
    readonly { workItemId: string; candidateSha: string }[] | null
  >(null);
  const [lineBusy, setLineBusy] = useState(false);
  const [localActiveLineMerge, setLocalActiveLineMerge] = useState<ActiveLineMerge | null>(null);
  const [lineError, setLineError] = useState<string | null>(null);

  useEffect(() => {
    setOpenedLineSnapshot(null);
    setLineError(null);
  }, [topEntry.item.workItemId, topEntry.item.candidateSha]);

  const effectiveActiveLineMerge = activeLineMerge ?? localActiveLineMerge;
  const anyLanding = entries.some(
    entry => Boolean(entry.isLanding) || entry.liveWorkItem?.state === "landing",
  );
  const rawMergeLine = topEntry.liveWorkItem?.mergeLine ?? topEntry.item.mergeLine;
  const rawDisabledMergeLine = rawMergeLine && !rawMergeLine.enabled ? rawMergeLine : null;
  const lineMergeProgress = resolveLineMergeProgress({
    lineItemIds: entries.map(entry => entry.item.workItemId),
    allWorkItems,
    activeLineMerge: effectiveActiveLineMerge,
    inFlight: lineBusy || Boolean(activeLineMerge),
    anyLanding,
    disabledMergeLine: rawDisabledMergeLine,
    localeOrStrings: boardLocale,
  });
  const isLineMerging = lineMergeProgress !== null;
  const anyMerging = anyLanding || lineBusy || isLineMerging;
  const activeMergeLine =
    !anyMerging && !topEntry.mergeRebuild && isTopOfLine ? rawMergeLine : undefined;
  const enabledMergeLine = activeMergeLine?.enabled && onLandLine ? activeMergeLine : null;
  const disabledMergeLine =
    !isLineMerging && activeMergeLine && !activeMergeLine.enabled ? activeMergeLine : null;
  const openLineCandidates = !isLineMerging
    ? resolveOpenMergeLineCandidates(openedLineSnapshot, activeMergeLine)
    : null;
  const lineBlockedByUnsaved =
    entries.some(entry => Boolean(entry.mergeBlockedByCommitEdit)) ||
    hasUnsavedCommitInLine(activeMergeLine, unsavedCommitTaskIds);
  const stopResult =
    !anyMerging && !lineBusy && topEntry.liveWorkItem?.state !== "landed"
      ? ((topEntry.liveWorkItem?.mergeLineResult ?? topEntry.item.mergeLineResult)?.stopped
          ? (topEntry.liveWorkItem?.mergeLineResult ?? topEntry.item.mergeLineResult)
          : entries
              .map(entry =>
                entry.liveWorkItem?.state !== "landed"
                  ? (entry.liveWorkItem?.mergeLineResult ?? entry.item.mergeLineResult)
                  : undefined,
              )
              .find(res => Boolean(res?.stopped)))
      : undefined;
  const lineTitleCount = enabledMergeLine ? enabledMergeLine.candidates.length : entries.length;

  async function handleConfirmMergeLine() {
    if (!onLandLine || !openLineCandidates || anyMerging || lineBusy || mutationBusy || lineBlockedByUnsaved) {
      return;
    }
    const payload = buildLandLinePayload(openLineCandidates);
    setLineBusy(true);
    setLocalActiveLineMerge({ taskIds: openLineCandidates.map(c => c.workItemId) });
    setOpenedLineSnapshot(null);
    setLineError(null);
    try {
      await onLandLine(topEntry.item.workItemId, payload.candidates);
    } catch (err) {
      setLineError(
        localizeServerMessage(
          err instanceof Error ? err.message : strings.board.m8.actionFailedFallback,
          boardLocale,
        ),
      );
    } finally {
      setLineBusy(false);
      setLocalActiveLineMerge(null);
    }
  }

  return (
    <div
      className="board-m8-ready-line-group"
      data-board-ready-line={topEntry.item.workItemId}
      data-line-mergeable={enabledMergeLine ? "true" : "false"}
      data-line-merging={isLineMerging ? "true" : undefined}
    >
      <div className="board-m8-ready-line-head">
        {lineMergeProgress ? (
          <span
            className="m8-tray-ready-group-merging"
            role="status"
            data-line-merging-status="true"
            data-line-merge-current={lineMergeProgress.current ?? undefined}
            data-line-merge-total={lineMergeProgress.total ?? undefined}
          >
            <span>{lineMergeProgress.label}</span>
          </span>
        ) : (
          <span className="board-m8-ready-line-title">
            {formatReadyLineTitle(lineTitleCount, boardLocale)}
          </span>
        )}
        {!isLineMerging && enabledMergeLine && onLandLine && (
          <MergeLineTriggerButton
            mergeLine={enabledMergeLine}
            open={openLineCandidates !== null}
            busy={lineBusy}
            disabled={anyMerging || mutationBusy}
            locale={boardLocale}
            size="sm"
            variant="primary"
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
      </div>

      {!enabledMergeLine && disabledMergeLine && (
        <MergeLineDisabledNote mergeLine={disabledMergeLine} locale={boardLocale} compact />
      )}

      {openLineCandidates && (
        <MergeLinePreviewList
          candidates={openLineCandidates}
          busy={lineBusy}
          disabled={mutationBusy}
          blockedNote={lineBlockedByUnsaved ? strings.chain.mergeLineUnsavedBlock : null}
          error={lineError}
          locale={boardLocale}
          compact
          onConfirm={() => void handleConfirmMergeLine()}
          onClose={() => {
            setOpenedLineSnapshot(null);
            setLineError(null);
          }}
        />
      )}

      {stopResult?.stopped && (
        <MergeLineStopNotice result={stopResult} locale={boardLocale} compact />
      )}

      {!openLineCandidates && (
      <div className="board-m8-ready-line-cards">
        {entries.map(entry => (
          <BoardM8ReadyCard
            key={entry.item.workItemId}
            item={entry.item}
            liveWorkItem={entry.liveWorkItem}
            features={entry.features}
            featurePrefix={entry.featurePrefix}
            boardLocale={boardLocale}
            mutationBusy={mutationBusy || lineBusy}
            mergeRefusal={entry.mergeRefusal}
            mergeRebuild={entry.mergeRebuild}
            mergeFallback={entry.mergeFallback}
            mergeNote={entry.mergeNote}
            isLanding={entry.isLanding}
            isTopOfLine={false}
            hideMergeLineControls={true}
            quietMergeButton={Boolean(enabledMergeLine)}
            commitSubject={entry.commitSubject}
            canEditCommit={entry.canEditCommit}
            mergeBlockedByCommitEdit={entry.mergeBlockedByCommitEdit}
            unsavedCommitTaskIds={unsavedCommitTaskIds}
            onOpenCommitEdit={entry.onOpenCommitEdit}
            onLandLine={onLandLine}
            onDispatchIntent={onDispatchIntent}
            onDispatchM8={onDispatchM8}
          />
        ))}
      </div>
      )}
    </div>
  );
}

/** A Task of the Ready group that can't be merged while it is rebuilt. Without a notice, its click was taken back. */
export function BoardM8RebuildingCard({
  workItem,
  rebuild,
  features = [],
  featurePrefix,
  boardLocale,
  mutationBusy,
  onDispatchIntent,
  onDispatchM8,
}: {
  workItem: WorkItem;
  rebuild: ActiveMergeRebuild | null;
  features?: readonly BoardFeatureLinkViewModel[];
  featurePrefix?: string;
  boardLocale?: UiLocale;
  mutationBusy: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
}) {
  const strings = getStrings(boardLocale);
  const openIntent: BoardM8Intent = {
    code: "open_task",
    params: { workItemId: workItem.id },
    enabled: true,
    disabledReason: null,
  };
  return (
    <article
      className="board-m8-card board-m8-ready-card board-m8-rebuilding-card"
      data-board-m8-card="rebuilding"
      data-work-item-id={workItem.id}
      data-merge-rebuilding="true"
    >
      <div className="board-m8-card-top">
        <button
          type="button"
          className="board-m8-task-link"
          disabled={mutationBusy}
          title={workItem.title}
          onClick={() => void onDispatchM8({ intent: openIntent })}
        >
          <span className="board-m8-task-number">{strings.boardEvidence.taskRef(workItem.number)}</span>
          <span className="board-m8-task-title">{workItem.title}</span>
        </button>
      </div>

      <BoardM8FeatureChips
        features={features}
        prefix={featurePrefix}
        boardLocale={boardLocale}
        onDispatchIntent={onDispatchIntent}
      />

      <MergeRebuildNotice rebuild={rebuild} locale={boardLocale} compact />
      {!rebuild && <CheckedAgainLine item={workItem} locale={boardLocale} />}
    </article>
  );
}

export function BoardM8ComingUpSection({
  comingUp,
  alsoAffectsTitle,
  boardLocale,
  mutationBusy,
  onDispatchIntent,
  onDispatchM8,
}: {
  comingUp: L1ComingUpViewModel;
  alsoAffectsTitle?: string;
  boardLocale?: UiLocale;
  mutationBusy: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8: BoardM8DispatchFn;
}) {
  const strings = getStrings(boardLocale);
  return (
    <section className="board-rail-section board-m8-coming-up" data-board-section="coming-up">
      <h3 className="board-rail-section-title">{comingUp.title}</h3>
      <ul className="board-m8-coming-up-list">
        {comingUp.items.map(item => (
          <li
            key={item.workItemId}
            className="board-m8-coming-up-item"
            data-upcoming-state={item.state.code}
          >
            <div className="board-m8-coming-up-row">
              <button
                type="button"
                className="board-m8-task-link"
                disabled={mutationBusy || !item.openIntent.enabled}
                title={item.openIntent.disabledReason ?? item.title}
                onClick={() => void onDispatchM8({ intent: item.openIntent })}
              >
                <span className="board-m8-task-number">{item.label}</span>
                <span className="board-m8-task-title">{item.title}</span>
              </button>
              <span className="board-m8-state-pill" data-upcoming-state={item.state.code}>
                {item.state.text}
              </span>
            </div>
            {item.blocker ? (
              <div className="board-m8-coming-up-blocker">{item.blocker.text}</div>
            ) : item.dependency ? (
              <div className="board-m8-coming-up-blocker">
                {formatDependencyWait(item.dependency, boardLocale)}
              </div>
            ) : (
              item.dependsOnNumbers.length > 0 && (
                <div className="board-m8-coming-up-blocker">
                  {strings.board.m8.dependsOnPrefix}:{" "}
                  {item.dependsOnNumbers.map(num => `#${num}`).join(", ")}
                </div>
              )
            )}
            {item.otherFeatures.length > 0 && (
              <BoardM8FeatureChips
                features={item.otherFeatures}
                prefix={alsoAffectsTitle ?? comingUp.alsoAffectsTitle}
                boardLocale={boardLocale}
                onDispatchIntent={onDispatchIntent}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
