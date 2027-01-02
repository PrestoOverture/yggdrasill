import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, ConversationEntry, Project, ProjectSettings, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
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
import { createInitialFallbackAddProjectDialogState } from "./add-project.js";
import {
  createBoardSceneM8State,
  createBoardSceneSyncController,
  detectNewlyLandedWorkItemIds,
  dispatchBoardM8Intent,
  type BoardSceneSyncApi,
} from "./board-m8.js";
import { AFTER_SETTINGS, trapDialogFocus } from "./focus.js";
import { getMaxEntrySeq, resolveVisibleStopNotice } from "./m8-cards.js";
import { buildLiveBarViewModel } from "./m8-legibility.js";
import {
  applySettingsSnapshot,
  createInitialM8ProjectState,
  isProjectCoordinatorPending,
} from "./m8-store.js";

afterEach(() => setUiLocale("en"));

const PROJECT: Project = {
  id: "records",
  name: "records",
  path: "/tmp/records",
  addedAt: "2026-12-01T00:00:00.000Z",
};
const SHA_BEFORE = "a".repeat(40);
const SHA_AFTER = "b".repeat(40);

function fakeDom() {
  const body = { id: "body" };
  let active: unknown = body;
  const listeners = new Set<(event: KeyboardEvent) => void>();
  const bySel = new Map<string, HTMLElement>();

  const el = (id: string, hidden = false) => {
    const node = {
      id,
      isConnected: true,
      closest: () => (hidden ? {} : null),
      getClientRects: () => ({ length: hidden ? 0 : 1 }),
      focus: () => { if (node.isConnected) active = node; },
    };
    return node as unknown as HTMLElement & { isConnected: boolean };
  };

  const dialog = (controls: HTMLElement[]) => {
    const node = {
      isConnected: true,
      focus: () => { active = node; },
      querySelectorAll: () => controls,
      contains: (target: unknown) => target === node || controls.includes(target as HTMLElement),
    };
    return node as unknown as HTMLElement;
  };

  const doc = {
    get activeElement() { return active; },
    set activeElement(next: unknown) { active = next; },
    body,
    querySelector: (sel: string) => bySel.get(sel) ?? null,
    addEventListener: (_t: string, fn: (event: KeyboardEvent) => void) => listeners.add(fn),
    removeEventListener: (_t: string, fn: (event: KeyboardEvent) => void) => listeners.delete(fn),
  } as unknown as Document;

  const tab = (shiftKey = false) => {
    let prevented = false;
    const ev = { key: "Tab", shiftKey, preventDefault: () => { prevented = true; } } as KeyboardEvent;
    for (const fn of listeners) fn(ev);
    return prevented;
  };

  return { doc, body, bySel, el, dialog, tab, active: () => active, setActive: (n: unknown) => { active = n; } };
}

