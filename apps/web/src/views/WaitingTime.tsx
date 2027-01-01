import { createContext, useContext, useEffect, useReducer, useSyncExternalStore } from "react";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type { LiveClockStore } from "../state/live-clock.js";
import { formatLocalizedDateTime } from "../state/m8-legibility.js";
import { formatWaiting } from "../state/waiting.js";

/** The clock waiting times are read from; the demo supplies its own. */
export const WaitingClockContext = createContext<() => number>(Date.now);

/**
 * Shared live/demo clock store for Sidebar running tasks, Conversation Task rows,
 * and the Conversation live bar. Its context value never changes so App and BoardView
 * never re-render on a clock tick.
 */
export const LiveClockContext = createContext<LiveClockStore | null>(null);

const noopSubscribe = () => () => {};
const constantZero = () => 0;

/**
 * Subscribes a timed component to the shared `LiveClockStore` when active.
 * - `overrideNowMs` (tests/SSR): bypasses subscription and returns the fixed timestamp.
 * - `enabled: false`: bypasses subscription so non-timed rows never re-render on ticks.
 * - Without a `LiveClockContext` provider (standalone component renders in tests): falls back
 *   to `fallbackNow()` without scheduling an interval.
 */
export function useLiveClockNowMs(
  overrideNowMs?: number,
  options?: { enabled?: boolean; fallbackNow?: () => number },
): number {
  const store = useContext(LiveClockContext);
  const shouldSubscribe =
    overrideNowMs === undefined && (options?.enabled ?? true) && store !== null;
  const subscribedMs = useSyncExternalStore(
    shouldSubscribe ? store.subscribe : noopSubscribe,
    shouldSubscribe ? store.getSnapshot : constantZero,
    shouldSubscribe ? store.getSnapshot : constantZero,
  );
  if (overrideNowMs !== undefined) return overrideNowMs;
  if (shouldSubscribe) return subscribedMs;
  if (store !== null) return store.getSnapshot();
  return (options?.fallbackNow ?? Date.now)();
}

const TICK_MS = 10_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const tick = () => listeners.forEach(listener => listener());

/** One timer for every waiting time on the page. A background tab catches up when it is shown. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === undefined) {
    timer = setInterval(tick, TICK_MS);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", tick);
    }
  };
}

export function WaitingTime({ since, locale }: { since: string | undefined; locale?: UiLocale }) {
  const clock = useContext(WaitingClockContext);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => (since ? subscribe(rerender) : undefined), [since]);
  const label = formatWaiting(since, clock(), getStrings(locale));
  if (!label) return null;
  return (
    <span className="m8-waiting-time" title={formatLocalizedDateTime(since!) ?? undefined}>
      {label}
    </span>
  );
}
