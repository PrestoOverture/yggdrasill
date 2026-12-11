import { ApiClientError, type PickDirectoryResult } from "../api/client.js";
import { getStrings, type StringsCatalog } from "../i18n/strings.js";

export type AddProjectPhase = "idle" | "picking" | "adding";

export type AddProjectFlowState = {
  phase: AddProjectPhase;
  pickerSupported: boolean;
  fallbackDialogOpen: boolean;
  error: string | null;
};

export function createInitialAddProjectFlowState(): AddProjectFlowState {
  return {
    phase: "idle",
    pickerSupported: true,
    fallbackDialogOpen: false,
    error: null,
  };
}

export function isAddProjectBusy(state: AddProjectFlowState): boolean {
  return state.phase !== "idle";
}

export function getAddProjectBusyLabel(
  state: AddProjectFlowState,
  strings: StringsCatalog = getStrings(),
): string | null {
  switch (state.phase) {
    case "picking":
      return strings.addProject.choosingFolder;
    case "adding":
      return strings.addProject.adding;
    case "idle":
      return null;
  }
}

export function normalizePickDirectoryError(err: unknown): PickDirectoryResult {
  if (err instanceof ApiClientError) {
    if (err.status === 501) {
      return { status: "unsupported", message: err.message };
    }
    if (err.status === 409) {
      return { status: "already_open", message: err.message };
    }
    return { status: "error", httpStatus: err.status, message: err.message };
  }
  return {
    status: "error",
    message: err instanceof Error && err.message.trim().length > 0 ? err.message : undefined,
  };
}

export function formatAddProjectError(
  err: unknown,
  strings: StringsCatalog = getStrings(),
): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return strings.addProject.addFailedFallback;
}

export function applyPickDirectoryOutcome(
  state: AddProjectFlowState,
  result: PickDirectoryResult,
  strings: StringsCatalog = getStrings(),
): AddProjectFlowState {
  switch (result.status) {
    case "picked":
      return {
        ...state,
        phase: "adding",
        error: null,
      };
    case "cancelled":
      return {
        ...state,
        phase: "idle",
        error: null,
      };
    case "unsupported":
      return {
        ...state,
        phase: "idle",
        pickerSupported: false,
        fallbackDialogOpen: true,
        error: null,
      };
    case "already_open":
      return {
        ...state,
        phase: "idle",
        error: strings.addProject.chooserAlreadyOpen,
      };
    case "error": {
      const message =
        result.message && result.message.trim().length > 0
          ? result.message.trim()
          : strings.addProject.chooserFailedFallback;
      return {
        ...state,
        phase: "idle",
        error: message,
      };
    }
  }
}

export type AddProjectFlowControllerOptions = {
  onAdd: (path: string) => Promise<void>;
  onPickDirectory: () => Promise<PickDirectoryResult>;
  onStateChange: (state: AddProjectFlowState) => void;
  getStrings?: () => StringsCatalog;
  initialState?: AddProjectFlowState;
};

export type AddProjectFlowController = {
  getState: () => AddProjectFlowState;
  startAddProject: () => Promise<void>;
  dismissError: () => void;
  closeFallbackDialog: () => void;
  dispose: () => void;
};

export function createAddProjectFlowController(
  options: AddProjectFlowControllerOptions,
): AddProjectFlowController {
  let active = true;
  let state: AddProjectFlowState = options.initialState
    ? { ...options.initialState }
    : createInitialAddProjectFlowState();
  const resolveStrings = options.getStrings ?? getStrings;

  const updateState = (next: AddProjectFlowState) => {
    state = next;
    if (active) {
      options.onStateChange(state);
    }
  };

  const startAddProject = async (): Promise<void> => {
    if (!active || state.phase !== "idle" || state.fallbackDialogOpen) return;

    if (!state.pickerSupported) {
      updateState({
        ...state,
        fallbackDialogOpen: true,
        error: null,
      });
      return;
    }

    updateState({
      ...state,
      phase: "picking",
      error: null,
    });

    let result: PickDirectoryResult;
    try {
      result = await options.onPickDirectory();
    } catch (err) {
      result = normalizePickDirectoryError(err);
    }

    if (!active) return;

    const afterPick = applyPickDirectoryOutcome(state, result, resolveStrings());
    updateState(afterPick);

    if (result.status !== "picked") return;

    try {
      await options.onAdd(result.path);
      if (!active) return;
      updateState({
        ...state,
        phase: "idle",
        error: null,
      });
    } catch (err) {
      if (!active) return;
      updateState({
        ...state,
        phase: "idle",
        error: formatAddProjectError(err, resolveStrings()),
      });
    }
  };

  const dismissError = () => {
    if (!active || state.error === null) return;
    updateState({
      ...state,
      error: null,
    });
  };

  const closeFallbackDialog = () => {
    if (!active || !state.fallbackDialogOpen) return;
    updateState({
      ...state,
      fallbackDialogOpen: false,
    });
  };

  const dispose = () => {
    active = false;
  };

  return {
    getState: () => state,
    startAddProject,
    dismissError,
    closeFallbackDialog,
    dispose,
  };
}

export type FallbackAddProjectDialogState = {
  path: string;
  submitting: boolean;
  error: string | null;
};

export function createInitialFallbackAddProjectDialogState(): FallbackAddProjectDialogState {
  return {
    path: "",
    submitting: false,
    error: null,
  };
}

export type FallbackAddProjectDialogControllerOptions = {
  onAdd: (path: string) => Promise<void>;
  onClose: () => void;
  onStateChange: (state: FallbackAddProjectDialogState) => void;
  getStrings?: () => StringsCatalog;
  initialState?: FallbackAddProjectDialogState;
};

export type FallbackAddProjectDialogController = {
  getState: () => FallbackAddProjectDialogState;
  setPath: (path: string) => void;
  submit: () => Promise<void>;
  close: () => void;
  dispose: () => void;
};

export function createFallbackAddProjectDialogController(
  options: FallbackAddProjectDialogControllerOptions,
): FallbackAddProjectDialogController {
  let active = true;
  let state: FallbackAddProjectDialogState = options.initialState
    ? { ...options.initialState }
    : createInitialFallbackAddProjectDialogState();
  const resolveStrings = options.getStrings ?? getStrings;

  const updateState = (next: FallbackAddProjectDialogState) => {
    state = next;
    if (active) {
      options.onStateChange(state);
    }
  };

  const setPath = (path: string) => {
    if (!active) return;
    updateState({ ...state, path });
  };

  const submit = async (): Promise<void> => {
    const trimmed = state.path.trim();
    if (!active || !trimmed || state.submitting) return;
    updateState({ ...state, submitting: true, error: null });

    try {
      await options.onAdd(trimmed);
      if (!active) return;
      active = false;
      options.onClose();
    } catch (err) {
      if (!active) return;
      updateState({
        ...state,
        submitting: false,
        error: formatAddProjectError(err, resolveStrings()),
      });
    }
  };

  const close = () => {
    if (!active) return;
    active = false;
    options.onClose();
  };

  const dispose = () => {
    active = false;
  };

  return {
    getState: () => state,
    setPath,
    submit,
    close,
    dispose,
  };
}
