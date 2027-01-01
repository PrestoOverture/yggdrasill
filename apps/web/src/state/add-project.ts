import type { ProjectGitRequired } from "@ygg/protocol";
import { ApiClientError, type PickDirectoryResult } from "../api/client.js";
import { getStrings, getUiLocale, type StringsCatalog, type UiLocale } from "../i18n/strings.js";

export type AddProjectPhase = "idle" | "picking" | "adding";

export type AddProjectOptions = {
  initializeGit?: boolean;
  createFolder?: boolean;
};

export type PendingGitInitOffer = {
  path: string;
  code: ProjectGitRequired["code"];
};

export type AddProjectFlowState = {
  phase: AddProjectPhase;
  pickerSupported: boolean;
  fallbackDialogOpen: boolean;
  error: string | null;
  pendingGitInit?: PendingGitInitOffer;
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
      return state.pendingGitInit ? strings.addProject.gitInitCreating : strings.addProject.adding;
    case "idle":
      return null;
  }
}

export function localizeAddProjectServerMessage(
  message: string,
  locale: UiLocale = getUiLocale(),
): string {
  const trimmed = message.trim();
  if (!trimmed) return trimmed;
  if (locale === "en") return trimmed;
  const s = getStrings(locale).serverMessages;
  switch (trimmed) {
    case "Choose an absolute folder path.":
      return s.chooseAbsolutePath;
    case "Choose an existing folder.":
      return s.chooseExistingFolder;
    case "Choose a folder other than your home folder or its parents.":
      return s.homeFolderNotAllowed;
    case "This folder is inside a Git repository. Choose the repository root.":
      return s.insideGitRepository;
    case "Choose a Git checkout root.":
      return s.chooseGitCheckoutRoot;
    case "This folder has no Git repository.":
      return s.notGitRepository;
    case "Cannot initialize a linked .git directory.":
      return s.linkedGitNotAllowed;
    case "Choose a Git checkout on a branch.":
      return s.chooseGitBranch;
    case "This branch has no commits.":
      return s.noCommits;
    case "Cannot open this Git repository. Check the folder and its permissions.":
      return s.cannotOpenRepository;
    case "Folder picker is unavailable on this platform":
      return s.pickerUnavailable;
    case "Folder picker is already open":
      return s.pickerAlreadyOpen;
    case "Could not pick a folder":
      return s.pickerFailed;
    case "This folder doesn't exist yet.":
      return s.folderMissing;
    default: {
      const parentMissing =
        /^The folder [“"](.+)[”"] doesn't exist\. Create it first, or choose another place\.$/.exec(
          trimmed,
        );
      if (parentMissing?.[1]) {
        return getStrings(locale).serverMessageFormats.parentFolderMissing(parentMissing[1]);
      }
      return trimmed;
    }
  }
}

export function extractGitInitOffer(
  err: unknown,
  path: string,
): PendingGitInitOffer | null {
  if (
    err instanceof ApiClientError &&
    err.status === 400 &&
    (err.code === "not_git_repository" ||
      err.code === "no_commits" ||
      err.code === "folder_missing")
  ) {
    return { path, code: err.code };
  }
  return null;
}

export type GitInitOfferCopy = {
  title: string;
  body: string;
  filesNote: string;
  confirmLabel: string;
  declineLabel: string;
  busyLabel: string;
};

