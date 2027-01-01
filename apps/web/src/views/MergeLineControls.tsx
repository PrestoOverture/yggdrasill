import { useCallback, useEffect, useRef, useState } from "react";
import type { MergeLineResult } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import {
  formatMergeLineButtonLabel,
  formatMergeLineDisabledReason,
  formatMergeLineStopNotice,
  hasMergeLineOverflowBelow,
  shouldDismissMergeLineOnKeyDown,
  shouldDismissMergeLineOnOutsideTarget,
  type BuildsOnDisplay,
  type MergeLineCandidate,
  type MergeLineDisabled,
  type MergeLineEnabled,
} from "../state/merge-line.js";
import { normalizeMergeNote } from "../state/merge-note.js";

export function OnTopOfBadge({
  buildsOn,
  locale,
  onOpenTask,
  compact = false,
}: {
  buildsOn: BuildsOnDisplay | null;
  locale?: UiLocale;
  onOpenTask?: (workItemId: string) => void;
  compact?: boolean;
}) {
  if (!buildsOn) return null;
  const strings = getStrings(locale);
  const label = strings.chain.onTopOf(buildsOn.taskNumber);
  if (onOpenTask && buildsOn.workItemId) {
    return (
      <button
        type="button"
        className={`m8-chain-on-top is-link ${compact ? "is-compact" : ""}`}
        data-on-top-of={buildsOn.taskNumber}
        title={label}
        onClick={event => {
          event.stopPropagation();
          onOpenTask(buildsOn.workItemId!);
        }}
      >
        {label}
      </button>
    );
  }
  return (
    <span
      className={`m8-chain-on-top ${compact ? "is-compact" : ""}`}
      data-on-top-of={buildsOn.taskNumber}
    >
      {label}
    </span>
  );
}

export function MergeLineTriggerButton({
  mergeLine,
  open,
  busy = false,
  disabled = false,
  title,
  locale,
  size = "xs",
  variant = "subtle",
  onToggle,
}: {
  mergeLine: MergeLineEnabled;
  open: boolean;
  busy?: boolean;
  disabled?: boolean;
  title?: string;
  locale?: UiLocale;
  size?: "xs" | "sm" | "md";
  variant?: "primary" | "subtle";
  onToggle: () => void;
}) {
  const strings = getStrings(locale);
  const label = busy
    ? strings.chain.mergeLineBusy
    : open
      ? strings.chain.mergeLineClose
      : formatMergeLineButtonLabel(mergeLine, strings);
  const sizeClass = size === "xs" ? "btn-xs" : size === "sm" ? "btn-sm" : "";
  const effectiveVariant = open && !busy ? "subtle" : variant;
  const variantClass = effectiveVariant === "primary" ? "btn-primary" : "btn-subtle";
  return (
    <button
      type="button"
      className={`btn ${sizeClass} ${variantClass} m8-merge-line-btn ${open ? "is-open" : ""}`}
      data-action="open-merge-line"
      data-merge-prominence={effectiveVariant === "primary" ? "primary" : "quiet"}
      aria-expanded={open}
      disabled={disabled || busy}
      title={title}
      onClick={event => {
        event.stopPropagation();
        onToggle();
      }}
    >
      {label}
    </button>
  );
}

