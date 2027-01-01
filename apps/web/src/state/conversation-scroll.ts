/**
 * Pure scroll-follow state machine for the conversation transcript.
 *
 * Why a state machine instead of `stickToBottom = dist < 48` inside `onScroll`:
 * Setting `el.scrollTop = el.scrollHeight` queues an asynchronous `scroll` event.
 * While a reply streams in or bottom bars (Ready tray, live bar, approval cards)
 * appear and grow, `scrollHeight` increases or `clientHeight` shrinks *before*
 * that queued `scroll` event fires. A naive `onScroll` sees `dist >= 48` and
 * unsticks the transcript even though the person never scrolled up.
 */

export const CONVERSATION_BOTTOM_THRESHOLD_PX = 48;
export const CONVERSATION_SCROLL_UP_UNSTICK_PX = 16;

export type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

export type ResizeMetrics = ScrollMetrics & {
  clientWidth: number;
};

export type ViewportDimensions = {
  clientWidth: number;
  clientHeight: number;
  scrollHeight: number;
};

export type ConversationScrollState = {
  stickToBottom: boolean;
  lastScrollTop: number;
};

export type TranscriptItemBox = {
  id: string;
  /** Item top relative to the scroll viewport's top (`itemRect.top - containerRect.top`). */
  viewportTop: number;
  /** Item bottom relative to the scroll viewport's top (`itemRect.bottom - containerRect.top`). */
  viewportBottom: number;
};

export type TranscriptReadingAnchor = {
  itemId: string;
  /** Item top relative to the scroll viewport's top at capture time. */
  viewportTop: number;
  scrollTop: number;
};

export function createConversationScrollState(): ConversationScrollState {
  return {
    stickToBottom: true,
    lastScrollTop: 0,
  };
}

export function maxScrollTop(metrics: Pick<ScrollMetrics, "scrollHeight" | "clientHeight">): number {
  return Math.max(0, metrics.scrollHeight - metrics.clientHeight);
}

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return Math.max(0, maxScrollTop(metrics) - metrics.scrollTop);
}

export function isNearBottom(
  metrics: ScrollMetrics,
  thresholdPx: number = CONVERSATION_BOTTOM_THRESHOLD_PX,
): boolean {
  return distanceFromBottom(metrics) < thresholdPx;
}

/**
 * Records that we programmatically scrolled to the bottom and read back the
 * browser-clamped `scrollTop`.
 */
export function recordProgrammaticScrollToBottom(
  metricsAfterScroll: ScrollMetrics,
): ConversationScrollState {
  return {
    stickToBottom: true,
    lastScrollTop: metricsAfterScroll.scrollTop,
  };
}

/**
 * Sending a message always brings the newest message back into view.
 */
export function pinScrollOnSend(state: ConversationScrollState): ConversationScrollState {
  return {
    ...state,
    stickToBottom: true,
  };
}

/**
 * Handles a `scroll` event from the transcript container.
 *
 * - Scrolling back within `thresholdPx` of the end re-sticks to the bottom.
 * - While stuck to the bottom, only an actual upward movement (`scrollTop < lastScrollTop - 1`)
 *   that leaves the viewport at least `unstickPx` above the bottom unsticks it.
 *   An async `scroll` event whose `scrollTop` did not move up (because `scrollHeight` grew
 *   or bottom bars shrank `clientHeight` before the event fired) keeps `stickToBottom: true`.
 */
export function reduceTranscriptScroll(
  state: ConversationScrollState,
  metrics: ScrollMetrics,
  options?: {
    restickThresholdPx?: number;
    unstickThresholdPx?: number;
  },
): ConversationScrollState {
  const restickThreshold = options?.restickThresholdPx ?? CONVERSATION_BOTTOM_THRESHOLD_PX;
  const unstickThreshold = options?.unstickThresholdPx ?? CONVERSATION_SCROLL_UP_UNSTICK_PX;
  const dist = distanceFromBottom(metrics);

  if (dist < restickThreshold) {
    // Even within the restick band, an explicit upward scroll past `unstickThreshold`
    // unsticks immediately so the transcript never fights the person during streaming.
    if (
      state.stickToBottom &&
      metrics.scrollTop < state.lastScrollTop - 1 &&
      dist >= unstickThreshold
    ) {
      return {
        stickToBottom: false,
        lastScrollTop: metrics.scrollTop,
      };
    }
    return {
      stickToBottom: true,
      lastScrollTop: metrics.scrollTop,
    };
  }

  if (!state.stickToBottom) {
    return {
      stickToBottom: false,
      lastScrollTop: metrics.scrollTop,
    };
  }

  const scrollTopMoved = Math.abs(metrics.scrollTop - state.lastScrollTop) > 1;
  if (scrollTopMoved) {
    return {
      stickToBottom: false,
      lastScrollTop: metrics.scrollTop,
    };
  }

  // `scrollTop` did not move; the bottom moved away because content grew
  // or bottom bars shrank `clientHeight`. Stay stuck to the bottom.
  return {
    stickToBottom: true,
    lastScrollTop: metrics.scrollTop,
  };
}

/**
 * Returns true when the transcript viewport dimensions changed or content shrank
 * compared to the previous measurement (e.g. Task panel opened/widened/closed,
 * Ready tray or live bar changed height, or a merged Task row got shorter).
 * In all of those cases, any downward `scrollTop` clamping is layout-driven rather
 * than a person scrolling up.
 */