export function getGitInitOfferCopy(
  code: ProjectGitRequired["code"],
  strings: StringsCatalog = getStrings(),
): GitInitOfferCopy {
  if (code === "folder_missing") {
    return {
      title: strings.addProject.folderMissingTitle,
      body: strings.addProject.folderMissingBody,
      filesNote: strings.addProject.folderMissingNote,
      confirmLabel: strings.addProject.folderMissingCreate,
      declineLabel: strings.addProject.gitInitDecline,
      busyLabel: strings.addProject.gitInitCreating,
    };
  }
  if (code === "no_commits") {
    return {
      title: strings.addProject.gitInitFirstCommitTitle,
      body: strings.addProject.gitInitNoCommits,
      filesNote: strings.addProject.gitInitStagedSafe,
      confirmLabel: strings.addProject.gitInitCreateCommit,
      declineLabel: strings.addProject.gitInitDecline,
      busyLabel: strings.addProject.gitInitCreating,
    };
  }
  return {
    title: strings.addProject.gitInitTitle,
    body: strings.addProject.gitInitMissingRepo,
    filesNote: strings.addProject.gitInitFilesSafe,
    confirmLabel: strings.addProject.gitInitCreateRepo,
    declineLabel: strings.addProject.gitInitDecline,
    busyLabel: strings.addProject.gitInitCreating,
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

export function formatAddProjectError(
  err: unknown,
  strings: StringsCatalog = getStrings(),
  locale: UiLocale = getUiLocale(),
): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return localizeAddProjectServerMessage(err.message, locale);
  }
  return strings.addProject.addFailedFallback;
}

export function applyPickDirectoryOutcome(
  state: AddProjectFlowState,
  result: PickDirectoryResult,
  strings: StringsCatalog = getStrings(),
  locale: UiLocale = getUiLocale(),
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
          ? localizeAddProjectServerMessage(result.message, locale)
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
  onAdd: (path: string, options?: AddProjectOptions) => Promise<void>;
  onPickDirectory: () => Promise<PickDirectoryResult>;
  onStateChange: (state: AddProjectFlowState) => void;
  getStrings?: () => StringsCatalog;
  getLocale?: () => UiLocale;
  initialState?: AddProjectFlowState;
};

export type AddProjectFlowController = {
  getState: () => AddProjectFlowState;
  startAddProject: () => Promise<void>;
  acceptGitInit: () => Promise<void>;
  declineGitInit: () => void;
  dismissError: () => void;
  closeFallbackDialog: () => void;
  dispose: () => void;
};

function clearPendingGitInit(state: AddProjectFlowState): AddProjectFlowState {
  if (!("pendingGitInit" in state)) return state;
  const { pendingGitInit: _omitted, ...rest } = state;
  return rest;
}

