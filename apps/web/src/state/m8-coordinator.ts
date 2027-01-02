import type {
  AgentQuotaError,
  CoordinatorStep,
  Profile,
  ProjectCoordinator,
  PublicProfile,
} from "@ygg/protocol";
import { STRINGS, getStrings, getUiLocale, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { changedProfileSentence } from "./coordinator-trouble.js";
import { formatElapsedDuration, formatTaskTimestamp, formatToolKindLabel } from "./m8-legibility.js";
import { deriveProfileChoices, type AgentCatalogEntry, type ProfileChoice } from "./catalog.js";
import { formatStepAgo, formatThinkingSign, isFreshStep } from "./task-activity.js";

/** Steps finished within this window read as "just ..." ("刚..."). */
export const COORDINATOR_STEP_JUST_MS = 20_000;

export type CoordinatorActivityBadge = {
  status: "starting" | "running" | "awaiting_approval";
  tone: "active" | "warning";
  label: string;
  animated: boolean;
};

/**
 * Formats the coordinator's last finished step in this turn:
 * e.g. "刚更新了看板" / "just updated the Board" when recent,
 * or "40 秒前更新了看板" / "updated the Board 40s ago" after 20s.
 */
export function formatCoordinatorStep(
  step: CoordinatorStep | undefined,
  nowMs: number,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!step) return null;
  if (!isFreshStep(step.at, nowMs)) return null;
  const atMs = Date.parse(step.at);
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  const diffMs = Math.max(0, nowMs - atMs);
  if (diffMs < COORDINATOR_STEP_JUST_MS) {
    return strings.coordinatorActivity.stepsJust[step.kind] ?? null;
  }
  const ago = formatStepAgo(step.at, nowMs, strings);
  if (!ago) return null;
  return strings.coordinatorActivity.stepsAgo[step.kind]?.(ago) ?? null;
}

/**
 * Formats the coordinator's live bar text including turn elapsed time and last step:
 * e.g. "思考中 · 1 分 12 秒 · 刚更新了看板" / "Thinking · 1m 12s · just updated the Board".
 * Falls back to the short status ("Thinking…" / "思考中…") when neither field is present.
 */
export function formatCoordinatorLiveBarText(
  coordinator: Pick<ProjectCoordinator, "status" | "activity"> | null | undefined,
  options: {
    nowMs: number;
    canStop?: boolean;
    strings?: StringsCatalog;
  },
): { text: string; animated: boolean } | null {
  const { nowMs, canStop = false, strings = STRINGS } = options;
  if (!coordinator && !canStop) return null;

  if (coordinator?.status === "running") {
    const activity = coordinator.activity;
    const elapsed = activity?.turnStartedAt
      ? formatElapsedDuration(activity.turnStartedAt, nowMs, strings)
      : null;
    const step = formatCoordinatorStep(activity?.lastStep, nowMs, strings);
    const hasDetails = Boolean(elapsed || step);

    if (activity?.kind === "tool") {
      if (activity.testing) {
        if (!hasDetails) {
          return { text: strings.coordinatorActivity.runningTests, animated: true };
        }
        const parts = [strings.coordinatorActivity.runningTestsShort, elapsed, step].filter(
          (part): part is string => Boolean(part),
        );
        return { text: parts.join(" · "), animated: true };
      }
      const toolLabel = formatToolKindLabel(activity.toolKind, strings) ?? strings.toolKinds.other;
      if (!hasDetails) {
        return { text: strings.coordinatorActivity.usingTool(toolLabel), animated: true };
      }
      const parts = [strings.coordinatorActivity.usingToolShort(toolLabel), elapsed, step].filter(
        (part): part is string => Boolean(part),
      );
      return { text: parts.join(" · "), animated: true };
    }

    const sign = formatThinkingSign(
      {
        lastSignAt: activity?.lastSignAt,
        turnStartedAt: activity?.turnStartedAt,
        lastStepAt: activity?.lastStep?.at,
      },
      nowMs,
      strings,
    );
    if (!hasDetails && !sign) {
      return { text: strings.coordinatorActivity.thinking, animated: true };
    }
    const parts = [strings.coordinatorActivity.thinkingShort, elapsed, sign?.label, step].filter(
      (part): part is string => Boolean(part),
    );
    return { text: parts.join(" · "), animated: true };
  }

  if (canStop) {
    if (coordinator?.status === "starting") {
      return { text: strings.coordinatorActivity.starting, animated: true };
    }
    if (coordinator?.status === "awaiting_approval") {
      return { text: strings.coordinatorActivity.awaitingApproval, animated: false };
    }
    return { text: strings.coordinatorActivity.thinking, animated: true };
  }

  return null;
}

/**
 * True when the coordinator live bar above the Board's composer already displays
 * the coordinator's current live activity, so the Board rail should not repeat it.
 */
export function isCoordinatorActivityInLiveBar(
  coordinator: Pick<ProjectCoordinator, "status" | "activity" | "activeTurnId"> | null | undefined,
  disconnected = false,
): boolean {
  if (disconnected || !coordinator) return false;
  return (
    formatCoordinatorLiveBarText(coordinator, {
      nowMs: 0,
      canStop: Boolean(coordinator.activeTurnId),
    }) !== null
  );
}

/**
 * Describes live coordinator work (starting, thinking, tool use, awaiting approval)
 * in the active UI locale for both the header pill and the Board.
 * Returns null when idle, inactive, errored, or disconnected.
 */
