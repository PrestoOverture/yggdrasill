import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { ProjectConversation } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { focusIfLost } from "../state/board-truth.js";
import {
  buildCoordinatorTrouble,
  formatStartRefusal,
  type CoordinatorStartStore,
} from "../state/coordinator-trouble.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";

const NO_STARTS: ReturnType<CoordinatorStartStore["snapshot"]> = new Map();
const noSubscription = () => () => {};
const noStarts = () => NO_STARTS;

export type CoordinatorNoticeProps = {
  conversation: ProjectConversation | null | undefined;
  /**
   * The conversation has two places: the `banner` above the transcript tells errors, the `note`
   * above the composer tells a waiting message. The Board rail tells both in one place.
   */
  placement: "banner" | "note" | "rail";
  disconnected?: boolean;
  /** Absent in views that cannot start anything. */
  store?: CoordinatorStartStore;
  onOpenAgentSettings: () => void;
  onOpenProfilesSettings?: () => void;
  /** Where the focus goes when the used button is gone. */
  focusFallback: string;
  /** Shown in this place when there is nothing to tell. */
  children?: ReactNode;
  locale?: UiLocale;
};

export function CoordinatorNotice({
  conversation,
  placement,
  disconnected = false,
  store,
  onOpenAgentSettings,
  onOpenProfilesSettings,
  focusFallback,
  children = null,
  locale = getUiLocale(),
}: CoordinatorNoticeProps) {
  const strings = getStrings(locale);
  const text = strings.coordinatorTrouble;
  const starts = useSyncExternalStore(
    store?.subscribe ?? noSubscription, store?.snapshot ?? noStarts, store?.snapshot ?? noStarts,
  );
  const trouble = buildCoordinatorTrouble(conversation);
  // While disconnected the status is old news; only the quota banner stays, without its actions.
  const shown = trouble && (!disconnected || trouble.kind === "quota") &&
    (placement === "rail" || (placement === "note") === (trouble.kind === "waiting"))
    ? trouble : null;

  const used = useRef(false);
  useEffect(() => {
    if (!used.current || document.querySelector(`[data-coordinator-retry="${placement}"]`)) return;
    used.current = false;
    focusIfLost(document, ["[data-coordinator-retry]", focusFallback]);
  });

  if (!shown) return <>{children}</>;

  const projectId = conversation!.projectId;
  const state = starts.get(projectId);
  const starting = state?.status === "starting";
  const refusal = state?.status === "refused" && state.signature === shown.signature ? state : null;
  const retry = store && !disconnected && shown.waiting > 0 && (
    <button
      type="button"
      className="btn btn-sm btn-primary"
      data-coordinator-retry={placement}
      aria-disabled={starting || undefined}
      onClick={() => {
        used.current = true;
        void store.start(projectId, shown.signature);
      }}
    >
      {starting ? text.starting : shown.kind === "waiting" ? text.startNow : text.tryAgain}
    </button>
  );
  const settings = (
    <button
      type="button"
      className="btn btn-sm btn-subtle"
      onClick={shown.kind === "quota" ? onOpenProfilesSettings ?? onOpenAgentSettings : onOpenAgentSettings}
    >
      {shown.kind === "quota" ? strings.coordinator.manageProfiles : strings.agents.openAgentSettings}
    </button>
  );
  const refused = refusal && (
    <span className="coordinator-notice-refusal" role="alert">{formatStartRefusal(refusal, locale)}</span>
  );

  if (shown.kind === "waiting") {
    return (
      <div
        className={`m8-coordinator-inactive-note coordinator-notice is-${placement}`}
        role="status"
        data-coordinator-trouble="waiting"
      >
        <span className="m8-tone-dot" data-tone="warning" aria-hidden="true" />
        <span className="coordinator-notice-copy">
          <span>{text.waiting(shown.waiting)}</span>
          {refused}
        </span>
        {retry}
        {refusal && settings}
      </div>
    );
  }

  return (
    <div
      className={`inline-error m8-sync-error-banner m8-quota-error-banner${
        placement === "rail" ? " coordinator-notice is-rail" : ""}`}
      role="alert"
      data-coordinator-trouble={shown.kind}
    >
      <div className="m8-quota-error-copy">
        <strong>{shown.quota ? strings.coordinator.quotaExhaustedTitle : text.notRunningTitle}</strong>
        {shown.quota ? <AgentQuotaHint {...shown.quota} /> : shown.reason && <span>{shown.reason}</span>}
        {shown.waiting > 0 && <span>{text.waiting(shown.waiting)}</span>}
        {refused}
      </div>
      <div className="coordinator-notice-actions">
        {retry}
        {!disconnected && settings}
      </div>
    </div>
  );
}
