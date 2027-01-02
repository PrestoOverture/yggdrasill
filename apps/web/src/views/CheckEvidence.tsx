import type {
  AcceptanceSummary,
  CheckSkips,
  FalsificationSummary,
  WorkItemCandidateDiffFlags,
  WorkItemCheck,
  WorkItemCheckFailureKind,
  WorkItemCheckSetup,
  WorkItemHostCheck,
  WorkItemReviewVerdict,
} from "@ygg/protocol";
import { STRINGS, getStrings, type UiLocale } from "../i18n/strings.js";
import { formatBoardTimestamp, formatShortSha } from "../state/board.js";
import { formatLocalizedDateTime } from "../state/m8-legibility.js";
import { describeAcceptance } from "../state/m8-acceptance.js";
import {
  formatMergeRefusalReason,
  type ActiveMergeRebuild,
  type ActiveMergeRefusal,
  type ConflictMarkersSummary,
} from "../state/m8-cards.js";
import {
  buildCheckSkipsViewModel,
  buildFalsificationViewModel,
  buildReviewVerdictViewModel,
  formatCheckCounts,
  formatCleanPartialCheckSummary,
  formatReworkCount,
  formatSetupDuration,
  getActiveDiffFlags,
  getCheckCounts,
  getCheckFailureKind,
  getCheckOutcomeLabel,
  getCheckSetup,
  getHostCheckDetail,
  getSetupOutcomeLabel,
  isCleanPartialCheck,
  type FailedCheckEvidence,
  type PendingHostCheckConfirmation,
  type PendingLandConfirmation,
  type SkippedTestViewModel,
} from "../state/m8-checks.js";
import { normalizeMergeNote } from "../state/merge-note.js";
import { stripCheckOutput, stripControlCodes } from "../state/terminal-text.js";
import { InlineCodeText } from "./MarkdownText.js";

function SkippedTestsList({
  tests,
  omittedLabel,
}: {
  tests: readonly SkippedTestViewModel[];
  omittedLabel: string | null;
}) {
  if (tests.length === 0 && !omittedLabel) return null;
  return (
    <ul className="m8-skips-list">
      {tests.map(test => (
        <li
          key={test.key}
          className="m8-skips-item"
          data-skip-change={test.change}
        >
          {test.changeLabel && (
            <span className="m8-skips-change" data-skip-change={test.change}>
              {test.changeLabel}
            </span>
          )}
          <span className="m8-skips-name">
            {test.displayName}
            {test.count > 1 && <span className="m8-skips-count"> ×{test.count}</span>}
          </span>
          {test.file && <code className="m8-skips-file">{test.file}</code>}
          {test.message && (
            <span
              className="m8-skips-reason-inline"
              title={test.message}
              data-skip-reason="true"
            >
              {test.message}
            </span>
          )}
        </li>
      ))}
      {omittedLabel && <li className="m8-skips-more muted-note">{omittedLabel}</li>}
    </ul>
  );
}

