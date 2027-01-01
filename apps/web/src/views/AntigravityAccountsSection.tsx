import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Profile, ProfileCheckResult, PublicProfile } from "@ygg/protocol";
import { STRINGS, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import {
  getAgentProfileStatusLabel,
  type AgentProfileEntry,
  type AgentRowStatus,
} from "../state/agent-settings.js";
import {
  ANTIGRAVITY_AGENT_ID,
  IDLE_ACCOUNT_SIGN_IN_STATE,
  collectAntigravityAccountProfiles,
  createAntigravitySignInController,
  createInitialAntigravityAccountsState,
  formatAccountModelSummary,
  formatSignInExpiry,
  isAntigravityAccountSignedIn,
  isSafeGoogleSignInUrl,
  isSignInRunning,
  localizeSignInError,
  localizeSignInFailureReason,
  type AccountSignInEntryState,
  type AntigravityAccountsState,
  type AntigravitySignInApi,
  type AntigravitySignInController,
} from "../state/antigravity-accounts.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import { useUiLocale } from "./LanguageSwitcher.js";

type FocusTarget =
  | { kind: "add_button" }
  | { kind: "add_input" }
  | { kind: "sign_in"; profileId: string }
  | { kind: "google_link"; profileId: string }
  | { kind: "code_input"; profileId: string }
  | { kind: "cancel_sign_in"; profileId: string }
  | { kind: "done_btn"; profileId: string }
  | { kind: "sign_out"; profileId: string }
  | { kind: "delete"; profileId: string }
  | { kind: "confirm_btn"; profileId: string };

function AccountStatusPill({ status }: { status: AgentRowStatus }) {
  const label = getAgentProfileStatusLabel(status);
  const toneClass =
    status === "logged_in"
      ? "is-positive"
      : status === "unverified"
        ? "is-warning"
        : status === "checking"
          ? "is-checking"
          : "is-muted";
  return (
    <span className={`m8-agent-pill ${toneClass}`} data-agent-status={status}>
      {status === "checking" && <span className="m8-agent-spinner" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export type AntigravityAccountsSectionProps = {
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  entriesByProfileId: ReadonlyMap<string, AgentProfileEntry>;
  checksByProfileId: ReadonlyMap<string, ProfileCheckResult>;
  initialSignInStates?: ReadonlyMap<string, AccountSignInEntryState>;
  signInApi?: AntigravitySignInApi;
  onAddAccount?: (name: string) => Promise<Profile | PublicProfile>;
  onRefreshAfterAuthChange?: (profileId: string) => Promise<void> | void;
};

export function AntigravityAccountsSection({
  profiles,
  agents,
  entriesByProfileId,
  checksByProfileId,
  initialSignInStates,
  signInApi,
  onAddAccount,
  onRefreshAfterAuthChange,
}: AntigravityAccountsSectionProps) {
  const uiLocale = useUiLocale();
  const localeRef = useRef(uiLocale);
  localeRef.current = uiLocale;

  const antigravityAgent = useMemo(
    () => agents.find(agent => agent.id === ANTIGRAVITY_AGENT_ID),
    [agents],
  );
  const { builtIn, accounts } = useMemo(
    () => collectAntigravityAccountProfiles(profiles),
    [profiles],
  );

  const antigravityInstalled = antigravityAgent ? antigravityAgent.available : builtIn !== null;
  const shouldRender =
    antigravityAgent?.available === true ||
    accounts.length > 0 ||
    (builtIn !== null && antigravityAgent?.available !== false);

  const [accountsState, setAccountsState] = useState<AntigravityAccountsState>(() =>
    createInitialAntigravityAccountsState(initialSignInStates),
  );
  // Secrets (code drafts) live strictly in component memory and are emptied on send.
  const [codeDrafts, setCodeDrafts] = useState<Readonly<Record<string, string>>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [newAccountName, setNewAccountName] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const controllerRef = useRef<AntigravitySignInController | null>(null);
  const signInApiRef = useRef(signInApi);
  signInApiRef.current = signInApi;
  const onRefreshRef = useRef(onRefreshAfterAuthChange);
  onRefreshRef.current = onRefreshAfterAuthChange;

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const signInBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const googleLinkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const codeInputRefs = useRef(new Map<string, HTMLInputElement>());
  const cancelBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const doneBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const signOutBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const deleteBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const confirmBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusRef = useRef<FocusTarget | null>(null);
  const requestFocus = (target: FocusTarget) => {
    pendingFocusRef.current = target;
    setFocusTick(t => t + 1);
  };

  const hasSignInApi = Boolean(signInApi);

  useEffect(() => {
    if (!hasSignInApi) return;
    const controller = createAntigravitySignInController({
      api: {
        getProfileSignIn: id => signInApiRef.current!.getProfileSignIn(id),
        startProfileSignIn: id => signInApiRef.current!.startProfileSignIn(id),
        answerProfileSignIn: (id, payload) => signInApiRef.current!.answerProfileSignIn(id, payload),
        cancelProfileSignIn: id => signInApiRef.current!.cancelProfileSignIn(id),
        signOutProfile: id => signInApiRef.current!.signOutProfile(id),
        deleteProfile: id => signInApiRef.current!.deleteProfile(id),
      },
      initialEntries: initialSignInStates,
      getLocale: () => localeRef.current,
      onStateChange: setAccountsState,
      onRefreshAfterAuthChange: profileId => onRefreshRef.current?.(profileId),
    });
    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      controller.dispose();
    };
  }, [hasSignInApi]);

  useEffect(() => {
    if (!shouldRender) return;
    void controllerRef.current?.syncProfiles(profiles);
  }, [profiles, shouldRender]);

  // Apply queued keyboard focus transition once the target element is mounted.
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    let element: HTMLElement | null = null;
    switch (target.kind) {
      case "add_button":
        element = addButtonRef.current;
        break;
      case "add_input":
        element = addInputRef.current;
        break;
      case "sign_in":
        element = signInBtnRefs.current.get(target.profileId) ?? null;
        break;
      case "google_link":
        element = googleLinkRefs.current.get(target.profileId) ?? null;
        break;
      case "code_input":
        element = codeInputRefs.current.get(target.profileId) ?? null;
        break;
      case "cancel_sign_in":
        element = cancelBtnRefs.current.get(target.profileId) ?? null;
        break;
      case "done_btn":
        element = doneBtnRefs.current.get(target.profileId) ?? null;
        break;
      case "sign_out":
        element = signOutBtnRefs.current.get(target.profileId) ?? null;
        break;
      case "delete":
        element = deleteBtnRefs.current.get(target.profileId) ?? null;
        break;
      case "confirm_btn":
        element = confirmBtnRefs.current.get(target.profileId) ?? null;
        break;
    }
    if (element && element.isConnected && !(element as HTMLButtonElement).disabled) {
      pendingFocusRef.current = null;
      element.focus();
    }
  }, [accountsState, addOpen, profiles, focusTick]);

  if (!shouldRender) return null;

  const s = STRINGS.agents.antigravityAccounts;

  function openAddAccount() {
    setAddOpen(true);
    setNewAccountName("");
    setAddError(null);
    requestFocus({ kind: "add_input" });
  }

  function closeAddAccount() {
    setAddOpen(false);
    setNewAccountName("");
    setAddError(null);
    requestFocus({ kind: "add_button" });
  }

  async function handleAddAccount() {
    if (!onAddAccount || addingAccount) return;
    const trimmed = newAccountName.trim();
    if (!trimmed) {
      setAddError(s.addAccountNameRequired);
      requestFocus({ kind: "add_input" });
      addInputRef.current?.focus();
      return;
    }
    setAddingAccount(true);
    setAddError(null);
    try {
      const created = await onAddAccount(trimmed);
      setAddOpen(false);
      setNewAccountName("");
      requestFocus({ kind: "sign_in", profileId: created.id });
    } catch (err) {
      setAddError(
        err instanceof Error
          ? localizeDraftServerMessage(err.message, uiLocale)
          : s.addAccountFailed,
      );
      requestFocus({ kind: "add_input" });
    } finally {
      setAddingAccount(false);
    }
  }

  function handleAddInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      void handleAddAccount();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAddAccount();
    }
  }

  async function handleStartSignIn(profileId: string) {
    const controller = controllerRef.current;
    if (!controller) return;
    setCodeDrafts(prev => (profileId in prev ? { ...prev, [profileId]: "" } : prev));
    requestFocus({ kind: "cancel_sign_in", profileId });
    const result = await controller.startSignIn(profileId);
    if (result.ok && result.signIn.state === "waiting") {
      requestFocus({ kind: "google_link", profileId });
    } else if (result.ok && result.signIn.state === "succeeded") {
      requestFocus({ kind: "done_btn", profileId });
    } else if (!result.ok || result.signIn.state === "failed") {
      requestFocus({ kind: "sign_in", profileId });
    }
  }

  async function handleSubmitCode(profileId: string) {
    const controller = controllerRef.current;
    if (!controller) return;
    const rawCode = codeDrafts[profileId] ?? "";
    if (!rawCode.trim()) return;
    // Clear the secret code field immediately before sending.
    setCodeDrafts(prev => ({ ...prev, [profileId]: "" }));
    requestFocus({ kind: "cancel_sign_in", profileId });

    const outcome = await controller.submitCode(profileId, rawCode);
    if (outcome.status === "invalid_code") {
      requestFocus({ kind: "code_input", profileId });
    } else if (outcome.status === "succeeded") {
      requestFocus({ kind: "done_btn", profileId });
    } else if (outcome.status === "failed") {
      requestFocus({ kind: "sign_in", profileId });
    } else if (outcome.status === "error") {
      requestFocus(
        outcome.code === "sign_in_not_waiting"
          ? { kind: "sign_in", profileId }
          : { kind: "code_input", profileId },
      );
    }
  }

  async function handleCancelSignIn(profileId: string) {
    const controller = controllerRef.current;
    if (!controller) return;
    setCodeDrafts(prev => (profileId in prev ? { ...prev, [profileId]: "" } : prev));
    requestFocus({ kind: "sign_in", profileId });
    await controller.cancelSignIn(profileId);
  }

  function handleDismissDone(profileId: string) {
    requestFocus({ kind: "sign_out", profileId });
    controllerRef.current?.dismissDone(profileId);
  }

  function handleRequestConfirm(profileId: string, action: "sign_out" | "delete") {
    requestFocus({ kind: "confirm_btn", profileId });
    controllerRef.current?.requestConfirm(profileId, action);
  }

  function handleDismissConfirm(profileId: string, action: "sign_out" | "delete") {
    requestFocus({
      kind: action === "sign_out" ? "sign_out" : "delete",
      profileId,
    });
    controllerRef.current?.dismissConfirm(profileId);
  }

  async function handleConfirmAction(profileId: string, action: "sign_out" | "delete") {
    const controller = controllerRef.current;
    if (!controller) return;
    if (action === "sign_out") {
      const res = await controller.confirmSignOut(profileId);
      requestFocus(res.ok ? { kind: "sign_in", profileId } : { kind: "sign_out", profileId });
    } else {
      const res = await controller.confirmDelete(profileId);
      requestFocus(res.ok ? { kind: "add_button" } : { kind: "delete", profileId });
    }
  }

  const builtInEntry = builtIn ? entriesByProfileId.get(builtIn.id) : undefined;

  return (
    <section
      className="m8-agents-mode-section m8-ag-accounts-section"
      data-antigravity-accounts="true"
      aria-labelledby="m8-ag-accounts-heading"
    >
      <div className="m8-agents-subsection-head">
        <h3 id="m8-ag-accounts-heading" className="m8-agents-mode-heading">
          {s.sectionHeading}
        </h3>
        <button
          ref={addButtonRef}
          type="button"
          className="btn btn-sm btn-subtle"
          data-action="add-antigravity-account"
          disabled={!onAddAccount || !antigravityInstalled || addOpen || addingAccount}
          onClick={openAddAccount}
        >
          + {s.addAccountButton}
        </button>
      </div>

      {addOpen && (
        <div className="m8-ag-add-box" data-add-account-form="true">
          <div className="m8-ag-add-row">
            <input
              ref={addInputRef}
              type="text"
              className="input m8-ag-name-input"
              aria-label={s.addAccountNameLabel}
              placeholder={s.addAccountNamePlaceholder}
              value={newAccountName}
              disabled={addingAccount}
              onChange={event => {
                setNewAccountName(event.target.value);
                if (addError) setAddError(null);
              }}
              onKeyDown={handleAddInputKeyDown}
            />
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-action="confirm-add-account"
              disabled={addingAccount}
              onClick={() => void handleAddAccount()}
            >
              {addingAccount ? s.addAccountAdding : s.addAccountSubmit}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              data-action="cancel-add-account"
              disabled={addingAccount}
              onClick={closeAddAccount}
            >
              {s.cancelButton}
            </button>
          </div>
          {addError && (
            <div className="inline-error m8-ag-inline-error" role="alert">
              {addError}
            </div>
          )}
        </div>
      )}

      <ul className="m8-ag-account-list">
        {builtIn && (
          <li
            className="m8-ag-account-row"
            data-antigravity-entry="builtin"
            data-profile-id={builtIn.id}
          >
            <div className="m8-ag-account-row-main">
              <div className="m8-ag-account-identity">
                <span className="m8-ag-account-name">
                  {builtInEntry?.displayName ?? antigravityAgent?.name ?? "Antigravity"}
                </span>
                <AccountStatusPill status={builtInEntry?.status ?? "checking"} />
              </div>
              <span className="m8-ag-account-meta">{s.builtInNote}</span>
            </div>
          </li>
        )}

        {accounts.map(profile => {
          const entryState =
            accountsState.byProfileId.get(profile.id) ?? IDLE_ACCOUNT_SIGN_IN_STATE;
          const profileEntry = entriesByProfileId.get(profile.id);
          const check = checksByProfileId.get(profile.id);
          const signedIn = isAntigravityAccountSignedIn(profile, check);
          const running =
            entryState.busy === "starting" || isSignInRunning(entryState.signIn);
          const showSteps = !signedIn && running;
          const showDone = signedIn && entryState.justSucceeded;
          const status: AgentRowStatus = signedIn
            ? (profileEntry?.status ?? "logged_in")
            : "signed_out";
          const codeDraft = codeDrafts[profile.id] ?? "";
          const modelSummary = formatAccountModelSummary(check);
          const expiryLabel =
            entryState.signIn.state === "starting" ||
            entryState.signIn.state === "waiting" ||
            entryState.signIn.state === "verifying"
              ? formatSignInExpiry(entryState.signIn.expiresAt, Date.now(), uiLocale)
              : null;
          const safeGoogleUrl =
            entryState.signIn.state === "waiting" &&
            isSafeGoogleSignInUrl(entryState.signIn.url)
              ? entryState.signIn.url
              : null;
          const displayError = entryState.errorCode
            ? s.errors[entryState.errorCode]
            : entryState.error === STRINGS_EN.agents.antigravityAccounts.invalidLinkError ||
                entryState.error === STRINGS_ZH.agents.antigravityAccounts.invalidLinkError
              ? s.invalidLinkError
              : entryState.error
                ? s.errors.fallback
                : null;

          return (
            <li
              key={profile.id}
              className="m8-ag-account-row"
              data-antigravity-entry="account"
              data-profile-id={profile.id}
              data-signed-in={signedIn ? "true" : "false"}
              data-sign-in-state={entryState.signIn.state}
            >
              <div className="m8-ag-account-row-main">
                <div className="m8-ag-account-identity">
                  <span className="m8-ag-account-name">{profile.name}</span>
                  <AccountStatusPill status={status} />
                </div>

                <div className="m8-ag-account-actions">
                  {!signedIn && !showSteps && !entryState.confirmAction && (
                    <>
                      <button
                        ref={el => {
                          if (el) signInBtnRefs.current.set(profile.id, el);
                          else signInBtnRefs.current.delete(profile.id);
                        }}
                        type="button"
                        className="btn btn-sm btn-primary"
                        data-action="sign-in"
                        disabled={!hasSignInApi || !antigravityInstalled || entryState.busy !== null}
                        onClick={() => void handleStartSignIn(profile.id)}
                      >
                        {entryState.busy === "starting" ? s.signingInButton : s.signInButton}
                      </button>
                      <button
                        ref={el => {
                          if (el) deleteBtnRefs.current.set(profile.id, el);
                          else deleteBtnRefs.current.delete(profile.id);
                        }}
                        type="button"
                        className="btn btn-sm btn-subtle"
                        data-action="delete-account"
                        disabled={!hasSignInApi || entryState.busy !== null}
                        onClick={() => handleRequestConfirm(profile.id, "delete")}
                      >
                        {entryState.busy === "deleting" ? s.deletingButton : s.deleteButton}
                      </button>
                    </>
                  )}

                  {signedIn && !entryState.confirmAction && (
                    <>
                      <button
                        ref={el => {
                          if (el) signOutBtnRefs.current.set(profile.id, el);
                          else signOutBtnRefs.current.delete(profile.id);
                        }}
                        type="button"
                        className="btn btn-sm btn-subtle"
                        data-action="sign-out"
                        disabled={!hasSignInApi || entryState.busy !== null}
                        onClick={() => handleRequestConfirm(profile.id, "sign_out")}
                      >
                        {entryState.busy === "signing_out" ? s.signingOutButton : s.signOutButton}
                      </button>
                      <button
                        ref={el => {
                          if (el) deleteBtnRefs.current.set(profile.id, el);
                          else deleteBtnRefs.current.delete(profile.id);
                        }}
                        type="button"
                        className="btn btn-sm btn-subtle m8-ag-delete-btn"
                        data-action="delete-account"
                        disabled={!hasSignInApi || entryState.busy !== null}
                        onClick={() => handleRequestConfirm(profile.id, "delete")}
                      >
                        {entryState.busy === "deleting" ? s.deletingButton : s.deleteButton}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {!signedIn && !showSteps && (
                <p className="m8-ag-account-note" data-signed-out-reason="true">
                  {s.signedOutReason}
                </p>
              )}

              {showSteps && (
                <div
                  className="m8-ag-signin-steps"
                  role="region"
                  aria-label={s.stepsAriaLabel(profile.name)}
                  data-sign-in-steps="true"
                  onKeyDown={event => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      void handleCancelSignIn(profile.id);
                    }
                  }}
                >
                  <div className="m8-ag-step">
                    <div className="m8-ag-step-head">
                      <span className="m8-ag-step-label">{s.step1Label}</span>
                      {expiryLabel && <span className="m8-ag-step-expiry">{expiryLabel}</span>}
                    </div>
                    {entryState.busy === "starting" || entryState.signIn.state === "starting" ? (
                      <div className="m8-ag-step-status" role="status">
                        <span className="m8-agent-spinner" aria-hidden="true" />
                        <span>{s.stepStarting}</span>
                      </div>
                    ) : safeGoogleUrl ? (
                      <a
                        ref={el => {
                          if (el) googleLinkRefs.current.set(profile.id, el);
                          else googleLinkRefs.current.delete(profile.id);
                        }}
                        className="btn btn-sm btn-primary m8-ag-google-link"
                        href={safeGoogleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-sign-in-link="true"
                      >
                        {s.openGoogleLink}
                      </a>
                    ) : entryState.signIn.state === "waiting" ? (
                      <div className="inline-error m8-ag-inline-error" role="alert">
                        {s.invalidLinkError}
                      </div>
                    ) : null}
                  </div>

                  {(entryState.signIn.state === "waiting" ||
                    entryState.signIn.state === "verifying") && (
                    <div className="m8-ag-step">
                      <span className="m8-ag-step-label">{s.step2Label}</span>
                      {entryState.signIn.state === "waiting" ? (
                        <div className="m8-ag-code-row">
                          <input
                            ref={el => {
                              if (el) codeInputRefs.current.set(profile.id, el);
                              else codeInputRefs.current.delete(profile.id);
                            }}
                            type="text"
                            className="input m8-ag-code-input"
                            autoComplete="off"
                            spellCheck={false}
                            aria-label={s.codeAriaLabel}
                            placeholder={s.codePlaceholder}
                            value={codeDraft}
                            disabled={entryState.busy !== null}
                            onChange={event => {
                              const next = event.target.value;
                              setCodeDrafts(prev => ({ ...prev, [profile.id]: next }));
                            }}
                            onKeyDown={event => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                event.stopPropagation();
                                void handleSubmitCode(profile.id);
                              } else if (event.key === "Escape") {
                                event.preventDefault();
                                event.stopPropagation();
                                void handleCancelSignIn(profile.id);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            data-action="submit-sign-in-code"
                            disabled={!codeDraft.trim() || entryState.busy !== null}
                            onClick={() => void handleSubmitCode(profile.id)}
                          >
                            {s.submitCodeButton}
                          </button>
                        </div>
                      ) : (
                        <div className="m8-ag-step-status" role="status" data-sign-in-verifying="true">
                          <span className="m8-agent-spinner" aria-hidden="true" />
                          <span>{s.verifyingLabel}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {displayError && (
                    <div
                      className="inline-error m8-ag-inline-error"
                      role="alert"
                      data-sign-in-error={entryState.errorCode ?? "error"}
                    >
                      {displayError}
                    </div>
                  )}

                  <div className="m8-ag-steps-footer">
                    <button
                      ref={el => {
                        if (el) cancelBtnRefs.current.set(profile.id, el);
                        else cancelBtnRefs.current.delete(profile.id);
                      }}
                      type="button"
                      className="btn btn-sm btn-subtle"
                      data-action="cancel-sign-in"
                      disabled={entryState.busy === "cancelling"}
                      onClick={() => void handleCancelSignIn(profile.id)}
                    >
                      {s.cancelButton}
                    </button>
                  </div>
                </div>
              )}

              {showDone && (
                <div className="m8-ag-signin-done" role="status" data-sign-in-done="true">
                  <div className="m8-ag-signin-done-copy">
                    <strong>{s.step3DoneTitle}</strong>
                    <span className="m8-ag-account-meta">
                      {modelSummary ? s.step3ModelsLabel(modelSummary) : s.step3LoadingModels}
                    </span>
                  </div>
                  <button
                    ref={el => {
                      if (el) doneBtnRefs.current.set(profile.id, el);
                      else doneBtnRefs.current.delete(profile.id);
                    }}
                    type="button"
                    className="btn btn-sm btn-subtle"
                    data-action="dismiss-sign-in-done"
                    onClick={() => handleDismissDone(profile.id)}
                  >
                    {s.dismissDoneButton}
                  </button>
                </div>
              )}

              {!signedIn && entryState.signIn.state === "failed" && (
                <div
                  className="inline-error m8-ag-inline-error"
                  role="alert"
                  data-sign-in-failure={entryState.signIn.reason}
                >
                  {localizeSignInFailureReason(entryState.signIn.reason, uiLocale)}
                </div>
              )}

              {!showSteps && displayError && (
                <div
                  className="inline-error m8-ag-inline-error"
                  role="alert"
                  data-sign-in-error={entryState.errorCode ?? "error"}
                >
                  {displayError}
                </div>
              )}

              {entryState.confirmAction && (
                <div
                  className="m8-confirm-box m8-ag-confirm-box"
                  role="alertdialog"
                  data-account-confirm={entryState.confirmAction}
                  aria-label={
                    entryState.confirmAction === "sign_out"
                      ? s.confirmSignOutPrompt(profile.name)
                      : s.confirmDeletePrompt(profile.name)
                  }
                  onKeyDown={event => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      handleDismissConfirm(profile.id, entryState.confirmAction!);
                    }
                  }}
                >
                  <p className="m8-ag-confirm-text">
                    {entryState.confirmAction === "sign_out"
                      ? s.confirmSignOutPrompt(profile.name)
                      : s.confirmDeletePrompt(profile.name)}
                  </p>
                  <div className="m8-card-actions">
                    <button
                      ref={el => {
                        if (el) confirmBtnRefs.current.set(profile.id, el);
                        else confirmBtnRefs.current.delete(profile.id);
                      }}
                      type="button"
                      className={`btn btn-sm ${
                        entryState.confirmAction === "delete" ? "m8-btn-danger-solid" : "btn-primary"
                      }`}
                      data-action="confirm-account-action"
                      disabled={entryState.busy !== null}
                      onClick={() => void handleConfirmAction(profile.id, entryState.confirmAction!)}
                    >
                      {entryState.confirmAction === "sign_out"
                        ? s.signOutButton
                        : s.deleteButton}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      data-action="cancel-account-action"
                      disabled={entryState.busy !== null}
                      onClick={() => handleDismissConfirm(profile.id, entryState.confirmAction!)}
                    >
                      {s.cancelButton}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
