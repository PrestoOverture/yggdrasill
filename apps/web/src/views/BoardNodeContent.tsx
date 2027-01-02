import {
  BOARD_TREE_STATUS_MARK_BOX_PX,
  type SampleDotVisual,
  type SampleTooltipViewModel,
  type StatusVisual,
} from "../state/board-tree.js";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type {
  BoardFeatureWorkStatus,
  BoardNodeEvidenceMark,
  BoardNodeMarksViewModel,
  BoardNodeNeedsYouMark,
  BoardNodeWorkMark,
} from "../state/board-filters.js";
import type { BoardConcernViewModel } from "../state/board-scene.js";
import type { BoardFeatureMarkersViewModel } from "../state/board-m8.js";
import type { BoardScene } from "@ygg/protocol";

export function ConcernIcon() {
  return (
    <svg className="board-concern-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.5L14.5 8 8 14.5 1.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 4.7V8.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="8" cy="10.7" r=".8" fill="currentColor" />
    </svg>
  );
}

export function ConcernMarker({
  concern,
  showLabel = false,
}: {
  concern?: BoardConcernViewModel;
  showLabel?: boolean;
}) {
  if (!concern) return null;
  return (
    <span
      className="board-concern-marker"
      data-concern={concern.code}
      data-emphasized={concern.emphasized}
      role={showLabel ? undefined : "img"}
      aria-label={showLabel ? undefined : concern.label}
      title={showLabel ? undefined : concern.label}
    >
      <ConcernIcon />
      {showLabel && concern.label}
    </span>
  );
}