export function CheckSkipsEvidence({
  skips,
  targetBranch,
  clean = false,
  compact = false,
  summaryLabel,
  summaryClassName,
  locale,
}: {
  skips: CheckSkips | undefined;
  targetBranch?: string;
  clean?: boolean;
  compact?: boolean;
  /** When set on a clean check, uses this line itself as the disclosure toggle instead of repeating it. */
  summaryLabel?: string;
  summaryClassName?: string;
  locale?: UiLocale;
}) {
  const vm = buildCheckSkipsViewModel(skips, targetBranch, locale);
  if (!vm) return null;

  if (vm.state === "compared") {
    if (clean) {
      if (summaryLabel) {
        if (vm.knownTests.length > 0) {
          return (
            <div
              className={`m8-skips-block is-clean has-inline-summary ${compact ? "is-compact" : ""}`}
              data-check-skips="clean"
              data-checks-code="passed"
              data-clean-check="true"
            >
              <details className="m8-skips-known-details" data-skips-section="known">
                <summary className={summaryClassName}>{summaryLabel}</summary>
                <SkippedTestsList tests={vm.knownTests} omittedLabel={vm.knownOmittedLabel} />
              </details>
            </div>
          );
        }
        return (
          <div
            className={summaryClassName ?? "board-m8-status-line"}
            data-checks-code="passed"
            data-clean-check="true"
          >
            <span>{summaryLabel}</span>
          </div>
        );
      }
      if (vm.knownCount === 0) return null;
      return (
        <div
          className={`m8-skips-block is-clean ${compact ? "is-compact" : ""}`}
          data-check-skips="clean"
        >
          {vm.knownTests.length > 0 && vm.knownListToggle ? (
            <details className="m8-skips-known-details" data-skips-section="known">
              <summary>{vm.knownListToggle}</summary>
              <SkippedTestsList tests={vm.knownTests} omittedLabel={vm.knownOmittedLabel} />
            </details>
          ) : vm.knownListToggle ? (
            <div className="muted-note" data-skips-section="known">
              {vm.knownListToggle}
            </div>
          ) : null}
        </div>
      );
    }

    return (
      <div
        className={`m8-skips-block ${compact ? "is-compact" : ""}`}
        data-check-skips="compared"
      >
        {vm.newCount > 0 && (
          <div className="m8-skips-section" data-skips-section="new">
            {vm.newHeading && <div className="m8-skips-heading">{vm.newHeading}</div>}
            <SkippedTestsList tests={vm.newTests} omittedLabel={vm.newOmittedLabel} />
          </div>
        )}
        {vm.knownCount > 0 && vm.moreKnownLabel && (
          vm.knownTests.length > 0 ? (
            <details className="m8-skips-known-details" data-skips-section="known">
              <summary>{vm.moreKnownLabel}</summary>
              <SkippedTestsList tests={vm.knownTests} omittedLabel={vm.knownOmittedLabel} />
            </details>
          ) : (
            <div className="muted-note" data-skips-section="known">
              {vm.moreKnownLabel}
            </div>
          )
        )}
      </div>
    );
  }

  return (
    <div
      className={`m8-skips-block is-uncompared ${compact ? "is-compact" : ""}`}
      data-check-skips="not_compared"
      data-skips-reason={vm.reason}
    >
      <p className="m8-skips-reason">{vm.reasonText}</p>
      {(vm.tests.length > 0 || vm.omittedLabel) && (
        vm.tests.length > 6 ? (
          <details className="m8-skips-known-details" data-skips-section="uncompared">
            <summary>{vm.listHeading}</summary>
            <SkippedTestsList tests={vm.tests} omittedLabel={vm.omittedLabel} />
          </details>
        ) : (
          <div className="m8-skips-section" data-skips-section="uncompared">
            <SkippedTestsList tests={vm.tests} omittedLabel={vm.omittedLabel} />
          </div>
        )
      )}
    </div>
  );
}

export function CheckStatusPill({
  checks,
  showCounts = true,
  targetBranch,
  locale,
}: {
  checks: WorkItemCheck;
  showCounts?: boolean;
  targetBranch?: string;
  locale?: UiLocale;
}) {
  const cleanPartial = isCleanPartialCheck(checks);
  if (cleanPartial) {
    return (
      <span
        className="m8-checks-pill"
        data-outcome="passed"
        data-clean-check="true"
      >
        {formatCleanPartialCheckSummary(checks.counts, targetBranch, locale)}
      </span>
    );
  }
  const counts = showCounts ? getCheckCounts(checks) : undefined;
  return (
    <>
      <span className="m8-checks-pill" data-outcome={checks.outcome}>
        {getCheckOutcomeLabel(checks.outcome)}
      </span>
      {counts && (
        <span className="m8-checks-counts" data-outcome={checks.outcome}>
          {formatCheckCounts(counts, locale)}
        </span>
      )}
    </>
  );
}

export function FailureKindPill({
  failureKind,
}: {
  failureKind: WorkItemCheckFailureKind | undefined;
}) {
  if (!failureKind) return null;
  return (
    <span className="m8-failure-kind-pill" data-failure-kind={failureKind}>
      {STRINGS.checks.failureKindBadges[failureKind]}
    </span>
  );
}

export function FailedCheckEvidenceRow({
  evidence,
}: {
  evidence: FailedCheckEvidence | null;
}) {
  if (!evidence) return null;
  return (
    <div
      className="m8-card-meta-row"
      data-check-snapshot={evidence.source === "card" ? "card" : undefined}
      data-outcome={evidence.outcome}
    >
      {evidence.candidateSha && (
        <code className="board-sha" title={evidence.candidateSha}>
          {formatShortSha(evidence.candidateSha)}
        </code>
      )}
      <FailureKindPill failureKind={evidence.failureKind} />
      {evidence.counts && (
        <span className="m8-checks-counts" data-outcome={evidence.outcome}>
          {formatCheckCounts(evidence.counts)}
        </span>
      )}
    </div>
  );
}

