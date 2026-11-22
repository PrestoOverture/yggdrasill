import { describe, expect, test } from "bun:test";
import {
  computeBackoffMs,
  createHelloMessage,
  initialReconnectState,
  onSocketClose,
  onSocketEvent,
  onSocketSnapshot,
} from "./reconnect.js";

describe("reconnect bookkeeping", () => {
  test("advances maxSeq monotonically and includes it in hello after reconnect", () => {
    let state = initialReconnectState;
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 0 });

    state = onSocketSnapshot(state);
    expect(state.status).toBe("Connected");

    state = onSocketEvent(state, 5);
    state = onSocketEvent(state, 3); // stale seq must not move cursor backward
    state = onSocketEvent(state, 9);
    expect(state.maxSeq).toBe(9);
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 9 });

    state = onSocketClose(state, { baseDelayMs: 500, maxDelayMs: 4000, factor: 2 });
    expect(state.status).toBe("Reconnecting");
    expect(state.attempt).toBe(1);
    expect(state.nextDelayMs).toBe(500);
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 9 });
  });

  test("applies exponential backoff capped at maxDelayMs and resets attempts on snapshot", () => {
    const opts = { baseDelayMs: 500, maxDelayMs: 3000, factor: 2 };
    expect(computeBackoffMs(1, opts)).toBe(500);
    expect(computeBackoffMs(2, opts)).toBe(1000);
    expect(computeBackoffMs(3, opts)).toBe(2000);
    expect(computeBackoffMs(4, opts)).toBe(3000);
    expect(computeBackoffMs(10, opts)).toBe(3000);

    let state = initialReconnectState;
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(500);
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(1000);
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(2000);

    state = onSocketSnapshot(state);
    expect(state.attempt).toBe(0);
    expect(state.nextDelayMs).toBeNull();
    expect(state.status).toBe("Connected");

    // Next disconnect starts back at baseDelayMs
    state = onSocketClose(state, opts);
    expect(state.attempt).toBe(1);
    expect(state.nextDelayMs).toBe(500);
  });
});
