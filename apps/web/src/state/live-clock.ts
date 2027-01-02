import {
  advanceScopedDemoClock,
  DEMO_CLOCK_TICK_MS,
  type ScopedDemoClockAnchor,
} from "./demo-clock.js";

export type LiveClockConfig = {
  /** False when disconnected in live mode (stops ticking). */
  enabled: boolean;
  /** True in demo mode so elapsed times tick smoothly from seeded demo fixtures. */
  demoEnabled: boolean;
  /** Current project scope key; switching projects resets the demo anchor. */
  scopeKey: string | null;
  /** Seeded demo "present" timestamp derived from demo records, or null outside demo mode. */
  stableDemoMs: number | null;
  /** Resolves the desired tick interval in ms (or null to pause) for the current real time. */
  resolveIntervalMs: (realNowMs: number) => number | null;
};

export type LiveClockTimers = {
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval?: (id: ReturnType<typeof setInterval>) => void;
  /** Optional visibility-change subscription override for deterministic tests. */
  onVisibilityVisible?: (fn: () => void) => () => void;
};

export type LiveClockStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
  configure: (nextConfig: LiveClockConfig) => void;
  tick: () => void;
  dispose: () => void;
  /** Current subscriber count (for diagnostics and tests). */
  subscriberCount: () => number;
};

const DEFAULT_CONFIG: LiveClockConfig = {
  enabled: true,
  demoEnabled: false,
  scopeKey: null,
  stableDemoMs: null,
  resolveIntervalMs: () => null,
};

function defaultVisibilitySubscribe(onVisible: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const handler = () => {
    if (document.visibilityState !== "hidden") onVisible();
  };
  document.addEventListener("visibilitychange", handler);
  return () => document.removeEventListener("visibilitychange", handler);
}

/**
 * Shared live/demo clock store for Sidebar running tasks, Conversation Task rows,
 * and the Conversation live bar.
 *
 * Lives outside React component state so ticking never re-renders App, BoardView,
 * or non-timed subtrees; only components subscribed via `useSyncExternalStore`
 * update on each tick, all reading the exact same `nowMs` snapshot.
 */
export function createLiveClockStore(timers: LiveClockTimers = {}): LiveClockStore {
  const nowFn = timers.now ?? Date.now;
  const setIntervalFn =
    timers.setInterval ?? ((fn, ms) => globalThis.setInterval(fn, ms));
  const clearIntervalFn =
    timers.clearInterval ?? (id => globalThis.clearInterval(id));
  const visibilitySubscribe = timers.onVisibilityVisible ?? defaultVisibilitySubscribe;

  const listeners = new Set<() => void>();
  let config: LiveClockConfig = DEFAULT_CONFIG;
  let configured = false;
  let demoAnchor: ScopedDemoClockAnchor | null = null;
  let currentNowMs = nowFn();
  let timerId: ReturnType<typeof setInterval> | null = null;
  let activeIntervalMs: number | null = null;
  let unsubscribeVisibility: (() => void) | null = null;

  function computeStep(realNowMs: number): { anchor: ScopedDemoClockAnchor | null; nowMs: number } {
    if (!config.demoEnabled) {
      return { anchor: null, nowMs: realNowMs };
    }
    return advanceScopedDemoClock(demoAnchor, {
      enabled: true,
      scopeKey: config.scopeKey,
      stableDemoMs: config.stableDemoMs ?? realNowMs,
      realNowMs,
    });
  }

  function resolveDesiredIntervalMs(realNowMs: number): number | null {
    if (listeners.size === 0 || !config.enabled) return null;
    if (config.demoEnabled) return DEMO_CLOCK_TICK_MS;
    return config.resolveIntervalMs(realNowMs);
  }

  function stopTimer(): void {
    if (timerId !== null) {
      clearIntervalFn(timerId);
      timerId = null;
    }
    activeIntervalMs = null;
  }

  function syncTimer(realNowMs: number): void {
    const nextInterval = resolveDesiredIntervalMs(realNowMs);
    if (nextInterval === activeIntervalMs) return;
    stopTimer();
    activeIntervalMs = nextInterval;
    if (nextInterval !== null) {
      timerId = setIntervalFn(tick, nextInterval);
    }
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function tick(): void {
    const realNow = nowFn();
    if (!config.enabled) {
      syncTimer(realNow);
      return;
    }
    const prevNow = currentNowMs;
    const stepped = computeStep(realNow);
    demoAnchor = stepped.anchor;
    currentNowMs = stepped.nowMs;
    syncTimer(realNow);
    if (currentNowMs !== prevNow) {
      notify();
    }
  }

  function configure(nextConfig: LiveClockConfig): void {
    const prevConfig = config;
    const realNow = nowFn();
    const scopeOrModeChanged =
      !configured ||
      prevConfig.demoEnabled !== nextConfig.demoEnabled ||
      prevConfig.scopeKey !== nextConfig.scopeKey ||
      (!prevConfig.enabled && nextConfig.enabled);
    config = nextConfig;
    configured = true;

    const prevNow = currentNowMs;
    if (scopeOrModeChanged) {
      const stepped = computeStep(realNow);
      demoAnchor = stepped.anchor;
      currentNowMs = stepped.nowMs;
    } else if (
      nextConfig.demoEnabled &&
      nextConfig.stableDemoMs !== null &&
      nextConfig.stableDemoMs > currentNowMs
    ) {
      const stepped = computeStep(realNow);
      demoAnchor = stepped.anchor;
      currentNowMs = stepped.nowMs;
    }

    syncTimer(realNow);
    if (currentNowMs !== prevNow && listeners.size > 0) {
      notify();
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1) {
      const realNow = nowFn();
      if (config.enabled) {
        const stepped = computeStep(realNow);
        demoAnchor = stepped.anchor;
        currentNowMs = stepped.nowMs;
      }
      unsubscribeVisibility = visibilitySubscribe(tick);
      syncTimer(realNow);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        stopTimer();
        unsubscribeVisibility?.();
        unsubscribeVisibility = null;
      }
    };
  }

  function dispose(): void {
    stopTimer();
    unsubscribeVisibility?.();
    unsubscribeVisibility = null;
    listeners.clear();
  }

  return {
    subscribe,
    getSnapshot: () => currentNowMs,
    configure,
    tick,
    dispose,
    subscriberCount: () => listeners.size,
  };
}
