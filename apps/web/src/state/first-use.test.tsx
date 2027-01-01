import { afterEach, describe, expect, it, mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AgentEvent, Profile, ProfileCheckResult, Project, SessionInfo } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiClientError, createApiClient } from "../api/client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { STRINGS, STRINGS_EN, STRINGS_ZH, getUiLocale, setUiLocale } from "../i18n/strings.js";
import {
  createAddProjectFlowController,
  createFallbackAddProjectDialogController,
  createInitialAddProjectFlowState,
  createInitialFallbackAddProjectDialogState,
  localizeAddProjectServerMessage,
  type AddProjectFlowState,
  type AddProjectOptions,
  type FallbackAddProjectDialogState,
} from "./add-project.js";
import {
  draftFailureNeedsAgentSettings,
  failedDraftState,
  formatDraftAgentAndModel,
  localizeDraftServerMessage,
  resolveBoardDraftViewModel,
  startedDraftState,
} from "./board-draft.js";
import { dispatchBoardIntent, type BoardIntentApi, type BoardIntentContext } from "./board-scene.js";
import {
  LOCALE_STORAGE_KEY,
  chooseUiLocale,
  detectBrowserLocale,
  parseQueryLocale,
  readSavedUiLocale,
  resolveUiLocale,
  subscribeUiLocale,
  writeSavedUiLocale,
  type LocaleStorage,
} from "./locale.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import {
  deriveSessionViewModel,
  formatHistoryBriefingPreview,
  formatHistorySessionTitle,
  formatHistoryStatusDetail,
  getHistoryEventPresentation,
  getStatusBadge,
  isHistoryBriefingEvent,
  isHistoryTimelineNearNewest,
  resolveSelectedHistorySessionId,
  scrollHistoryTimelineToNewest,
} from "./viewModels.js";
import { getRunStatusBadge } from "./orchestration.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";
import { AddProjectDialogView, GitInitOfferDialog } from "../views/AddProjectDialog.js";
import { SignInScreen } from "../views/AuthScreen.js";
import { BoardNotFoundState, DraftSessionStatusInline } from "../views/BoardView.js";
import { HistoryView } from "../views/HistoryView.js";
import { LanguageSwitcher } from "../views/LanguageSwitcher.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { Sidebar, SidebarView } from "../views/Sidebar.js";

function memoryStorage(initial?: Record<string, string>): LocaleStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

afterEach(() => {
  setUiLocale("en");
});

describe("first-use 2.1: interface language from browser, Settings, and ?lang=", () => {
  it("uses Chinese for any Chinese browser variant and English otherwise", () => {
    expect(detectBrowserLocale(["zh-CN", "en-US"], "zh-CN")).toBe("zh");
    expect(detectBrowserLocale(["zh-TW"], "zh-TW")).toBe("zh");
    expect(detectBrowserLocale(["zh-Hant-HK"], "zh-Hant-HK")).toBe("zh");
    expect(detectBrowserLocale(["zh-Hans"], "zh-Hans")).toBe("zh");
    expect(detectBrowserLocale(["zh_CN"], "zh_CN")).toBe("zh");
    expect(detectBrowserLocale(["zh"], "zh")).toBe("zh");
    expect(detectBrowserLocale([], "zh-SG")).toBe("zh");
    expect(detectBrowserLocale(["en-US", "zh-CN"], "en-US")).toBe("en");
    expect(detectBrowserLocale(["fr-FR", "de-DE"], "fr-FR")).toBe("en");
    expect(detectBrowserLocale(undefined, undefined)).toBe("en");

    const storage = memoryStorage();
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN", "zh"],
        language: "zh-CN",
      }),
    ).toBe("zh");
  });

  it("lets the Settings choice win over the browser language and survive a reload", () => {
    const storage = memoryStorage();

    // First visit in a Chinese browser -> Chinese.
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("zh");

    // Person chooses English in Settings -> applies immediately and persists.
    setUiLocale("zh");
    const notifications: string[] = [];
    const unsubscribe = subscribeUiLocale(() => notifications.push(getUiLocale()));
    try {
      chooseUiLocale("en", storage);
      expect(getUiLocale()).toBe("en");
      expect(STRINGS.settings.title).toBe(STRINGS_EN.settings.title);
      expect(storage.data.get(LOCALE_STORAGE_KEY)).toBe("en");
      expect(readSavedUiLocale(storage)).toBe("en");
      expect(notifications).toEqual(["en"]);
    } finally {
      unsubscribe();
    }

    // Reload in the same Chinese browser -> still English.
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");

    // Choosing 中文 in an English browser persists and wins on reload.
    chooseUiLocale("zh", storage);
    expect(getUiLocale()).toBe("zh");
    expect(STRINGS.settings.title).toBe(STRINGS_ZH.settings.title);
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["en-US"],
        language: "en-US",
      }),
    ).toBe("zh");
  });

  it("lets ?lang= win over both Settings and the browser for that page without overwriting saved choice", () => {
    const storage = memoryStorage({ [LOCALE_STORAGE_KEY]: "en" });

    expect(parseQueryLocale("?lang=zh")).toBe("zh");
    expect(parseQueryLocale("?lang=zh-TW")).toBe("zh");
    expect(parseQueryLocale("?lang=en")).toBe("en");
    expect(parseQueryLocale("?lang=")).toBeNull();
    expect(parseQueryLocale("")).toBeNull();

    // ?lang=zh wins over saved "en" and English browser for this page.
    expect(
      resolveUiLocale({
        search: "?lang=zh",
        storage,
        languages: ["en-US"],
        language: "en-US",
      }),
    ).toBe("zh");
    // Saved preference stays "en" when reopening without ?lang=.
    expect(readSavedUiLocale(storage)).toBe("en");
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");

    // ?lang=en wins over saved "zh" and Chinese browser.
    writeSavedUiLocale(storage, "zh");
    expect(
      resolveUiLocale({
        search: "?lang=en",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");
  });

  it("renders English and 中文 each in its own language in Settings even without a project open", () => {
    const renderDialog = () =>
      renderToStaticMarkup(
        <ProjectSettingsDialog
          project={null}
          settings={null}
          conversation={null}
          profiles={[]}
          agents={[]}
          catalogLoading={false}
          profilesUnavailable={false}
          agentsUnavailable={false}
          catalogError={null}
          legacySessions={[]}
          legacyRuns={[]}
          timelines={new Map()}
          pendingProviderChange={null}
          onRefreshCatalog={() => {}}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateSettings={async () => {}}
          onCreateProfile={async p => ({ ...p, id: "p-1" })}
          onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "p", agentId: "claude", env: [] })}
          onDeleteProfile={async () => {}}
          onClose={() => {}}
        />,
      );

    setUiLocale("en");
    const enHtml = renderDialog();
    expect(enHtml).toContain('data-language-switcher="en"');
    expect(enHtml).toContain(">English<");
    expect(enHtml).toContain(">中文<");
    expect(enHtml).toContain('data-locale-option="en"');
    expect(enHtml).toContain('aria-pressed="true"');

    setUiLocale("zh");
    const zhHtml = renderDialog();
    expect(zhHtml).toContain('data-language-switcher="zh"');
    expect(zhHtml).toContain(">English<");
    expect(zhHtml).toContain(">中文<");
    expect(zhHtml).toContain(STRINGS_ZH.settings.languageLabel);

    const standalone = renderToStaticMarkup(<LanguageSwitcher />);
    expect(standalone).toContain(">English<");
    expect(standalone).toContain(">中文<");
  });

  it("avoids the word 说 in new Chinese UI texts", () => {
    const newZhTexts = [
      STRINGS_ZH.settings.languageLabel,
      STRINGS_ZH.settings.languageHint,
      STRINGS_ZH.settings.closeSettings,
      STRINGS_ZH.settings.settingsSectionsLabel,
      STRINGS_ZH.settings.historyNoEvents,
      STRINGS_ZH.settings.historyEventsFoldedEmpty,
    ];
    for (const text of newZhTexts) {
      expect(text.includes("说"), `Unexpected 说 in: ${text}`).toBe(false);
    }
  });
});

