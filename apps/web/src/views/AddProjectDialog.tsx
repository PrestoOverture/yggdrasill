import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import type { PickDirectoryResult } from "../api/client.js";
import { STRINGS } from "../i18n/strings.js";
import {
  createAddProjectController,
  createInitialAddProjectState,
  type AddProjectController,
  type AddProjectState,
} from "../state/add-project.js";

export type AddProjectDialogViewProps = {
  state: AddProjectState;
  submitButtonRef?: RefObject<HTMLButtonElement | null>;
  onPathChange: (path: string) => void;
  onPickDirectory: () => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
};

export function AddProjectDialogView({
  state,
  submitButtonRef,
  onPathChange,
  onPickDirectory,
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
            <div className="path-picker-row">
              <input
                id="project-path-input"
                type="text"
                className="input"
                value={state.path}
                onChange={event => onPathChange(event.target.value)}
                placeholder={STRINGS.addProject.pathPlaceholder}
                autoFocus
              />
              {state.pickerSupported && (
                <button
                  type="button"
                  className="btn btn-subtle path-picker-btn"
                  disabled={state.picking || state.submitting}
                  aria-busy={state.picking || undefined}
                  onClick={onPickDirectory}
                >
                  {state.picking
                    ? STRINGS.addProject.waitingForChooser
                    : STRINGS.addProject.chooseFolder}
                </button>
              )}
            </div>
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
              ref={submitButtonRef}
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
  onPickDirectory: () => Promise<PickDirectoryResult>;
  onClose: () => void;
};

export function AddProjectDialog({
  onAdd,
  onPickDirectory,
  onClose,
}: AddProjectDialogProps) {
  const [state, setState] = useState<AddProjectState>(createInitialAddProjectState);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const onPickDirectoryRef = useRef(onPickDirectory);
  onPickDirectoryRef.current = onPickDirectory;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const controllerRef = useRef<AddProjectController | null>(null);

  useEffect(() => {
    const controller = createAddProjectController({
      onAdd: path => onAddRef.current(path),
      onPickDirectory: () => onPickDirectoryRef.current(),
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

  useEffect(() => {
    if (state.focusSubmitSeq > 0) {
      submitButtonRef.current?.focus();
    }
  }, [state.focusSubmitSeq]);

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

  const handlePickDirectory = useCallback(() => {
    void controllerRef.current?.pickDirectory();
  }, []);

  const handleSubmit = useCallback((event: FormEvent) => {
    event.preventDefault();
    void controllerRef.current?.submit();
  }, []);

  return (
    <AddProjectDialogView
      state={state}
      submitButtonRef={submitButtonRef}
      onPathChange={handlePathChange}
      onPickDirectory={handlePickDirectory}
      onSubmit={handleSubmit}
      onClose={handleClose}
    />
  );
}
