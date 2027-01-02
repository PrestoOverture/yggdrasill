import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BoardScene,
  ConversationEntry,
  Project,
  ProjectConversation,
  ProjectSettings,
  WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import {
  getStrings,
  setUiLocale,
  STRINGS_EN,
  STRINGS_ZH,
  type UiLocale,
} from "../i18n/strings.js";
import { AddProjectDialogView, GitInitOfferDialog } from "../views/AddProjectDialog.js";
import { BoardView } from "../views/BoardView.js";
import {
  ApprovalDecisionPanel,
  ApprovalResolvedPanel,
  CollapsibleCommand,
} from "../views/M8DecisionControls.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { MoveFeatureDialog } from "../views/MoveFeatureDialog.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { createInitialFallbackAddProjectDialogState } from "./add-project.js";
import {
  beginPostMergeUpdate,
  createBoardSceneM8State,
  createBoardSceneSyncController,
  detectNewlyLandedWorkItemIds,
  dispatchBoardM8Intent,
  IDLE_BOARD_POST_MERGE,
  reconcilePostMergeUpdate,
  type BoardSceneSyncApi,
} from "./board-m8.js";
import {
  AFTER_ADD_PROJECT,
  AFTER_SETTINGS,
  attachDialogFocus,
  captureDialogOpener,
  getTabbableElements,
  handleDialogTabKey,
  type DialogContainerLike,
  type DialogFocusDocumentLike,
  type FocusableElementLike,
  type KeyboardEventLike,
} from "./focus.js";
import {
  getMaxEntrySeq,
  hasAnsweredLaterUserMessage,
  resolveVisibleStopNotice,
  type ActiveStopNotice,
} from "./m8-cards.js";
import {
  analyzeApprovalCommand,
  buildLiveBarViewModel,
  computeCommandCharsPerLine,
  estimateCommandDisplayColumns,
  measureFirstLineVisualRows,
} from "./m8-legibility.js";
import {
  applyConversationSnapshot,
  applySettingsSnapshot,
  createInitialM8ProjectState,
  isProjectCoordinatorPending,
} from "./m8-store.js";

afterEach(() => setUiLocale("en"));

const SAMPLE_PROJECT: Project = {
  id: "records",
  name: "records",
  path: "/tmp/records",
  addedAt: "2026-12-01T00:00:00.000Z",
};

const SHA_BEFORE = "a".repeat(40);
const SHA_AFTER = "b".repeat(40);

function makeFakeDialogEnv() {
  const body = { id: "body" };
  let active: unknown = body;
  const listeners = new Set<(event: KeyboardEventLike) => void>();
  const bySelector = new Map<string, FocusableElementLike>();
  const modals: DialogContainerLike[] = [];

  const makeEl = (
    name: string,
    opts: {
      canFocus?: boolean;
      disabled?: boolean;
      hidden?: boolean;
      inert?: boolean;
      zeroRect?: boolean;
      tabIndex?: number;
      tagName?: string;
      type?: string;
      radioName?: string;
      checked?: boolean;
    } = {},
  ): FocusableElementLike & { id: string; isConnected: boolean } => {
    const el: FocusableElementLike & { id: string; isConnected: boolean } = {
      id: name,
      isConnected: true,
      disabled: opts.disabled ?? false,
      tabIndex: opts.tabIndex ?? 0,
      tagName: opts.tagName ?? "BUTTON",
      type: opts.type,
      name: opts.radioName,
      checked: opts.checked,
      hasAttribute: attr => attr === "hidden" && Boolean(opts.hidden),
      closest: sel =>
        (sel.includes("[hidden]") && opts.hidden) || (sel.includes("[inert]") && opts.inert)
          ? {}
          : null,
      getClientRects: () => ({ length: opts.zeroRect ? 0 : 1 }),
      focus: () => {
        if (opts.canFocus !== false && el.isConnected && !el.disabled) {
          active = el;
        }
      },
    };
    return el;
  };

  const makeDialog = (
    name: string,
    controls: (FocusableElementLike & { id: string })[],
  ): DialogContainerLike & { id: string; isConnected: boolean } => {
    const dialog: DialogContainerLike & { id: string; isConnected: boolean } = {
      id: name,
      isConnected: true,
      tabIndex: -1,
      focus: () => {
        active = dialog;
      },
      querySelectorAll: () => controls,
      contains: node => node === dialog || controls.includes(node as FocusableElementLike & { id: string }),
    };
    modals.push(dialog);
    return dialog;
  };

  const doc: DialogFocusDocumentLike = {
    get activeElement() {
      return active;
    },
    set activeElement(next: unknown) {
      active = next;
    },
    body,
    querySelector: (sel: string) => (bySelector.get(sel) as unknown as Element) ?? null,
    querySelectorAll: (sel: string) =>
      sel.includes('role="dialog"') ? modals : [],
    addEventListener: (type, listener) => {
      if (type === "keydown") listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === "keydown") listeners.delete(listener);
    },
  };

  const pressTab = (shiftKey = false) => {
    let prevented = false;
    const ev: KeyboardEventLike = {
      key: "Tab",
      shiftKey,
      preventDefault: () => {
        prevented = true;
      },
    };
    for (const listener of [...listeners]) {
      listener(ev);
    }
    return { prevented };
  };

  return {
    doc,
    body,
    modals,
    bySelector,
    makeEl,
    makeDialog,
    pressTab,
    getActive: () => active,
    setActive: (next: unknown) => {
      active = next;
    },
    listenerCount: () => listeners.size,
  };
}