export function hasTranscriptLayoutShift(
  prevDimensions: ViewportDimensions,
  metrics: ResizeMetrics,
): boolean {
  const widthChanged =
    prevDimensions.clientWidth > 0 && prevDimensions.clientWidth !== metrics.clientWidth;
  const heightChanged =
    prevDimensions.clientHeight > 0 && prevDimensions.clientHeight !== metrics.clientHeight;
  const contentShrank =
    prevDimensions.scrollHeight > 0 && metrics.scrollHeight < prevDimensions.scrollHeight;
  return widthChanged || heightChanged || contentShrank;
}

/**
 * Handles keyboard/focus scrolling when focus moves into a descendant of the transcript.
 * If focus actually moved the viewport above the bottom band (or landed at the top when
 * `lastScrollTop` was still 0 before layout settled), unsticks immediately.
 * Focus events that did not move `scrollTop` (for example `focus({ preventScroll: true })`
 * or clicking a button while content grew/reflowed) do not unstick.
 */
export function reduceTranscriptFocusScroll(
  state: ConversationScrollState,
  metrics: ScrollMetrics,
  options?: { restickThresholdPx?: number },
): ConversationScrollState {
  const threshold = options?.restickThresholdPx ?? CONVERSATION_BOTTOM_THRESHOLD_PX;
  if (!isNearBottom(metrics, threshold)) {
    const scrollTopMoved = Math.abs(metrics.scrollTop - state.lastScrollTop) > 1;
    const landedAtTopFromUnsettled = state.lastScrollTop === 0 && metrics.scrollTop === 0;
    if (!state.stickToBottom || scrollTopMoved || landedAtTopFromUnsettled) {
      return {
        stickToBottom: false,
        lastScrollTop: metrics.scrollTop,
      };
    }
    return state;
  }
  return {
    ...state,
    lastScrollTop: metrics.scrollTop,
  };
}

/**
 * Reconciles scroll-follow state when the transcript's container or content resizes
 * (e.g. Task panel opened/widened/closed, window resized, bottom bar grew/shrank,
 * or a merged Task row got shorter).
 *
 * - If the person had already scrolled up (`stickToBottom: false`), stays unstuck so
 *   opening/widening the panel or a Merge / bar height change never pulls them away
 *   from what they are reading.
 * - If the person was at the end (`stickToBottom: true`) and the transcript viewport's
 *   width or height changed or content shrank, stays stuck even if reflow or browser
 *   clamping nudged `scrollTop`, so the newest message stays fully in view above the bar.
 * - When only `scrollHeight` grew or stayed steady at unchanged viewport dimensions,
 *   still reconciles via `reduceTranscriptScroll` in case keyboard/focus scrolling moved
 *   the viewport.
 */
export function reduceTranscriptResize(
  state: ConversationScrollState,
  prevDimensions: ViewportDimensions,
  metrics: ResizeMetrics,
  options?: {
    restickThresholdPx?: number;
    unstickThresholdPx?: number;
  },
): ConversationScrollState {
  if (!state.stickToBottom) {
    return {
      stickToBottom: false,
      lastScrollTop: metrics.scrollTop,
    };
  }
  if (hasTranscriptLayoutShift(prevDimensions, metrics) || prevDimensions.scrollHeight <= 0) {
    return {
      stickToBottom: true,
      lastScrollTop: metrics.scrollTop,
    };
  }
  return reduceTranscriptScroll(state, metrics, options);
}

/**
 * Captures the topmost visible timeline item in the transcript viewport so that
 * when the person is scrolled up (`stickToBottom: false`) and an item above changes
 * height (for example a merged Task row losing its note, commit line, and buttons
 * while `overflow-anchor: none` is active), the line they read stays stationary.
 */
export function captureTranscriptReadingAnchor(
  items: readonly TranscriptItemBox[],
  scrollTop: number,
  visibilityMarginPx = 4,
): TranscriptReadingAnchor | null {
  for (const item of items) {
    if (item.viewportBottom > visibilityMarginPx) {
      return {
        itemId: item.id,
        viewportTop: item.viewportTop,
        scrollTop,
      };
    }
  }
  return null;
}

/**
 * Computes the clamped `scrollTop` that keeps the anchored item at its captured
 * viewport offset after a DOM height change. Returns `null` if the anchor item is
 * no longer present or has not shifted by more than 1 px.
 */
export function resolveAnchoredScrollTop(
  anchor: TranscriptReadingAnchor | null,
  nextItemViewportTop: number | null,
  metrics: ScrollMetrics,
): number | null {
  if (!anchor || nextItemViewportTop === null) return null;
  const delta = nextItemViewportTop - anchor.viewportTop;
  if (Math.abs(delta) <= 1) return null;
  return Math.max(0, Math.min(maxScrollTop(metrics), metrics.scrollTop + delta));
}

/**
 * Returns true when an entries update only prepended older messages (Load earlier)
 * without adding any newer entry at the end.
 */
export function isEarlierPagePrepended(
  prev: { firstSeq: number | null; lastSeq: number | null },
  next: { firstSeq: number | null; lastSeq: number | null },
): boolean {
  return (
    prev.firstSeq !== null &&
    next.firstSeq !== null &&
    next.firstSeq < prev.firstSeq &&
    prev.lastSeq !== null &&
    next.lastSeq === prev.lastSeq
  );
}

/**
 * Computes the `scrollTop` adjustment that keeps the currently read message stationary
 * after prepending older messages above it.
 */
export function adjustScrollTopAfterPrepend(
  prevScrollTop: number,
  prevScrollHeight: number,
  nextScrollHeight: number,
): number {
  const delta = nextScrollHeight - prevScrollHeight;
  return delta > 0 ? prevScrollTop + delta : prevScrollTop;
}