describe("first-use 2.2: sidebar has no Files section, texts, or styles", () => {
  it("omits Files from expanded sidebar, icon rail, and drawer in both languages", () => {
    const props = {
      projects: [],
      selectedProjectId: null,
      taskGroups: groupWorkItemsForSidebar([]),
      selectedTaskId: null,
      canToggleExpandInPlace: false,
      onToggleExpandInPlace: () => {},
      onSelectProject: () => {},
      onOpenAddProject: () => {},
      onSelectTask: () => {},
      onOpenSettings: () => {},
      connectionStatus: "Connected" as const,
      isDemoMode: true,
    };

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const expanded = renderToStaticMarkup(<Sidebar {...props} sidebarMode="expanded" />);
      const rail = renderToStaticMarkup(<Sidebar {...props} sidebarMode="rail" />);
      const drawer = renderToStaticMarkup(
        <SidebarView {...props} sidebarMode="rail" drawerOpen={true} onSetDrawerOpen={() => {}} />,
      );

      for (const html of [expanded, rail, drawer]) {
        expect(html).not.toContain("Files");
        expect(html).not.toContain("文件");
        expect(html).not.toContain("📁");
        expect(html).not.toContain("m8-sidebar-files-body");
        expect(html).not.toContain("m8-file-row");
      }
    }

    expect("filesHeading" in STRINGS_EN.sidebar).toBe(false);
    expect("files" in STRINGS_EN).toBe(false);
    expect("filesHeading" in STRINGS_ZH.sidebar).toBe(false);
    expect("files" in STRINGS_ZH).toBe(false);

    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(shellCss).not.toContain(".m8-file-row");
    expect(shellCss).not.toContain(".m8-sidebar-files-body");
    expect(shellCss).not.toContain(".m8-file-path");
    expect(shellCss).not.toContain(".m8-file-preview-path");
    expect(shellCss).not.toContain(".m8-sidebar-placeholder-note");
  });
});

describe("first-use 2.3: History opens at newest event with briefing collapsed", () => {
  it("collapses coordinator and board-draft system briefings to one line while showing the error", () => {
    const coordSession: SessionInfo = {
      id: "sess-coord-err",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Project coordinator",
      cwd: "/repo",
      status: "error",
      role: "coordinator",
      createdAt: "2026-12-04T10:00:00.000Z",
    };
    const coordEvents: AgentEvent[] = [
      {
        kind: "user_message",
        coordinatorTurnKind: "briefing",
        text: "You are this project's coordinator.\n\nSecond line of a long briefing.\nThird line.",
      },
      { kind: "agent_message", messageId: "m-1", text: "Started checking the repo.", final: true },
      { kind: "error", message: "Model not found: does-not-exist" },
    ];

    const draftSession: SessionInfo = {
      id: "sess-draft-err",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Draft board",
      cwd: "/repo",
      status: "error",
      createdAt: "2026-12-04T10:05:00.000Z",
    };
    const draftEvents: AgentEvent[] = [
      {
        kind: "user_message",
        text: "The live board can have local edits that are absent from the checkout. Call get_board first.\n\nMore instructions.",
      },
      { kind: "error", message: "The selected model is unavailable." },
    ];

    const coordVm = deriveSessionViewModel(coordSession, coordEvents);
    const draftVm = deriveSessionViewModel(draftSession, draftEvents);

    const draftPresentation = getHistoryEventPresentation(draftSession, draftVm.items[0]!);
    expect(isHistoryBriefingEvent(draftPresentation)).toBe(true);
    expect(draftPresentation.kindCode).toBe("system_briefing");

    expect(formatHistoryBriefingPreview("\n  First line   with  spaces \nSecond line")).toBe(
      "First line with spaces",
    );

    const html = renderToStaticMarkup(
      <HistoryView
        sessions={[coordVm, draftVm]}
        runs={[]}
        timelines={new Map([[coordSession.id, coordEvents], [draftSession.id, draftEvents]])}
        coordinatorSessionId={coordSession.id}
        initialSessionId={draftSession.id}
      />,
    );

    // Both coordinator briefing and board-draft briefing render as collapsed <details> (no open attr).
    expect(html).toContain('<details class="m8-history-event m8-history-briefing" data-history-event-kind="system_briefing">');
    expect(html).not.toContain('m8-history-briefing" data-history-event-kind="system_briefing" open');
    expect(html).toContain('class="m8-history-briefing-summary"');
    expect(html).toContain('class="m8-history-briefing-preview"');
    // Both errors are present in their detail panes.
    expect(html).toContain("Model not found: does-not-exist");
    expect(html).toContain("The selected model is unavailable.");
  });

  it("scrolls the History timeline to the newest event and honors initialSessionId", () => {
    const timeline = { scrollTop: 0, scrollHeight: 1400, clientHeight: 360 };
    scrollHistoryTimelineToNewest(timeline);
    expect(timeline.scrollTop).toBe(1400);
    expect(isHistoryTimelineNearNewest({ scrollTop: 1020, scrollHeight: 1400, clientHeight: 360 })).toBe(true);
    expect(isHistoryTimelineNearNewest({ scrollTop: 0, scrollHeight: 1400, clientHeight: 360 })).toBe(false);

    const makeEntry = (id: string) => ({
      vm: deriveSessionViewModel(
        {
          id,
          projectId: "p1",
          profileId: "default:claude",
          agentId: "claude",
          title: id,
          cwd: "/repo",
          status: "idle",
          createdAt: "2026-12-04T10:00:00.000Z",
        },
        [],
      ),
    });
    const entries = [makeEntry("s-old"), makeEntry("s-new")];
    expect(resolveSelectedHistorySessionId(entries, null, "s-new")).toBe("s-new");
    expect(resolveSelectedHistorySessionId(entries, "s-old", "s-new")).toBe("s-old");
    expect(resolveSelectedHistorySessionId(entries, "missing", "s-new")).toBe("s-new");
    expect(resolveSelectedHistorySessionId(entries, null, null)).toBe("s-old");
  });
});

