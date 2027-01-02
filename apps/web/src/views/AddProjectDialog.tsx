import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getStrings } from "../i18n/strings.js";
import {
  createFallbackAddProjectDialogController,
  createInitialFallbackAddProjectDialogState,
  getGitInitOfferCopy,
  type AddProjectOptions,
  type FallbackAddProjectDialogController,
  type FallbackAddProjectDialogState,
  type PendingGitInitOffer,
} from "../state/add-project.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import { AFTER_ADD_PROJECT } from "../state/focus.js";
import { useDialogFocus } from "./useDialogFocus.js";

export type AddProjectDialogViewProps = {
  state: FallbackAddProjectDialogState;
  onPathChange: (path: string) => void;
  onSubmit: (event: FormEvent) => void;
  onAcceptOffer?: () => void;
  onDeclineOffer?: () => void;
  onClose: () => void;
};

export function AddProjectDialogView({
  state,
  onPathChange,
  onSubmit,
  onAcceptOffer,
  onDeclineOffer,
  onClose,
}: AddProjectDialogViewProps) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  const offerCopy = state.offer ? getGitInitOfferCopy(state.offer.code, strings) : null;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, { fallbacks: AFTER_ADD_PROJECT });

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!state.submitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-project-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <h2 id="add-project-title">{strings.addProject.title}</h2>
            <p className="modal-subtitle">{strings.addProject.subtitle}</p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={state.submitting}
            aria-label={strings.addProject.closeDialog}
          >
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="project-path-input">{strings.addProject.pathLabel}</label>
            <input
              id="project-path-input"
              type="text"
              className="input"
              value={state.path}
              disabled={state.submitting}
              onChange={event => onPathChange(event.target.value)}
              placeholder={strings.addProject.pathPlaceholder}
              autoFocus
            />
          </div>

          {state.offer && offerCopy && (
            <div
              className="git-init-offer"
              role="status"
              data-git-init-offer={state.offer.code}
            >
              <p className="git-init-offer-body">{offerCopy.body}</p>
              <p className="git-init-offer-note">{offerCopy.filesNote}</p>
            </div>
          )}

          {state.error && (
            <div className="inline-error" role="alert">
              {state.error}
            </div>
          )}

          <div className="modal-footer">
            {state.offer && offerCopy ? (
              <>
                <button
                  type="button"
                  className="btn btn-subtle"
                  disabled={state.submitting}
                  onClick={onDeclineOffer ?? onClose}
                >
                  {offerCopy.declineLabel}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-git-init-accept={state.offer.code}
                  disabled={state.submitting}
                  aria-busy={state.submitting || undefined}
                  onClick={onAcceptOffer}
                >
                  {state.submitting ? offerCopy.busyLabel : offerCopy.confirmLabel}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-subtle"
                  disabled={state.submitting}
                  onClick={onClose}
                >
                  {strings.addProject.cancel}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!state.path.trim() || state.submitting}
                >
                  {state.submitting ? strings.addProject.adding : strings.addProject.submit}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

export type AddProjectDialogProps = {
  onAdd: (path: string, options?: AddProjectOptions) => Promise<void>;
  onClose: () => void;
};

export function AddProjectDialog({ onAdd, onClose }: AddProjectDialogProps) {
  const [state, setState] = useState<FallbackAddProjectDialogState>(
    createInitialFallbackAddProjectDialogState,
  );
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const controllerRef = useRef<FallbackAddProjectDialogController | null>(null);

  useEffect(() => {
    const controller = createFallbackAddProjectDialogController({
      onAdd: (path, options) => onAddRef.current(path, options),
      onClose: () => onCloseRef.current(),
      onStateChange: setState,
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.close();
    } else {
      onCloseRef.current();
    }
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") handleClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleClose]);

  const handlePathChange = useCallback((nextPath: string) => {
    controllerRef.current?.setPath(nextPath);
  }, []);

  const handleSubmit = useCallback((event: FormEvent) => {
    event.preventDefault();
    if (controllerRef.current?.getState().offer) return;
    void controllerRef.current?.submit();
  }, []);

  const handleAcceptOffer = useCallback(() => {
    void controllerRef.current?.acceptOffer();
  }, []);

  const handleDeclineOffer = useCallback(() => {
    controllerRef.current?.declineOffer();
  }, []);

  return (
    <AddProjectDialogView
      state={state}
      onPathChange={handlePathChange}
      onSubmit={handleSubmit}
      onAcceptOffer={handleAcceptOffer}
      onDeclineOffer={handleDeclineOffer}
      onClose={handleClose}
    />
  );
}

export type GitInitOfferDialogProps = {
  offer: PendingGitInitOffer;
  submitting: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export function GitInitOfferDialog({
  offer,
  submitting,
  onAccept,
  onDecline,
}: GitInitOfferDialogProps) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  const copy = getGitInitOfferCopy(offer.code, strings);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, { fallbacks: AFTER_ADD_PROJECT });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) onDecline();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onDecline, submitting]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!submitting) onDecline();
      }}
    >
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-init-offer-title"
        data-git-init-offer={offer.code}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <h2 id="git-init-offer-title">{copy.title}</h2>
            <p className="modal-subtitle">
              <code>{offer.path}</code>
            </p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onDecline}
            disabled={submitting}
            aria-label={strings.addProject.closeDialog}
          >
            ×
          </button>
        </div>

        <div className="modal-body">
          <div className="git-init-offer" role="status">
            <p className="git-init-offer-body">{copy.body}</p>
            <p className="git-init-offer-note">{copy.filesNote}</p>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-subtle"
              disabled={submitting}
              onClick={onDecline}
            >
              {copy.declineLabel}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-git-init-accept={offer.code}
              disabled={submitting}
              aria-busy={submitting || undefined}
              onClick={onAccept}
            >
              {submitting ? copy.busyLabel : copy.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