export function StatusIcon({ visual }: { visual: StatusVisual }) {
  switch (visual.symbol) {
    case "cross":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "hollow-tick":
      return (
        <svg className="board-status-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2.2 8.6L3.6 7.2L6.3 9.9L12.4 3.8L13.8 5.2L6.3 12.7Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "clock":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 4.2V7.2L9.2 8.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "hollow-circle":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    case "solid-tick":
      return (
        <svg className="board-status-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2.2 8.6L3.6 7.2L6.3 9.9L12.4 3.8L13.8 5.2L6.3 12.7Z"
            fill="currentColor"
          />
        </svg>
      );
  }
}

export function SampleDotGlyph({ visual }: { visual: SampleDotVisual }) {
  switch (visual.shape) {
    case "cross":
      return (
        <path
          d="M -5 -5 L 5 5 M 5 -5 L -5 5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      );
    case "triangle":
      return (
        <polygon
          points="0,-5 4.8,4 -4.8,4"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
      );
    case "small-hollow-ring":
      return (
        <circle
          cx={0}
          cy={0}
          r={3.2}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
        />
      );
    case "hollow-ring-tick":
      return (
        <>
          <circle
            cx={0}
            cy={0}
            r={4.5}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.35}
          />
          <path
            d="M -2.3 0.2 L -0.6 2.0 L 2.6 -1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.35}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "solid-ring-tick":
      return (
        <>
          <circle cx={0} cy={0} r={5} fill="currentColor" />
          <path
            d="M -2.2 0.2 L -0.5 2.0 L 2.6 -1.8"
            fill="none"
            stroke="var(--surface)"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
  }
}

export function BoardEvidenceMark({
  mark,
  executing,
}: {
  mark: BoardNodeEvidenceMark;
  executing?: boolean;
}) {
  if (mark.kind === "concern") {
    return (
      <span
        className="board-tree-status-mark board-concern-status-mark"
        data-concern={mark.code}
        data-emphasized={mark.emphasized}
        data-evidence-mark="concern"
        role="img"
        aria-label={mark.label}
        title={mark.label}
      >
        <ConcernIcon />
      </span>
    );
  }
  return (
    <span
      className="board-tree-status-mark"
      data-board-status={mark.code}
      data-evidence-mark="status"
      data-executing={executing === undefined ? undefined : executing ? "true" : "false"}
      role="img"
      aria-label={mark.label}
      title={mark.label}
    >
      <TreeStatusGlyph visual={mark.dotVisual} />
    </span>
  );
}

export function TreeStatusGlyph({ visual }: { visual: SampleDotVisual }) {
  return (
    <svg
      className="board-tree-status-svg"
      width={BOARD_TREE_STATUS_MARK_BOX_PX}
      height={BOARD_TREE_STATUS_MARK_BOX_PX}
      viewBox="-6.5 -6.5 13 13"
      aria-hidden="true"
    >
      <SampleDotGlyph visual={visual} />
    </svg>
  );
}

export function StatusTokenBadge({
  token,
  label: labelOverride,
  visual,
  compact,
  symbolOnly,
  accessibleLabel,
  locale,
}: {
  token: { code: string; text: string };
  label?: string;
  visual: StatusVisual;
  compact?: boolean;
  symbolOnly?: boolean;
  accessibleLabel?: string;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  const displayText =
    labelOverride ??
    (token.code === "passed_unfalsified"
      ? strings.boardStatus.passedUnfalsified
      : token.code === "passed_verified"
        ? strings.boardStatus.passedVerified
        : token.code === "stale"
          ? strings.boardStatus.recheck
          : token.code === "failed"
            ? strings.boardStatus.failed
            : token.code === "untested"
              ? strings.boardStatus.untested
              : token.text);
  const label = accessibleLabel ?? displayText;
  return (
    <span
      className={[
        "board-status-pill",
        compact ? "is-compact" : "",
        symbolOnly ? "is-symbol-only" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-board-status={token.code}
      data-border-style={visual.borderStyle}
      data-status-tone={visual.tone}
      data-status-symbol={visual.symbol}
      role={symbolOnly ? "img" : undefined}
      aria-label={symbolOnly ? label : undefined}
      title={symbolOnly ? label : undefined}
    >
      <StatusIcon visual={visual} />
      {!symbolOnly && <span className="board-status-pill-text">{displayText}</span>}
    </span>
  );
}

export function SampleTooltipContent({
  meta,
  locale,
}: {
  meta: SampleTooltipViewModel;
  locale?: UiLocale;
}) {
  return (
    <>
      <div className="board-sample-tooltip-top">
        <span className="board-sample-tooltip-text">{meta.text}</span>
        <StatusTokenBadge
          token={meta.status.token}
          label={meta.status.label}
          visual={meta.status.visual}
          locale={locale}
          compact
        />
      </div>
      {meta.testsLine && (
        <div className="board-sample-tooltip-counts" data-sample-group-counts="true">
          {meta.testsLine}
        </div>
      )}
      {meta.detailLine && <div className="board-sample-tooltip-reason">{meta.detailLine}</div>}
    </>
  );
}

export function FeatureName({ name, fullTitle, className }: {
  name: string;
  fullTitle?: string;
  className: string;
}) {
  return <span className={className} title={fullTitle}>{name}</span>;
}

export function FeatureSignal({ signal, className, textClassName, showTitle, executing = true }: {
  signal: NonNullable<BoardScene["map"]["features"][number]["signal"]>;
  className: string;
  textClassName: string;
  showTitle?: boolean;
  executing?: boolean;
}) {
  return (
    <div className={className} data-signal={signal.code} data-executing={executing ? "true" : "false"}>
      {signal.code === "active" && (
        <span
          className="board-pulse-dot"
          data-executing={executing ? "true" : "false"}
          aria-hidden="true"
        />
      )}
      <span className={textClassName} title={showTitle ? signal.text : undefined}>{signal.text}</span>
    </div>
  );
}

/** Solid speech bubble with tail and two cutout dots: unambiguous in grayscale for Needs You (distinct from diamond ConcernMarker and circular StatusDot). */
export function NeedsYouIcon() {
  return (
    <svg className="board-marker-svg" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <path
        d="M2.2 1.5h7.6A1.4 1.4 0 0 1 11.2 2.9v4.7a1.4 1.4 0 0 1-1.4 1.4H5.3L2.7 11.1V9H2.2A1.4 1.4 0 0 1 0.8 7.6V2.9A1.4 1.4 0 0 1 2.2 1.5Z"
        fill="currentColor"
      />
      <circle cx="4.3" cy="5.25" r="0.8" fill="var(--bg-elev, #ffffff)" />
      <circle cx="7.7" cy="5.25" r="0.8" fill="var(--bg-elev, #ffffff)" />
    </svg>
  );
}

/** Dashed hollow rounded square: quiet grayscale-distinct glyph for Coming Up. */
export function UpcomingIcon() {
  return (
    <svg className="board-marker-svg" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <rect
        x="1.6"
        y="1.6"
        width="8.8"
        height="8.8"
        rx="2.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeDasharray="2.2 1.5"
      />
    </svg>
  );
}

export function WorkingRingIcon({ executing }: { executing: boolean }) {
  return (
    <svg className="board-marker-svg" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <circle
        cx="6"
        cy="6"
        r="4.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={executing ? "16 8" : undefined}
      />
      <circle cx="6" cy="6" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** Crisp git-merge glyph: distinct from test-pass checkmarks in both color and grayscale. */
export function MergedCheckIcon() {
  return (
    <svg className="board-marker-svg" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <circle cx="3.2" cy="2.9" r="1.45" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="3.2" cy="9.1" r="1.45" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="8.8" cy="6.1" r="1.45" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M3.2 4.35V7.65M3.2 4.35C3.2 6.0 5.9 6.1 7.35 6.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BoardNodeMarkers({
  nodeMarks,
  markers,
  workStatus,
  locale,
}: {
  nodeMarks?: BoardNodeMarksViewModel;
  markers?: BoardFeatureMarkersViewModel;
  workStatus?: BoardFeatureWorkStatus;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);

  let workMark: BoardNodeWorkMark | null = nodeMarks?.workMark ?? null;
  let needsYouMark: BoardNodeNeedsYouMark | null = nodeMarks?.needsYouMark ?? null;

  if (!nodeMarks) {
    if (workStatus?.isWorking) {
      workMark = {
        kind: "working",
        executing: workStatus.isExecuting,
        label: workStatus.isExecuting ? strings.boardStatus.executing : strings.boardStatus.working,
      };
    } else if (workStatus?.isPlanned || markers?.upcoming) {
      workMark = {
        kind: "planned",
        label: markers?.upcoming?.text ?? strings.boardStatus.planned,
      };
    } else if (workStatus?.isMerged) {
      workMark = {
        kind: "merged",
        label: strings.boardStatus.merged,
      };
    }

    if (workStatus?.hasNeedsYou || (!workStatus && markers?.needsYou)) {
      needsYouMark = {
        kind: "needs_you",
        label: markers?.needsYou?.text ?? strings.boardStatus.needsYou,
      };
    }
  }

  if (!workMark && !needsYouMark) return null;

  return (
    <span className="board-node-markers">
      {workMark?.kind === "working" && (
        <span
          className="board-marker board-marker-working"
          data-board-marker="working"
          data-work-mark="working"
          data-executing={workMark.executing ? "true" : "false"}
          role="img"
          aria-label={workMark.label}
          title={workMark.label}
        >
          <WorkingRingIcon executing={workMark.executing} />
        </span>
      )}
      {workMark?.kind === "planned" && (
        <span
          className="board-marker board-marker-planned"
          data-board-marker="planned"
          data-work-mark="planned"
          role="img"
          aria-label={workMark.label}
          title={workMark.label}
        >
          <UpcomingIcon />
        </span>
      )}
      {workMark?.kind === "merged" && (
        <span
          className="board-marker board-marker-merged"
          data-board-marker="merged"
          data-work-mark="merged"
          role="img"
          aria-label={workMark.label}
          title={workMark.label}
        >
          <MergedCheckIcon />
        </span>
      )}
      {needsYouMark && (
        <span
          className="board-marker board-marker-needs-you"
          data-board-marker="needs-you"
          data-needs-you-mark="true"
          role="img"
          aria-label={needsYouMark.label}
          title={needsYouMark.label}
        >
          <NeedsYouIcon />
        </span>
      )}
    </span>
  );
}
