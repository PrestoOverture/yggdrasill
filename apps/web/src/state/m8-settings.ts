import {
  acceptanceSettingsSchema,
  type AcceptanceSettings,
  DEFAULT_MAX_CONCURRENT_TASKS,
  DEFAULT_WORKER_AUTONOMY,
  type ProjectSettings,
  type UpdateProjectSettingsRequest,
  type WorkerAutonomy,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";

export const DEFAULT_AUTO_FALSIFY = false;

export type AcceptanceSettingsDraft = {
  image: string;
  setupCommands: string[];
  network: NonNullable<AcceptanceSettings["network"]>;
  cacheMounts: NonNullable<AcceptanceSettings["cacheMounts"]>;
};

export function createAcceptanceSettingsDraft(settings?: AcceptanceSettings): AcceptanceSettingsDraft {
  return {
    image: settings?.image ?? "",
    setupCommands: [...(settings?.setupCommands ?? [])],
    network: settings?.network ?? "bridge",
    cacheMounts: (settings?.cacheMounts ?? []).map(({ hostPath, containerPath }) => ({
      hostPath, containerPath,
    })),
  };
}

export type ProjectSettingsDraft = {
  acceptance?: AcceptanceSettingsDraft;
  instructions: string;
  decisions: string;
  maxConcurrentTasks: string;
  /** Optional: ProjectSettingsDialog saves workerAutonomy immediately and omits it from Save. */
  workerAutonomy?: WorkerAutonomy;
  autoFalsify?: boolean;
};

export type ProjectSettingsFormState = Omit<ProjectSettingsDraft, "autoFalsify" | "workerAutonomy"> & {
  /** Undefined while the settings aren't loaded. */
  workerAutonomy: WorkerAutonomy | undefined;
  autoFalsify: boolean;
  saving: boolean;
  error: string | null;
  notice: string | null;
};

export type ProjectSettingsSaveResult =
  | { ok: true; notice: string }
  | {
      ok: false;
      error: string;
      previousWorkerAutonomy: WorkerAutonomy;
      previousAutoFalsify?: boolean;
    };

/**
 * Resolves a project's effective worker autonomy setting, treating an omitted value as "ask".
 * Undefined while the settings aren't loaded: a new project is Autonomous, so no value may be assumed.
 */
export function resolveWorkerAutonomy(settings: Pick<ProjectSettings, "workerAutonomy">): WorkerAutonomy;
export function resolveWorkerAutonomy(
  settings: Pick<ProjectSettings, "workerAutonomy"> | null | undefined,
): WorkerAutonomy | undefined;
export function resolveWorkerAutonomy(
  settings: Pick<ProjectSettings, "workerAutonomy"> | null | undefined,
): WorkerAutonomy | undefined {
  return settings ? (settings.workerAutonomy ?? DEFAULT_WORKER_AUTONOMY) : undefined;
}

/**
 * Resolves a project's automatic revert falsification setting, treating an omitted value as disabled.
 */
export function resolveAutoFalsify(
  settings: Pick<ProjectSettings, "autoFalsify"> | null | undefined,
): boolean {
  return settings?.autoFalsify ?? DEFAULT_AUTO_FALSIFY;
}

/**
 * Returns true if the Project settings draft differs from the saved settings record.
 * `workerAutonomy` saves immediately on choice and is excluded from the Save dirty check.
 */
export function isProjectSettingsDraftDirty(
  current: ProjectSettings | null | undefined,
  draft: ProjectSettingsDraft,
): boolean {
  if (!current) return false;
  if (draft.instructions !== current.instructions) return true;
  if (draft.decisions !== current.decisions) return true;
  if (draft.maxConcurrentTasks.trim() !== String(current.maxConcurrentTasks)) return true;
  if (draft.autoFalsify !== undefined && draft.autoFalsify !== resolveAutoFalsify(current)) {
    return true;
  }
  if (draft.acceptance) {
    const currentAcc = createAcceptanceSettingsDraft(current.acceptance);
    const normDraft: AcceptanceSettingsDraft = {
      image: draft.acceptance.image.trim(),
      setupCommands: draft.acceptance.setupCommands.filter(command => command.trim() !== ""),
      network: draft.acceptance.network,
      cacheMounts: draft.acceptance.cacheMounts.filter(
        mount => mount.hostPath.trim() !== "" || mount.containerPath.trim() !== "",
      ),
    };
    if (JSON.stringify(normDraft) !== JSON.stringify(currentAcc)) {
      return true;
    }
  }
  return false;
}

/**
 * Builds the initial Project settings form state from the server's settings record.
 */
export function createProjectSettingsFormState(
  settings: ProjectSettings | null | undefined,
): ProjectSettingsFormState {
  return {
    instructions: settings?.instructions ?? "",
    decisions: settings?.decisions ?? "",
    maxConcurrentTasks: String(settings?.maxConcurrentTasks ?? DEFAULT_MAX_CONCURRENT_TASKS),
    workerAutonomy: resolveWorkerAutonomy(settings),
    autoFalsify: resolveAutoFalsify(settings),
    saving: false,
    error: null,
    notice: null,
  };
}

/**
 * Computes a minimal PATCH payload for Project settings.
 * When only workerAutonomy or autoFalsify changed, sends only that field.
 * When nothing changed, falls back to the full validated settings payload.
 */
export function buildProjectSettingsPatch(
  current: ProjectSettings,
  draft: ProjectSettingsDraft,
): { ok: true; patch: UpdateProjectSettingsRequest } | { ok: false; error: string } {
  const parsedMax = Number(draft.maxConcurrentTasks);
  if (!Number.isInteger(parsedMax) || parsedMax < 1) {
    return { ok: false, error: STRINGS.settings.invalidMaxConcurrent };
  }

  const patch: UpdateProjectSettingsRequest = {};
  if (draft.acceptance) {
    const { image, network } = draft.acceptance;
    const setupCommands = draft.acceptance.setupCommands.filter(command => command.trim() !== "");
    const cacheMounts = draft.acceptance.cacheMounts.filter(
      mount => mount.hostPath.trim() !== "" || mount.containerPath.trim() !== "",
    );
    const parsed = acceptanceSettingsSchema.safeParse({
      ...(image.trim() && { image: image.trim() }),
      ...(network !== "bridge" || current.acceptance?.network !== undefined ? { network } : {}),
      ...(setupCommands.length > 0 && { setupCommands }),
      ...(cacheMounts.length > 0 && { cacheMounts }),
    });
    if (!parsed.success) {
      const error = parsed.error.issues[0]?.path[0] === "image"
        ? STRINGS.acceptance.invalidImage
        : STRINGS.acceptance.invalidMount;
      return { ok: false, error };
    }
    if (JSON.stringify(createAcceptanceSettingsDraft(parsed.data)) !==
        JSON.stringify(createAcceptanceSettingsDraft(current.acceptance))) {
      patch.acceptance = parsed.data;
    }
  }
  if (draft.instructions !== current.instructions) {
    patch.instructions = draft.instructions;
  }
  if (draft.decisions !== current.decisions) {
    patch.decisions = draft.decisions;
  }
  if (parsedMax !== current.maxConcurrentTasks) {
    patch.maxConcurrentTasks = parsedMax;
  }
  if (
    draft.workerAutonomy !== undefined &&
    draft.workerAutonomy !== resolveWorkerAutonomy(current)
  ) {
    patch.workerAutonomy = draft.workerAutonomy;
  }
  if (draft.autoFalsify !== undefined && draft.autoFalsify !== resolveAutoFalsify(current)) {
    patch.autoFalsify = draft.autoFalsify;
  }

  if (Object.keys(patch).length === 0) {
    return {
      ok: true,
      patch: {
        instructions: draft.instructions,
        decisions: draft.decisions,
        maxConcurrentTasks: parsedMax,
        ...(draft.workerAutonomy !== undefined ? { workerAutonomy: draft.workerAutonomy } : {}),
        ...(draft.autoFalsify !== undefined ? { autoFalsify: draft.autoFalsify } : {}),
      },
    };
  }

  return { ok: true, patch };
}

/**
 * Executes a Project settings PATCH and returns either a success notice or an error
 * along with the previous workerAutonomy / autoFalsify values to restore on conflict or failure.
 */
export async function executeProjectSettingsSave(params: {
  current: ProjectSettings;
  draft: ProjectSettingsDraft;
  onUpdateSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
}): Promise<ProjectSettingsSaveResult> {
  const previousWorkerAutonomy = resolveWorkerAutonomy(params.current);
  const previousAutoFalsify =
    params.draft.autoFalsify !== undefined ? resolveAutoFalsify(params.current) : undefined;
  const built = buildProjectSettingsPatch(params.current, params.draft);
  if (!built.ok) {
    return {
      ok: false,
      error: built.error,
      previousWorkerAutonomy,
      ...(previousAutoFalsify !== undefined ? { previousAutoFalsify } : {}),
    };
  }
  try {
    await params.onUpdateSettings(built.patch);
    return { ok: true, notice: STRINGS.settings.savedNotice };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : STRINGS.settings.saveFailedFallback,
      previousWorkerAutonomy,
      ...(previousAutoFalsify !== undefined ? { previousAutoFalsify } : {}),
    };
  }
}