export function DiffFlagChips({
  diffFlags,
  locale,
}: {
  diffFlags: WorkItemCandidateDiffFlags | undefined;
  locale?: UiLocale;
}) {
  const flags = getActiveDiffFlags(diffFlags, locale);
  if (flags.length === 0) return null;
  const strings = getStrings(locale);
  return (
    <div className="m8-diff-flags" aria-label={strings.checks.diffFlagsAriaLabel}>
      {flags.map(flag => (
        <span
          key={flag.key}
          className="m8-diff-flag-chip"
          data-diff-flag={flag.key}
          data-tone={flag.tone}
        >
          {flag.label}
        </span>
      ))}
    </div>
  );
}

export function ConflictMarkersEvidence({
  summary,
  detail,
}: {
  summary: ConflictMarkersSummary;
  detail?: string;
}) {
  const trimmedDetail = detail && stripCheckOutput(detail).trim();
  const showDetail = Boolean(trimmedDetail && trimmedDetail !== summary.headline);
  return (
    <div className="m8-conflict-markers-block" data-failure-kind="conflict_markers">
      <div className="m8-card-meta-row">
        <span className="m8-failure-kind-pill" data-failure-kind="conflict_markers">
          {STRINGS.cards.conflictMarkersBadge}
        </span>
        <span className="m8-inline-label">{STRINGS.cards.conflictMarkersTipLabel}</span>
        <code className="board-sha" title={summary.tipSha}>
          {formatShortSha(summary.tipSha)}
        </code>
      </div>
      <div className="m8-card-error-text">{summary.headline}</div>
      <ul className="m8-conflict-files-list">
        {summary.visibleFiles.map(file => (
          <li key={file} className="m8-conflict-files-item">
            <code>{file}</code>
          </li>
        ))}
        {summary.overflowLabel && (
          <li className="m8-conflict-files-more muted-note">{summary.overflowLabel}</li>
        )}
      </ul>
      {showDetail && <div className="muted-note">{trimmedDetail}</div>}
    </div>
  );
}

export function HostCheckStatusPill({
  hostCheck,
  showCounts = true,
}: {
  hostCheck: WorkItemHostCheck;
  showCounts?: boolean;
}) {
  const failureKind = getCheckFailureKind(hostCheck);
  return (
    <span
      className="m8-host-check-inline"
      data-boundary="host"
      data-outcome={hostCheck.outcome}
      data-host-candidate-sha={hostCheck.candidateSha}
    >
      <span className="m8-boundary-badge" data-boundary="host">
        {STRINGS.checks.hostBoundaryLabel}
      </span>
      <CheckStatusPill checks={hostCheck} showCounts={showCounts} />
      <FailureKindPill failureKind={failureKind} />
    </span>
  );
}

export function HostCheckRunningPill() {
  return (
    <span
      className="m8-host-check-inline is-running"
      data-boundary="host"
      data-host-check-running="true"
    >
      <span className="m8-boundary-badge" data-boundary="host">
        {STRINGS.checks.hostBoundaryLabel}
      </span>
      <span className="m8-checks-pill" data-outcome="running">
        {STRINGS.checks.hostCheckRunningLabel}
      </span>
    </span>
  );
}

export function HostCheckDetailBlock({
  hostCheck,
}: {
  hostCheck: WorkItemHostCheck | undefined;
}) {
  const detail = getHostCheckDetail(hostCheck);
  if (!detail || !hostCheck) return null;
  return (
    <p
      className="m8-host-check-detail"
      data-boundary="host"
      data-host-check-detail="true"
      data-outcome={hostCheck.outcome}
    >
      {stripCheckOutput(detail)}
    </p>
  );
}

export function CheckSetupEvidence({
  setup,
}: {
  setup: WorkItemCheckSetup | undefined;
}) {
  if (!setup) return null;
  if (setup.outcome === "skipped") {
    return (
      <div className="m8-kv-row m8-check-setup-row" data-setup-outcome="skipped">
        <span>{STRINGS.task.checksSetupLabel}</span>
        <span className="m8-setup-pill" data-setup-outcome="skipped">
          {getSetupOutcomeLabel("skipped")}
        </span>
      </div>
    );
  }
  return (
    <div className="m8-check-setup-block" data-setup-outcome={setup.outcome}>
      <div className="m8-kv-row m8-check-setup-row">
        <span>{STRINGS.task.checksSetupLabel}</span>
        <span className="m8-check-setup-meta">
          <span className="m8-setup-pill" data-setup-outcome={setup.outcome}>
            {getSetupOutcomeLabel(setup.outcome)}
          </span>
          <span className="m8-setup-duration">{formatSetupDuration(setup.durationMs)}</span>
          {setup.exitCode !== null && setup.outcome !== "passed" && (
            <code className="m8-setup-exit">{STRINGS.checks.setupExitCode(setup.exitCode)}</code>
          )}
        </span>
      </div>
      <code className="m8-setup-command">{stripControlCodes(setup.command)}</code>
    </div>
  );
}

