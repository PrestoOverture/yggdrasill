import { ApiClientError, type PickDirectoryResult } from "../api/client.js";
import { getStrings, type StringsCatalog } from "../i18n/strings.js";

export type AddProjectState = {
  path: string;
  submitting: boolean;
  picking: boolean;
  pickerSupported: boolean;
  error: string | null;
  focusSubmitSeq: number;
};

export function createInitialAddProjectState(): AddProjectState {
  return {
    path: "",
    submitting: false,
    picking: false,
    pickerSupported: true,
    error: null,
    focusSubmitSeq: 0,
  };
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

export function applyPickDirectoryResult(
  state: AddProjectState,
  result: PickDirectoryResult,
  strings: StringsCatalog = getStrings(),
): AddProjectState {
  switch (result.status) {
    case "picked":
      return {
        ...state,
        path: result.path,
        picking: false,
        error: null,
        focusSubmitSeq: state.focusSubmitSeq + 1,
      };
    case "cancelled":
      return {
        ...state,
        picking: false,
      };
    case "unsupported":
      return {
        ...state,
        picking: false,
        pickerSupported: false,
      };
    case "already_open":
      return {
        ...state,
        picking: false,
        error: strings.addProject.chooserAlreadyOpen,
      };
    case "error": {
      const message =
        result.message && result.message.trim().length > 0
          ? result.message.trim()
          : strings.addProject.chooserFailedFallback;
      return {
        ...state,
        picking: false,
        error: message,
      };
    }
  }
}

export type AddProjectControllerOptions = {
  onAdd: (path: string) => Promise<void>;
  onPickDirectory: () => Promise<PickDirectoryResult>;
  onClose: () => void;
  onStateChange: (state: AddProjectState) => void;
  getStrings?: () => StringsCatalog;
  initialState?: AddProjectState;
};

export type AddProjectController = {
  getState: () => AddProjectState;
  setPath: (path: string) => void;
  pickDirectory: () => Promise<void>;
  submit: () => Promise<void>;
  close: () => void;
  dispose: () => void;
};

export function createAddProjectController(
  options: AddProjectControllerOptions,
): AddProjectController {
  let active = true;
  let state: AddProjectState = options.initialState
    ? { ...options.initialState }
    : createInitialAddProjectState();
  const resolveStrings = options.getStrings ?? getStrings;

  const updateState = (next: AddProjectState) => {
    state = next;
    if (active) {
      options.onStateChange(state);
    }
  };

  const setPath = (path: string) => {
    if (!active) return;
    updateState({ ...state, path });
  };

  const pickDirectory = async (): Promise<void> => {
    if (!active || state.picking || state.submitting || !state.pickerSupported) return;
    updateState({ ...state, picking: true });

    let result: PickDirectoryResult;
    try {
      result = await options.onPickDirectory();
    } catch (err) {
      result = normalizePickDirectoryError(err);
    }

    if (!active) return;
    updateState(applyPickDirectoryResult(state, result, resolveStrings()));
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
      const strings = resolveStrings();
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : strings.addProject.addFailedFallback;
      updateState({ ...state, submitting: false, error: message });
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
    pickDirectory,
    submit,
    close,
    dispose,
  };
}
