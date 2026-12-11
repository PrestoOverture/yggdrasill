import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { STRINGS } from "../i18n/strings.js";
import {
  createFallbackAddProjectDialogController,
  createInitialFallbackAddProjectDialogState,
  type FallbackAddProjectDialogController,
  type FallbackAddProjectDialogState,
} from "../state/add-project.js";

export type AddProjectDialogViewProps = {
  state: FallbackAddProjectDialogState;
  onPathChange: (path: string) => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
};

export function AddProjectDialogView({
  state,
  onPathChange,
  onSubmit,
  onClose,
}: AddProjectDialogViewProps) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-project-title">
        <div className="modal-header">
          <div>
            <h2 id="add-project-title">{STRINGS.addProject.title}</h2>
            <p className="modal-subtitle">{STRINGS.addProject.subtitle}</p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label={STRINGS.addProject.closeDialog}
          >
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="project-path-input">{STRINGS.addProject.pathLabel}</label>
            <input
              id="project-path-input"
              type="text"
              className="input"
              value={state.path}
              onChange={event => onPathChange(event.target.value)}
              placeholder={STRINGS.addProject.pathPlaceholder}
              autoFocus
            />
          </div>

          {state.error && (
            <div className="inline-error" role="alert">
              {state.error}
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-subtle" onClick={onClose}>
              {STRINGS.addProject.cancel}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!state.path.trim() || state.submitting}
            >
              {state.submitting ? STRINGS.addProject.adding : STRINGS.addProject.submit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export type AddProjectDialogProps = {
  onAdd: (path: string) => Promise<void>;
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
      onAdd: path => onAddRef.current(path),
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
    void controllerRef.current?.submit();
  }, []);

  return (
    <AddProjectDialogView
      state={state}
      onPathChange={handlePathChange}
      onSubmit={handleSubmit}
      onClose={handleClose}
    />
  );
}