export function CheckDetailsCard({
  check,
  boundary,
  isLanded = false,
  showBoundaryLabel = false,
  diffFlags,
  note,
  targetBranch,
  locale,
}: {
  check: WorkItemCheck | WorkItemHostCheck;
  boundary: "confined" | "host";
  isLanded?: boolean;
  showBoundaryLabel?: boolean;
  diffFlags?: WorkItemCandidateDiffFlags;
  note?: string;
  targetBranch?: string;
  locale?: UiLocale;
}) {
  const hostCheck =
    boundary === "host" && "boundary" in check && check.boundary === "host" ? check : undefined;
  const hostDetail = getHostCheckDetail(hostCheck);

  if (check.outcome === "unavailable") {
    return (
      <div
        className={`m8-checks-unavailable-card ${boundary === "host" ? "m8-host-check-card" : ""}`}
        data-boundary={boundary}
      >
        <div className="m8-card-meta-row">
          {(showBoundaryLabel || boundary === "host") && (
            <span className="m8-boundary-badge" data-boundary={boundary}>
              {boundary === "host"
                ? STRINGS.checks.hostBoundaryLabel
                : STRINGS.checks.confinedBoundaryLabel}
            </span>
          )}
          <CheckStatusPill checks={check} showCounts={false} />
        </div>
        {hostCheck && hostDetail ? (
          <HostCheckDetailBlock hostCheck={hostCheck} />
        ) : (
          <p>{STRINGS.task.checksUnavailableBody}</p>
        )}
        <DiffFlagChips diffFlags={diffFlags} />
        <div className="m8-kv-row">
          <span>{STRINGS.task.landCandidateSha}</span>
          <code className="board-sha" title={check.candidateSha}>
            {formatShortSha(check.candidateSha)}
          </code>
        </div>
      </div>
    );
  }

  const checkCounts = getCheckCounts(check);
  const checkFailureKind = getCheckFailureKind(check);
  const checkSetup = getCheckSetup(check);
  const cleanPartial = isCleanPartialCheck(check);
  const displayOutcome = cleanPartial ? "passed" : check.outcome;
  const checkSkips = check.outcome === "partial" ? check.skips : undefined;

  return (
    <div
      className={`m8-checks-card ${boundary === "host" ? "m8-host-check-card" : ""}`}
      data-boundary={boundary}
      data-outcome={displayOutcome}
      data-clean-check={cleanPartial ? "true" : undefined}
    >
      <div className="m8-card-meta-row">
        {(showBoundaryLabel || boundary === "host") && (
          <span className="m8-boundary-badge" data-boundary={boundary}>
            {boundary === "host"
              ? STRINGS.checks.hostBoundaryLabel
              : STRINGS.checks.confinedBoundaryLabel}
          </span>
        )}
        <CheckStatusPill
          checks={check}
          showCounts={false}
          targetBranch={targetBranch}
          locale={locale}
        />
        <FailureKindPill failureKind={checkFailureKind} />
        <code className="board-sha" title={check.candidateSha}>
          {formatShortSha(check.candidateSha)}
        </code>
      </div>
      {check.outcome === "partial" && !cleanPartial && !checkSkips && boundary === "confined" && (
        <p className="m8-checks-partial-note">
          {isLanded
            ? STRINGS.task.checksPartialLandedBody(check.counts.skipped)
            : STRINGS.task.checksPartialBody(check.counts.skipped)}
        </p>
      )}
      {checkSkips && (
        <CheckSkipsEvidence
          skips={checkSkips}
          targetBranch={targetBranch}
          clean={cleanPartial}
          locale={locale}
        />
      )}
      {note && (
        <p
          className={
            displayOutcome === "passed" ? "m8-host-check-passed-text" : "m8-checks-partial-note"
          }
        >
          {note}
        </p>
      )}
      {hostCheck && <HostCheckDetailBlock hostCheck={hostCheck} />}
      <DiffFlagChips diffFlags={diffFlags} locale={locale} />
      <div className="m8-kv-list">
        {checkCounts && (
          <div className="m8-kv-row">
            <span>{STRINGS.task.checksCountsLabel}</span>
            <span className="m8-checks-counts" data-outcome={displayOutcome}>
              {formatCheckCounts(checkCounts, locale)}
            </span>
          </div>
        )}
        {checkFailureKind && (
          <div className="m8-kv-row">
            <span>{STRINGS.task.checksFailureKindLabel}</span>
            <span>{STRINGS.checks.failureKindNames[checkFailureKind]}</span>
          </div>
        )}
        <CheckSetupEvidence setup={checkSetup} />
        <div className="m8-kv-row">
          <span>{STRINGS.task.checksCommandLabel}</span>
          <code>{stripControlCodes(check.command)}</code>
        </div>
        <div className="m8-kv-row">
          <span>{STRINGS.task.checksCwdLabel}</span>
          <code>{check.cwd}</code>
        </div>
        <div className="m8-kv-row">
          <span>{STRINGS.task.checksExitCodeLabel}</span>
          <code>{check.exitCode === null ? "—" : check.exitCode}</code>
        </div>
        <div className="m8-kv-row">
          <span>{STRINGS.task.checksTimeoutLabel}</span>
          <span>{check.timeoutSec}s</span>
        </div>
        <div className="m8-kv-row">
          <span>{STRINGS.task.checksFinishedLabel}</span>
          {(() => {
            const timeTooltip = formatLocalizedDateTime(check.finishedAt) ?? undefined;
            return (
              <span className="m8-card-time" title={timeTooltip} data-time-tooltip={timeTooltip}>
                {formatBoardTimestamp(check.finishedAt)}
              </span>
            );
          })()}
        </div>
      </div>
      {boundary === "confined" && check.detail && (
        <pre className="board-failure-box">{stripCheckOutput(check.detail)}</pre>
      )}
    </div>
  );
}

