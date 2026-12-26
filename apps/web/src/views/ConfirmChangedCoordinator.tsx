import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from "react";
import type { CoordinatorConfigurationChange, ProjectCoordinator } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { focusIfLost } from "../state/board-truth.js";
import {
  formatConfigurationChanges,
  formatNotConfirmed,
  type CoordinatorConfirmState,
  type CoordinatorConfirmStore,
} from "../state/coordinator-confirm.js";

export type CoordinatorConfirm = {
  store: CoordinatorConfirmStore;
  projectId: string;
  /** The coordinator's profile, as the person knows it. Never an endpoint or an environment value. */
  profileName: string;
  /** The project's coordinator as the conversation reports it. */
  coordinator?: ProjectCoordinator | null;
};

export const CoordinatorConfirmContext = createContext<CoordinatorConfirm | null>(null);

const NOTHING: ReturnType<CoordinatorConfirmStore["snapshot"]> = new Map();
const noSubscription = () => () => {};
const nothing = () => NOTHING;

export type CoordinatorConfirmControl = {
  profileName: string;
  state: CoordinatorConfirmState | undefined;
  confirming: boolean;
  /** What changed: from the conversation while it reports the change, or else from the latest refusal. */
  changes: readonly CoordinatorConfigurationChange[] | undefined;
  /** Some refused draft or request is on the screen with "Confirm and send". */
  offered: boolean;
  /** Confirms, then repeats the refused request. A repeat that fails says so itself. */
  run: (repeat: () => unknown) => void;
  clear: () => void;
};

/** The confirmation for one refused place. Null in views that cannot confirm. */
export function useCoordinatorConfirm(key: string): CoordinatorConfirmControl | null {
  const context = useContext(CoordinatorConfirmContext);
  const store = context?.store;
  useSyncExternalStore(
    store?.subscribe ?? noSubscription, store?.snapshot ?? nothing, store?.snapshot ?? nothing,
  );
  const isOffered = () => Boolean(context && context.store.offered(context.projectId));
  const offered = useSyncExternalStore(store?.subscribe ?? noSubscription, isOffered, isOffered);
  if (!context) return null;
  const { projectId, profileName, coordinator } = context;
  const state = context.store.get(projectId, key);
  return {
    profileName,
    state,
    confirming: state?.status === "confirming",
    changes: coordinator?.errorCode ? coordinator.configurationChanges : context.store.changes(projectId),
    offered,
    run: repeat => void context.store.run(projectId, key, repeat),
    clear: () => context.store.clear(projectId, key),
  };
}

/** Where the focus may go when a confirmation removed what had it. */
const FOCUS_FALLBACKS = [".m8-composer-box textarea", ".board-rail-title", ".board-back-link", "[data-board-filter]"];

/** Called once what was confirmed from is gone, so the focus does not stay on the page body. */
export function focusAfterConfirm(before: readonly string[] = []): void {
  setTimeout(() => focusIfLost(document, [...before, ...FOCUS_FALLBACKS]));
}

export type ConfirmChangedCoordinatorProps = {
  requestKey: string;
  /** Sends the refused request again. */
  repeat: () => unknown;
  onConfirmClick?: () => void;
  onOpenAgentSettings?: () => void;
  /** Tried before the usual places. */
  focusFallbacks?: readonly string[];
  className?: string;
  locale?: UiLocale;
};

export function ConfirmChangedCoordinator({
  requestKey, repeat, onConfirmClick, onOpenAgentSettings, focusFallbacks = [], className = "",
  locale = getUiLocale(),
}: ConfirmChangedCoordinatorProps) {
  const strings = getStrings(locale);
  const text = strings.coordinatorTrouble;
  const confirm = useCoordinatorConfirm(requestKey);
  const context = useContext(CoordinatorConfirmContext);
  useEffect(() => context?.store.offer(context.projectId), [context?.store, context?.projectId]);
  const button = useRef<HTMLButtonElement>(null);
  const used = useRef(false);
  const fallbacks = useRef(focusFallbacks);
  fallbacks.current = focusFallbacks;

  useEffect(() => {
    // The button that was refused may have been disabled by its own action.
    focusIfLost(document, ["[data-confirm-coordinator] [data-confirm-button]"]);
    return () => {
      if (used.current) focusAfterConfirm(fallbacks.current);
    };
  }, []);

  if (!confirm) {
    return <span className={`confirm-coordinator ${className}`} role="alert">{text.configurationChanged}</span>;
  }

  const changes = formatConfigurationChanges(confirm.changes, locale);
  return (
    <span className={`confirm-coordinator ${className}`} data-confirm-coordinator={requestKey}>
      <span className="confirm-coordinator-copy" role="alert">
        <span>{text.confirmSend(confirm.profileName)}</span>
        {changes && <span data-coordinator-changes>{changes}</span>}
        {confirm.state?.status === "not_confirmed" && (
          <span className="confirm-coordinator-failure">{formatNotConfirmed(confirm.state.reason, locale)}</span>
        )}
      </span>
      <span className="confirm-coordinator-actions">
        <button
          ref={button}
          type="button"
          className="btn btn-sm btn-primary"
          data-confirm-button
          aria-disabled={confirm.confirming || undefined}
          onClick={() => {
            if (confirm.confirming) return;
            used.current = true;
            onConfirmClick?.();
            confirm.run(repeat);
          }}
        >
          {confirm.confirming ? text.confirming : text.confirmAndSend}
        </button>
        {onOpenAgentSettings && (
          <button type="button" className="btn btn-sm btn-subtle" onClick={onOpenAgentSettings}>
            {strings.agents.openAgentSettings}
          </button>
        )}
      </span>
    </span>
  );
}
