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