export function HostCheckConfirmationBox({
  confirmation,
  busy,
  onOpenDiff,
  onConfirm,
  onCancel,
}: {
  confirmation: PendingHostCheckConfirmation;
  busy: boolean;
  onOpenDiff: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const shortSha = formatShortSha(confirmation.candidateSha);

  return (
    <div
      className="m8-confirm-box"
      role="region"
      data-confirm-kind="host_check"
      data-candidate-sha={confirmation.candidateSha}
      aria-label={STRINGS.checks.hostCheckConfirmTitle}
    >
      <strong>{STRINGS.checks.hostCheckConfirmTitle}</strong>
      <p>{STRINGS.checks.hostCheckConfirmBody(shortSha)}</p>
      <div className="m8-confirm-sha">
        <span>{STRINGS.task.landConfirmCandidateLabel}:</span>
        <code className="board-sha" title={confirmation.candidateSha}>
          {shortSha}
        </code>
      </div>
      <DiffFlagChips diffFlags={confirmation.diffFlags} />
      <div className="m8-card-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? STRINGS.checks.runningHostCheckButton : STRINGS.checks.hostCheckConfirmProceed}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={busy}
          onClick={onOpenDiff}
        >
          {STRINGS.checks.hostCheckReviewDiff}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={busy}
          onClick={onCancel}
        >
          {STRINGS.task.landConfirmCancel}
        </button>
      </div>
    </div>
  );
}

export function AcceptanceEvidence({ acceptance, checking }: {
  acceptance?: AcceptanceSummary;
  checking?: boolean;
}) {
  const { status, label, isolation, base } = describeAcceptance(acceptance, checking);
  return (
    <div className="m8-acceptance" data-acceptance-status={status}>
      <div className="m8-acceptance-line">
        <span>{STRINGS.acceptance.label} · <strong>{label}</strong></span>
        {isolation && (
          <span className="m8-acceptance-isolation" data-isolation={isolation}>
            {STRINGS.acceptance.isolation[isolation]}
          </span>
        )}
      </div>
      {base && (
        <details>
          <summary>{STRINGS.acceptance.base}</summary>
          <div>{STRINGS.acceptance.counts(base.pass, base.fail, base.error)}</div>
        </details>
      )}
    </div>
  );
}

export function LandConfirmationBox({
  confirmation,
  busy,
  locale,
  onConfirm,
  onCancel,
}: {
  confirmation: PendingLandConfirmation;
  busy: boolean;
  locale?: UiLocale;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const strings = getStrings(locale);
  const shortSha = formatShortSha(confirmation.candidateSha);

  if (confirmation.kind === "acceptance") {
    return (
      <div
        className="m8-confirm-box"
        role="region"
        data-confirm-kind="acceptance"
        data-candidate-sha={confirmation.candidateSha}
        aria-label={strings.acceptance.label}
      >
        <p>
          {confirmation.infraError
            ? strings.acceptance.confirmInfraError
            : strings.acceptance.confirm(confirmation.failingCount)}
        </p>
        <code className="board-sha" title={confirmation.candidateSha}>{shortSha}</code>
        <div className="m8-card-actions">
          <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={onConfirm}>
            {strings.acceptance.landAnyway}
          </button>
          <button type="button" className="btn btn-sm btn-subtle" disabled={busy} onClick={onCancel}>
            {strings.task.landConfirmCancel}
          </button>
        </div>
      </div>
    );
  }

  if (confirmation.kind === "partial") {
    return (
      <div
        className="m8-confirm-box"
        role="region"
        data-confirm-kind="partial"
        data-candidate-sha={confirmation.candidateSha}
        aria-label={strings.task.landPartialChecksConfirmTitle}
      >
        <strong>{strings.task.landPartialChecksConfirmTitle}</strong>
        {!confirmation.skips && (
          <p>{strings.task.landPartialChecksConfirmBody(confirmation.skippedCount, shortSha)}</p>
        )}
        {confirmation.skips && (
          <CheckSkipsEvidence
            skips={confirmation.skips}
            targetBranch={confirmation.targetBranch}
            compact
            locale={locale}
          />
        )}
        <div className="m8-confirm-sha">
          <span>{strings.task.landConfirmCandidateLabel}:</span>
          <code className="board-sha" title={confirmation.candidateSha}>
            {shortSha}
          </code>
        </div>
        <DiffFlagChips diffFlags={confirmation.diffFlags} locale={locale} />
        <div className="m8-card-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={onConfirm}
          >
            {strings.task.landPartialConfirmProceed}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={busy}
            onClick={onCancel}
          >
            {strings.task.landConfirmCancel}
          </button>
        </div>
      </div>
    );
  }

  if (confirmation.kind === "unreviewed") {
    return (
      <div
        className="m8-confirm-box"
        role="region"
        data-confirm-kind="unreviewed"
        data-candidate-sha={confirmation.candidateSha}
        aria-label={strings.task.landUnreviewedConfirmTitle}
      >
        <strong>{strings.task.landUnreviewedConfirmTitle}</strong>
        <p>{strings.task.landUnreviewedConfirmBody(shortSha)}</p>
        <div className="m8-confirm-sha">
          <span>{strings.task.landConfirmCandidateLabel}:</span>
          <code className="board-sha" title={confirmation.candidateSha}>
            {shortSha}
          </code>
        </div>
        <div className="m8-card-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={onConfirm}
          >
            {strings.task.landUnreviewedConfirmProceed}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={busy}
            onClick={onCancel}
          >
            {strings.task.landConfirmCancel}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="m8-confirm-box"
      role="region"
      data-confirm-kind="unavailable"
      data-candidate-sha={confirmation.candidateSha}
      aria-label={strings.task.landChecksUnavailableConfirmTitle}
    >
      <strong>{strings.task.landChecksUnavailableConfirmTitle}</strong>
      <p>{strings.task.landChecksUnavailableConfirmBody}</p>
      <div className="m8-confirm-sha">
        <span>{strings.task.landConfirmCandidateLabel}:</span>
        <code className="board-sha" title={confirmation.candidateSha}>
          {shortSha}
        </code>
      </div>
      <div className="m8-card-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={onConfirm}
        >
          {strings.task.landConfirmProceed}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={busy}
          onClick={onCancel}
        >
          {strings.task.landConfirmCancel}
        </button>
      </div>
    </div>
  );
}

export function FalsificationEvidence({
  falsification,
  isLanded = false,
  compact = false,
  changedFiles,
  diff,
  diffStat,
  diffFlags,
}: {
  falsification: FalsificationSummary | undefined;
  isLanded?: boolean;
  compact?: boolean;
  changedFiles?: readonly string[];
  diff?: string | null;
  diffStat?: string | null;
  diffFlags?: WorkItemCandidateDiffFlags;
}) {
  const vm = buildFalsificationViewModel(falsification, {
    isLanded,
    changedFiles,
    diff,
    diffStat,
    diffFlags,
  });
  if (!vm) return null;

  return (
    <div
      className={`m8-falsification-block ${compact ? "is-compact" : ""}`}
      data-falsification-outcome={vm.outcome}
      data-provisional={vm.isProvisional ? "true" : "false"}
      data-scoped-to-task={vm.scopedToTask ? "true" : "false"}
    >
      <div className="m8-card-meta-row">
        <span className="m8-inline-label">{STRINGS.checks.falsification.heading}</span>
        <span
          className="m8-falsification-pill"
          data-falsification-outcome={vm.outcome}
          data-tone={vm.tone}
        >
          {vm.outcomeLabel}
        </span>
        {!compact &&
          (() => {
            const timeTooltip = formatLocalizedDateTime(vm.finishedAt) ?? undefined;
            return (
              <span className="m8-card-time" title={timeTooltip} data-time-tooltip={timeTooltip}>
                {formatBoardTimestamp(vm.finishedAt)}
              </span>
            );
          })()}
      </div>
      {vm.provisionalLabel && (
        <div className="m8-falsification-provisional">{vm.provisionalLabel}</div>
      )}
      {vm.reason && <div className="m8-falsification-reason">{stripCheckOutput(vm.reason)}</div>}
      {vm.scopedToTask && vm.taskHeadline ? (
        <>
          <div className="m8-falsification-headline">{vm.taskHeadline}</div>
          <ul className="m8-falsification-task-cases">
            {vm.visibleTaskCases.map(entry => (
              <li
                key={entry.key}
                className="m8-falsification-case-item"
                data-falsification-verdict={entry.verdict}
                title={entry.file}
              >
                <span
                  className="m8-falsification-verdict"
                  data-falsification-verdict={entry.verdict}
                  title={entry.verdictExplanation}
                >
                  {entry.verdictLabel}
                </span>
                {vm.taskCasesShowFile && (
                  <code className="m8-falsification-case-file">{entry.file}</code>
                )}
                <span className="m8-falsification-case-name">
                  {entry.caseName && entry.caseName !== entry.name
                    ? `${entry.name} (${entry.caseName})`
                    : entry.name}
                </span>
              </li>
            ))}
            {vm.hiddenTaskCaseCount > 0 && (
              <li className="m8-falsification-case-more muted-note">
                {STRINGS.checks.falsification.moreTaskCasesNote(vm.hiddenTaskCaseCount)}
              </li>
            )}
          </ul>
          {vm.taskVerdictNotes.length > 0 && (
            <div className="m8-falsification-verdict-notes">
              {vm.taskVerdictNotes.map(note => (
                <span
                  key={note.verdict}
                  className="m8-falsification-verdict-note"
                  data-falsification-verdict={note.verdict}
                >
                  <span className="m8-falsification-verdict-note-label">{note.label}:</span>{" "}
                  <span>{note.explanation}</span>
                </span>
              ))}
            </div>
          )}
          {vm.otherSummary && (
            <div className="m8-falsification-other-summary muted-note">{vm.otherSummary}</div>
          )}
        </>
      ) : (
        <div className="m8-falsification-counts">{vm.countsSummary}</div>
      )}
      {vm.cases.length > 0 && vm.casesSummary && (
        <details className="m8-falsification-cases">
          <summary>{vm.casesSummary}</summary>
          <ul className="m8-falsification-case-list">
            {vm.cases.map(entry => (
              <li
                key={entry.key}
                className="m8-falsification-case-item"
                data-falsification-verdict={entry.verdict}
              >
                <span
                  className="m8-falsification-verdict"
                  data-falsification-verdict={entry.verdict}
                  title={entry.verdictExplanation}
                >
                  {entry.verdictLabel}
                </span>
                <code className="m8-falsification-case-file">{entry.file}</code>
                <span className="m8-falsification-case-name">
                  {entry.caseName && entry.caseName !== entry.name
                    ? `${entry.name} (${entry.caseName})`
                    : entry.name}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function ReviewVerdictLine({
  verdict,
  reworkCount,
}: {
  verdict: WorkItemReviewVerdict | undefined;
  reworkCount?: number;
}) {
  const vm = buildReviewVerdictViewModel(verdict);
  const reworkLabel = formatReworkCount(reworkCount);
  if (!vm && !reworkLabel) return null;

  return (
    <div
      className="m8-review-verdict-row"
      data-review-outcome={vm?.outcome}
      data-tone={vm?.tone}
    >
      {vm && (
        <span
          className="m8-review-verdict-line"
          data-review-outcome={vm.outcome}
          data-tone={vm.tone}
        >
          <span className="m8-review-verdict-badge" data-tone={vm.tone}>
            {vm.label}
          </span>
          <span className="m8-review-verdict-summary">
            <InlineCodeText text={vm.summary} />
          </span>
        </span>
      )}
      {reworkLabel && (
        <span className="m8-rework-count" data-rework-count={reworkCount}>
          {reworkLabel}
        </span>
      )}
    </div>
  );
}

export function MergeRefusalNotice({
  refusal,
  locale,
  compact = false,
}: {
  refusal: ActiveMergeRefusal | null | undefined;
  locale?: UiLocale;
  compact?: boolean;
}) {
  if (!refusal) return null;
  const strings = getStrings(locale);
  const formattedReason = stripCheckOutput(formatMergeRefusalReason(refusal, strings));
  return (
    <div
      className={`m8-merge-refusal-notice ${compact ? "is-compact" : ""}`}
      role="alert"
      data-merge-refused="true"
      data-candidate-sha={refusal.candidateSha}
      data-refusal-kind={refusal.refusal?.kind ?? undefined}
    >
      <strong className="m8-merge-refusal-label">{strings.cards.landRefusedTitle}</strong>
      <p className="m8-merge-refusal-reason">{formattedReason}</p>
    </div>
  );
}

export function MergeRebuildNotice({
  rebuild,
  locale,
  compact = false,
}: {
  rebuild: ActiveMergeRebuild | null | undefined;
  locale?: UiLocale;
  compact?: boolean;
}) {
  if (!rebuild) return null;
  const strings = getStrings(locale);
  return (
    <div
      className={`m8-merge-rebuild-notice ${compact ? "is-compact" : ""}`}
      role="status"
      data-merge-rebuilding="true"
      data-target-branch={rebuild.targetBranch}
      data-refused-candidate-sha={rebuild.refusedCandidateSha}
    >
      <strong className="m8-merge-rebuild-label">{strings.cards.mergeRebuildingTitle}</strong>
      <p className="m8-merge-rebuild-reason">
        {strings.cards.mergeRebuildingNotice(rebuild.targetBranch)}
      </p>
    </div>
  );
}

export function UnsavedCommitEditNotice({
  locale,
  compact = false,
  onOpenEdit,
}: {
  locale?: UiLocale;
  compact?: boolean;
  onOpenEdit?: () => void;
}) {
  const strings = getStrings(locale).task.commit;
  return (
    <div
      className={`m8-commit-merge-blocked ${compact ? "is-compact" : ""}`}
      role="status"
      data-merge-blocked="unsaved-commit-message"
    >
      <span className="m8-commit-merge-blocked-text">{strings.unsavedBlocksMerge}</span>
      {onOpenEdit && (
        <button
          type="button"
          className="m8-commit-merge-blocked-link"
          data-action="open-commit-edit"
          onClick={event => {
            event.stopPropagation();
            onOpenEdit();
          }}
        >
          {strings.openEditLink}
        </button>
      )}
    </div>
  );
}

export function MergeNote({
  note,
  locale,
  compact = false,
}: {
  note: string | null | undefined;
  locale?: UiLocale;
  compact?: boolean;
}) {
  const text = normalizeMergeNote(note);
  if (!text) return null;
  const label = getStrings(locale).checks.review.mergeNoteLabel;
  return (
    <div
      className={`m8-merge-note ${compact ? "is-compact" : ""}`}
      role="note"
      aria-label={label}
      data-merge-note="true"
    >
      <strong className="m8-merge-note-label">{label}</strong>
      <p className="m8-merge-note-text">{text}</p>
    </div>
  );
}

export function CommitSubjectLine({
  subject,
  canEdit = false,
  compact = false,
  locale,
  onEdit,
}: {
  subject: string | null | undefined;
  canEdit?: boolean;
  compact?: boolean;
  locale?: UiLocale;
  onEdit?: () => void;
}) {
  const trimmed = subject?.trim();
  if (!trimmed) return null;
  const strings = getStrings(locale).task.commit;
  return (
    <div
      className={`m8-commit-subject-line ${compact ? "is-compact" : ""}`}
      data-commit-subject-line="true"
    >
      <span className="m8-commit-subject-label">{strings.subjectInlineLabel}</span>
      <span
        className="m8-commit-subject-text"
        data-commit-subject={trimmed}
        title={trimmed}
      >
        {trimmed}
      </span>
      {canEdit && onEdit && (
        <button
          type="button"
          className="m8-commit-subject-edit"
          data-action="open-commit-edit"
          title={strings.editSubjectTitle}
          aria-label={strings.editSubjectTitle}
          onClick={event => {
            event.stopPropagation();
            onEdit();
          }}
        >
          {strings.editButton}
        </button>
      )}
    </div>
  );
}
