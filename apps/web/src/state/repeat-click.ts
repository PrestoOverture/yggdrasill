// The second click of a double click must not act on what moved under the pointer after the first.

/** Long enough for a double click. The click count covers a slower system setting. */
const REPEAT_MS = 700;
const SAME_PLACE_PX = 8;

type Click = { detail: number; clientX: number; clientY: number; timeStamp: number };

/** True for a click that repeats the one before it at the same place, but on something else. */
export function createRepeatClickCheck() {
  let last: (Click & { target: unknown }) | undefined;
  /** The same for the press before a click, which doesn't count as a click. */
  const isRepeatPress = ({ detail, clientX, clientY, timeStamp }: Click, target: unknown): boolean => Boolean(
    // Enter and Space count no clicks: the keyboard is never held back.
    detail !== 0 && last && target !== last.target &&
    Math.abs(clientX - last.clientX) <= SAME_PLACE_PX && Math.abs(clientY - last.clientY) <= SAME_PLACE_PX &&
    (detail > 1 || timeStamp - last.timeStamp < REPEAT_MS));
  const isRepeat = (click: Click, target: unknown): boolean => {
    // The first click stays the one to compare with, so clicking on does work after a moment.
    if (isRepeatPress(click, target)) return true;
    const { detail, clientX, clientY, timeStamp } = click;
    if (detail !== 0) last = { detail, clientX, clientY, timeStamp, target };
    return false;
  };
  return Object.assign(isRepeat, { isRepeatPress });
}

/** A label stands for its control, which the browser clicks for it. */
function clickedControl(node: Element): Element {
  const control = node.closest("button, a, input, select, textarea, label, summary, [role=button]") ?? node;
  return (control as HTMLLabelElement).control ?? control;
}

type GuardedEvent = Click & { target: EventTarget; preventDefault(): void; stopPropagation(): void };

/** One guard for a whole area, as its capturing handlers. The press is held back too: it would move the focus. */
export function createRepeatClickHandlers() {
  const isRepeat = createRepeatClickCheck();
  const holdBack = (check: (click: Click, target: unknown) => boolean) => (event: GuardedEvent): void => {
    if (!check(event, clickedControl(event.target as Element))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return { onClickCapture: holdBack(isRepeat), onMouseDownCapture: holdBack(isRepeat.isRepeatPress) };
}

/** The guard as a click handler only. */
export const createRepeatClickGuard = () => createRepeatClickHandlers().onClickCapture;