export function createAddProjectFlowController(
  options: AddProjectFlowControllerOptions,
): AddProjectFlowController {
  let active = true;
  let state: AddProjectFlowState = options.initialState
    ? { ...options.initialState }
    : createInitialAddProjectFlowState();
  const resolveStrings = options.getStrings ?? getStrings;
  const resolveLocale = options.getLocale ?? getUiLocale;

  const updateState = (next: AddProjectFlowState) => {
    state = next;
    if (active) {
      options.onStateChange(state);
    }
  };

  const startAddProject = async (): Promise<void> => {
    if (!active || state.phase !== "idle" || state.fallbackDialogOpen || state.pendingGitInit) {
      return;
    }

    if (!state.pickerSupported) {
      updateState({
        ...clearPendingGitInit(state),
        fallbackDialogOpen: true,
        error: null,
      });
      return;
    }

    updateState({
      ...clearPendingGitInit(state),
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

    const afterPick = applyPickDirectoryOutcome(state, result, resolveStrings(), resolveLocale());
    updateState(afterPick);

    if (result.status !== "picked") return;

    try {
      await options.onAdd(result.path);
      if (!active) return;
      updateState({
        ...clearPendingGitInit(state),
        phase: "idle",
        error: null,
      });
    } catch (err) {
      if (!active) return;
      const offer = extractGitInitOffer(err, result.path);
      if (offer) {
        updateState({
          ...state,
          phase: "idle",
          error: null,
          pendingGitInit: offer,
        });
        return;
      }
      updateState({
        ...clearPendingGitInit(state),
        phase: "idle",
        error: formatAddProjectError(err, resolveStrings(), resolveLocale()),
      });
    }
  };

  const acceptGitInit = async (): Promise<void> => {
    if (!active || !state.pendingGitInit || state.phase !== "idle") return;
    const offer = state.pendingGitInit;
    updateState({
      ...state,
      phase: "adding",
      error: null,
    });

    try {
      await options.onAdd(
        offer.path,
        offer.code === "folder_missing" ? { createFolder: true } : { initializeGit: true },
      );
      if (!active) return;
      updateState({
        ...clearPendingGitInit(state),
        phase: "idle",
        error: null,
      });
    } catch (err) {
      if (!active) return;
      updateState({
        ...clearPendingGitInit(state),
        phase: "idle",
        error: formatAddProjectError(err, resolveStrings(), resolveLocale()),
      });
    }
  };

  const declineGitInit = () => {
    if (!active || !state.pendingGitInit || state.phase !== "idle") return;
    updateState({
      ...clearPendingGitInit(state),
      error: null,
    });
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
    acceptGitInit,
    declineGitInit,
    dismissError,
    closeFallbackDialog,
    dispose,
  };
}

export type FallbackAddProjectDialogState = {
  path: string;
  submitting: boolean;
  error: string | null;
  offer: PendingGitInitOffer | null;
};

export function createInitialFallbackAddProjectDialogState(): FallbackAddProjectDialogState {
  return {
    path: "",
    submitting: false,
    error: null,
    offer: null,
  };
}

export type FallbackAddProjectDialogControllerOptions = {
  onAdd: (path: string, options?: AddProjectOptions) => Promise<void>;
  onClose: () => void;
  onStateChange: (state: FallbackAddProjectDialogState) => void;
  getStrings?: () => StringsCatalog;
  getLocale?: () => UiLocale;
  initialState?: FallbackAddProjectDialogState;
};

export type FallbackAddProjectDialogController = {
  getState: () => FallbackAddProjectDialogState;
  setPath: (path: string) => void;
  submit: () => Promise<void>;
  acceptOffer: () => Promise<void>;
  declineOffer: () => void;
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
  const resolveLocale = options.getLocale ?? getUiLocale;

  const updateState = (next: FallbackAddProjectDialogState) => {
    state = next;
    if (active) {
      options.onStateChange(state);
    }
  };

  const setPath = (path: string) => {
    if (!active || state.submitting) return;
    const clearOffer = state.offer !== null && path.trim() !== state.offer.path;
    updateState({
      ...state,
      path,
      ...(clearOffer ? { offer: null, error: null } : {}),
    });
  };

  const submit = async (): Promise<void> => {
    const trimmed = state.path.trim();
    if (!active || !trimmed || state.submitting) return;
    updateState({ ...state, submitting: true, error: null, offer: null });

    try {
      await options.onAdd(trimmed);
      if (!active) return;
      active = false;
      options.onClose();
    } catch (err) {
      if (!active) return;
      const offer = extractGitInitOffer(err, trimmed);
      if (offer) {
        updateState({
          ...state,
          submitting: false,
          error: null,
          offer,
        });
        return;
      }
      updateState({
        ...state,
        submitting: false,
        offer: null,
        error: formatAddProjectError(err, resolveStrings(), resolveLocale()),
      });
    }
  };

  const acceptOffer = async (): Promise<void> => {
    if (!active || !state.offer || state.submitting) return;
    const offer = state.offer;
    updateState({ ...state, submitting: true, error: null });

    try {
      await options.onAdd(
        offer.path,
        offer.code === "folder_missing" ? { createFolder: true } : { initializeGit: true },
      );
      if (!active) return;
      active = false;
      options.onClose();
    } catch (err) {
      if (!active) return;
      updateState({
        ...state,
        submitting: false,
        offer: null,
        error: formatAddProjectError(err, resolveStrings(), resolveLocale()),
      });
    }
  };

  const declineOffer = () => {
    if (!active || state.submitting) return;
    active = false;
    options.onClose();
  };

  const close = () => {
    if (!active || state.submitting) return;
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
    acceptOffer,
    declineOffer,
    close,
    dispose,
  };
}