function deferred<T>() {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolvePromise = res;
    rejectPromise = rej;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

describe("first-use 3.1: offer to create the repository or first commit", () => {
  it("sends initializeGit only on explicit consent and distinguishes coded offers from plain refusals", async () => {
    const originalFetch = globalThis.fetch;
    const bodies: unknown[] = [];
    const responses = [
      Response.json(
        { error: "This folder has no Git repository.", code: "not_git_repository" },
        { status: 400 },
      ),
      Response.json(
        { error: "This branch has no commits.", code: "no_commits" },
        { status: 400 },
      ),
      Response.json(
        { error: "Choose a folder other than your home folder or its parents." },
        { status: 400 },
      ),
      Response.json(
        {
          id: "proj-new",
          name: "empty-app",
          path: "/tmp/empty-app",
          addedAt: "2027-01-01T00:00:00.000Z",
        },
        { status: 201 },
      ),
    ];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
      return responses.shift()!;
    }) as unknown as typeof fetch;

    try {
      const api = createApiClient("tok");

      await expect(api.addProject("/tmp/empty-app")).rejects.toMatchObject({
        status: 400,
        code: "not_git_repository",
        message: "This folder has no Git repository.",
      });
      await expect(api.addProject("/tmp/unborn-app")).rejects.toMatchObject({
        status: 400,
        code: "no_commits",
        message: "This branch has no commits.",
      });

      let plainErr: unknown;
      try {
        await api.addProject("/Users/alice");
      } catch (err) {
        plainErr = err;
      }
      expect(plainErr).toBeInstanceOf(ApiClientError);
      expect((plainErr as ApiClientError).status).toBe(400);
      expect((plainErr as ApiClientError).code).toBeUndefined();

      const created = await api.addProject("/tmp/empty-app", { initializeGit: true });
      expect(created.id).toBe("proj-new");

      expect(bodies).toEqual([
        { path: "/tmp/empty-app" },
        { path: "/tmp/unborn-app" },
        { path: "/Users/alice" },
        { path: "/tmp/empty-app", initializeGit: true },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("offers creating repository or first commit after folder picker, adds nothing on decline, and blocks duplicate clicks", async () => {
    const addCalls: Array<{ path: string; options?: AddProjectOptions }> = [];
    let nextResult: "not_git" | "no_commits" | "plain_refusal" | "ok" = "not_git";
    let initDeferred: ReturnType<typeof deferred<void>> | null = null;

    let flowState: AddProjectFlowState = createInitialAddProjectFlowState();
    const controller = createAddProjectFlowController({
      onPickDirectory: async () => ({ status: "picked", path: "/tmp/fresh-folder" }),
      onAdd: async (path, options) => {
        addCalls.push({ path, options });
        if (options?.initializeGit && initDeferred) {
          return initDeferred.promise;
        }
        if (nextResult === "not_git") {
          throw new ApiClientError(400, "This folder has no Git repository.", "not_git_repository");
        }
        if (nextResult === "no_commits") {
          throw new ApiClientError(400, "This branch has no commits.", "no_commits");
        }
        if (nextResult === "plain_refusal") {
          throw new ApiClientError(
            400,
            "This folder is inside a Git repository. Choose the repository root.",
          );
        }
      },
      onStateChange: next => {
        flowState = next;
      },
    });

    // 1. Plain folder -> offer appears, no error banner.
    await controller.startAddProject();
    expect(flowState.pendingGitInit).toEqual({
      path: "/tmp/fresh-folder",
      code: "not_git_repository",
    });
    expect(flowState.error).toBeNull();
    expect(addCalls).toEqual([{ path: "/tmp/fresh-folder", options: undefined }]);

    const enOfferHtml = renderToStaticMarkup(
      <GitInitOfferDialog
        offer={flowState.pendingGitInit!}
        submitting={false}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(enOfferHtml).toContain(STRINGS_EN.addProject.gitInitMissingRepo);
    expect(enOfferHtml).toContain(STRINGS_EN.addProject.gitInitFilesSafe);
    expect(enOfferHtml).toContain(STRINGS_EN.addProject.gitInitCreateRepo);
    expect(enOfferHtml).toContain("Don&#x27;t create");

    // 2. Declining adds nothing and clears the offer.
    controller.declineGitInit();
    expect(flowState.pendingGitInit).toBeUndefined();
    expect(addCalls).toHaveLength(1);

    // 3. Re-add and accept with a double click -> sends initializeGit: true once.
    await controller.startAddProject();
    initDeferred = deferred<void>();
    const firstAccept = controller.acceptGitInit();
    const secondAccept = controller.acceptGitInit();
    expect(flowState.phase).toBe("adding");
    expect(addCalls.filter(c => c.options?.initializeGit)).toHaveLength(1);
    initDeferred.resolve();
    await Promise.all([firstAccept, secondAccept]);
    expect(flowState.pendingGitInit).toBeUndefined();
    expect(flowState.phase).toBe("idle");
    expect(flowState.error).toBeNull();

    // 4. Repository without commits -> offer names the missing first commit (tested in ZH too).
    initDeferred = null;
    nextResult = "no_commits";
    await controller.startAddProject();
    expect(flowState.pendingGitInit).toEqual({
      path: "/tmp/fresh-folder",
      code: "no_commits",
    });
    setUiLocale("zh");
    const zhCommitHtml = renderToStaticMarkup(
      <GitInitOfferDialog
        offer={flowState.pendingGitInit!}
        submitting={false}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(zhCommitHtml).toContain(STRINGS_ZH.addProject.gitInitNoCommits);
    expect(zhCommitHtml).toContain(STRINGS_ZH.addProject.gitInitStagedSafe);
    expect(zhCommitHtml).toContain(STRINGS_ZH.addProject.gitInitCreateCommit);
    controller.declineGitInit();

    // 5. Plain 400 refusal without code -> localized Chinese reason and no offer.
    nextResult = "plain_refusal";
    await controller.startAddProject();
    expect(flowState.pendingGitInit).toBeUndefined();
    expect(flowState.error).toBe(STRINGS_ZH.serverMessages.insideGitRepository);
  });

  it("offers creating repository or first commit inside the manual path dialog and refuses uncoded errors without an offer", async () => {
    const addCalls: Array<{ path: string; options?: AddProjectOptions }> = [];
    let closedCount = 0;
    let mode: "not_git" | "no_commits" | "home" | "ok" = "not_git";

    const runDialog = () => {
      let state: FallbackAddProjectDialogState = createInitialFallbackAddProjectDialogState();
      const controller = createFallbackAddProjectDialogController({
        onAdd: async (path, options) => {
          addCalls.push({ path, options });
          if (options?.initializeGit) return;
          if (mode === "not_git") {
            throw new ApiClientError(400, "This folder has no Git repository.", "not_git_repository");
          }
          if (mode === "no_commits") {
            throw new ApiClientError(400, "This branch has no commits.", "no_commits");
          }
          if (mode === "home") {
            throw new ApiClientError(
              400,
              "Choose a folder other than your home folder or its parents.",
            );
          }
        },
        onClose: () => {
          closedCount += 1;
        },
        onStateChange: next => {
          state = next;
        },
      });
      return { controller, getState: () => state };
    };

    // Plain folder -> offer inside dialog, decline closes without adding.
    const first = runDialog();
    first.controller.setPath("/tmp/plain-dir");
    await first.controller.submit();
    expect(first.getState().offer).toEqual({
      path: "/tmp/plain-dir",
      code: "not_git_repository",
    });
    expect(first.getState().error).toBeNull();
    const offerHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={first.getState()}
        onPathChange={() => {}}
        onSubmit={() => {}}
        onAcceptOffer={() => {}}
        onDeclineOffer={() => {}}
        onClose={() => {}}
      />,
    );
    expect(offerHtml).toContain('data-git-init-offer="not_git_repository"');
    expect(offerHtml).toContain(STRINGS_EN.addProject.gitInitCreateRepo);
    expect(offerHtml).toContain(STRINGS_EN.addProject.gitInitFilesSafe);

    first.controller.declineOffer();
    expect(closedCount).toBe(1);
    expect(addCalls).toEqual([{ path: "/tmp/plain-dir", options: undefined }]);

    // Editing path clears an existing offer; accepting sends initializeGit: true and closes.
    mode = "no_commits";
    const second = runDialog();
    second.controller.setPath("/tmp/unborn-dir");
    await second.controller.submit();
    expect(second.getState().offer?.code).toBe("no_commits");
    second.controller.setPath("/tmp/other-dir");
    expect(second.getState().offer).toBeNull();
    await second.controller.submit();
    expect(second.getState().offer).toEqual({ path: "/tmp/other-dir", code: "no_commits" });
    await second.controller.acceptOffer();
    expect(closedCount).toBe(2);
    expect(addCalls.at(-1)).toEqual({ path: "/tmp/other-dir", options: { initializeGit: true } });

    // Home folder refusal (no code) -> localized error in Chinese, no offer.
    setUiLocale("zh");
    mode = "home";
    const third = runDialog();
    third.controller.setPath("/Users/alice");
    await third.controller.submit();
    expect(third.getState().offer).toBeNull();
    expect(third.getState().error).toBe(STRINGS_ZH.serverMessages.homeFolderNotAllowed);

    // Unknown server messages stay verbatim in Chinese.
    expect(localizeAddProjectServerMessage("Custom disk error", "zh")).toBe("Custom disk error");
  });

  it("wires demo stub states for empty folder, no commits, and manual path dialog", async () => {
    expect(parseDemoConfig("?demo=m8&add=empty&draft=quota")).toEqual({
      mode: "m8",
      projectId: undefined,
      taskId: undefined,
      view: undefined,
      board: { add: "empty", draft: "quota" },
    });

    const emptyStub = createM8StubRuntime({ add: "empty" });
    const picked = await emptyStub.api.pickDirectory();
    expect(picked).toEqual({ status: "picked", path: "/workspace/new-empty-folder" });
    await expect(emptyStub.api.addProject("/workspace/new-empty-folder")).rejects.toMatchObject({
      status: 400,
      code: "not_git_repository",
    });
    const added = await emptyStub.api.addProject("/workspace/new-empty-folder", {
      initializeGit: true,
    });
    expect(added.path).toBe("/workspace/new-empty-folder");

    const manualStub = createM8StubRuntime({ add: "manual" });
    expect((await manualStub.api.pickDirectory()).status).toBe("unsupported");
    await expect(manualStub.api.addProject("/workspace/no-commits")).rejects.toMatchObject({
      status: 400,
      code: "no_commits",
    });
    await expect(manualStub.api.addProject("/workspace/home")).rejects.toMatchObject({
      status: 400,
      code: undefined,
    });
  });
});

describe("first-use 3.2: dialog-free Board drafting and failure reasons", () => {
  const agents = [
    { id: "claude", name: "Claude Code" },
    { id: "codex", name: "Codex" },
  ];
  const profiles: Profile[] = [
    { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
    { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
  ];
  const checks = new Map<string, ProfileCheckResult>([
    [
      "default:codex",
      {
        profileId: "default:codex",
        auth: "authenticated",
        mcp: true,
        models: [{ id: "gpt-5.4", name: "GPT-5.4" }],
        currentModel: "gpt-5.4",
        checkedAt: "2027-01-01T00:00:00.000Z",
      },
    ],
  ]);

  it("removes DraftBoardDialog and its unused texts, and keeps new Chinese strings free of 说", () => {
    expect(existsSync(resolve(import.meta.dir, "../views/DraftBoardDialog.tsx"))).toBe(false);
    for (const removedKey of [
      "draftDialogSubtitle",
      "draftDialogChooseProfile",
      "draftDialogRefreshing",
      "draftDialogCheckingProfiles",
      "draftDialogNoProfiles",
      "draftDialogStarting",
    ]) {
      expect(removedKey in STRINGS_EN.board.empty).toBe(false);
      expect(removedKey in STRINGS_ZH.board.empty).toBe(false);
    }

    const zhTexts = [
      ...Object.values(STRINGS_ZH.addProject),
      ...Object.values(STRINGS_ZH.serverMessages),
      STRINGS_ZH.board.empty.draftAgain,
      STRINGS_ZH.board.empty.draftFailedTitle,
      STRINGS_ZH.board.empty.draftQuotaTitle,
      STRINGS_ZH.board.empty.draftStatusOpenInHistory,
      STRINGS_ZH.board.empty.draftQuotaReached("Codex · GPT-5.4"),
    ];
    for (const text of zhTexts) {
      expect(text.includes("说"), `Unexpected 说 in: ${text}`).toBe(false);
    }
  });

  it("POSTs {} to /board/draft, opens Settings → Agents on 409 coordinator_required, and parses 201 and errors", async () => {
    const originalFetch = globalThis.fetch;
    const bodies: unknown[] = [];
    const responses = [
      Response.json(
        { error: "Select a coordinator in agent settings first", code: "coordinator_required" },
        { status: 409 },
      ),
      Response.json(
        { sessionId: "draft-1", profileId: "default:codex", agentId: "codex", model: "gpt-5.4" },
        { status: 201 },
      ),
      Response.json(
        {
          error: "Could not apply and verify the requested model. Check the profile and model selection.",
          profileId: "default:codex",
          agentId: "codex",
          model: "bad-model",
          sessionId: "draft-2",
        },
        { status: 409 },
      ),
    ];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
      return responses.shift()!;
    }) as unknown as typeof fetch;

    try {
      const api = createApiClient("tok");
      expect(await api.draftBoard("proj-1")).toEqual({
        status: "coordinator_required",
        message: "Select a coordinator in agent settings first",
      });
      expect(await api.draftBoard("proj-1")).toEqual({
        status: "started",
        sessionId: "draft-1",
        profileId: "default:codex",
        agentId: "codex",
        model: "gpt-5.4",
      });
      expect(await api.draftBoard("proj-1")).toEqual({
        status: "error",
        message:
          "Could not apply and verify the requested model. Check the profile and model selection.",
        profileId: "default:codex",
        agentId: "codex",
        model: "bad-model",
        sessionId: "draft-2",
        httpStatus: 409,
      });
      expect(bodies).toEqual([{}, {}, {}]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // dispatchBoardIntent opens Settings → Agents on coordinator_required without starting a draft.
    const onCoordinatorRequired = mock(() => {});
    const onDraftStarted = mock(() => {});
    const stubApi: BoardIntentApi = {
      runBoardTests: async () => ({ status: "started", runId: "r-1" }),
      markBoardSeen: async () => {},
      draftBoard: async () => ({
        status: "coordinator_required",
        message: "Select a coordinator in agent settings first",
      }),
      rearrangeBoardGraph: async () => ({ status: "ok", boardRev: 1 }),
      moveBoardFeature: async () => ({ status: "ok", boardRev: 1 }),
    };
    const ctx: BoardIntentContext = {
      projectId: "proj-1",
      scene: {} as BoardIntentContext["scene"],
      lastSeq: 1,
      api: stubApi,
      navigate: () => {},
      zoomOut: () => {},
      setLens: () => {},
      setView: () => {},
      confirmGraphRearrange: () => false,
      onDraftStarted,
      onCoordinatorRequired,
      openMoveDialog: () => {},
      onAskAgent: () => {},
      refetchScene: async () => {},
      onConflict: () => {},
      onError: () => {},
    };
    await dispatchBoardIntent(
      { code: "draft_board", params: {}, enabled: true, disabledReason: null },
      ctx,
    );
    expect(onCoordinatorRequired).toHaveBeenCalledTimes(1);
    expect(onDraftStarted).not.toHaveBeenCalled();
  });

  it("names agent and model (or Agent default) while drafting, and shows failure reasons, quota resets, Draft again, and Agent settings", () => {
    const project: Project = {
      id: "empty-repo",
      name: "Empty Repo",
      path: "/tmp/empty-repo",
      addedAt: "2027-01-01T00:00:00.000Z",
    };

    // 1. Missing model means Agent default (with currentModel if known, or bare Agent default).
    expect(
      formatDraftAgentAndModel({
        profileId: "default:claude",
        agentId: "claude",
        model: undefined,
        profiles,
        agents,
        locale: "en",
      })?.combined,
    ).toBe("Claude Code · Agent default");
    expect(
      formatDraftAgentAndModel({
        profileId: "default:claude",
        agentId: "claude",
        model: undefined,
        profiles,
        agents,
        locale: "zh",
      })?.combined,
    ).toBe("Claude Code · Agent 默认");
    expect(
      formatDraftAgentAndModel({
        profileId: "default:codex",
        agentId: "codex",
        model: undefined,
        profiles,
        agents,
        checksByProfileId: checks,
        locale: "en",
      })?.combined,
    ).toBe("Codex · Agent default (GPT-5.4)");

    // 2. Running draft names Codex and GPT-5.4 and links to History.
    const runningSession = deriveSessionViewModel(
      {
        id: "draft-run-1",
        projectId: project.id,
        profileId: "default:codex",
        agentId: "codex",
        model: "gpt-5.4",
        title: "Draft board",
        cwd: project.path,
        status: "running",
        createdAt: "2027-01-01T09:00:00.000Z",
      },
      [
        {
          kind: "tool_call",
          toolCallId: "tc-1",
          title: "Inspecting repository structure",
          status: "in_progress",
        },
      ],
    );
    const runningVm = resolveBoardDraftViewModel({
      tracked: startedDraftState({
        status: "started",
        sessionId: "draft-run-1",
        profileId: "default:codex",
        agentId: "codex",
        model: "gpt-5.4",
      }),
      session: runningSession,
      profiles,
      agents,
      checksByProfileId: checks,
      locale: "en",
    });
    expect(runningVm?.kind).toBe("running");
    const runningHtml = renderToStaticMarkup(
      <BoardNotFoundState
        project={project}
        draft={runningVm}
        onDraftBoard={() => {}}
        onOpenAgentSettings={() => {}}
        onJumpToSession={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(runningHtml).toContain("Codex · GPT-5.4");
    expect(runningHtml).toContain("Inspecting repository structure");
    expect(runningHtml).toContain("Open in History →");
    expect(runningHtml).not.toContain("Open in Chat");

    // 3. Async model error from session events -> shows reason, agent+model, Draft again, Agent settings, Open in History.
    const failedSession = deriveSessionViewModel(
      {
        id: "draft-err-1",
        projectId: project.id,
        profileId: "default:codex",
        agentId: "codex",
        model: "nonexistent-model",
        title: "Draft board",
        cwd: project.path,
        status: "error",
        createdAt: "2027-01-01T09:05:00.000Z",
      },
      [
        { kind: "error", message: "Agent prompt failed: Model not found: nonexistent-model" },
        { kind: "status", status: "error", detail: "Model not found: nonexistent-model" },
      ],
    );
    const failedVm = resolveBoardDraftViewModel({
      tracked: startedDraftState({
        status: "started",
        sessionId: "draft-err-1",
        profileId: "default:codex",
        agentId: "codex",
        model: "nonexistent-model",
      }),
      session: failedSession,
      profiles,
      agents,
      checksByProfileId: checks,
      locale: "en",
    });
    expect(failedVm?.kind).toBe("failed");
    const failedHtml = renderToStaticMarkup(
      <BoardNotFoundState
        project={project}
        draft={failedVm}
        onDraftBoard={() => {}}
        onOpenAgentSettings={() => {}}
        onJumpToSession={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(failedHtml).toContain('role="alert"');
    expect(failedHtml).toContain("Codex · nonexistent-model");
    expect(failedHtml).toContain("Model not found: nonexistent-model");
    expect(failedHtml).toContain("Draft again");
    expect(failedHtml).toContain(STRINGS_EN.agents.openAgentSettings);
    expect(failedHtml).toContain("Open in History →");

    // 4. Quota / usage limit error -> names agent + model, reset time, Agent settings, Draft again (EN & ZH).
    const quotaSession = deriveSessionViewModel(
      {
        id: "draft-quota-1",
        projectId: project.id,
        profileId: "default:codex",
        agentId: "codex",
        model: "gpt-5.4",
        title: "Draft board",
        cwd: project.path,
        status: "error",
        createdAt: "2027-01-01T09:10:00.000Z",
      },
      [
        {
          kind: "error",
          message: "Agent prompt failed: Usage limit reached",
          quota: {
            model: "gpt-5.4",
            hint: "Choose another model in the profile",
            code: "choose_another_model",
            resetsAt: "2027-01-01T10:30:00.000Z",
          },
        },
        { kind: "status", status: "error", detail: "quota" },
      ],
    );
    const quotaVmEn = resolveBoardDraftViewModel({
      tracked: startedDraftState({
        status: "started",
        sessionId: "draft-quota-1",
        profileId: "default:codex",
        agentId: "codex",
        model: "gpt-5.4",
      }),
      session: quotaSession,
      profiles,
      agents,
      checksByProfileId: checks,
      locale: "en",
      nowMs: Date.parse("2027-01-01T09:15:00.000Z"),
    });
    expect(quotaVmEn?.kind).toBe("failed");
    if (quotaVmEn?.kind === "failed") {
      expect(quotaVmEn.quota).not.toBeNull();
      expect(quotaVmEn.quota?.headline).toBe("Codex · GPT-5.4 reached its usage limit.");
      expect(quotaVmEn.quota?.resetsLabel).toBeTruthy();
      expect(quotaVmEn.needsAgentSettings).toBe(true);
    }
    const quotaHtmlEn = renderToStaticMarkup(
      <DraftSessionStatusInline
        draft={quotaVmEn!}
        onDraftAgain={() => {}}
        onOpenAgentSettings={() => {}}
        onJumpToSession={() => {}}
      />,
    );
    expect(quotaHtmlEn).toContain("Codex · GPT-5.4 reached its usage limit.");
    expect(quotaHtmlEn).toContain("Limit resets:");
    expect(quotaHtmlEn).toContain("Draft again");
    expect(quotaHtmlEn).toContain(STRINGS_EN.agents.openAgentSettings);

    // 5. Known server errors translate to Chinese; 503 service unavailable omits Agent settings.
    setUiLocale("zh");
    expect(
      localizeDraftServerMessage(
        "Could not apply and verify the requested model. Check the profile and model selection.",
        "zh",
      ),
    ).toBe(STRINGS_ZH.serverMessages.modelRejected);
    expect(localizeDraftServerMessage("Unknown backend detail", "zh")).toBe(
      "Unknown backend detail",
    );
    expect(
      draftFailureNeedsAgentSettings({
        message: "Session service is unavailable",
        httpStatus: 503,
      }),
    ).toBe(false);

    const unavailableVm = resolveBoardDraftViewModel({
      tracked: failedDraftState({
        status: "error",
        message: "Session service is unavailable",
        httpStatus: 503,
      }),
      session: null,
      profiles,
      agents,
      locale: "zh",
    });
    const unavailableHtml = renderToStaticMarkup(
      <DraftSessionStatusInline
        draft={unavailableVm!}
        onDraftAgain={() => {}}
        onOpenAgentSettings={() => {}}
        onJumpToSession={() => {}}
      />,
    );
    expect(unavailableHtml).toContain(STRINGS_ZH.serverMessages.sessionServiceUnavailable);
    expect(unavailableHtml).toContain(STRINGS_ZH.board.empty.draftAgain);
    expect(unavailableHtml).not.toContain("data-board-draft-agent-settings");
    expect(unavailableHtml).not.toContain("data-board-draft-history");
  });

  it("supports demo stub drafting states: coordinator_required, running, bad model, and quota", async () => {
    const defaultStub = createM8StubRuntime();
    expect(await defaultStub.api.draftBoard("empty-repo")).toEqual({
      status: "coordinator_required",
      message: "Select a coordinator in agent settings first",
    });

    const runningRes = await defaultStub.api.draftBoard("records");
    expect(runningRes.status).toBe("started");
    if (runningRes.status === "started") {
      expect(runningRes.profileId).toBe("default:claude");
      expect(runningRes.model).toBe("claude-opus-4-6");
    }

    const quotaStub = createM8StubRuntime({ draft: "quota" });
    const quotaRes = await quotaStub.api.draftBoard("empty-repo");
    expect(quotaRes.status).toBe("started");
    if (quotaRes.status === "started") {
      const events = await quotaStub.api.getSessionEvents(quotaRes.sessionId);
      expect(events.some(e => e.event.kind === "error" && Boolean(e.event.quota?.resetsAt))).toBe(
        true,
      );
    }

    const unavailableStub = createM8StubRuntime({ draft: "unavailable" });
    expect(await unavailableStub.api.draftBoard("records")).toMatchObject({
      status: "error",
      httpStatus: 503,
    });
  });
});

function collectStrings(value: unknown, path = ""): Array<{ path: string; text: string }> {
  if (typeof value === "string") return [{ path, text: value }];
  if (typeof value === "function") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectStrings(item, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) =>
      collectStrings(entry, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe("first-use 5.1–5.4: failed draft layout, History status text, no internal labels, Chinese History", () => {
  it("5.1: stacks the failed draft error copy at full width above wrapping action buttons", () => {
    const css = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    expect(css).toMatch(
      /\.board-draft-status\.is-error\s*\{[^}]*flex-direction:\s*column;[^}]*align-items:\s*stretch;/su,
    );
    expect(css).toMatch(
      /\.board-draft-error-copy\s*\{[^}]*width:\s*100%;[^}]*flex:\s*none;/su,
    );
    expect(css).toMatch(
      /\.board-draft-status\.is-error\s+\.board-draft-status-actions\s*\{[^}]*width:\s*100%;/su,
    );
    expect(css).toMatch(
      /\.board-draft-agent\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/su,
    );
  });

  it("5.2: History shows the text of every status event with detail, including after a reload replay", () => {
    const draftSession: SessionInfo = {
      id: "sess-draft-model-err",
      projectId: "proj-1",
      profileId: "default:claude",
      agentId: "claude",
      model: "nonexistent-model-xyz-999",
      title: "Draft board",
      cwd: "/repo",
      status: "error",
      createdAt: "2027-01-01T11:47:00.000Z",
    };
    const modelErrorDetail =
      "Could not apply and verify the requested model. Check the profile and model selection.";
    const customDetail = "Process exited with code 1";

    // Simulate reload: snapshot + replayed persisted status events via reduceWorkspace.
    let ws = initialWorkspace;
    ws = reduceWorkspace(ws, {
      type: "snapshot",
      sessions: [draftSession],
      projects: [],
    });
    ws = reduceWorkspace(ws, {
      type: "event",
      envelope: {
        seq: 1,
        sessionId: draftSession.id,
        ts: "2027-01-01T11:47:01.000Z",
        event: { kind: "status", status: "error", detail: modelErrorDetail },
      },
    });
    ws = reduceWorkspace(ws, {
      type: "event",
      envelope: {
        seq: 2,
        sessionId: draftSession.id,
        ts: "2027-01-01T11:47:02.000Z",
        event: { kind: "status", status: "idle", detail: customDetail },
      },
    });

    const replayedEvents = ws.timelines.get(draftSession.id) ?? [];
    const vm = deriveSessionViewModel(draftSession, replayedEvents, {
      agentNames: new Map([["claude", "Claude Code"]]),
    });

    setUiLocale("en");
    const enHtml = renderToStaticMarkup(
      <HistoryView
        sessions={[vm]}
        runs={[]}
        timelines={ws.timelines}
        initialSessionId={draftSession.id}
      />,
    );
    expect(enHtml).toContain('data-history-event-kind="status_notice"');
    expect(enHtml).toContain(modelErrorDetail);
    expect(enHtml).toContain(customDetail);
    expect(formatHistoryStatusDetail("quota", STRINGS_EN)).toBe("Quota exhausted");

    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <HistoryView
        sessions={[vm]}
        runs={[]}
        timelines={ws.timelines}
        initialSessionId={draftSession.id}
      />,
    );
    expect(zhHtml).toContain(STRINGS_ZH.serverMessages.modelRejected);
    expect(zhHtml).toContain(customDetail);
    expect(formatHistoryStatusDetail("quota", STRINGS_ZH)).toBe("额度已用尽");
  });

  it("5.3: removes internal names M8, M1–M7, and ?demo=m8 from all person-visible strings in both languages", () => {
    for (const [locale, catalog] of [
      ["en", STRINGS_EN],
      ["zh", STRINGS_ZH],
    ] as const) {
      for (const { path, text } of collectStrings(catalog)) {
        expect(/\bM[0-9]\b|M1[–-]M7|\?demo=m8/u.test(text), `${locale}.${path} leaked internal name: ${text}`).toBe(
          false,
        );
      }
    }

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const authHtml = renderToStaticMarkup(<SignInScreen onOpenDemo={() => {}} />);
      expect(authHtml).not.toContain("M8");
      expect(authHtml).not.toContain("?demo=m8");
      expect(authHtml).toContain(STRINGS.shell.openDemoPreview);

      const historyHtml = renderToStaticMarkup(
        <HistoryView sessions={[]} runs={[]} timelines={new Map()} />,
      );
      expect(historyHtml).not.toContain("M1–M7");
      expect(historyHtml).not.toContain("M8");
      expect(historyHtml).toContain(STRINGS.settings.historyNotice);
    }

    expect(STRINGS_EN.settings.historyNotice).toContain("Board drafts");
    expect(STRINGS_ZH.settings.historyNotice).toContain("看板起草");
  });

  it("5.4: renders History status badges, event labels, run badges, and Draft board title in Chinese", () => {
    const draftSession: SessionInfo = {
      id: "sess-draft-zh",
      projectId: "proj-1",
      profileId: "default:claude",
      agentId: "claude",
      title: "Draft board",
      cwd: "/repo",
      status: "error",
      createdAt: "2027-01-01T11:47:00.000Z",
    };
    const events: AgentEvent[] = [
      { kind: "status", status: "error", detail: "Could not apply and verify the requested model. Check the profile and model selection." },
      { kind: "tool_call", toolCallId: "t-1", title: "get_board", status: "completed" },
      { kind: "agent_message", messageId: "m-1", text: "Checked repo.", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
    ];
    // Derive in English first, then switch to Chinese to verify HistoryView renders live locale.
    setUiLocale("en");
    const vm = deriveSessionViewModel(draftSession, events, {
      agentNames: new Map([["claude", "Claude Code"]]),
    });

    setUiLocale("zh");
    expect(formatHistorySessionTitle("Draft board")).toBe("起草看板");
    expect(formatHistorySessionTitle("Project coordinator")).toBe("项目主 Agent");
    expect(formatHistorySessionTitle("   ")).toBe("未命名会话");
    expect(formatHistorySessionTitle("Custom title")).toBe("Custom title");

    expect(getStatusBadge("starting").label).toBe("正在启动");
    expect(getStatusBadge("idle").label).toBe("空闲");
    expect(getStatusBadge("running").label).toBe("运行中");
    expect(getStatusBadge("awaiting_approval").label).toBe("等待审批");
    expect(getStatusBadge("error").label).toBe("错误");
    expect(getStatusBadge("error", "quota").label).toBe("额度已用尽");
    expect(getStatusBadge("closed").label).toBe("已关闭");
    expect(getStatusBadge("interrupted").label).toBe("已中断");

    expect(getRunStatusBadge("running").label).toBe("运行中");
    expect(getRunStatusBadge("done").label).toBe("已完成");
    expect(getRunStatusBadge("error").label).toBe("错误");
    expect(getRunStatusBadge("cancelled").label).toBe("已取消");

    const html = renderToStaticMarkup(
      <HistoryView
        sessions={[vm]}
        runs={[]}
        timelines={new Map([[draftSession.id, events]])}
        initialSessionId={draftSession.id}
      />,
    );

    expect(html).toContain(">起草看板<");
    expect(html).not.toContain(">Draft board<");
    expect(html).toContain(">错误<");
    expect(html).not.toContain(">Error<");
    expect(html).toContain(">状态提示<");
    expect(html).not.toContain(">status notice<");
    expect(html).toContain(">工具调用<");
    expect(html).not.toContain(">tool call<");
    expect(html).toContain(">Agent 消息<");
    expect(html).not.toContain(">agent message<");
    expect(html).toContain(">回合结束<");
    expect(html).not.toContain(">turn end<");

    // All newly added Chinese History strings stay free of 说.
    const newZhHistoryTexts = [
      STRINGS_ZH.shell.openDemoPreview,
      STRINGS_ZH.shell.m8BackendUnavailableTitle,
      STRINGS_ZH.shell.m8BackendUnavailableBody,
      STRINGS_ZH.settings.historyNotice,
      STRINGS_ZH.settings.legacySessionsTitle,
      STRINGS_ZH.settings.noLegacySessions,
      STRINGS_ZH.settings.historyEventAgentMessage,
      STRINGS_ZH.settings.historyEventAgentThought,
      STRINGS_ZH.settings.historyEventToolCall,
      STRINGS_ZH.settings.historyEventApproval,
      STRINGS_ZH.settings.historyEventTurnEnd,
      STRINGS_ZH.settings.historyEventStatusNotice,
      STRINGS_ZH.settings.historyEventPlan,
      STRINGS_ZH.settings.historyEventSubagent,
      STRINGS_ZH.settings.historyEventError,
      STRINGS_ZH.settings.historySessionTitleCoordinator,
      STRINGS_ZH.settings.historySessionTitleUntitled,
      ...Object.values(STRINGS_ZH.settings.historyStatusBadges),
      ...Object.values(STRINGS_ZH.settings.historyRunStatusBadges),
    ];
    for (const text of newZhHistoryTexts) {
      expect(text.includes("说"), `Unexpected 说 in: ${text}`).toBe(false);
    }
  });
});
