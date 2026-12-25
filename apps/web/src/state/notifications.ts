import type { Project, ProjectWaiting } from "@ygg/protocol";
import { STRINGS, type StringsCatalog } from "../i18n/strings.js";
import { APP_TITLE } from "./waiting.js";

// System notifications for new waiting items: off until turned on in Settings, for this browser.

const PREFERENCE_KEY = "yggdrasill.web.notifications";
/** Items that arrive this close together share one notification. */
export const NOTIFY_BATCH_MS = 3_000;

/** The browser's notification API, or what stands in for it in a test. */
export type NotificationEnv = {
  /** Null when the browser can't show notifications. */
  permission(): NotificationPermission | null;
  requestPermission(): Promise<NotificationPermission>;
  storage: Pick<Storage, "getItem" | "setItem"> | undefined;
};

export function browserNotificationEnv(): NotificationEnv {
  const api = typeof Notification !== "undefined" ? Notification : undefined;
  let storage: Storage | undefined;
  try {
    storage = typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    storage = undefined;
  }
  return {
    permission: () => api?.permission ?? null,
    requestPermission: async () => api ? api.requestPermission() : "denied",
    storage,
  };
}

/** "denied": the browser refuses. "unanswered": the person closed its question. */
export type NotificationSetting = "on" | "off" | "denied" | "unanswered" | "unsupported";

export function notificationSetting(env: NotificationEnv): NotificationSetting {
  const permission = env.permission();
  if (permission === null) return "unsupported";
  let wanted = false;
  try {
    wanted = env.storage?.getItem(PREFERENCE_KEY) === "on";
  } catch {
    wanted = false;
  }
  if (permission === "denied") return "denied";
  return wanted && permission === "granted" ? "on" : "off";
}

function remember(env: NotificationEnv, on: boolean) {
  try {
    env.storage?.setItem(PREFERENCE_KEY, on ? "on" : "off");
  } catch {
    // Without storage the switch can't stay on.
  }
}

/** The only place that asks for the browser's permission. */
export async function setNotifications(env: NotificationEnv, on: boolean): Promise<NotificationSetting> {
  if (!on) {
    remember(env, false);
    return notificationSetting(env);
  }
  let permission = env.permission();
  if (permission === null) return "unsupported";
  if (permission === "default") {
    try {
      permission = await env.requestPermission();
    } catch {
      permission = "denied";
    }
  }
  remember(env, permission === "granted");
  if (permission === "default") return "unanswered";
  return notificationSetting(env);
}

export type WaitingNotice = { projectId: string; title: string; body: string };

type Kinds = ProjectWaiting;
const KINDS = ["approvals", "questions", "ready"] as const;
const NONE: Kinds = { approvals: 0, questions: 0, ready: 0 };

/** Names the projects and the kinds of item, never commands or message text. */
export function waitingNotice(
  items: readonly { projectId: string; name: string; kinds: Kinds }[],
  strings: StringsCatalog = STRINGS,
): WaitingNotice | null {
  const first = items[0];
  if (!first) return null;
  const words = (kinds: Kinds) => KINDS.filter(kind => kinds[kind] > 0)
    .map(kind => strings.notifications.kinds[kind](kinds[kind]))
    .join(strings.notifications.separator);
  return items.length === 1
    ? { projectId: first.projectId, title: first.name, body: words(first.kinds) }
    : {
        projectId: first.projectId,
        title: APP_TITLE,
        body: items.map(item => `${item.name}: ${words(item.kinds)}`).join("\n"),
      };
}

export type WaitingNotifierDeps = {
  enabled(): boolean;
  pageHidden(): boolean;
  /** Whether this tab is the one to speak, asked when the batch is due. */
  claim(): Promise<boolean>;
  show(notice: WaitingNotice): void;
  schedule?(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  cancel?(handle: ReturnType<typeof setTimeout>): void;
};

/** Follows the server's numbers and notifies of what is new while the page is hidden. */
export function createWaitingNotifier(deps: WaitingNotifierDeps) {
  const schedule = deps.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = deps.cancel ?? ((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle));
  const known = new Map<string, Kinds>();
  const pending = new Map<string, { name: string; kinds: Kinds }>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function flush() {
    timer = undefined;
    const items = [...pending].map(([projectId, item]) => ({ projectId, ...item }));
    pending.clear();
    const notice = waitingNotice(items);
    if (!notice || !deps.enabled() || !deps.pageHidden()) return;
    if (await deps.claim()) deps.show(notice);
  }

  return {
    update(projects: readonly Project[]) {
      for (const { id, name, waiting } of projects) {
        if (!waiting) continue;
        const before = known.get(id);
        known.set(id, waiting);
        if (!before) continue;
        const kinds = { ...(pending.get(id)?.kinds ?? NONE) };
        for (const kind of KINDS) {
          const change = waiting[kind] - before[kind];
          // What settles before the batch is due is no longer news.
          if (change < 0 || deps.pageHidden()) kinds[kind] = Math.max(0, kinds[kind] + change);
        }
        if (KINDS.some(kind => kinds[kind] > 0)) pending.set(id, { name, kinds });
        else pending.delete(id);
      }
      if (pending.size > 0 && timer === undefined) timer = schedule(() => void flush(), NOTIFY_BATCH_MS);
    },
    dispose() {
      if (timer !== undefined) cancel(timer);
      timer = undefined;
      pending.clear();
    },
  };
}

type Locks = Pick<LockManager, "request" | "query">;

/**
 * Agrees between the tabs of one browser: one of them speaks, and none while any of them is visible.
 * Every browser that can notify on this address has the Web Locks API; without it each tab speaks.
 */
export function createTabPresence(locks: Locks | undefined, scope: string) {
  const leaderName = `yggdrasill.notify.${scope}`;
  const visibleName = `${leaderName}.visible`;

  function hold(name: string, mode: LockMode, acquired?: () => void): () => void {
    const abort = new AbortController();
    let release: (() => void) | undefined;
    let released = false;
    locks?.request(name, { mode, signal: abort.signal }, () => new Promise<void>(resolve => {
      if (released) return resolve();
      release = resolve;
      acquired?.();
    })).catch(() => {});
    return () => {
      released = true;
      if (release) release();
      else abort.abort();
    };
  }

  let leader = !locks;
  let releaseLeader: (() => void) | undefined;
  let releaseVisible: (() => void) | undefined;

  return {
    /** A tab that hears nothing from the server must not be the one to speak. */
    setListening(listening: boolean) {
      if (listening && !releaseLeader) releaseLeader = hold(leaderName, "exclusive", () => { leader = true; });
      if (!listening && releaseLeader) {
        releaseLeader();
        releaseLeader = undefined;
        leader = !locks;
      }
    },
    setVisible(visible: boolean) {
      if (visible && !releaseVisible) releaseVisible = hold(visibleName, "shared");
      if (!visible && releaseVisible) {
        releaseVisible();
        releaseVisible = undefined;
      }
    },
    async claim(): Promise<boolean> {
      if (!leader) return false;
      if (!locks) return true;
      const state = await locks.query();
      return !state.held?.some(lock => lock.name === visibleName);
    },
    dispose() {
      this.setListening(false);
      this.setVisible(false);
    },
  };
}
