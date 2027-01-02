import { focusIfLost } from "./board-truth.js";
import { resolveDrawerTabWrapIndex } from "./m8-layout.js";

/** The coordinator's pill in the header, or what is there without a project. */
export const AFTER_SETTINGS = [".m8-coordinator-pill", ".m8-composer-box textarea", ".m8-settings-btn"];

/** The Add project button in the sidebar or empty workspace, or Settings. */
export const AFTER_ADD_PROJECT = [
  ".m8-sidebar-mini-btn",
  ".m8-empty-actions button",
  ".m8-settings-btn",
];

/** Selector for natively tabbable controls inside a modal dialog. */
export const DIALOG_TABBABLE_SELECTOR = [
  "a[href]",
  "button:not(:disabled)",
  'input:not(:disabled):not([type="hidden"])',
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export type FocusableElementLike = Pick<HTMLElement, "isConnected" | "focus"> & {
  disabled?: boolean;
  tabIndex?: number;
  tagName?: string;
  type?: string;
  name?: string;
  checked?: boolean;
  hasAttribute?: (name: string) => boolean;
  closest?: (selector: string) => unknown;
  getClientRects?: () => { length: number };
  compareDocumentPosition?: (other: never) => number;
};

export type DialogContainerLike = FocusableElementLike & {
  querySelectorAll: (selector: string) => Iterable<FocusableElementLike>;
  contains: (node: never) => boolean;
};

export type DialogFocusDocumentLike = Pick<ParentNode, "querySelector"> & {
  activeElement: unknown;
  body: unknown;
  documentElement?: unknown;
  querySelectorAll?: (selector: string) => Iterable<unknown>;
  addEventListener?(type: "keydown", listener: (event: KeyboardEventLike) => void, capture?: boolean): void;
  removeEventListener?(type: "keydown", listener: (event: KeyboardEventLike) => void, capture?: boolean): void;
};

export type KeyboardEventLike = {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  preventDefault: () => void;
};

/** Gives the focus back to what opened a dialog, or else to the first of `fallbacks` that is there. */
export function restoreFocus(
  opener: Pick<HTMLElement, "isConnected" | "focus"> | null,
  fallbacks: readonly string[],
  doc: Pick<ParentNode, "querySelector"> & { activeElement: unknown; body: unknown } = document,
): void {
  if (opener?.isConnected) {
    opener.focus({ preventScroll: true });
    if (doc.activeElement === opener) return;
  }
  focusIfLost(doc, fallbacks, doc);
}

/** Captures the currently focused element on the page as a dialog's opener, ignoring body/documentElement. */
export function captureDialogOpener(
  doc: Pick<DialogFocusDocumentLike, "activeElement" | "body" | "documentElement"> | null | undefined =
    typeof document !== "undefined" ? document : null,
): FocusableElementLike | null {
  if (!doc) return null;
  const active = doc.activeElement as FocusableElementLike | null;
  if (!active || active === doc.body || active === doc.documentElement) return null;
  if (typeof active.focus !== "function") return null;
  return active;
}

function isRadioInput(el: FocusableElementLike): boolean {
  return (el.tagName?.toUpperCase() === "INPUT") && el.type?.toLowerCase() === "radio" && Boolean(el.name);
}

function isElementVisibleForTab(el: FocusableElementLike): boolean {
  if (el.disabled) return false;
  if (typeof el.tabIndex === "number" && el.tabIndex < 0) return false;
  if (el.hasAttribute?.("hidden")) return false;
  if (el.closest?.("[hidden], [inert]")) return false;
  if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
  if (
    typeof globalThis.getComputedStyle === "function" &&
    typeof Element !== "undefined" &&
    el instanceof Element &&
    globalThis.getComputedStyle(el).visibility === "hidden"
  ) {
    return false;
  }
  return true;
}

/** Returns visible, enabled, non-inert tabbable controls inside `container` in DOM order. */
export function getTabbableElements(container: DialogContainerLike): FocusableElementLike[] {
  const visible = Array.from(container.querySelectorAll(DIALOG_TABBABLE_SELECTOR)).filter(
    isElementVisibleForTab,
  );
  // In a radio group with a checked option, browsers only stop on the checked radio.
  const checkedRadioNames = new Set<string>();
  for (const el of visible) {
    if (isRadioInput(el) && el.checked && el.name) {
      checkedRadioNames.add(el.name);
    }
  }
  return visible.filter(el => !isRadioInput(el) || !el.name || !checkedRadioNames.has(el.name) || Boolean(el.checked));
}

function isTopmostModalDialog(
  container: DialogContainerLike,
  doc: Document | DialogFocusDocumentLike,
): boolean {
  if (typeof doc.querySelectorAll !== "function") return true;
  const modals = Array.from(doc.querySelectorAll('[role="dialog"][aria-modal="true"]'));
  if (modals.length === 0) return true;
  const idx = modals.indexOf(container);
  return idx === -1 || idx === modals.length - 1;
}

/**
 * Keeps Tab and Shift+Tab inside `container`, wrapping between the last and first control.
 * Returns `true` when focus was moved and `event.preventDefault()` was called.
 */
export function handleDialogTabKey(
  container: DialogContainerLike,
  event: KeyboardEventLike,
  doc: Document | DialogFocusDocumentLike = document,
): boolean {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (!isTopmostModalDialog(container, doc)) return false;

  const tabbables = getTabbableElements(container);
  if (tabbables.length === 0) {
    event.preventDefault();
    container.focus({ preventScroll: true });
    return true;
  }

  const active = doc.activeElement as FocusableElementLike | null;
  const currentIndex = active ? tabbables.indexOf(active) : -1;
  const shiftKey = Boolean(event.shiftKey);

  if (currentIndex === -1 && active && active !== container && container.contains(active as never)) {
    const first = tabbables[0]!;
    const last = tabbables[tabbables.length - 1]!;
    if (typeof active.compareDocumentPosition === "function") {
      const DOCUMENT_POSITION_FOLLOWING = 4;
      const DOCUMENT_POSITION_PRECEDING = 2;
      if (!shiftKey && (last.compareDocumentPosition?.(active as never) ?? 0) & DOCUMENT_POSITION_FOLLOWING) {
        event.preventDefault();
        first.focus();
        return true;
      }
      if (shiftKey && (first.compareDocumentPosition?.(active as never) ?? 0) & DOCUMENT_POSITION_PRECEDING) {
        event.preventDefault();
        last.focus();
        return true;
      }
      return false;
    }
  }

  const nextIndex = resolveDrawerTabWrapIndex({
    count: tabbables.length,
    currentIndex,
    shiftKey,
  });
  if (nextIndex === null) return false;

  event.preventDefault();
  tabbables[nextIndex]?.focus();
  return true;
}

export type AttachDialogFocusOptions = {
  /** Pre-captured opener (useful when a child control has `autoFocus` on mount). */
  opener?: FocusableElementLike | null;
  /** CSS selectors to try when the opener is gone or unfocusable on close. */
  fallbacks?: readonly string[];
  /** Custom fallback when the opener is gone or unfocusable on close. */
  onRestoreFallback?: () => void;
  /** Move focus to `container` on mount if nothing inside it has focus yet. Defaults to `true`. */
  focusInitial?: boolean;
  doc?: Document | DialogFocusDocumentLike;
};

/**
 * Shared modal focus manager: traps Tab / Shift+Tab inside `container` while mounted and
 * restores focus to the element that opened the dialog (or a fallback) when cleaned up.
 */
export function attachDialogFocus(
  container: DialogContainerLike,
  options: AttachDialogFocusOptions = {},
): () => void {
  const doc: Document | DialogFocusDocumentLike = options.doc ?? document;
  const capturedOpener =
    options.opener !== undefined ? options.opener : captureDialogOpener(doc);
  const opener =
    capturedOpener && !container.contains(capturedOpener as never) ? capturedOpener : null;

  if (options.focusInitial !== false && !container.contains(doc.activeElement as never)) {
    container.focus({ preventScroll: true });
  }

  const onKeyDown = (event: KeyboardEventLike) => {
    handleDialogTabKey(container, event, doc);
  };
  (doc as DialogFocusDocumentLike).addEventListener?.("keydown", onKeyDown, true);

  return () => {
    (doc as DialogFocusDocumentLike).removeEventListener?.("keydown", onKeyDown, true);
    if (opener?.isConnected) {
      opener.focus({ preventScroll: true });
      if (doc.activeElement === opener) return;
    }
    if (options.onRestoreFallback) {
      options.onRestoreFallback();
      if (doc.activeElement && doc.activeElement !== doc.body) return;
    }
    if (options.fallbacks && options.fallbacks.length > 0) {
      restoreFocus(null, options.fallbacks, doc);
    }
  };
}
