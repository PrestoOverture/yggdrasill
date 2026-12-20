/**
 * Demo-mode clock. The demo stub's records are stamped at fixed seeded times, so the
 * demo derives a "present" just after them (`resolveDemoClockMs`). This clock anchors that
 * present to the real clock on first use and then advances it in real time, so elapsed
 * times (Task row timers, the acceptance check line) tick while the person watches.
 *
 * The real clock is injected (`realNowMs`), so tests can drive it with fixed numbers.
 */

export type DemoClockAnchor = {
  /** Demo time at the anchor. */
  demoMs: number;
  /** Real time at the anchor. */
  realMs: number;
};

export type ScopedDemoClockAnchor = DemoClockAnchor & {
  /** Project scope key that owns this anchor so switching projects resets it. */
  scopeKey: string;
};

/** How often the demo clock re-renders elapsed times. */
export const DEMO_CLOCK_TICK_MS = 1_000;

/**
 * Advances the demo clock. `stableDemoMs` is the seeded present derived from the stub's
 * records; when a demo action moves it past the ticking time, the clock re-anchors there
 * so it never runs backwards.
 */
export function tickDemoClock(
  anchor: DemoClockAnchor | null,
  stableDemoMs: number,
  realNowMs: number,
): { anchor: DemoClockAnchor; nowMs: number } {
  if (!anchor) {
    const fresh = { demoMs: stableDemoMs, realMs: realNowMs };
    return { anchor: fresh, nowMs: stableDemoMs };
  }
  const ticked = anchor.demoMs + Math.max(0, realNowMs - anchor.realMs);
  if (stableDemoMs > ticked) {
    const moved = { demoMs: stableDemoMs, realMs: realNowMs };
    return { anchor: moved, nowMs: stableDemoMs };
  }
  return { anchor, nowMs: ticked };
}

/**
 * Pure scoped demo-clock step keyed by `scopeKey` (project ID) and `enabled` (`isDemoMode`).
 * Switching projects or disabling demo mode resets the anchor so another project's clock
 * never leaks across switches.
 */
export function advanceScopedDemoClock(
  previous: ScopedDemoClockAnchor | null,
  params: {
    enabled: boolean;
    scopeKey: string | null;
    stableDemoMs: number;
    realNowMs: number;
  },
): { anchor: ScopedDemoClockAnchor | null; nowMs: number } {
  if (!params.enabled) {
    return { anchor: null, nowMs: params.realNowMs };
  }
  if (params.scopeKey === null) {
    return { anchor: null, nowMs: params.stableDemoMs };
  }
  const matchingAnchor =
    previous && previous.scopeKey === params.scopeKey ? previous : null;
  const stepped = tickDemoClock(matchingAnchor, params.stableDemoMs, params.realNowMs);
  if (
    matchingAnchor &&
    stepped.anchor.demoMs === matchingAnchor.demoMs &&
    stepped.anchor.realMs === matchingAnchor.realMs
  ) {
    return { anchor: matchingAnchor, nowMs: stepped.nowMs };
  }
  return {
    anchor: {
      scopeKey: params.scopeKey,
      demoMs: stepped.anchor.demoMs,
      realMs: stepped.anchor.realMs,
    },
    nowMs: stepped.nowMs,
  };
}

export function demoClockAnchorEquals(
  a: ScopedDemoClockAnchor | null,
  b: ScopedDemoClockAnchor | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.scopeKey === b.scopeKey && a.demoMs === b.demoMs && a.realMs === b.realMs;
}
