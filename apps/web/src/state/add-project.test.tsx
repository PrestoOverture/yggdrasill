import { afterEach, describe, expect, it, mock } from "bun:test";
import { pickDirectoryResponseSchema } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiClientError, createApiClient, type PickDirectoryResult } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS, STRINGS_EN, STRINGS_ZH, setUiLocale } from "../i18n/strings.js";
import { AddProjectDialog, AddProjectDialogView } from "../views/AddProjectDialog.js";
import {
  applyPickDirectoryResult,
  createAddProjectController,
  createInitialAddProjectState,
  type AddProjectState,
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

describe("Add project dialog folder chooser (22.3)", () => {
  it("disables the button while a pick is pending, fills input on picked, focuses submit, and does not auto-submit", async () => {
    const pending = deferred<PickDirectoryResult>();
    const onAdd = mock(async (_path: string) => {});
    const onPickDirectory = mock(() => pending.promise);
    const onClose = mock(() => {});
    let latestState = createInitialAddProjectState();

    const controller = createAddProjectController({
      onAdd,
      onPickDirectory,
      onClose,
      onStateChange: next => {
        latestState = next;
      },
    });

    const initialHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(initialHtml).toContain(STRINGS_EN.addProject.chooseFolder);
    expect(initialHtml).toContain(STRINGS_EN.addProject.subtitle);
    expect(initialHtml).not.toContain("Enter the absolute path to an existing Git repository root.");

    const pickPromise = controller.pickDirectory();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);
    expect(latestState.picking).toBe(true);

    // Duplicate click while pending is ignored.
    await controller.pickDirectory();
    expect(onPickDirectory).toHaveBeenCalledTimes(1);

    const pendingHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(pendingHtml).toContain(STRINGS_EN.addProject.waitingForChooser);
    expect(pendingHtml).toMatch(/class="btn btn-subtle path-picker-btn"[^>]*disabled=""/);
    expect(pendingHtml).toContain('aria-busy="true"');
    expect(onClose).not.toHaveBeenCalled();

    pending.resolve({ status: "picked", path: "/Users/alice/projects/yggdrasill" });
    await pickPromise;

    expect(latestState.picking).toBe(false);
    expect(latestState.path).toBe("/Users/alice/projects/yggdrasill");
    expect(latestState.error).toBeNull();
    expect(latestState.focusSubmitSeq).toBe(1);
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    const pickedHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(pickedHtml).toContain('value="/Users/alice/projects/yggdrasill"');
    expect(pickedHtml).toContain(STRINGS_EN.addProject.chooseFolder);
    expect(pickedHtml).toMatch(/type="submit" class="btn btn-primary">Add project<\/button>/);

    // Explicit submit uses the picked path and closes the dialog.
    await controller.submit();
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith("/Users/alice/projects/yggdrasill");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves input and error state unchanged when the chooser is cancelled", async () => {
    const onAdd = mock(async (_path: string) => {});
    const onClose = mock(() => {});
    let latestState: AddProjectState = {
      ...createInitialAddProjectState(),
      path: "/Users/alice/existing",
      error: "Not a git repository",
    };

    const controller = createAddProjectController({
      initialState: latestState,
      onAdd,
      onPickDirectory: async () => ({ status: "cancelled" }),
      onClose,
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.pickDirectory();

    expect(latestState.picking).toBe(false);
    expect(latestState.path).toBe("/Users/alice/existing");
    expect(latestState.error).toBe("Not a git repository");
    expect(latestState.focusSubmitSeq).toBe(0);
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Also when starting clean with no error, cancel keeps error null and input empty.
    const cleanNext = applyPickDirectoryResult(
      { ...createInitialAddProjectState(), picking: true },
      { status: "cancelled" },
    );
    expect(cleanNext.path).toBe("");
    expect(cleanNext.error).toBeNull();
    expect(cleanNext.pickerSupported).toBe(true);
    expect(cleanNext.focusSubmitSeq).toBe(0);
  });

  it("hides the Choose folder button on 501 without showing an error and keeps typing working", async () => {
    const onAdd = mock(async (_path: string) => {});
    const onClose = mock(() => {});
    let latestState = createInitialAddProjectState();

    const controller = createAddProjectController({
      onAdd,
      onPickDirectory: async () => ({
        status: "unsupported",
        message: "Folder picker is unavailable on this platform",
      }),
      onClose,
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.pickDirectory();

    expect(latestState.picking).toBe(false);
    expect(latestState.pickerSupported).toBe(false);
    expect(latestState.error).toBeNull();

    const hiddenHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(hiddenHtml).not.toContain("path-picker-btn");
    expect(hiddenHtml).not.toContain(STRINGS_EN.addProject.chooseFolder);
    expect(hiddenHtml).not.toContain("inline-error");
    expect(hiddenHtml).toContain('id="project-path-input"');

    // Typing and submitting still work after 501.
    controller.setPath("/srv/repos/app");
    await controller.submit();
    expect(onAdd).toHaveBeenCalledWith("/srv/repos/app");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the already-open inline message on 409", async () => {
    let latestState = createInitialAddProjectState();
    const controller = createAddProjectController({
      onAdd: async () => {},
      onPickDirectory: async () => ({
        status: "already_open",
        message: "Folder picker is already open",
      }),
      onClose: () => {},
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.pickDirectory();

    expect(latestState.picking).toBe(false);
    expect(latestState.pickerSupported).toBe(true);
    expect(latestState.error).toBe("The folder chooser is already open.");

    const html = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('class="inline-error"');
    expect(html).toContain("The folder chooser is already open.");
    expect(html).toContain(STRINGS_EN.addProject.chooseFolder);
  });

  it("shows an inline error on 500 and network errors", async () => {
    let latestState = createInitialAddProjectState();
    const controller = createAddProjectController({
      onAdd: async () => {},
      onPickDirectory: async () => ({
        status: "error",
        httpStatus: 500,
        message: "Could not pick a folder",
      }),
      onClose: () => {},
      onStateChange: next => {
        latestState = next;
      },
    });

    await controller.pickDirectory();

    expect(latestState.picking).toBe(false);
    expect(latestState.pickerSupported).toBe(true);
    expect(latestState.error).toBe("Could not pick a folder");

    const html = renderToStaticMarkup(
      <AddProjectDialogView
        state={latestState}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('<div class="inline-error" role="alert">Could not pick a folder</div>');

    // Network/thrown errors also show an inline error (with localized fallback when empty).
    let thrownState = createInitialAddProjectState();
    const throwingController = createAddProjectController({
      onAdd: async () => {},
      onPickDirectory: async () => {
        throw new ApiClientError(500, "");
      },
      onClose: () => {},
      onStateChange: next => {
        thrownState = next;
      },
    });
    await throwingController.pickDirectory();
    expect(thrownState.error).toBe(STRINGS_EN.addProject.chooserFailedFallback);
  });

  it("ignores a late pick response if the dialog closes while the chooser is open", async () => {
    const pending = deferred<PickDirectoryResult>();
    const onAdd = mock(async (_path: string) => {});
    const onClose = mock(() => {});
    const stateUpdates: AddProjectState[] = [];

    const controller = createAddProjectController({
      onAdd,
      onPickDirectory: () => pending.promise,
      onClose,
      onStateChange: next => {
        stateUpdates.push(next);
      },
    });

    const pickPromise = controller.pickDirectory();
    expect(stateUpdates).toHaveLength(1);
    expect(stateUpdates[0]!.picking).toBe(true);

    // Closing (Escape / backdrop / Cancel) immediately closes the dialog.
    controller.close();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Late response arrives after dialog closed; must be completely ignored.
    pending.resolve({ status: "picked", path: "/Users/alice/late-repo" });
    await pickPromise;

    expect(stateUpdates).toHaveLength(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("provides EN and ZH strings for every Add project label and renders both locales", () => {
    const enKeys = Object.keys(STRINGS_EN.addProject).sort();
    const zhKeys = Object.keys(STRINGS_ZH.addProject).sort();
    expect(zhKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = STRINGS_EN.addProject[key as keyof typeof STRINGS_EN.addProject];
      const zhVal = STRINGS_ZH.addProject[key as keyof typeof STRINGS_ZH.addProject];
      expect(enVal.trim().length, `STRINGS_EN.addProject.${key} must be non-empty`).toBeGreaterThan(0);
      expect(zhVal.trim().length, `STRINGS_ZH.addProject.${key} must be non-empty`).toBeGreaterThan(0);
    }

    expect(STRINGS_EN.addProject.chooseFolder).toBe("Choose folder…");
    expect(STRINGS_ZH.addProject.chooseFolder).toBe("选择文件夹…");
    expect(STRINGS_EN.addProject.waitingForChooser).toBe("Waiting for the folder chooser…");
    expect(STRINGS_ZH.addProject.waitingForChooser).toBe("等待选择文件夹…");
    expect(STRINGS_EN.addProject.chooserAlreadyOpen).toBe("The folder chooser is already open.");
    expect(STRINGS_ZH.addProject.chooserAlreadyOpen).toBe("文件夹选择器已打开。");

    const enDialogHtml = renderToStaticMarkup(
      <AddProjectDialog
        onAdd={async () => {}}
        onPickDirectory={async () => ({ status: "cancelled" })}
        onClose={() => {}}
      />,
    );
    expect(enDialogHtml).toContain(STRINGS_EN.addProject.title);
    expect(enDialogHtml).toContain(STRINGS_EN.addProject.subtitle);
    expect(enDialogHtml).toContain(STRINGS_EN.addProject.chooseFolder);
    expect(enDialogHtml).toContain(STRINGS_EN.addProject.pathLabel);

    setUiLocale("zh");
    const zhDialogHtml = renderToStaticMarkup(
      <AddProjectDialog
        onAdd={async () => {}}
        onPickDirectory={async () => ({ status: "cancelled" })}
        onClose={() => {}}
      />,
    );
    expect(zhDialogHtml).toContain(STRINGS.addProject.title);
    expect(zhDialogHtml).toContain(STRINGS.addProject.subtitle);
    expect(zhDialogHtml).toContain(STRINGS.addProject.chooseFolder);
    expect(zhDialogHtml).toContain(STRINGS.addProject.pathLabel);
    expect(zhDialogHtml).toContain(STRINGS.addProject.cancel);

    const zhBusyHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={{ ...createInitialAddProjectState(), picking: true }}
        onPathChange={() => {}}
        onPickDirectory={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(zhBusyHtml).toContain(STRINGS_ZH.addProject.waitingForChooser);

    const zhConflict = applyPickDirectoryResult(
      { ...createInitialAddProjectState(), picking: true },
      { status: "already_open" },
    );
    expect(zhConflict.error).toBe(STRINGS_ZH.addProject.chooserAlreadyOpen);
  });

  it("does not crash in demo/stub mode when Choose folder is pressed", async () => {
    const stub = createM8StubRuntime();
    let latestState = createInitialAddProjectState();
    const onClose = mock(() => {});

    const controller = createAddProjectController({
      onAdd: async path => {
        await stub.api.addProject(path);
      },
      onPickDirectory: () => stub.api.pickDirectory(),
      onClose,
      onStateChange: next => {
        latestState = next;
      },
    });

    const directResult = await stub.api.pickDirectory();
    expect(pickDirectoryResponseSchema.safeParse(directResult).success).toBe(true);

    await controller.pickDirectory();
    expect(latestState.picking).toBe(false);
    expect(latestState.error).toBeNull();
    expect(latestState.path.startsWith("/")).toBe(true);

    await controller.submit();
    expect(onClose).toHaveBeenCalledTimes(1);
    const listed = await stub.api.listProjects();
    expect(listed.data.some(project => project.path === latestState.path)).toBe(true);
  });
});
