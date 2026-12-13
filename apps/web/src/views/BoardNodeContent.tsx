import {
  BOARD_TREE_STATUS_MARK_BOX_PX,
  type SampleDotVisual,
  type StatusVisual,
} from "../state/board-tree.js";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type { BoardFeatureWorkStatus } from "../state/board-filters.js";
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
  visual,
  compact,
  symbolOnly,
  accessibleLabel,
  locale,
}: {
  token: { code: string; text: string };
  visual: StatusVisual;
  compact?: boolean;
  symbolOnly?: boolean;
  accessibleLabel?: string;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  const displayText =
    token.code === "passed_unfalsified"
      ? strings.boardStatus.passedUnfalsified
      : token.code === "stale"
        ? strings.boardStatus.recheck
        : token.text;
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

export function MergedCheckIcon() {
  return (
    <svg className="board-marker-svg" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <path
        d="M2.5 6.2L4.9 8.6L9.5 3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BoardNodeMarkers({
  markers,
  workStatus,
  locale,
}: {
  markers?: BoardFeatureMarkersViewModel;
  workStatus?: BoardFeatureWorkStatus;
  locale?: UiLocale;
}) {
  const showWorking = Boolean(workStatus?.isWorking && !markers?.needsYou);
  const showMerged = Boolean(workStatus?.isMerged);
  if (!markers?.needsYou && !markers?.upcoming && !showWorking && !showMerged) return null;
  const strings = getStrings(locale);
  const workingLabel = workStatus?.isExecuting
    ? strings.boardStatus.executing
    : strings.boardStatus.working;
  return (
    <span className="board-node-markers">
      {markers?.needsYou && (
        <span
          className="board-marker board-marker-needs-you"
          data-board-marker="needs-you"
          role="img"
          aria-label={markers.needsYou.text}
          title={markers.needsYou.text}
        >
          <NeedsYouIcon />
        </span>
      )}
      {showWorking && workStatus && (
        <span
          className="board-marker board-marker-working"
          data-board-marker="working"
          data-executing={workStatus.isExecuting ? "true" : "false"}
          role="img"
          aria-label={workingLabel}
          title={workingLabel}
        >
          <WorkingRingIcon executing={workStatus.isExecuting} />
        </span>
      )}
      {showMerged && (
        <span
          className="board-marker board-marker-merged"
          data-board-marker="merged"
          role="img"
          aria-label={strings.boardStatus.merged}
          title={strings.boardStatus.merged}
        >
          <MergedCheckIcon />
        </span>
      )}
      {markers?.upcoming && (
        <span
          className="board-marker board-marker-upcoming"
          data-board-marker="upcoming"
          role="img"
          aria-label={markers.upcoming.text}
          title={markers.upcoming.text}
        >
          <UpcomingIcon />
        </span>
      )}
    </span>
  );
}
