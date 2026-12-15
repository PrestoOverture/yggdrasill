import { useCallback, useRef, useState } from "react";
import {
  handleWorkerMarkKeyDown,
  resolveWorkerTooltipPlacement,
  type TaskWorkerMarkViewModel,
  type WorkerTooltipPlacement,
} from "../state/worker-mark.js";

export type WorkerMarkProps = {
  worker: TaskWorkerMarkViewModel;
  size?: "sm" | "md";
  interactive?: boolean;
  tooltipId?: string;
  tooltipPlacement?: WorkerTooltipPlacement;
  onActivate?: () => void;
};

function WorkerMarkGlyph({
  worker,
  pixelSize,
}: {
  worker: TaskWorkerMarkViewModel;
  pixelSize: number;
}) {
  return (
    <svg
      className="m8-worker-mark-svg"
      viewBox="0 0 22 22"
      width={pixelSize}
      height={pixelSize}
      aria-hidden="true"
    >
      {/* Minimal geometric agent/bot silhouette: antenna + ear nubs + rounded visor */}
      <line
        x1="11"
        y1="2.4"
        x2="11"
        y2="5.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="11" cy="2" r="1.2" fill="currentColor" />
      <rect x="1.3" y="10.2" width="1.7" height="3.6" rx="0.8" fill="currentColor" opacity="0.72" />
      <rect x="19" y="10.2" width="1.7" height="3.6" rx="0.8" fill="currentColor" opacity="0.72" />
      <rect
        x="3.2"
        y="5.2"
        width="15.6"
        height="13.6"
        rx="4"
        className="m8-worker-mark-head"
        stroke="currentColor"
        strokeWidth="1.45"
      />
      {worker.monogram ? (
        <text
          x="11"
          y="14.55"
          textAnchor="middle"
          fill="currentColor"
          className="m8-worker-mark-monogram"
        >
          {worker.monogram}
        </text>
      ) : (
        <>
          <circle cx="8.4" cy="12" r="1.25" fill="currentColor" />
          <circle cx="13.6" cy="12" r="1.25" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/**
 * Compact geometric agent-worker mark with distinct per-agent tint and monogram
 * (neutral visor dots when unresolved). Renders a hover + keyboard-focus tooltip
 * and button activation when `interactive` is true.
 */
export function WorkerMark({
  worker,
  size = "md",
  interactive = false,
  tooltipId,
  tooltipPlacement = "above",
  onActivate,
}: WorkerMarkProps) {
  const pixelSize = size === "sm" ? 18 : 20;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [resolvedPlacement, setResolvedPlacement] =
    useState<WorkerTooltipPlacement>(tooltipPlacement);

  const updatePlacement = useCallback(() => {
    const el = triggerRef.current;
    if (!el || tooltipPlacement !== "above") {
      setResolvedPlacement(tooltipPlacement);
      return;
    }
    const triggerRect = el.getBoundingClientRect();
    const scrollContainer = el.closest(".m8-transcript");
    const containerRect = scrollContainer?.getBoundingClientRect();
    const containerTop = containerRect ? containerRect.top : 0;
    const containerBottom = containerRect
      ? containerRect.bottom
      : typeof window !== "undefined"
        ? window.innerHeight
        : triggerRect.bottom + 100;
    const next = resolveWorkerTooltipPlacement({
      preferred: tooltipPlacement,
      triggerTop: triggerRect.top,
      containerTop,
      triggerBottom: triggerRect.bottom,
      containerBottom,
    });
    setResolvedPlacement(next);
  }, [tooltipPlacement]);

  if (!interactive) {
    return (
      <span
        className={`m8-worker-mark m8-worker-mark-${size}`}
        data-worker-mark="true"
        data-worker-kind={worker.kind}
        data-worker-resolved={worker.resolved ? "true" : "false"}
        role="img"
        aria-label={worker.tooltip}
        title={worker.tooltip}
      >
        <WorkerMarkGlyph worker={worker} pixelSize={pixelSize} />
      </span>
    );
  }

  return (
    <button
      ref={triggerRef}
      type="button"
      className={`m8-worker-mark m8-worker-mark-${size} m8-worker-mark-trigger`}
      data-worker-mark="true"
      data-worker-kind={worker.kind}
      data-worker-resolved={worker.resolved ? "true" : "false"}
      data-tooltip-placement={resolvedPlacement}
      aria-label={worker.tooltip}
      aria-describedby={tooltipId}
      onMouseEnter={updatePlacement}
      onFocus={updatePlacement}
      onClick={event => {
        event.stopPropagation();
        onActivate?.();
      }}
      onKeyDown={event => {
        handleWorkerMarkKeyDown(event, onActivate);
      }}
    >
      <WorkerMarkGlyph worker={worker} pixelSize={pixelSize} />
      <span id={tooltipId} className="m8-worker-tooltip" role="tooltip">
        {worker.tooltip}
      </span>
    </button>
  );
}
