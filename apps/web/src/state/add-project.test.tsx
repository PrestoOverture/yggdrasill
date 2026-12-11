import { afterEach, describe, expect, it, mock } from "bun:test";
import { pickDirectoryResponseSchema, type Project } from "@ygg/protocol";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiClientError, createApiClient, type PickDirectoryResult } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS, STRINGS_EN, STRINGS_ZH, setUiLocale } from "../i18n/strings.js";
import { AddProjectDialog, AddProjectDialogView } from "../views/AddProjectDialog.js";
import { Sidebar, SidebarContent, type SidebarProps } from "../views/Sidebar.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import {
  applyPickDirectoryOutcome,
  createAddProjectFlowController,
  createFallbackAddProjectDialogController,
  createInitialAddProjectFlowState,
  createInitialFallbackAddProjectDialogState,
  getAddProjectBusyLabel,
  isAddProjectBusy,
  type AddProjectFlowState,
  type FallbackAddProjectDialogState,
} from "./add-project.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type ElementProps = {
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
  "aria-label"?: string;
  "aria-busy"?: boolean;
  title?: string;
};

function collectElements(
  node: ReactNode,
  predicate: (el: ReactElement<ElementProps>) => boolean,
  out: ReactElement<ElementProps>[] = [],
): ReactElement<ElementProps>[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, out);
    return out;
  }
  if (isValidElement<ElementProps>(node)) {
    if (predicate(node)) out.push(node);
    if (node.props.children !== undefined) {
      collectElements(node.props.children, predicate, out);
    }
  }
  return out;
}

function makeSidebarProps(
  flowState: AddProjectFlowState,
  overrides: Partial<SidebarProps> = {},
): SidebarProps {
  return {
    projects: [],
    selectedProjectId: null,
    taskGroups: groupWorkItemsForSidebar([]),
    selectedTaskId: null,
    selectedFilePath: null,
    sidebarMode: "expanded",
    canToggleExpandInPlace: true,
    onToggleExpandInPlace: () => {},
    onSelectProject: () => {},
    onOpenAddProject: () => {},
    addProjectBusy: isAddProjectBusy(flowState),
    addProjectBusyLabel: getAddProjectBusyLabel(flowState),
    addProjectError: flowState.error,
    onDismissAddProjectError: () => {},
    onSelectTask: () => {},
    onSelectFile: () => {},
    onOpenSettings: () => {},
    connectionStatus: "Connected",
    isDemoMode: false,
    files: [],
    ...overrides,
  };
}

function renderShellWithAddProject(
  flowState: AddProjectFlowState,
  sidebarOverrides: Partial<SidebarProps> = {},
): string {
  return renderToStaticMarkup(
    <>
      <Sidebar {...makeSidebarProps(flowState, sidebarOverrides)} />
      {flowState.fallbackDialogOpen && (
        <AddProjectDialog onAdd={async () => {}} onClose={() => {}} />
      )}
    </>,
  );
}

const SAMPLE_PROJECT: Project = {
  id: "proj-1",
  name: "yggdrasill",
  path: "/Users/alice/projects/yggdrasill",
  addedAt: "2026-12-11T00:00:00.000Z",
};

afterEach(() => {
  setUiLocale("en");
});

