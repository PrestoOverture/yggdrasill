import { useRef, useSyncExternalStore, type ReactNode } from "react";
import {
  COORDINATOR_CONFIGURATION_CHANGED,
  type ConversationEntry,
  type ProjectConversation,
} from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  buildCoordinatorTrouble,
  changedProfileSentence,
  coordinatorReason,
  countHeldUserMessages,
  formatStartRefusal,
  type CoordinatorStartStore,
} from "../state/coordinator-trouble.js";
import { formatConfigurationChanges, formatNotConfirmed } from "../state/coordinator-confirm.js";
import {
  describeCoordinatorActivity,
  isCoordinatorActivityInLiveBar,
} from "../state/m8-coordinator.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";
import { useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";

const NO_STARTS: ReturnType<CoordinatorStartStore["snapshot"]> = new Map();
const noSubscription = () => () => {};
const noStarts = () => NO_STARTS;

/** The start button goes or moves with the state it changes, so the focus leaves it first, also on a second click. */
export function startFromNotice(
  focusTarget: string,
  confirming: boolean,
  start: () => void,
  doc: Pick<Document, "querySelector"> = document,
): void {
  doc.querySelector<HTMLElement>(focusTarget)?.focus();
  if (!confirming) start();
}

export type CoordinatorNoticeProps = {
  conversation: ProjectConversation | null | undefined;
  /** Conversation entries so held-after-Stop messages can refine the waiting notice. */
  entries?: readonly ConversationEntry[];
  /**
   * The conversation has two places: the `banner` above the transcript tells errors, the `note`
   * above the composer tells a waiting message. The Board rail tells both in one place.
   */
  placement: "banner" | "note" | "rail";
  disconnected?: boolean;
  /** Absent in views that cannot start anything. */
  store?: CoordinatorStartStore;
  onOpenAgentSettings: () => void;
  /** What takes the focus when the start button is used: the button does not stay. */
  focusTarget: string;
  /** Shown in this place when there is nothing to tell. */
  children?: ReactNode;
  locale?: UiLocale;
};

export function CoordinatorNotice({
  conversation,
  entries,
  placement,
  disconnected = false,
  store,
  onOpenAgentSettings,
  focusTarget,
  children = null,
  locale = getUiLocale(),
}: CoordinatorNoticeProps) {
  const strings = getStrings(locale);
  const text = strings.coordinatorTrouble;
  const starts = useSyncExternalStore(
    store?.subscribe ?? noSubscription, store?.snapshot ?? noStarts, store?.snapshot ?? noStarts,
  );
  const confirm = useCoordinatorConfirm("notice");
  const trouble = buildCoordinatorTrouble(conversation);
  const heldCount = countHeldUserMessages(entries);
  // What a refused start is tied to, once the confirmation has changed the conversation.
  const signature = useRef("");
  signature.current = trouble?.signature ?? signature.current;
  // While disconnected the status is old news; only the quota banner stays, without its actions.
  const shown = trouble && (!disconnected || trouble.kind === "quota") &&
    (placement === "rail" || (placement === "note") === (trouble.kind === "waiting"))
    ? trouble : null;

  if (!shown) {
    if (placement === "rail" && !isCoordinatorActivityInLiveBar(conversation?.coordinator, disconnected)) {
      const activity = describeCoordinatorActivity(conversation?.coordinator, disconnected, locale);
      if (activity) {
        return (
          <div
            className="m8-coordinator-inactive-note coordinator-notice is-rail"
            role="status"
            data-coordinator-activity={activity.status}
          >
            <span
              className={`m8-tone-dot ${activity.animated ? "is-animated" : ""}`}
              data-tone={activity.tone}
              aria-hidden="true"
            />
            <span>{activity.label}</span>
          </div>
        );
      }
    }
    const coordinator = conversation?.coordinator;
    if (placement === "note" && !disconnected && coordinator?.errorCode &&
        (coordinator.status === "closed" || coordinator.status === "interrupted")) {
      // A refused draft already says all of this.
      if (confirm?.offered) return null;
      const changes = formatConfigurationChanges(coordinator.configurationChanges, locale);
      return (
        <div className="m8-coordinator-inactive-note coordinator-notice" role="status" data-coordinator-trouble="changed">
          <span className="m8-tone-dot" data-tone="warning" aria-hidden="true" />
          <span className="coordinator-notice-copy">
            <span>{changedProfileSentence(confirm?.profileName, locale)}</span>
            {changes && <span data-coordinator-changes>{changes}</span>}
            <span>{text.nextMessageConfirms}</span>
          </span>
        </div>
      );
    }
    if (
      (placement === "note" || placement === "rail") &&
      !disconnected &&
      heldCount > 0 &&
      coordinator &&
      (coordinator.status === "closed" || coordinator.status === "interrupted") &&
      !coordinator.errorCode
    ) {
      return (
        <div
          className={`m8-coordinator-inactive-note coordinator-notice is-${placement}`}
          role="status"
          data-coordinator-trouble="waiting"
          data-coordinator-held="true"
        >
          <span className="m8-tone-dot" data-tone="warning" aria-hidden="true" />
          <span className="coordinator-notice-copy">
            <span>{text.waitingHeld(heldCount)}</span>
          </span>
        </div>
      );
    }
    return <>{children}</>;
  }

  const projectId = conversation!.projectId;
  const state = starts.get(projectId);
  const starting = state?.status === "starting";
  const refusal = state?.status === "refused" && state.signature === shown.signature ? state : null;
  const confirming = confirm?.confirming ?? false;
  const changed = shown.changed || refusal?.code === COORDINATOR_CONFIGURATION_CHANGED || confirming;
  // A refused draft or request already offers the confirmation: here only the count is left.
  const countOnly = changed && !confirming && (confirm?.offered ?? false);
  const canStart = store && !disconnected && shown.waiting > 0 && !countOnly;
  const offersConfirm = Boolean(canStart && changed && confirm);
  const retry = canStart && (
    <button
      type="button"
      className="btn btn-sm btn-primary"
      data-coordinator-retry
      aria-disabled={starting || confirming || undefined}
      // A second press must not take the focus back from where the first click put it.
      onMouseDown={event => event.preventDefault()}
      onClick={() => startFromNotice(focusTarget, confirming, () => {
        if (offersConfirm) confirm!.run(() => store.start(projectId, () => signature.current));
        else void store.start(projectId, shown.signature);
      })}
    >
      {starting ? text.starting
        : confirming ? text.confirming
        : offersConfirm ? text.confirmAndStart
        : shown.kind === "waiting" ? text.startNow : text.tryAgain}
    </button>
  );
  const changedSentence = !countOnly && changed && confirm && (
    offersConfirm ? text.confirmSend(confirm.profileName) : changedProfileSentence(confirm.profileName, locale)
  );
  const reason = coordinatorReason(shown, confirm?.profileName, locale);
  const changes = changedSentence &&
    formatConfigurationChanges(shown.changed ? shown.changes : confirm?.changes, locale);
  const settings = !countOnly && (
    <button
      type="button"
      className="btn btn-sm btn-subtle"
      onClick={onOpenAgentSettings}
    >
      {strings.agents.openAgentSettings}
    </button>
  );
  const failure = countOnly ? null : changed && confirm?.state?.status === "not_confirmed"
    ? formatNotConfirmed(confirm.state.reason, locale)
    // The sentence above already says why a start of a changed profile was refused.
    : refusal && !(changedSentence && refusal.code === COORDINATOR_CONFIGURATION_CHANGED)
      ? formatStartRefusal(refusal, locale)
      : null;
  const refused = failure && <span className="coordinator-notice-refusal" role="alert">{failure}</span>;

  if (shown.kind === "waiting") {
    const waitingText =
      heldCount > 0
        ? text.waitingHeld(Math.max(shown.waiting, heldCount))
        : text.waiting(shown.waiting);
    return (
      <div
        className={`m8-coordinator-inactive-note coordinator-notice is-${placement}`}
        role="status"
        data-coordinator-trouble="waiting"
        data-coordinator-held={heldCount > 0 ? "true" : undefined}
      >
        <span className="m8-tone-dot" data-tone="warning" aria-hidden="true" />
        <span className="coordinator-notice-copy">
          <span>{waitingText}</span>
          {changedSentence && <span>{changedSentence}</span>}
          {changes && <span data-coordinator-changes>{changes}</span>}
          {refused}
        </span>
        {retry}
        {(refusal || changed) && settings}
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
        {shown.quota && <AgentQuotaHint {...shown.quota} locale={locale} />}
        {countOnly ? null : changedSentence ? <span>{changedSentence}</span>
          : reason && <span>{reason}</span>}
        {changes && <span data-coordinator-changes>{changes}</span>}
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
