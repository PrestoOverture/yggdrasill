/**
 * Pure overflow and scroll-hint helpers for question cards so a long proposal
 * always scrolls inside the card while keeping the reply input and Submit button
 * visible in the viewport.
 */

export const QUESTION_SCROLL_EPSILON_PX = 2;
export const QUESTION_LIKELY_LONG_LINE_THRESHOLD = 14;
export const QUESTION_LIKELY_LONG_CHAR_THRESHOLD = 850;

export type QuestionScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

export type QuestionScrollOverflow = {
  hasOverflow: boolean;
  hasMoreAbove: boolean;
  hasMoreBelow: boolean;
};

/**
 * Measures whether a scrollable question body currently overflows vertically and
 * whether there is unread text above or below the visible cut edge.
 */
export function measureQuestionScrollOverflow(
  metrics: QuestionScrollMetrics,
  epsilonPx: number = QUESTION_SCROLL_EPSILON_PX,
): QuestionScrollOverflow {
  const scrollHeight = Math.max(0, metrics.scrollHeight);
  const clientHeight = Math.max(0, metrics.clientHeight);
  const scrollTop = Math.max(0, metrics.scrollTop);
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  const hasOverflow = maxScroll > epsilonPx;
  if (!hasOverflow) {
    return {
      hasOverflow: false,
      hasMoreAbove: false,
      hasMoreBelow: false,
    };
  }
  return {
    hasOverflow: true,
    hasMoreAbove: scrollTop > epsilonPx,
    hasMoreBelow: scrollTop < maxScroll - epsilonPx,
  };
}

/**
 * Conservative SSR / pre-measurement heuristic so very long proposals (e.g. a 60-line plan)
 * render their scroll cue immediately before layout measurement reconciles it with real pixels.
 */
export function isLikelyLongQuestionText(text: string): boolean {
  if (!text) return false;
  if (text.length >= QUESTION_LIKELY_LONG_CHAR_THRESHOLD) return true;
  const lineCount = text.split(/\r?\n/).length;
  return lineCount >= QUESTION_LIKELY_LONG_LINE_THRESHOLD;
}
