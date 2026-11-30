import type { Project } from "@ygg/protocol";

export type BoardViewMode = "tree" | "graph";
export type ViewMode = "chat" | "board";
export type ColumnCount = 1 | 2 | 3 | 4;

export type UiPreferences = {
  selectedProjectId: string | null;
  modeByProject: Readonly<Record<string, ViewMode>>;
  columns: ColumnCount;
  boardViewByProject: Readonly<Record<string, BoardViewMode>>;
};

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "yggdrasill.web.preferences.v1";

export const defaultPreferences: UiPreferences = {
  selectedProjectId: null,
  modeByProject: {},
  boardViewByProject: {},
  columns: 2,
};

export function clampColumns(value: number): ColumnCount {
  if (!Number.isFinite(value) || value <= 1) return 1;
  if (value >= 4) return 4;
  return Math.round(value) as ColumnCount;
}

const DEFAULT_PROJECT_KEY = "__default__";

export function getProjectMode(
  prefs: UiPreferences,
  projectId: string | null,
): ViewMode {
  const key = projectId ?? DEFAULT_PROJECT_KEY;
  return prefs.modeByProject[key] === "board" ? "board" : "chat";
}

export function setProjectMode(
  prefs: UiPreferences,
  projectId: string | null,
  mode: ViewMode,
): UiPreferences {
  const key = projectId ?? DEFAULT_PROJECT_KEY;
  return {
    ...prefs,
    modeByProject: {
      ...prefs.modeByProject,
      [key]: mode,
    },
  };
}

export function getProjectBoardView(
  prefs: UiPreferences,
  projectId: string | null,
): BoardViewMode {
  return prefs.boardViewByProject[projectId ?? DEFAULT_PROJECT_KEY] === "graph" ? "graph" : "tree";
}

export function setProjectBoardView(
  prefs: UiPreferences,
  projectId: string | null,
  view: BoardViewMode,
): UiPreferences {
  return {
    ...prefs,
    boardViewByProject: { ...prefs.boardViewByProject, [projectId ?? DEFAULT_PROJECT_KEY]: view },
  };
}

export function resolveSelectedProjectId(
  projects: readonly Project[],
  selectedProjectId: string | null,
): string | null {
  if (projects.length === 0) return null;
  if (selectedProjectId && projects.some(project => project.id === selectedProjectId)) {
    return selectedProjectId;
  }
  return projects[0]?.id ?? null;
}

export function loadPreferences(storage: StorageLike | undefined): UiPreferences {
  if (!storage) return defaultPreferences;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaultPreferences;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaultPreferences;
    const obj = parsed as Record<string, unknown>;

    const selectedProjectId = typeof obj.selectedProjectId === "string"
      ? obj.selectedProjectId
      : null;
    const columns = typeof obj.columns === "number"
      ? clampColumns(obj.columns)
      : defaultPreferences.columns;

    const modeByProject: Record<string, ViewMode> = {};
    if (typeof obj.modeByProject === "object" && obj.modeByProject !== null) {
      for (const [key, value] of Object.entries(obj.modeByProject as Record<string, unknown>)) {
        if (value === "chat" || value === "board") {
          modeByProject[key] = value;
        }
      }
    }

    const boardViewByProject: Record<string, BoardViewMode> = {};
    if (typeof obj.boardViewByProject === "object" && obj.boardViewByProject !== null) {
      for (const [key, value] of Object.entries(obj.boardViewByProject)) {
        if (value === "tree" || value === "graph") {
          boardViewByProject[key] = value;
        }
      }
    }

    return { selectedProjectId, modeByProject, columns, boardViewByProject };
  } catch {
    return defaultPreferences;
  }
}

export function savePreferences(
  storage: StorageLike | undefined,
  prefs: UiPreferences,
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}