describe("1.1 Focus in dialogs (SC1)", () => {
  test("Tab and Shift+Tab wrap inside Move, Settings, and Add project dialogs and return focus to opener on close", () => {
    for (const scenario of [
      { name: "Settings", openerId: "settings-btn", fallbacks: AFTER_SETTINGS },
      { name: "Move", openerId: "move-btn", fallbacks: [] as readonly string[] },
      { name: "Add project", openerId: "add-project-btn", fallbacks: AFTER_ADD_PROJECT },
    ]) {
      const env = makeFakeDialogEnv();
      const opener = env.makeEl(scenario.openerId);
      env.setActive(opener);

      const first = env.makeEl(`${scenario.name}-first`);
      const middle = env.makeEl(`${scenario.name}-middle`);
      const disabledBtn = env.makeEl(`${scenario.name}-disabled`, { disabled: true });
      const hiddenBtn = env.makeEl(`${scenario.name}-hidden`, { hidden: true });
      const inertBtn = env.makeEl(`${scenario.name}-inert`, { inert: true });
      const radioChecked = env.makeEl(`${scenario.name}-radio-a`, {
        tagName: "INPUT",
        type: "radio",
        radioName: "mode",
        checked: true,
      });
      const radioUnchecked = env.makeEl(`${scenario.name}-radio-b`, {
        tagName: "INPUT",
        type: "radio",
        radioName: "mode",
        checked: false,
      });
      const last = env.makeEl(`${scenario.name}-last`);

      const dialog = env.makeDialog(scenario.name, [
        first,
        middle,
        disabledBtn,
        hiddenBtn,
        inertBtn,
        radioChecked,
        radioUnchecked,
        last,
      ]);

      // Opener captured before an autoFocus child runs.
      const preCapturedOpener = captureDialogOpener(env.doc);
      expect(preCapturedOpener).toBe(opener);

      // Simulate Add project's autoFocus moving focus onto an input during mount.
      if (scenario.name === "Add project") {
        first.focus();
      }

      const detach = attachDialogFocus(dialog, {
        opener: preCapturedOpener,
        fallbacks: scenario.fallbacks,
        doc: env.doc,
      });

      // Tab list excludes disabled, hidden, inert, and unchecked peer radios.
      expect(getTabbableElements(dialog)).toEqual([first, middle, radioChecked, last]);

      // If focus started on dialog container (Settings / Move), Tab enters first control; Shift+Tab enters last.
      if (scenario.name !== "Add project") {
        expect(env.getActive()).toBe(dialog);
        expect(env.pressTab(false).prevented).toBe(true);
        expect(env.getActive()).toBe(first);
      } else {
        expect(env.getActive()).toBe(first);
      }

      // Shift+Tab on first wraps to last.
      expect(env.pressTab(true).prevented).toBe(true);
      expect(env.getActive()).toBe(last);

      // Tab on last wraps to first.
      expect(env.pressTab(false).prevented).toBe(true);
      expect(env.getActive()).toBe(first);

      // Tab on a middle control does not prevent default (browser advances naturally).
      middle.focus();
      expect(env.pressTab(false).prevented).toBe(false);
      expect(env.pressTab(true).prevented).toBe(false);

      // If focus somehow escaped outside the dialog, Tab pulls it back to first, Shift+Tab to last.
      env.setActive(env.body);
      expect(env.pressTab(false).prevented).toBe(true);
      expect(env.getActive()).toBe(first);
      env.setActive(env.body);
      expect(env.pressTab(true).prevented).toBe(true);
      expect(env.getActive()).toBe(last);

      // Closing restores focus to the opener and detaches the keydown listener.
      detach();
      expect(env.listenerCount()).toBe(0);
      expect(env.getActive()).toBe(opener);
    }
  });

  test("falls back cleanly when opener disappeared before closing, and keeps empty dialog focus inside", () => {
    const env = makeFakeDialogEnv();
    const opener = env.makeEl("gone-opener");
    const fallbackEl = env.makeEl("pill");
    env.bySelector.set(".m8-coordinator-pill", fallbackEl);
    env.setActive(opener);

    const dialog = env.makeDialog("empty-dialog", [env.makeEl("busy-btn", { disabled: true })]);
    const detach = attachDialogFocus(dialog, { fallbacks: AFTER_SETTINGS, doc: env.doc });

    expect(env.getActive()).toBe(dialog);
    expect(env.pressTab(false).prevented).toBe(true);
    expect(env.getActive()).toBe(dialog);

    opener.isConnected = false;
    env.setActive(env.body);
    detach();
    expect(env.getActive()).toBe(fallbackEl);

    // Custom fallback (e.g. Move dialog restoring focus to moved feature node when opener remounted).
    const env2 = makeFakeDialogEnv();
    const movedFeature = env2.makeEl("moved-feature-node");
    const moveOpener = env2.makeEl("old-feature-node");
    env2.setActive(moveOpener);
    const moveDialog = env2.makeDialog("move-dialog", [env2.makeEl("slot-1")]);
    const detachMove = attachDialogFocus(moveDialog, {
      doc: env2.doc,
      onRestoreFallback: () => {
        movedFeature.focus();
      },
    });
    moveOpener.isConnected = false;
    env2.setActive(env2.body);
    detachMove();
    expect(env2.getActive()).toBe(movedFeature);
  });

  test("defers Tab handling when a second modal dialog is stacked on top", () => {
    const env = makeFakeDialogEnv();
    const baseFirst = env.makeEl("base-first");
    const baseLast = env.makeEl("base-last");
    const topFirst = env.makeEl("top-first");
    const topLast = env.makeEl("top-last");
    const baseDialog = env.makeDialog("base", [baseFirst, baseLast]);
    const topDialog = env.makeDialog("top", [topFirst, topLast]);

    topLast.focus();
    let prevented = false;
    const handledByBase = handleDialogTabKey(
      baseDialog,
      { key: "Tab", preventDefault: () => { prevented = true; } },
      env.doc,
    );
    expect(handledByBase).toBe(false);
    expect(prevented).toBe(false);

    const handledByTop = handleDialogTabKey(
      topDialog,
      { key: "Tab", preventDefault: () => { prevented = true; } },
      env.doc,
    );
    expect(handledByTop).toBe(true);
    expect(prevented).toBe(true);
    expect(env.getActive()).toBe(topFirst);
  });

  test("Move, Settings, Add project, and Git-init dialogs render focusable role=dialog containers and use the shared hook + inert shell", async () => {
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("expected board scene");
    const scene = res.scene;
    const featureId = scene.map.features[0]!.featureId;

    const moveHtml = renderToStaticMarkup(
      <MoveFeatureDialog
        scene={scene}
        featureId={featureId}
        busy={false}
        onConfirmMove={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(moveHtml).toContain('role="dialog"');
    expect(moveHtml).toContain('aria-modal="true"');
    expect(moveHtml).toContain('tabindex="-1"');

    const settingsHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        project={SAMPLE_PROJECT}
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
        onCreateProfile={async () => {
          throw new Error("unused");
        }}
        onUpdateProfile={async () => {
          throw new Error("unused");
        }}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(settingsHtml).toContain('role="dialog"');
    expect(settingsHtml).toContain('aria-modal="true"');
    expect(settingsHtml).toContain('tabindex="-1"');

    const addHtml = renderToStaticMarkup(
      <AddProjectDialogView
        state={createInitialFallbackAddProjectDialogState()}
        onPathChange={() => {}}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(addHtml).toContain('role="dialog"');
    expect(addHtml).toContain('aria-modal="true"');
    expect(addHtml).toContain('tabindex="-1"');

    const gitInitHtml = renderToStaticMarkup(
      <GitInitOfferDialog
        offer={{ path: "/tmp/new-repo", code: "not_git_repository" }}
        submitting={false}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(gitInitHtml).toContain('role="dialog"');
    expect(gitInitHtml).toContain('aria-modal="true"');
    expect(gitInitHtml).toContain('tabindex="-1"');

    for (const file of [
      "../views/MoveFeatureDialog.tsx",
      "../views/ProjectSettingsDialog.tsx",
      "../views/AddProjectDialog.tsx",
    ]) {
      const src = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(src).toContain("useDialogFocus");
    }
    const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const sidebarSrc = readFileSync(new URL("../views/Sidebar.tsx", import.meta.url), "utf8");
    expect(appSrc).toContain('className="m8-middle-column" inert={modalOpen}');
    expect(sidebarSrc).toContain("inert={props.modalOpen}");
  });
});

describe("1.2 Header after a reload (SC2)", () => {
  test("isProjectCoordinatorPending stays true before project settings arrive and clears once data arrives", () => {
    const initial = createInitialM8ProjectState("records");
    expect(isProjectCoordinatorPending(null)).toBe(true);
    expect(isProjectCoordinatorPending(initial)).toBe(true);

    // Conversation arrives with coordinator: null while settings still have not arrived -> still pending.
    const convOnly = applyConversationSnapshot(initial, {
      revision: 1,
      conversation: {
        projectId: "records",
        coordinator: null,
        waitingMessageIds: [],
        acceptanceChecks: [],
      } as unknown as ProjectConversation,
      entries: [],
      pendingDecisions: [],
      nextBeforeSeq: null,
    });
    expect(isProjectCoordinatorPending(convOnly)).toBe(true);

    // Settings arrive confirming coordinator is truly unset -> no longer pending.
    const noCoordSettings: ProjectSettings = {
      projectId: "records",
      coordinatorProfileId: null,
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
      workerAutonomy: "autonomous",
      autoFalsify: false,
    };
    const loadedEmpty = applySettingsSnapshot(convOnly, {
      revision: 1,
      settings: noCoordSettings,
    });
    expect(isProjectCoordinatorPending(loadedEmpty)).toBe(false);

    // Settings arrive with a coordinator configured -> no longer pending.
    const loadedWithCoord = applySettingsSnapshot(initial, {
      revision: 1,
      settings: {
        ...noCoordSettings,
        coordinatorProfileId: "default:claude",
      },
    });
    expect(isProjectCoordinatorPending(loadedWithCoord)).toBe(false);
  });

  test.each(["en", "zh"] as UiLocale[])(
    "MiddleHeader hides No coordinator before project data arrives, then shows coordinator or No coordinator once loaded (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);

      const pendingHtml = renderToStaticMarkup(
        <MiddleHeader
          project={SAMPLE_PROJECT}
          coordinator={null}
          coordinatorChoice={null}
          coordinatorPending={true}
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(pendingHtml).not.toContain(strings.coordinator.noCoordinatorBadge);
      expect(pendingHtml).not.toContain("m8-coordinator-pill");

      const loadedCoordHtml = renderToStaticMarkup(
        <MiddleHeader
          project={SAMPLE_PROJECT}
          coordinator={{ profileId: "default:claude", model: "opus-4", sessionId: "s1", status: "idle" }}
          coordinatorChoice={{ profileId: "default:claude", model: "opus-4" }}
          coordinatorLabel="Claude Code · Opus 4"
          coordinatorPending={false}
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(loadedCoordHtml).toContain("Claude Code · Opus 4");
      expect(loadedCoordHtml).not.toContain(strings.coordinator.noCoordinatorBadge);

      const loadedUnsetHtml = renderToStaticMarkup(
        <MiddleHeader
          project={SAMPLE_PROJECT}
          coordinator={null}
          coordinatorChoice={null}
          coordinatorPending={false}
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(loadedUnsetHtml).toContain(strings.coordinator.noCoordinatorBadge);
    },
  );
});

describe("1.3 The moment after a Merge (SC3)", () => {
  test("post-merge state stays updating across stale-head m8 refreshes and pre-merge fetches until the new commit loads", () => {
    let state = IDLE_BOARD_POST_MERGE;
    expect(state.updating).toBe(false);

    state = beginPostMergeUpdate(state, SHA_BEFORE);
    expect(state.updating).toBe(true);
    expect(state.preMergeHead).toBe(SHA_BEFORE);
    expect(state.generation).toBe(1);

    // Cheap /board/scene/m8 returning the old commit's base scene keeps updating=true.
    state = reconcilePostMergeUpdate(state, {
      kind: "m8_refresh",
      head: SHA_BEFORE,
      startedAtGeneration: 1,
    });
    expect(state.updating).toBe(true);

    // Pre-merge in-flight full_scene returning the old head keeps updating=true.
    state = reconcilePostMergeUpdate(state, {
      kind: "full_scene",
      head: SHA_BEFORE,
      startedAtGeneration: 0,
    });
    expect(state.updating).toBe(true);

    // New commit's full_scene clears updating=false.
    const afterNewCommit = reconcilePostMergeUpdate(state, {
      kind: "full_scene",
      head: SHA_AFTER,
      startedAtGeneration: 1,
    });
    expect(afterNewCommit.updating).toBe(false);
    expect(afterNewCommit.preMergeHead).toBeNull();

    // Non-HEAD branch merge: a full_scene started AFTER the merge completes also clears updating so it never hangs.
    const afterSameHeadFull = reconcilePostMergeUpdate(state, {
      kind: "full_scene",
      head: SHA_BEFORE,
      startedAtGeneration: 1,
    });
    expect(afterSameHeadFull.updating).toBe(false);

    // If /board/scene/m8 already carries the new commit's head, updating clears immediately.
    const afterFreshM8 = reconcilePostMergeUpdate(state, {
      kind: "m8_refresh",
      head: SHA_AFTER,
      startedAtGeneration: 1,
    });
    expect(afterFreshM8.updating).toBe(false);
  });

  test("BoardSceneSyncController marks updating from completed Merge through stale M8 refresh until the delayed new-commit Board resolves", async () => {
    const stub = createM8StubRuntime();
    const initialRes = await stub.api.getBoardScene("records");
    if (initialRes.status !== "ok") throw new Error("expected scene");
    const preScene: BoardScene = {
      ...initialRes.scene,
      hud: { ...initialRes.scene.hud, head: SHA_BEFORE },
    };
    const postScene: BoardScene = {
      ...initialRes.scene,
      hud: { ...initialRes.scene.hud, head: SHA_AFTER },
      m8: initialRes.scene.m8
        ? { ...initialRes.scene.m8, revision: initialRes.scene.m8.revision + 2 }
        : undefined,
    };

    let resolveDelayedFullScene: ((value: Awaited<ReturnType<BoardSceneSyncApi["getBoardScene"]>>) => void) | null =
      null;
    let fullFetchCount = 0;

    const api: BoardSceneSyncApi = {
      getBoardScene: async () => {
        fullFetchCount += 1;
        if (fullFetchCount === 1) {
          return { status: "ok", scene: preScene, baseSeq: 1 };
        }
        return new Promise(resolve => {
          resolveDelayedFullScene = resolve;
        });
      },
      getBoardSceneM8: async () => ({
        status: "ok",
        data: {
          base: { seq: 1, head: SHA_BEFORE, boardRev: 1, runId: null, seenCommit: null },
          revision: (preScene.m8?.revision ?? 0) + 1,
          scene: {
            ...preScene,
            m8: preScene.m8 ? { ...preScene.m8, revision: preScene.m8.revision + 1 } : undefined,
          },
        },
      }),
    };

    const updatingTransitions: boolean[] = [];
    const seenHeads: string[] = [];
    const sync = createBoardSceneSyncController(api, {
      onState: (_id, state) => {
        seenHeads.push(state.scene.hud.head);
      },
      onNotFound: () => {},
      onError: () => {},
      onUpdatingChange: (_id, updating) => {
        updatingTransitions.push(updating);
      },
    });

    await sync.fetchFullScene("records", { showLoading: true });
    expect(seenHeads.at(-1)).toBe(SHA_BEFORE);
    expect(sync.isPostMergeUpdating()).toBe(false);

    // Complete a Merge on the Board while the new commit's Board takes a second to load.
    const landedItem = {
      id: "task-merge",
      projectId: "records",
      number: 7,
      title: "Ship feature",
      state: "landed",
      candidateSha: SHA_AFTER,
      targetBranch: "main",
      landedAt: "2027-01-02T05:00:00.000Z",
    } as unknown as WorkItem;

    let mergeCompletedCalled = false;
    let delayedFetchPromise: Promise<void> | null = null;
    const dispatchRes = await dispatchBoardM8Intent({
      projectId: "records",
      intent: {
        code: "merge_task",
        params: { workItemId: "task-merge", candidateSha: SHA_AFTER },
        enabled: true,
        disabledReason: null,
      },
      handlers: {
        resolveApproval: async () => {
          throw new Error("unused");
        },
        answerQuestion: async () => {
          throw new Error("unused");
        },
        mergeTask: async () => ({ status: "accepted", workItem: landedItem }),
        openTask: () => {},
      },
      onMergeCompleted: id => {
        mergeCompletedCalled = true;
        sync.markPostMergeUpdating(id);
        delayedFetchPromise = sync.fetchFullScene(id, { showLoading: false });
      },
    });
    expect(dispatchRes).toEqual({ ok: true, kind: "merged" });
    expect(mergeCompletedCalled).toBe(true);
    expect(sync.isPostMergeUpdating()).toBe(true);
    expect(updatingTransitions).toEqual([true]);

    // A fast /board/scene/m8 refresh still carrying SHA_BEFORE must NOT clear updating.
    await sync.refreshM8("records");
    expect(sync.isPostMergeUpdating()).toBe(true);
    expect(seenHeads.at(-1)).toBe(SHA_BEFORE);

    // Now the delayed full scene for the new commit arrives.
    resolveDelayedFullScene!({ status: "ok", scene: postScene, baseSeq: 2 });
    await delayedFetchPromise!;
    expect(sync.isPostMergeUpdating()).toBe(false);
    expect(seenHeads.at(-1)).toBe(SHA_AFTER);
    expect(updatingTransitions).toEqual([true, false]);
  });

  test("detectNewlyLandedWorkItemIds flags newly landed Tasks and stale cached scenes without false positives", async () => {
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("expected scene");
    const scene = res.scene;
    const readyTaskId = scene.m8!.ready[0]!.workItemId;

    const readyWi = { id: readyTaskId, state: "ready" } as WorkItem;
    const landedWi = { id: readyTaskId, state: "landed" } as WorkItem;
    const oldLandedWi = { id: "ancient-landed-task", state: "landed" } as WorkItem;

    // Transition while mounted: ready -> landed.
    expect(detectNewlyLandedWorkItemIds([readyWi], [landedWi], scene)).toEqual([readyTaskId]);
    // Cached scene mounted after merge in Conversation: landed task still in scene.m8.ready.
    expect(detectNewlyLandedWorkItemIds(null, [landedWi], scene)).toEqual([readyTaskId]);
    // Normal reload with an already-landed task not in ready/working: zero false positives.
    expect(detectNewlyLandedWorkItemIds(null, [oldLandedWi], scene)).toEqual([]);
    expect(detectNewlyLandedWorkItemIds([], [oldLandedWi], scene)).toEqual([]);
  });

  test.each(["en", "zh"] as UiLocale[])(
    "BoardView marks pre-merge counts/states as updating in the header until the new commit loads (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const stub = createM8StubRuntime();
      const res = await stub.api.getBoardScene("records");
      if (res.status !== "ok") throw new Error("expected scene");
      const preScene: BoardScene = {
        ...res.scene,
        hud: { ...res.scene.hud, head: SHA_BEFORE },
      };
      const readyTaskId = preScene.m8!.ready[0]!.workItemId;
      const postScene: BoardScene = {
        ...res.scene,
        hud: { ...res.scene.hud, head: SHA_AFTER },
        m8: res.scene.m8
          ? {
              ...res.scene.m8,
              ready: res.scene.m8.ready.filter(r => r.workItemId !== readyTaskId),
              working: res.scene.m8.working?.filter(w => w.task.workItemId !== readyTaskId),
              withoutFeature: res.scene.m8.withoutFeature?.filter(w => w.workItemId !== readyTaskId),
              filterCounts: res.scene.m8.filterCounts
                ? { ...res.scene.m8.filterCounts, merged: res.scene.m8.filterCounts.merged + 1 }
                : undefined,
            }
          : undefined,
      };
      const landedWorkItems = [{ id: readyTaskId, state: "landed" } as WorkItem];

      // Right after Merge (cached pre-merge scene + landed workItem): Board says it is updating.
      const updatingHtml = renderToStaticMarkup(
        <BoardView
          api={stub.api}
          project={SAMPLE_PROJECT}
          view="tree"
          onSetView={() => {}}
          lastSeq={1}
          profiles={[]}
          agents={[]}
          sessions={[]}
          workItems={landedWorkItems}
          boardSignal={null}
          modalOpen={false}
          onOpenAddProject={() => {}}
          onAskAgent={() => {}}
          onJumpToSession={() => {}}
          cachedBoardState={{
            kind: "ready",
            m8State: createBoardSceneM8State(preScene, 1),
          }}
        />,
      );
      expect(updatingHtml).toContain('data-board-updating="true"');
      expect(updatingHtml).toContain('aria-busy="true"');
      expect(updatingHtml).toContain('data-board-updating-label="true"');
      expect(updatingHtml).toContain(strings.board.updatingAfterMerge);

      // Once the new commit's Board is loaded: updating mark disappears and the new HEAD/numbers show.
      const freshHtml = renderToStaticMarkup(
        <BoardView
          api={stub.api}
          project={SAMPLE_PROJECT}
          view="tree"
          onSetView={() => {}}
          lastSeq={2}
          profiles={[]}
          agents={[]}
          sessions={[]}
          workItems={landedWorkItems}
          boardSignal={null}
          modalOpen={false}
          onOpenAddProject={() => {}}
          onAskAgent={() => {}}
          onJumpToSession={() => {}}
          cachedBoardState={{
            kind: "ready",
            m8State: createBoardSceneM8State(postScene, 2),
          }}
        />,
      );
      expect(freshHtml).not.toContain('data-board-updating="true"');
      expect(freshHtml).not.toContain(strings.board.updatingAfterMerge);
      expect(freshHtml).toContain(SHA_AFTER.slice(0, 7));

      const stylesCss = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
      expect(stylesCss).toContain('.board-view[data-board-updating="true"] .board-counts');
      expect(stylesCss).toContain('.board-view[data-board-updating="true"] .board-body');
    },
  );
});

describe("1.4a End of the stopped notice (SC4)", () => {
  const userEntry = (seq: number, text: string, stopped = false): ConversationEntry => ({
    id: `m-${seq}`,
    projectId: "records",
    seq,
    createdAt: `2027-01-02T05:00:0${seq}.000Z`,
    kind: "message",
    message: {
      role: "user",
      text,
      anchors: [],
      ...(stopped ? { stopped: true } : {}),
    },
  });

  const coordEntry = (
    seq: number,
    text: string,
    opts: { status?: "complete" | "streaming" | "interrupted"; failure?: boolean } = {},
  ): ConversationEntry => ({
    id: `m-${seq}`,
    projectId: "records",
    seq,
    createdAt: `2027-01-02T05:00:0${seq}.000Z`,
    kind: "message",
    message: {
      role: "coordinator",
      sessionId: "s1",
      text,
      status: opts.status ?? "complete",
      ...(opts.failure ? { failure: true } : {}),
    },
  });

  test.each(["en", "zh"] as UiLocale[])(
    "Stopped. notice stays right after Stop and disappears once a later message is answered (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const stoppedNoticeText = strings.conversation.stoppedSummary([], 0);

      const entriesAtStop: ConversationEntry[] = [
        userEntry(1, "First question", true),
        coordEntry(2, "Partial reply", { status: "interrupted" }),
      ];
      const noticeState: ActiveStopNotice = {
        turnId: "turn-1",
        notice: stoppedNoticeText,
        atSeq: getMaxEntrySeq(entriesAtStop),
      };

      // Immediately after Stop: notice is visible.
      expect(
        resolveVisibleStopNotice(noticeState, { activeTurnId: null, entries: entriesAtStop }),
      ).toBe(stoppedNoticeText);

      // A failure line after Stop is not an answer.
      const withFailure = [...entriesAtStop, userEntry(3, "Second question"), coordEntry(4, "Error", { failure: true })];
      expect(hasAnsweredLaterUserMessage(withFailure, noticeState.atSeq)).toBe(false);
      expect(
        resolveVisibleStopNotice(noticeState, { activeTurnId: null, entries: withFailure }),
      ).toBe(stoppedNoticeText);

      // Once the later message gets a reply (even when activeTurnId is already null again): notice goes away.
      const answeredEntries = [...entriesAtStop, userEntry(3, "Second question"), coordEntry(4, "Here is the answer.")];
      expect(hasAnsweredLaterUserMessage(answeredEntries, noticeState.atSeq)).toBe(true);
      const resolvedAfterAnswer = resolveVisibleStopNotice(noticeState, {
        activeTurnId: null,
        entries: answeredEntries,
      });
      expect(resolvedAfterAnswer).toBeNull();

      // Render ConversationLiveBar before vs after the answer: no "Stopped." stands above the composer.
      const idleLiveBar = buildLiveBarViewModel({
        coordinator: { profileId: "default:claude", sessionId: "s1", status: "idle" },
        workItems: [],
        pendingDecisions: [],
      });
      const beforeHtml = renderToStaticMarkup(
        <ConversationLiveBar liveBar={idleLiveBar} stopNotice={stoppedNoticeText} />,
      );
      expect(beforeHtml).toContain('data-stop-notice="true"');
      expect(beforeHtml).toContain(stoppedNoticeText);

      const afterHtml = renderToStaticMarkup(
        <ConversationLiveBar liveBar={idleLiveBar} stopNotice={resolvedAfterAnswer} />,
      );
      expect(afterHtml).not.toContain('data-stop-notice="true"');
      expect(afterHtml).not.toContain(stoppedNoticeText);
    },
  );

  test("already_stopped waits for a later user message to be answered, and a new turn also clears the notice", () => {
    const noticeState: ActiveStopNotice = {
      turnId: "turn-1",
      notice: STRINGS_EN.conversation.alreadyStoppedNotice,
      atSeq: 1,
      alreadyStopped: true,
    };
    // Completion of turn-1 itself (no later user message) keeps Already stopped.
    expect(
      resolveVisibleStopNotice(noticeState, {
        activeTurnId: null,
        entries: [userEntry(1, "Q1"), coordEntry(2, "Answer to Q1")],
      }),
    ).toBe(STRINGS_EN.conversation.alreadyStoppedNotice);

    // A later user message answered clears it.
    expect(
      resolveVisibleStopNotice(noticeState, {
        activeTurnId: null,
        entries: [userEntry(1, "Q1"), coordEntry(2, "Answer to Q1"), userEntry(3, "Q2"), coordEntry(4, "Answer to Q2")],
      }),
    ).toBeNull();

    // A newer active turn also clears it.
    expect(
      resolveVisibleStopNotice(noticeState, {
        activeTurnId: "turn-2",
        entries: [userEntry(1, "Q1")],
      }),
    ).toBeNull();
  });
});

describe("1.4b Lines of a collapsed command when first line wraps (SC5)", () => {
  test("analyzeApprovalCommand counts wrapped first line accurately at default width, narrow width, DOM measurement, and CJK text", () => {
    // 1. Default 84-col width: 100-char first line wraps to 2 rows -> hides lines 2 and 3 (+2 lines).
    const longFirstThreeLine = [
      "bun test apps/web/src/state/something-very-long-that-wraps-onto-two-visual-rows-at-84-columns.test.tsx",
      "bun run typecheck",
      "bun run build",
    ].join("\n");
    const wideWrapped = analyzeApprovalCommand(longFirstThreeLine);
    expect(wideWrapped.isLong).toBe(true);
    expect(wideWrapped.hiddenLineCount).toBe(2);
    expect(wideWrapped.previewText).not.toContain("bun run typecheck");

    // 2. Narrow window: 44-char first line takes 1 row when wide (+1 line), 2 rows when narrow (+2 lines).
    const narrowCmd = [
      "git commit -m 'fix: keep focus in dialogs'",
      "bun test apps/web",
      "bun run build",
    ].join("\n");
    expect(analyzeApprovalCommand(narrowCmd, 2, 84).hiddenLineCount).toBe(1);
    const narrowMeasured = analyzeApprovalCommand(narrowCmd, 2, 30);
    expect(narrowMeasured.isLong).toBe(true);
    expect(narrowMeasured.hiddenLineCount).toBe(2);
    expect(narrowMeasured.previewText).not.toContain("bun test apps/web");

    // 3. Explicit DOM Range measurement (firstLineVisualRows: 2) overrides even when char length < maxChars.
    const rangeMeasured = analyzeApprovalCommand(narrowCmd, 2, 84, { firstLineVisualRows: 2 });
    expect(rangeMeasured.isLong).toBe(true);
    expect(rangeMeasured.hiddenLineCount).toBe(2);

    // 4. Two-line command whose first line wraps to 2 rows in a narrow window hides line 2 (+1 line).
    const twoLineNarrow = [
      "git commit -m 'fix: keep focus in dialogs'",
      "bun test apps/web",
    ].join("\n");
    expect(analyzeApprovalCommand(twoLineNarrow, 2, 84).isLong).toBe(false);
    const twoLineResult = analyzeApprovalCommand(twoLineNarrow, 2, 30);
    expect(twoLineResult.isLong).toBe(true);
    expect(twoLineResult.hiddenLineCount).toBe(1);

    // 5. CJK wide characters count as 2 display columns each.
    expect(estimateCommandDisplayColumns("echo 你好世界")).toBe(13);
    const cjkCmd = [
      `echo "${"检查看板状态与测试结果".repeat(5)}"`,
      "bun test apps/web",
      "bun run build",
    ].join("\n");
    expect(analyzeApprovalCommand(cjkCmd).hiddenLineCount).toBe(2);

    // 6. Pure DOM metric helpers.
    expect(
      computeCommandCharsPerLine({
        clientWidth: 260,
        paddingLeft: 8,
        paddingRight: 8,
        charWidthPx: 7.2,
      }),
    ).toBe(33);
    expect(
      computeCommandCharsPerLine({
        clientWidth: 0,
        paddingLeft: 8,
        paddingRight: 8,
        charWidthPx: 7.2,
      }),
    ).toBeNull();
    expect(measureFirstLineVisualRows({ firstLineHeightPx: 33.6, lineHeightPx: 16.8 })).toBe(2);
    expect(measureFirstLineVisualRows({ firstLineHeightPx: 16.8, lineHeightPx: 16.8 })).toBe(1);
    expect(measureFirstLineVisualRows({ firstLineHeightPx: 0, lineHeightPx: 16.8 })).toBeNull();
  });

  test.each(["en", "zh"] as UiLocale[])(
    "CollapsibleCommand, ApprovalDecisionPanel, and ApprovalResolvedPanel show +2 lines / +2 行 when line 1 of a 3-line command wraps (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const cmd = [
        "bun test apps/web/src/state/something-very-long-that-wraps-onto-two-visual-rows-at-84-columns.test.tsx",
        "bun run typecheck",
        "bun run build",
      ].join("\n");
      const expectedHint = strings.legibility.decisionsTray.hiddenLines(2);
      const wrongHint = strings.legibility.decisionsTray.hiddenLines(1);

      const collapsibleHtml = renderToStaticMarkup(
        <CollapsibleCommand commandText={cmd} locale={locale} />,
      );
      expect(collapsibleHtml).toContain(expectedHint);
      expect(collapsibleHtml).not.toContain(wrongHint);

      const pendingHtml = renderToStaticMarkup(
        <ApprovalDecisionPanel
          commandText={cmd}
          toolKind="execute"
          options={[
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "deny", name: "Reject once", kind: "reject_once" },
          ]}
          busy={false}
          locale={locale}
          onSelectOption={() => {}}
        />,
      );
      expect(pendingHtml).toContain(expectedHint);
      expect(pendingHtml).not.toContain(wrongHint);

      const resolvedHtml = renderToStaticMarkup(
        <ApprovalResolvedPanel
          commandText={cmd}
          toolKind="execute"
          resolutionLabel="Allowed"
          locale={locale}
        />,
      );
      expect(resolvedHtml).toContain(expectedHint);
      expect(resolvedHtml).not.toContain(wrongHint);
    },
  );
});