describe("API client pickDirectory (22.3)", () => {
  it("POSTs /api/system/pick-directory with auth and validates picked and cancelled responses", async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{
      url: string;
      method?: string;
      auth: string | null;
      credentials?: RequestCredentials;
      body: BodyInit | null | undefined;
    }> = [];
    const responses = [
      Response.json({ status: "picked", path: "/Users/alice/work/repo" }, { status: 200 }),
      Response.json({ status: "cancelled" }, { status: 200 }),
    ];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method,
        auth: headers.get("Authorization"),
        credentials: init?.credentials,
        body: init?.body,
      });
      return responses.shift()!;
    }) as unknown as typeof fetch;

    try {
      const client = createApiClient("launch-secret-token");
      const picked = await client.pickDirectory();
      expect(picked).toEqual({ status: "picked", path: "/Users/alice/work/repo" });

      const cancelled = await client.pickDirectory();
      expect(cancelled).toEqual({ status: "cancelled" });

      expect(calls).toEqual([
        {
          url: "/api/system/pick-directory",
          method: "POST",
          auth: "Bearer launch-secret-token",
          credentials: "same-origin",
          body: undefined,
        },
        {
          url: "/api/system/pick-directory",
          method: "POST",
          auth: "Bearer launch-secret-token",
          credentials: "same-origin",
          body: undefined,
        },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("maps 501, 409, 500, 401, invalid schema payloads, and network errors cleanly", async () => {
    const originalFetch = globalThis.fetch;
    let unauthorizedCount = 0;

    const queue: Array<() => Promise<Response>> = [
      async () =>
        Response.json({ error: "Folder picker is unavailable on this platform" }, { status: 501 }),
      async () => Response.json({ error: "Folder picker is already open" }, { status: 409 }),
      async () => Response.json({ error: "Could not pick a folder" }, { status: 500 }),
      async () => Response.json({ error: "Unauthorized" }, { status: 401 }),
      async () => Response.json({ status: "picked" }, { status: 200 }),
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ];

    globalThis.fetch = (async () => {
      const next = queue.shift();
      if (!next) throw new Error("Unexpected fetch call");
      return next();
    }) as unknown as typeof fetch;

    try {
      const client = createApiClient(null, {
        onUnauthorized: () => {
          unauthorizedCount += 1;
        },
      });

      expect(await client.pickDirectory()).toEqual({
        status: "unsupported",
        message: "Folder picker is unavailable on this platform",
      });
      expect(await client.pickDirectory()).toEqual({
        status: "already_open",
        message: "Folder picker is already open",
      });
      expect(await client.pickDirectory()).toEqual({
        status: "error",
        httpStatus: 500,
        message: "Could not pick a folder",
      });
      expect(await client.pickDirectory()).toEqual({
        status: "error",
        httpStatus: 401,
        message: "Unauthorized",
      });
      expect(unauthorizedCount).toBe(1);

      const invalid = await client.pickDirectory();
      expect(invalid.status).toBe("error");
      expect(invalid.status === "error" ? invalid.httpStatus : undefined).toBe(200);

      expect(await client.pickDirectory()).toEqual({
        status: "error",
        message: "Failed to fetch",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Direct Add project folder picker flow (22.5)", () => {
  it("clicking the entry point calls pickDirectory, disables while pending, blocks duplicate clicks, calls addProject with exact picked path, and renders no dialog or path input", async () => {
    const pickDeferred = deferred<PickDirectoryResult>();
    const addDeferred = deferred<void>();
    const onPickDirectory = mock(() => pickDeferred.promise);
    const onAdd = mock((_path: string) => addDeferred.promise);
    let latestState = createInitialAddProjectFlowState();

    const controller = createAddProjectFlowController({
      onPickDirectory,
      onAdd,
      onStateChange: next => {
        latestState = next;
      },
    });

    const onOpenAddProject = () => {
      void controller.startAddProject();
    };

    // Initial idle render (empty sidebar): no dialog, no <input>.
    const idleHtml = renderShellWithAddProject(latestState, { onOpenAddProject });
    expect(idleHtml).toContain(STRINGS_EN.shell.addProjectCta);
    expect(idleHtml).not.toContain('role="dialog"');
    expect(idleHtml).not.toContain("<input");

    // Click the actual sidebar empty-state button element.
    const idleTree = SidebarContent({
      ...makeSidebarProps(latestState, { onOpenAddProject }),
      onCollapse: () => {},
    });
    const addButton = collectElements(
      idleTree,
      el => el.type === "button" && el.props.onClick === onOpenAddProject,
    )[0];
    expect(addButton).toBeDefined();
    expect(addButton?.props.disabled).toBe(false);

    addButton?.props.onClick?.();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);
    expect(latestState.phase).toBe("picking");
    expect(latestState.fallbackDialogOpen).toBe(false);

    // While pending: entry point is disabled with "Choosing folder…", no dialog/input, second click is ignored.
    const pickingEmptyHtml = renderShellWithAddProject(latestState, { onOpenAddProject });
    expect(pickingEmptyHtml).toContain(STRINGS_EN.addProject.choosingFolder);
    expect(pickingEmptyHtml).toMatch(/m8-sidebar-empty-btn"[^>]*disabled=""/);
    expect(pickingEmptyHtml).toContain('aria-busy="true"');
    expect(pickingEmptyHtml).not.toContain('role="dialog"');
    expect(pickingEmptyHtml).not.toContain("<input");

    // Also verify the "+" mini button when projects already exist is disabled and shows busy status.
    const pickingWithProjectsHtml = renderShellWithAddProject(latestState, {
      projects: [SAMPLE_PROJECT],
      selectedProjectId: SAMPLE_PROJECT.id,
      onOpenAddProject,
    });
    expect(pickingWithProjectsHtml).toMatch(/m8-sidebar-mini-btn"[^>]*disabled=""/);
    expect(pickingWithProjectsHtml).toContain(
      `aria-label="${STRINGS_EN.addProject.choosingFolder}"`,
    );
    expect(pickingWithProjectsHtml).toContain(
      `<p class="m8-sidebar-status" role="status">${STRINGS_EN.addProject.choosingFolder}</p>`,
    );
    expect(pickingWithProjectsHtml).not.toContain('role="dialog"');
    expect(pickingWithProjectsHtml).not.toContain("<input");

    // Second click while picking makes no second request.
    await controller.startAddProject();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);

    // Resolve pick with an exact path (including spaces to confirm no alteration).
    const pickedPath = "/Users/alice/projects/my repo ";
    pickDeferred.resolve({ status: "picked", path: pickedPath });
    await Promise.resolve();
    await Promise.resolve();

    expect(latestState.phase).toBe("adding");
    expect(latestState.fallbackDialogOpen).toBe(false);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(pickedPath);

    // While addProject is pending: entry point remains disabled, second click does nothing, no dialog/input.
    const addingHtml = renderShellWithAddProject(latestState, { onOpenAddProject });
    expect(addingHtml).toContain(STRINGS_EN.addProject.adding);
    expect(addingHtml).toMatch(/m8-sidebar-empty-btn"[^>]*disabled=""/);
    expect(addingHtml).not.toContain('role="dialog"');
    expect(addingHtml).not.toContain("<input");

    await controller.startAddProject();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledTimes(1);

    // Resolve addProject: returns cleanly to idle with no error and no dialog/input.
    addDeferred.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(latestState).toEqual({
      phase: "idle",
      pickerSupported: true,
      fallbackDialogOpen: false,
      error: null,
    });

    const doneHtml = renderShellWithAddProject(latestState, {
      projects: [{ ...SAMPLE_PROJECT, path: pickedPath }],
      selectedProjectId: SAMPLE_PROJECT.id,
      onOpenAddProject,
    });
    expect(doneHtml).not.toContain('role="dialog"');
    expect(doneHtml).not.toContain("<input");
    expect(doneHtml).not.toContain("inline-error");
  });

  it("does not call addProject, open a dialog, or show an error when the chooser is cancelled", async () => {
    const onAdd = mock(async (_path: string) => {});
    let latestState = createInitialAddProjectFlowState();

    const controller = createAddProjectFlowController({
      onPickDirectory: async () => ({ status: "cancelled" }),
      onAdd,
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.startAddProject();

    expect(onAdd).not.toHaveBeenCalled();
    expect(latestState).toEqual({
      phase: "idle",
      pickerSupported: true,
      fallbackDialogOpen: false,
      error: null,
    });

    const html = renderShellWithAddProject(latestState);
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("<input");
    expect(html).not.toContain("inline-error");
  });

  it("shows the server's message inline on add-project failure and allows dismissing it", async () => {
    const onAdd = mock(async (_path: string) => {
      throw new ApiClientError(400, "Path is not inside a Git repository");
    });
    let latestState = createInitialAddProjectFlowState();

    const controller = createAddProjectFlowController({
      onPickDirectory: async () => ({ status: "picked", path: "/Users/alice/Downloads" }),
      onAdd,
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.startAddProject();

    expect(onAdd).toHaveBeenCalledWith("/Users/alice/Downloads");
    expect(latestState.phase).toBe("idle");
    expect(latestState.fallbackDialogOpen).toBe(false);
    expect(latestState.error).toBe("Path is not inside a Git repository");

    const errorHtml = renderShellWithAddProject(latestState, {
      projects: [SAMPLE_PROJECT],
      selectedProjectId: SAMPLE_PROJECT.id,
      onDismissAddProjectError: () => controller.dismissError(),
    });
    expect(errorHtml).toContain('class="inline-error m8-sidebar-error" role="alert"');
    expect(errorHtml).toContain("Path is not inside a Git repository");
    expect(errorHtml).toContain(`aria-label="${STRINGS_EN.addProject.dismissError}"`);
    expect(errorHtml).not.toContain('role="dialog"');
    expect(errorHtml).not.toContain("<input");

    // Clicking the dismiss button clears the inline error.
    const onDismiss = () => controller.dismissError();
    const tree = SidebarContent({
      ...makeSidebarProps(latestState, {
        projects: [SAMPLE_PROJECT],
        selectedProjectId: SAMPLE_PROJECT.id,
        onDismissAddProjectError: onDismiss,
      }),
      onCollapse: () => {},
    });
    const dismissButton = collectElements(
      tree,
      el => el.type === "button" && el.props["aria-label"] === STRINGS_EN.addProject.dismissError,
    )[0];
    expect(dismissButton).toBeDefined();
    dismissButton?.props.onClick?.();

    expect(latestState.error).toBeNull();
    const clearedHtml = renderShellWithAddProject(latestState, {
      projects: [SAMPLE_PROJECT],
      selectedProjectId: SAMPLE_PROJECT.id,
      onDismissAddProjectError: onDismiss,
    });
    expect(clearedHtml).not.toContain("inline-error");
    expect(clearedHtml).not.toContain("Path is not inside a Git repository");
  });

  it("shows dismissible inline messages on 409 already open and 500 / network errors", async () => {
    // 409 already open
    let conflictState = createInitialAddProjectFlowState();
    const conflictController = createAddProjectFlowController({
      onPickDirectory: async () => ({
        status: "already_open",
        message: "Folder picker is already open",
      }),
      onAdd: async () => {},
      onStateChange: next => {
        conflictState = next;
      },
    });

    await conflictController.startAddProject();
    expect(conflictState.phase).toBe("idle");
    expect(conflictState.pickerSupported).toBe(true);
    expect(conflictState.fallbackDialogOpen).toBe(false);
    expect(conflictState.error).toBe(STRINGS_EN.addProject.chooserAlreadyOpen);

    const conflictHtml = renderShellWithAddProject(conflictState, {
      onDismissAddProjectError: () => conflictController.dismissError(),
    });
    expect(conflictHtml).toContain('class="inline-error m8-sidebar-error" role="alert"');
    expect(conflictHtml).toContain(STRINGS_EN.addProject.chooserAlreadyOpen);
    expect(conflictHtml).not.toContain('role="dialog"');
    expect(conflictHtml).not.toContain("<input");

    // 500 server error
    let errorState = createInitialAddProjectFlowState();
    const errorController = createAddProjectFlowController({
      onPickDirectory: async () => ({
        status: "error",
        httpStatus: 500,
        message: "osascript exited with code 1",
      }),
      onAdd: async () => {},
      onStateChange: next => {
        errorState = next;
      },
    });

    await errorController.startAddProject();
    expect(errorState.phase).toBe("idle");
    expect(errorState.pickerSupported).toBe(true);
    expect(errorState.fallbackDialogOpen).toBe(false);
    expect(errorState.error).toBe("osascript exited with code 1");

    const errorHtml = renderShellWithAddProject(errorState, {
      onDismissAddProjectError: () => errorController.dismissError(),
    });
    expect(errorHtml).toContain('class="inline-error m8-sidebar-error" role="alert"');
    expect(errorHtml).toContain("osascript exited with code 1");
    expect(errorHtml).not.toContain('role="dialog"');
    expect(errorHtml).not.toContain("<input");

    // Network/thrown error with empty message falls back to localized string
    let thrownState = createInitialAddProjectFlowState();
    const throwingController = createAddProjectFlowController({
      onPickDirectory: async () => {
        throw new ApiClientError(500, "");
      },
      onAdd: async () => {},
      onStateChange: next => {
        thrownState = next;
      },
    });
    await throwingController.startAddProject();
    expect(thrownState.error).toBe(STRINGS_EN.addProject.chooserFailedFallback);
  });

  it("opens the path-input fallback dialog on 501 without a Choose folder button and lets the user submit a path", async () => {
    const onPickDirectory = mock(
      async (): Promise<PickDirectoryResult> => ({
        status: "unsupported",
        message: "Folder picker is unavailable on this platform",
      }),
    );
    const onAdd = mock(async (_path: string) => {});
    let flowState = createInitialAddProjectFlowState();

    const flowController = createAddProjectFlowController({
      onPickDirectory,
      onAdd,
      onStateChange: next => {
        flowState = next;
      },
    });

    await flowController.startAddProject();

    expect(onPickDirectory).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
    expect(flowState).toEqual({
      phase: "idle",
      pickerSupported: false,
      fallbackDialogOpen: true,
      error: null,
    });

    const fallbackHtml = renderShellWithAddProject(flowState);
    expect(fallbackHtml).toContain('role="dialog"');
    expect(fallbackHtml).toContain('id="project-path-input"');
    expect(fallbackHtml).not.toContain("Choose folder");
    expect(fallbackHtml).not.toContain("选择文件夹");
    expect(fallbackHtml).not.toContain("path-picker-btn");

    // Submitting a path in the fallback dialog calls onAdd and closes it.
    let dialogState: FallbackAddProjectDialogState = createInitialFallbackAddProjectDialogState();
    const dialogController = createFallbackAddProjectDialogController({
      onAdd,
      onClose: () => flowController.closeFallbackDialog(),
      onStateChange: next => {
        dialogState = next;
      },
    });

    dialogController.setPath("  /srv/repos/app  ");
    expect(dialogState.path).toBe("  /srv/repos/app  ");
    await dialogController.submit();

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith("/srv/repos/app");
    expect(flowState.fallbackDialogOpen).toBe(false);

    // Subsequent click after 501 opens the fallback dialog directly without another 501 request.
    await flowController.startAddProject();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);
    expect(flowState.fallbackDialogOpen).toBe(true);
  });

  it("ignores late responses after dispose", async () => {
    const pickDeferred = deferred<PickDirectoryResult>();
    const onAdd = mock(async (_path: string) => {});
    const updates: AddProjectFlowState[] = [];

    const controller = createAddProjectFlowController({
      onPickDirectory: () => pickDeferred.promise,
      onAdd,
      onStateChange: next => {
        updates.push(next);
      },
    });

    const promise = controller.startAddProject();
    expect(updates).toHaveLength(1);
    expect(updates[0]!.phase).toBe("picking");

    controller.dispose();
    pickDeferred.resolve({ status: "picked", path: "/Users/alice/late-repo" });
    await promise;

    expect(updates).toHaveLength(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("provides EN and ZH strings with no dead macOS-dialog-only keys and renders both locales", () => {
    const enKeys = Object.keys(STRINGS_EN.addProject).sort();
    const zhKeys = Object.keys(STRINGS_ZH.addProject).sort();
    expect(zhKeys).toEqual(enKeys);

    // Dead keys from the old macOS dialog are removed.
    expect(enKeys).not.toContain("chooseFolder");
    expect(enKeys).not.toContain("waitingForChooser");

    for (const key of enKeys) {
      const enVal = STRINGS_EN.addProject[key as keyof typeof STRINGS_EN.addProject];
      const zhVal = STRINGS_ZH.addProject[key as keyof typeof STRINGS_ZH.addProject];
      expect(enVal.trim().length, `STRINGS_EN.addProject.${key} must be non-empty`).toBeGreaterThan(0);
      expect(zhVal.trim().length, `STRINGS_ZH.addProject.${key} must be non-empty`).toBeGreaterThan(0);
    }

    expect(STRINGS_EN.addProject.choosingFolder).toBe("Choosing folder…");
    expect(STRINGS_ZH.addProject.choosingFolder).toBe("正在选择文件夹…");
    expect(STRINGS_EN.addProject.chooserAlreadyOpen).toBe("The folder chooser is already open.");
    expect(STRINGS_ZH.addProject.chooserAlreadyOpen).toBe("文件夹选择器已打开。");

    const enFallbackHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={createInitialFallbackAddProjectDialogState()}
        onPathChange={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(enFallbackHtml).toContain(STRINGS_EN.addProject.title);
    expect(enFallbackHtml).toContain(STRINGS_EN.addProject.subtitle);
    expect(enFallbackHtml).toContain(STRINGS_EN.addProject.pathLabel);
    expect(enFallbackHtml).not.toContain("Choose folder");

    setUiLocale("zh");
    const zhBusyState: AddProjectFlowState = {
      ...createInitialAddProjectFlowState(),
      phase: "picking",
    };
    const zhBusyHtml = renderShellWithAddProject(zhBusyState);
    expect(zhBusyHtml).toContain("正在选择文件夹…");
    expect(zhBusyHtml).not.toContain("<input");

    const zhConflict = applyPickDirectoryOutcome(zhBusyState, { status: "already_open" });
    expect(zhConflict.error).toBe("文件夹选择器已打开。");

    const zhFallbackHtml = renderToStaticMarkup(
      <AddProjectDialog onAdd={async () => {}} onClose={() => {}} />,
    );
    expect(zhFallbackHtml).toContain(STRINGS.addProject.title);
    expect(zhFallbackHtml).toContain(STRINGS.addProject.subtitle);
    expect(zhFallbackHtml).toContain(STRINGS.addProject.pathLabel);
    expect(zhFallbackHtml).toContain(STRINGS.addProject.cancel);
    expect(zhFallbackHtml).not.toContain("选择文件夹");
  });

  it("lets the M8 demo stub add projects directly via the pick-and-add flow with no dialog", async () => {
    const stub = createM8StubRuntime();
    let flowState = createInitialAddProjectFlowState();
    const addedProjects: Project[] = [];

    const controller = createAddProjectFlowController({
      onPickDirectory: async () => {
        const result = await stub.api.pickDirectory();
        expect(pickDirectoryResponseSchema.safeParse(result).success).toBe(true);
        return result;
      },
      onAdd: async path => {
        const project = await stub.api.addProject(path);
        addedProjects.push(project);
      },
      onStateChange: next => {
        flowState = next;
      },
    });

    const beforeCount = (await stub.api.listProjects()).data.length;

    await controller.startAddProject();
    expect(flowState).toEqual({
      phase: "idle",
      pickerSupported: true,
      fallbackDialogOpen: false,
      error: null,
    });
    expect(addedProjects).toHaveLength(1);
    expect(addedProjects[0]!.path.startsWith("/")).toBe(true);

    const afterFirst = (await stub.api.listProjects()).data;
    expect(afterFirst).toHaveLength(beforeCount + 1);
    expect(afterFirst.some(project => project.id === addedProjects[0]!.id)).toBe(true);

    // Second click adds another distinct demo project.
    await controller.startAddProject();
    expect(addedProjects).toHaveLength(2);
    expect(addedProjects[1]!.path).not.toBe(addedProjects[0]!.path);
    expect((await stub.api.listProjects()).data).toHaveLength(beforeCount + 2);
  });
});