export function describeCoordinatorActivity(
  coordinator: Pick<ProjectCoordinator, "status" | "activity"> | null | undefined,
  disconnected = false,
  locale: UiLocale = getUiLocale(),
): CoordinatorActivityBadge | null {
  if (disconnected || !coordinator) return null;
  const strings = getStrings(locale);
  if (coordinator.status === "starting") {
    return {
      status: "starting",
      tone: "active",
      label: strings.coordinatorActivity.starting,
      animated: true,
    };
  }
  if (coordinator.status === "running") {
    if (coordinator.activity?.kind === "tool") {
      if (coordinator.activity.testing) {
        return {
          status: "running",
          tone: "active",
          label: strings.coordinatorActivity.runningTests,
          animated: true,
        };
      }
      const toolLabel =
        formatToolKindLabel(coordinator.activity.toolKind, strings) ?? strings.toolKinds.other;
      return {
        status: "running",
        tone: "active",
        label: strings.coordinatorActivity.usingTool(toolLabel),
        animated: true,
      };
    }
    return {
      status: "running",
      tone: "active",
      label: strings.coordinatorActivity.thinking,
      animated: true,
    };
  }
  if (coordinator.status === "awaiting_approval") {
    return {
      status: "awaiting_approval",
      tone: "warning",
      label: strings.coordinatorActivity.awaitingApproval,
      animated: false,
    };
  }
  return null;
}

export type CoordinatorInactiveNotice = {
  status: "closed" | "interrupted";
  tone: "muted" | "warning";
  headerStatus: string;
  headerTitle: string;
  conversationNotice: string;
};

/**
 * Describe a disconnected/restarted coordinator (`closed` or `interrupted`) in the UI locale.
 * Always produces localized copy rather than surfacing the server's raw English `detail`.
 * Returns null for live (`idle`, `running`, `starting`, `awaiting_approval`) or `error` coordinators.
 */
export function describeCoordinatorInactiveState(
  coordinator: Pick<ProjectCoordinator, "status" | "detail" | "errorCode"> | null | undefined,
  locale?: UiLocale,
  profileName?: string | null,
): CoordinatorInactiveNotice | null {
  if (!coordinator) return null;
  if (coordinator.status !== "closed" && coordinator.status !== "interrupted") {
    return null;
  }
  const s = getStrings(locale);
  // The next message is refused until the person confirms the changed profile.
  const next = coordinator.errorCode ? changedProfileSentence(profileName, locale) : s.coordinator.nextMessageStartsHint;
  if (coordinator.status === "interrupted") {
    return {
      status: "interrupted",
      tone: "warning",
      headerStatus: s.coordinator.notRunningStatus,
      headerTitle: `${s.coordinator.statusPrefix}: ${s.coordinator.interruptedStatus} — ${next}`,
      conversationNotice: coordinator.errorCode ? next : s.coordinator.interruptedNextMessageHint,
    };
  }
  return {
    status: "closed",
    tone: "muted",
    headerStatus: s.coordinator.notRunningStatus,
    headerTitle: `${s.coordinator.statusPrefix}: ${s.coordinator.notRunningStatus} — ${next}`,
    conversationNotice: next,
  };
}

/**
 * Resolve localized guidance for an AgentQuotaError from its structured code,
 * falling back to the legacy server hint when code is absent.
 */
export function formatQuotaHint(
  quota: Pick<AgentQuotaError, "hint" | "code">,
  locale: UiLocale = getUiLocale(),
): string {
  const s = getStrings(locale);
  if (
    quota.code === "choose_another_model" ||
    quota.hint === "Choose another model in the profile"
  ) {
    return s.coordinator.quotaHints.choose_another_model;
  }
  return quota.hint;
}

/** A limit's time to the minute, with the date on another day. A reset is rounded up, so it has happened by then. */
export function formatLimitTime(
  iso: string,
  { reset = false, locale = getUiLocale(), nowMs, timeZone }:
    { reset?: boolean; locale?: UiLocale; nowMs?: number; timeZone?: string } = {},
): string | null {
  const minute = 60_000;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const shown = new Date(reset ? Math.ceil(time / minute) * minute : time).toISOString();
  return formatTaskTimestamp(shown, { locale, nowMs, timeZone, strings: getStrings(locale) })?.replace(/:\d\d$/, "") ?? null;
}

export type CoordinatorAgentInfo = AgentCatalogEntry & {
  mcpSupported?: boolean;
};

export type CoordinatorProfileChoice = ProfileChoice & {
  compatible: boolean;
  incompatibleReason?: string;
};

export type SelectCoordinatorOutcome = "updated" | "confirmation_required" | "noop";

/**
 * Returns the success notice for a coordinator selection only when the server
 * actually updated the coordinator (never when confirmation is still required).
 */
export function resolveCoordinatorSuccessNotice(
  outcome: SelectCoordinatorOutcome | void,
  mode: "update" | "switch",
): string | null {
  if (outcome !== "updated") return null;
  return mode === "switch" ? "Coordinator provider switched." : "Coordinator updated.";
}

/**
 * Derives coordinator profile choices from profiles + agent registry,
 * disabling profiles whose backing agent is unavailable or lacks MCP support.
 */
export function deriveCoordinatorProfileChoices(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly CoordinatorAgentInfo[],
): readonly CoordinatorProfileChoice[] {
  const baseChoices = deriveProfileChoices(profiles, agents);
  const agentById = new Map(agents.map(agent => [agent.id, agent]));

  return baseChoices.map(choice => {
    const agent = agentById.get(choice.profile.agentId);
    if (!choice.available) {
      return {
        ...choice,
        compatible: false,
        incompatibleReason: choice.unavailableReason ?? STRINGS.coordinator.unavailableAgent,
      };
    }
    if (agent && agent.mcpSupported === false) {
      return {
        ...choice,
        compatible: false,
        incompatibleReason: STRINGS.coordinator.incompatibleMcp,
      };
    }
    return {
      ...choice,
      compatible: true,
    };
  });
}
