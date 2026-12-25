// The second click of a double click must not act on what moved under the pointer after the first.

/** Long enough for a double click. The click count covers a slower system setting. */
const REPEAT_MS = 700;
const SAME_PLACE_PX = 8;

type Click = { detail: number; clientX: number; clientY: number; timeStamp: number };

/** True for a click that repeats the one before it at the same place, but on something else. */
export function createRepeatClickCheck() {
  let last: (Click & { target: unknown }) | undefined;
  return (click: Click, target: unknown): boolean => {
    // Enter and Space count no clicks: the keyboard is never held back.
    if (click.detail === 0) return false;
    const { detail, clientX, clientY, timeStamp } = click;
    const repeat = last &&
      Math.abs(clientX - last.clientX) <= SAME_PLACE_PX && Math.abs(clientY - last.clientY) <= SAME_PLACE_PX &&
      (detail > 1 || timeStamp - last.timeStamp < REPEAT_MS);
    // The first click stays the one to compare with, so clicking on does work after a moment.
    if (repeat && target !== last!.target) return true;
    last = { detail, clientX, clientY, timeStamp, target };
    return false;
  };
}

/** A label stands for its control, which the browser clicks for it. */
function clickedControl(node: Element): Element {
  const control = node.closest("button, a, input, select, textarea, label, summary, [role=button]") ?? node;
  return (control as HTMLLabelElement).control ?? control;
}

/** One guard for a whole area, as its capturing click handler. */
export function createRepeatClickGuard() {
  const isRepeat = createRepeatClickCheck();
  return (event: Click & { target: EventTarget; preventDefault(): void; stopPropagation(): void }): void => {
    if (!isRepeat(event, clickedControl(event.target as Element))) return;
    event.preventDefault();
    event.stopPropagation();
  };
}