/**
 * Applies a Project settings save outcome to form state.
 * On conflict or error, displays the reason and keeps the previous workerAutonomy and autoFalsify values.
 */
export function applyProjectSettingsSaveResult(
  state: ProjectSettingsFormState,
  result: ProjectSettingsSaveResult,
): ProjectSettingsFormState {
  if (result.ok) {
    return {
      ...state,
      saving: false,
      error: null,
      notice: result.notice,
    };
  }
  return {
    ...state,
    saving: false,
    error: result.error,
    notice: null,
    workerAutonomy: result.previousWorkerAutonomy,
    autoFalsify: result.previousAutoFalsify ?? state.autoFalsify,
  };
}

export type WorkerAutonomySaveStatus =
  | { status: "idle" }
  | { status: "saving"; value: WorkerAutonomy }
  | { status: "saved"; value: WorkerAutonomy }
  | { status: "error"; error: string; previous: WorkerAutonomy };

/**
 * Saves the Task worker permission the moment it is chosen (the dialog promises it takes
 * effect immediately), sending only `workerAutonomy` so other unsaved fields stay drafts.
 * On failure the caller restores `previous`.
 */
export async function executeWorkerAutonomySave(params: {
  current: Pick<ProjectSettings, "workerAutonomy"> | null | undefined;
  next: WorkerAutonomy;
  onUpdateSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
}): Promise<WorkerAutonomySaveStatus> {
  const previous = resolveWorkerAutonomy(params.current ?? {});
  try {
    await params.onUpdateSettings({ workerAutonomy: params.next });
    return { status: "saved", value: params.next };
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error && err.message ? err.message : STRINGS.settings.saveFailedFallback,
      previous,
    };
  }
}

/**
 * Re-syncs one draft field after the saved settings change: the draft follows the new
 * saved value only when the person had not edited it away from the old saved value.
 */
export function resyncDraftField<T>(draft: T, previousSaved: T, nextSaved: T): T {
  return Object.is(draft, previousSaved) ? nextSaved : draft;
}

/**
 * Disables the Project settings Save button while either the form Save or the instant
 * worker autonomy update is in flight, preventing overlapping PATCH requests.
 */
export function isProjectSettingsSaveDisabled(
  saving: boolean,
  autonomySave: WorkerAutonomySaveStatus,
): boolean {
  return saving || autonomySave.status === "saving";
}

/**
 * Resets a stale "saved" / "error" worker-autonomy status when an external settings update
 * changes `workerAutonomy` to a different value than the one confirmed locally.
 */
export function reconcileWorkerAutonomySaveStatus(
  status: WorkerAutonomySaveStatus,
  previousSaved: WorkerAutonomy,
  nextSaved: WorkerAutonomy,
): WorkerAutonomySaveStatus {
  if (previousSaved === nextSaved) return status;
  if (status.status === "saving") return status;
  if (status.status === "saved" && status.value === nextSaved) return status;
  return { status: "idle" };
}
