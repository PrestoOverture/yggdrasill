import type {
  WorkItemCandidateDiffFlags,
  WorkItemCheck,
  WorkItemCheckFailureKind,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatShortSha } from "../state/board.js";
import {
  formatCheckCounts,
  getActiveDiffFlags,
  getCheckCounts,
  getCheckOutcomeLabel,
  type PendingLandConfirmation,
} from "../state/m8-checks.js";

export function CheckStatusPill({
  checks,
  showCounts = true,
}: {
  checks: WorkItemCheck;
  showCounts?: boolean;
}) {
  const counts = showCounts ? getCheckCounts(checks) : undefined;
  return (
    <>
      <span className="m8-checks-pill" data-outcome={checks.outcome}>
        {getCheckOutcomeLabel(checks.outcome)}
      </span>
      {counts && (
        <span className="m8-checks-counts" data-outcome={checks.outcome}>
          {formatCheckCounts(counts)}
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

export function DiffFlagChips({
  diffFlags,
}: {
  diffFlags: WorkItemCandidateDiffFlags | undefined;
}) {
  const flags = getActiveDiffFlags(diffFlags);
  if (flags.length === 0) return null;
  return (
    <div className="m8-diff-flags" aria-label={STRINGS.checks.diffFlagsAriaLabel}>
      {flags.map(flag => (
        <span key={flag.key} className="m8-diff-flag-chip" data-diff-flag={flag.key}>
          {flag.label}
        </span>
      ))}
    </div>
  );
}

export function LandConfirmationBox({
  confirmation,
  busy,
  onConfirm,
  onCancel,
}: {
  confirmation: PendingLandConfirmation;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const shortSha = formatShortSha(confirmation.candidateSha);

  if (confirmation.kind === "partial") {
    return (
      <div
        className="m8-confirm-box"
        role="region"
        data-confirm-kind="partial"
        data-candidate-sha={confirmation.candidateSha}
        aria-label={STRINGS.task.landPartialChecksConfirmTitle}
      >
        <strong>{STRINGS.task.landPartialChecksConfirmTitle}</strong>
        <p>{STRINGS.task.landPartialChecksConfirmBody(confirmation.skippedCount, shortSha)}</p>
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
            {STRINGS.task.landPartialConfirmProceed}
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

  return (
    <div
      className="m8-confirm-box"
      role="region"
      data-confirm-kind="unavailable"
      data-candidate-sha={confirmation.candidateSha}
      aria-label={STRINGS.task.landChecksUnavailableConfirmTitle}
    >
      <strong>{STRINGS.task.landChecksUnavailableConfirmTitle}</strong>
      <p>{STRINGS.task.landChecksUnavailableConfirmBody}</p>
      <div className="m8-confirm-sha">
        <span>{STRINGS.task.landConfirmCandidateLabel}:</span>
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
          {STRINGS.task.landConfirmProceed}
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