export function MergeLinePreviewList({
  candidates,
  busy = false,
  disabled = false,
  blockedNote = null,
  error = null,
  locale,
  compact = false,
  onConfirm,
  onClose,
}: {
  candidates: readonly MergeLineCandidate[];
  busy?: boolean;
  disabled?: boolean;
  blockedNote?: string | null;
  error?: string | null;
  locale?: UiLocale;
  compact?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<HTMLOListElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const visible = candidates.length >= 2;

  const updateOverflowCue = useCallback(() => {
    const el = itemsRef.current;
    if (!el) {
      setHasMoreBelow(false);
      return;
    }
    setHasMoreBelow(
      hasMergeLineOverflowBelow({
        scrollTop: el.scrollTop,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      }),
    );
  }, []);

  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !shouldDismissMergeLineOnKeyDown({
          key: event.key,
          isComposing: event.isComposing,
          busy,
        })
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    }
    function handleMouseDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      const insideList = Boolean(listRef.current?.contains(target));
      const insideOpenTrigger = Boolean(
        target instanceof Element &&
          target.closest('[data-action="open-merge-line"][aria-expanded="true"]'),
      );
      if (
        !shouldDismissMergeLineOnOutsideTarget({
          busy,
          insideList,
          insideOpenTrigger,
        })
      ) {
        return;
      }
      onCloseRef.current();
    }
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleMouseDown);
    };
  }, [busy, visible]);

  useEffect(() => {
    if (!visible) {
      setHasMoreBelow(false);
      return;
    }
    listRef.current?.scrollIntoView?.({ block: "nearest" });
    updateOverflowCue();
    const el = itemsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateOverflowCue());
    observer.observe(el);
    return () => observer.disconnect();
  }, [candidates.length, updateOverflowCue, visible]);

  if (!visible) return null;
  const strings = getStrings(locale);
  const first = candidates[0]!.taskNumber;
  const last = candidates[candidates.length - 1]!.taskNumber;
  const confirmLabel = busy
    ? strings.chain.mergeLineBusy
    : strings.chain.mergeLineConfirm(first, last);

  return (
    <div
      ref={listRef}
      className={`m8-merge-line-list ${compact ? "is-compact" : ""}`}
      role="region"
      aria-label={strings.chain.mergeLineHeading(candidates.length)}
      data-merge-line-list="true"
      onClick={event => event.stopPropagation()}
    >
      <div className="m8-merge-line-list-head">
        <span className="m8-merge-line-list-title">
          {strings.chain.mergeLineHeading(candidates.length)}
        </span>
      </div>
      <ol
        ref={itemsRef}
        className="m8-merge-line-items"
        data-has-more-below={hasMoreBelow ? "true" : undefined}
        onScroll={updateOverflowCue}
      >
        {candidates.map(candidate => {
          const note = normalizeMergeNote(candidate.mergeNote);
          return (
            <li
              key={`${candidate.workItemId}:${candidate.candidateSha}`}
              className="m8-merge-line-item"
              data-line-candidate={candidate.workItemId}
              data-line-task-number={candidate.taskNumber}
            >
              <div className="m8-merge-line-item-head">
                <span className="m8-merge-line-item-num">#{candidate.taskNumber}</span>
                <span className="m8-merge-line-item-title">{candidate.title}</span>
              </div>
              <div className="m8-merge-line-item-subject" data-line-subject="true">
                {candidate.subject}
              </div>
              {note && (
                <div className="m8-merge-line-item-note" data-line-note="true">
                  <span className="m8-merge-note-label">{strings.checks.review.mergeNoteLabel}:</span>{" "}
                  <span>{note}</span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {hasMoreBelow && (
        <div
          className="m8-merge-line-more-cue"
          data-merge-line-overflow="true"
          aria-hidden="true"
        >
          ↓ {strings.chain.mergeLineMoreBelow}
        </div>
      )}
      {blockedNote && (
        <div className="m8-merge-line-blocked" role="status">
          {blockedNote}
        </div>
      )}
      {error && (
        <div className="form-error m8-merge-line-error" role="alert">
          {error}
        </div>
      )}
      <div className="m8-merge-line-actions">
        <button
          type="button"
          className="btn btn-xs btn-primary"
          data-action="confirm-merge-line"
          disabled={disabled || busy || Boolean(blockedNote)}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          className="btn btn-xs btn-subtle"
          data-action="close-merge-line"
          disabled={busy}
          onClick={onClose}
        >
          {strings.chain.mergeLineClose}
        </button>
      </div>
    </div>
  );
}

export function MergeLineDisabledNote({
  mergeLine,
  locale,
  compact = false,
}: {
  mergeLine: MergeLineDisabled;
  locale?: UiLocale;
  compact?: boolean;
}) {
  const text = formatMergeLineDisabledReason(mergeLine, locale);
  return (
    <div
      className={`m8-merge-line-disabled ${compact ? "is-compact" : ""}`}
      data-merge-line-disabled={mergeLine.code}
      data-blocking-task={mergeLine.taskNumber}
    >
      {text}
    </div>
  );
}

export function MergeLineStopNotice({
  result,
  locale,
  compact = false,
}: {
  result: MergeLineResult | null | undefined;
  locale?: UiLocale;
  compact?: boolean;
}) {
  const formatted = formatMergeLineStopNotice(result, locale);
  if (!formatted || !result?.stopped) return null;
  return (
    <div
      className={`m8-merge-line-stop ${compact ? "is-compact" : ""}`}
      role="status"
      data-merge-line-stopped={result.stopped.code}
      data-stopped-task={result.stopped.taskNumber}
    >
      <strong className="m8-merge-line-stop-title">{formatted.title}</strong>
      <p className="m8-merge-line-stop-body">
        <span>{formatted.mergedText}</span>{" "}
        <span>{formatted.stoppedText}</span>{" "}
        <span>{formatted.restHint}</span>
      </p>
    </div>
  );
}