describe("web-leftovers", () => {
  test("SC1: Tab and Shift+Tab wrap inside Move, Settings, and Add project dialogs and return focus to opener", async () => {
    const dom = fakeDom();
    const opener = dom.el("opener");
    const first = dom.el("first");
    const middle = dom.el("middle");
    const hidden = dom.el("hidden", true);
    const last = dom.el("last");
    const dlg = dom.dialog([first, middle, hidden, last]);

    dom.setActive(opener);
    const detach = trapDialogFocus(dlg, { fallbacks: AFTER_SETTINGS }, dom.doc);
    expect(dom.active()).toBe(dlg);

    expect(dom.tab(false)).toBe(true);
    expect(dom.active()).toBe(first);
    expect(dom.tab(true)).toBe(true);
    expect(dom.active()).toBe(last);
    expect(dom.tab(false)).toBe(true);
    expect(dom.active()).toBe(first);
    middle.focus();
    expect(dom.tab(false)).toBe(false);

    detach();
    expect(dom.active()).toBe(opener);

    // Fallback when opener disappeared before closing.
    const fallback = dom.el("pill");
    dom.bySel.set(".m8-coordinator-pill", fallback);
    const detach2 = trapDialogFocus(dlg, { opener, fallbacks: AFTER_SETTINGS }, dom.doc);
    opener.isConnected = false;
    dom.setActive(dom.body);
    detach2();
    expect(dom.active()).toBe(fallback);

    // Move, Settings, Add project, and Git-init dialogs render focusable dialogs and wire the shared hook + inert shell.
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("expected board scene");
    for (const html of [
      renderToStaticMarkup(<MoveFeatureDialog scene={res.scene} featureId={res.scene.map.features[0]!.featureId} busy={false} onConfirmMove={async () => {}} onClose={() => {}} />),
      renderToStaticMarkup(<AddProjectDialogView state={createInitialFallbackAddProjectDialogState()} onPathChange={() => {}} onSubmit={() => {}} onClose={() => {}} />),
      renderToStaticMarkup(<GitInitOfferDialog offer={{ path: "/tmp/new", code: "not_git_repository" }} submitting={false} onAccept={() => {}} onDecline={() => {}} />),
    ]) {
      expect(html).toContain('role="dialog"');
      expect(html).toContain('tabindex="-1"');
    }
    for (const file of ["../views/MoveFeatureDialog.tsx", "../views/ProjectSettingsDialog.tsx", "../views/AddProjectDialog.tsx"]) {
      expect(readFileSync(new URL(file, import.meta.url), "utf8")).toContain("useDialogFocus");
    }
    expect(readFileSync(new URL("../App.tsx", import.meta.url), "utf8")).toContain('className="m8-middle-column" inert={modalOpen}');
    expect(readFileSync(new URL("../views/Sidebar.tsx", import.meta.url), "utf8")).toContain("inert={props.modalOpen}");
  });

  test.each(["en", "zh"] as UiLocale[])("SC2: header never shows No coordinator before project data arrives (%s)", locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const initial = createInitialM8ProjectState("records");
    expect(isProjectCoordinatorPending(initial)).toBe(true);

    const noCoordSettings: ProjectSettings = {
      projectId: "records",
      coordinatorProfileId: null,
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
      workerAutonomy: "autonomous",
      autoFalsify: false,
    };
    expect(isProjectCoordinatorPending(applySettingsSnapshot(initial, { revision: 1, settings: noCoordSettings }))).toBe(false);

    const baseProps = {
      project: PROJECT,
      coordinator: null,
      coordinatorChoice: null,
      mode: "chat" as const,
      onChangeMode: () => {},
      onOpenCoordinatorSettings: () => {},
      isDemoMode: false,
      rightPanelOpen: false,
      onToggleRightPanel: () => {},
      canToggleRightPanel: false,
    };
    expect(renderToStaticMarkup(<MiddleHeader {...baseProps} coordinatorPending={true} />))
      .not.toContain(strings.coordinator.noCoordinatorBadge);
    expect(renderToStaticMarkup(<MiddleHeader {...baseProps} coordinatorPending={false} />))
      .toContain(strings.coordinator.noCoordinatorBadge);
  });

  test.each(["en", "zh"] as UiLocale[])("SC3: Board marks itself as updating after a Merge until the new commit loads (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("expected board scene");
    const readyTaskId = res.scene.m8!.ready[0]!.workItemId;
    const preScene: BoardScene = { ...res.scene, hud: { ...res.scene.hud, head: SHA_BEFORE } };
    const postScene: BoardScene = {
      ...res.scene,
      hud: { ...res.scene.hud, head: SHA_AFTER },
      m8: {
        ...res.scene.m8!,
        revision: res.scene.m8!.revision + 2,
        ready: res.scene.m8!.ready.filter(r => r.workItemId !== readyTaskId),
        working: res.scene.m8!.working?.filter(w => w.task.workItemId !== readyTaskId),
        withoutFeature: res.scene.m8!.withoutFeature?.filter(w => w.workItemId !== readyTaskId),
      },
    };

    // Sync controller stays updating across stale-head m8 refreshes until delayed new-commit full scene arrives.
    let resolveFull: ((value: Awaited<ReturnType<BoardSceneSyncApi["getBoardScene"]>>) => void) | null = null;
    let fetches = 0;
    const heads: string[] = [];
    const sync = createBoardSceneSyncController(
      {
        getBoardScene: async () => (++fetches === 1 ? { status: "ok", scene: preScene, baseSeq: 1 } : new Promise(r => { resolveFull = r; })),
        getBoardSceneM8: async () => ({
          status: "ok",
          data: {
            base: { seq: 1, head: SHA_BEFORE, boardRev: 1, runId: null, seenCommit: null },
            revision: preScene.m8!.revision + 1,
            scene: { ...preScene, m8: { ...preScene.m8!, revision: preScene.m8!.revision + 1 } },
          },
        }),
      },
      { onState: (_id, state) => void heads.push(state.scene.hud.head), onNotFound: () => {}, onError: () => {} },
    );

    await sync.fetchFullScene("records", { showLoading: true });
    let pendingFull: Promise<void> | null = null;
    await dispatchBoardM8Intent({
      projectId: "records",
      intent: { code: "merge_task", params: { workItemId: readyTaskId, candidateSha: SHA_AFTER }, enabled: true, disabledReason: null },
      handlers: {
        resolveApproval: async () => { throw new Error("unused"); },
        answerQuestion: async () => { throw new Error("unused"); },
        mergeTask: async () => ({ status: "accepted", workItem: { id: readyTaskId, state: "landed" } as WorkItem }),
        openTask: () => {},
      },
      onMergeCompleted: id => {
        sync.markPostMergeUpdating(id);
        pendingFull = sync.fetchFullScene(id, { showLoading: false });
      },
    });
    expect(sync.isPostMergeUpdating()).toBe(true);
    await sync.refreshM8("records");
    expect(sync.isPostMergeUpdating()).toBe(true);
    resolveFull!({ status: "ok", scene: postScene, baseSeq: 2 });
    await pendingFull!;
    expect(sync.isPostMergeUpdating()).toBe(false);
    expect(heads.at(-1)).toBe(SHA_AFTER);

    const landedWorkItems = [{ id: readyTaskId, state: "landed" } as WorkItem];
    expect(detectNewlyLandedWorkItemIds(null, landedWorkItems, preScene)).toEqual([readyTaskId]);
    expect(detectNewlyLandedWorkItemIds(null, [{ id: "old-landed", state: "landed" } as WorkItem], preScene)).toEqual([]);

    const boardProps = {
      api: stub.api, project: PROJECT, view: "tree" as const, onSetView: () => {}, lastSeq: 1,
      profiles: [], agents: [], sessions: [], workItems: landedWorkItems, boardSignal: null,
      modalOpen: false, onOpenAddProject: () => {}, onAskAgent: () => {}, onJumpToSession: () => {},
    };
    const updatingHtml = renderToStaticMarkup(
      <BoardView {...boardProps} cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(preScene, 1) }} />,
    );
    expect(updatingHtml).toContain('data-board-updating="true"');
    expect(updatingHtml).toContain(strings.board.updatingAfterMerge);

    const freshHtml = renderToStaticMarkup(
      <BoardView {...boardProps} cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(postScene, 2) }} />,
    );
    expect(freshHtml).not.toContain('data-board-updating="true"');
    expect(freshHtml).not.toContain(strings.board.updatingAfterMerge);
    expect(freshHtml).toContain(SHA_AFTER.slice(0, 7));
  });

  test.each(["en", "zh"] as UiLocale[])("SC4: Stopped. bar goes away once a later message is answered (%s)", locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const stoppedText = strings.conversation.stoppedSummary([], 0);
    const userMsg = (seq: number, text: string, stopped = false): ConversationEntry => ({
      id: `m-${seq}`, projectId: "records", seq, createdAt: `2027-01-02T05:00:0${seq}.000Z`, kind: "message",
      message: { role: "user", text, anchors: [], ...(stopped ? { stopped: true } : {}) },
    });
    const coordMsg = (seq: number, text: string, status: "complete" | "interrupted" = "complete", failure = false): ConversationEntry => ({
      id: `m-${seq}`, projectId: "records", seq, createdAt: `2027-01-02T05:00:0${seq}.000Z`, kind: "message",
      message: { role: "coordinator", sessionId: "s1", text, status, ...(failure ? { failure: true } : {}) },
    });

    const atStop = [userMsg(1, "Q1", true), coordMsg(2, "Partial", "interrupted")];
    const notice = { turnId: "t1", notice: stoppedText, atSeq: getMaxEntrySeq(atStop) };
    expect(resolveVisibleStopNotice(notice, { activeTurnId: null, entries: atStop })).toBe(stoppedText);
    expect(resolveVisibleStopNotice(notice, { activeTurnId: null, entries: [...atStop, userMsg(3, "Q2"), coordMsg(4, "Err", "complete", true)] })).toBe(stoppedText);

    const afterAnswer = resolveVisibleStopNotice(notice, { activeTurnId: null, entries: [...atStop, userMsg(3, "Q2"), coordMsg(4, "Answer")] });
    expect(afterAnswer).toBeNull();

    const idleBar = buildLiveBarViewModel({ coordinator: { profileId: "default:claude", sessionId: "s1", status: "idle" }, workItems: [], pendingDecisions: [] });
    expect(renderToStaticMarkup(<ConversationLiveBar liveBar={idleBar} stopNotice={stoppedText} />)).toContain(stoppedText);
    expect(renderToStaticMarkup(<ConversationLiveBar liveBar={idleBar} stopNotice={afterAnswer} />)).not.toContain('data-stop-notice="true"');
  });

  test.each(["en", "zh"] as UiLocale[])("SC5: collapsed command offers Show all / 展开全部 with no line count, and Show less / 收起 when expanded (%s)", locale => {
    setUiLocale(locale);
    const strings = getStrings(locale).legibility.decisionsTray;
    const cmd = [
      "bun test apps/web/src/state/something-long-that-wraps-onto-two-visual-rows-in-a-narrow-window.test.tsx",
      "bun run typecheck",
      "bun run build",
    ].join("\n");

    for (const collapsedHtml of [
      renderToStaticMarkup(<CollapsibleCommand commandText={cmd} locale={locale} />),
      renderToStaticMarkup(<ApprovalDecisionPanel commandText={cmd} toolKind="execute" options={[{ optionId: "a", name: "Allow once", kind: "allow_once" }]} busy={false} locale={locale} onSelectOption={() => {}} />),
      renderToStaticMarkup(<ApprovalResolvedPanel commandText={cmd} toolKind="execute" resolutionLabel="Allowed" locale={locale} />),
    ]) {
      expect(collapsedHtml).toContain(strings.showFullCommand);
      expect(collapsedHtml).not.toContain("m8-command-lines-hint");
      expect(collapsedHtml).not.toMatch(/\+\d+\s*(line|lines|行)/);
    }

    const expandedHtml = renderToStaticMarkup(<CollapsibleCommand commandText={cmd} initialExpanded locale={locale} />);
    expect(expandedHtml).toContain(strings.hideFullCommand);
  });
});
