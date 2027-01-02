import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BoardSampleScene,
  BoardScene,
  ConversationEntry,
  Project,
  ProjectConversation,
  WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import {
  BoardNotFoundState,
  BoardView,
  L1FeatureRail,
  L2SampleRail,
} from "../views/BoardView.js";
import { ModelCombobox } from "../views/ModelCombobox.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { buildBoardFilterHud, doesFeatureMatchBoardFilter } from "./board-filters.js";
import {
  createBoardSceneM8State,
  createBoardSceneSyncController,
  reconcilePostMergeUpdate,
  type BoardSceneSyncApi,
} from "./board-m8.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildL1RailViewModel,
  buildL2RailViewModel,
  dispatchBoardIntent,
} from "./board-scene.js";
import { buildCheckHealthView, buildDecisionSummary } from "./board-truth.js";
import { trapDialogFocus } from "./focus.js";
import { buildLiveBarViewModel } from "./m8-legibility.js";

afterEach(() => setUiLocale("en"));

const PROJECT: Project = {
  id: "tabulate",
  name: "tabulate",
  path: "/tmp/tabulate",
  addedAt: "2027-01-02T00:00:00.000Z",
};

const DRAFTING_CONVERSATION: ProjectConversation = {
  projectId: "tabulate",
  coordinator: {
    profileId: "default:claude",
    sessionId: "s-coord",
    status: "running",
    activeTurnId: "turn-draft",
  },
  waitingMessageIds: [],
};

const DRAFTING_ENTRIES: ConversationEntry[] = [
  {
    id: "m-draft",
    projectId: "tabulate",
    seq: 1,
    createdAt: "2027-01-02T05:00:00.000Z",
    kind: "message",
    message: {
      role: "user",
      text: "Draft the board and bind existing tests.",
      intent: "draft_board",
      anchors: [],
    },
  },
];

async function loadStubScene(): Promise<BoardScene> {
  const stub = createM8StubRuntime();
  const res = await stub.api.getBoardScene("records");
  if (res.status !== "ok") throw new Error("expected board scene");
  return res.scene;
}

describe("quicker-draft web (SC5)", () => {
  test.each(["en", "zh"] as UiLocale[])("1. waiting for a draft: outline/branches message, no Checks not set up, no 'not tested' on sampleless features (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);

    // Without a Board: idle hides progress; drafting tells what comes (outline after ~1 min, then branch by branch).
    const idleHtml = renderToStaticMarkup(
      <BoardNotFoundState project={PROJECT} onRefresh={() => {}} />,
    );
    expect(idleHtml).not.toContain('data-draft-progress="true"');

    const draftingNoBoardHtml = renderToStaticMarkup(
      <BoardNotFoundState
        project={PROJECT}
        draftBusy={true}
        onRefresh={() => {}}
      />,
    );
    expect(draftingNoBoardHtml).toContain('data-draft-progress="true"');
    expect(draftingNoBoardHtml).toContain(strings.board.empty.draftOutlineProgress);

    // Mid-draft Board: outline exists, checks not set up yet, some features have no samples yet.
    const base = await loadStubScene();
    const firstFeatureId = base.map.features[0]!.featureId;
    const secondFeatureId = base.map.features[1]!.featureId;
    const midDraftScene: BoardScene = {
      ...base,
      hud: {
        ...base.hud,
        lastRun: null,
        checkHealth: { state: "not_set_up", text: "No test command configured" },
      },
      map: {
        ...base.map,
        features: base.map.features.slice(0, 2).map(f => ({
          ...f,
          status: { code: "untested", text: "Untested" },
          samples: f.featureId === firstFeatureId ? f.samples.slice(0, 1) : [],
          sampleCount: f.featureId === firstFeatureId ? 1 : 0,
        })),
        branches: base.map.branches.slice(0, 2),
      },
      rail: {
        ...base.rail,
        branches: base.rail.branches.map(b => ({
          ...b,
          status: { code: "untested", text: "Untested" },
          leaves: b.leaves.map(l => ({ ...l, status: { code: "untested", text: "Untested" } })),
        })),
        features: base.rail.features.slice(0, 2).map(f => {
          if (f.featureId === firstFeatureId) {
            return {
              ...f,
              status: { code: "untested", text: "Untested" },
              primaryReason: { code: "no_run_yet", text: "The tests have not run yet." },
              samples: {
                count: 1,
                visibleCount: 1,
                items: f.samples.items.slice(0, 1).map(s => ({
                  ...s,
                  status: { code: "untested", text: "Untested" },
                  reasons: [{ code: "no_run_yet", text: "The tests have not run yet." }],
                })),
              },
            };
          }
          return {
            ...f,
            status: { code: "untested", text: "Untested" },
            primaryReason: { code: "no_samples", text: "No samples." },
            samples: { count: 0, visibleCount: 0, items: [] },
            sampleCounts: { failed: 0, stale: 0, untested: 0, passed_unfalsified: 0, passed_verified: 0 },
          };
        }),
      },
      m8: {
        ...base.m8!,
        decisions: [],
        ready: [],
        working: [],
        decisionSummary: {
          text: "No decisions pending",
          failedTasks: 0,
          planned: 0,
          untested: 2,
          untestedFeatureIds: [firstFeatureId, secondFeatureId],
        },
      },
    };

    // During draft: checkHealth "not_set_up" is suppressed; after draft it returns.
    expect(buildCheckHealthView(midDraftScene, locale, { drafting: true })).toBeNull();
    expect(buildCheckHealthView(midDraftScene, locale, { drafting: false })?.state).toBe("not_set_up");

    // During draft: no feature is called "untested" / "not run yet" / "no test" on branch, node, L1, or L0 summary.
    const summaryDrafting = buildDecisionSummary(midDraftScene, locale, undefined, { drafting: true })!;
    expect(summaryDrafting.facts.find(f => f.key === "untested")).toBeUndefined();

    const nodesDrafting = buildFeatureNodeViewModels(midDraftScene, "all", null, false, undefined, undefined, true);
    const samplelessNode = nodesDrafting.find(f => f.featureId === secondFeatureId)!;
    expect(samplelessNode.ariaLabel).toContain(strings.boardStatus.drafting);
    expect(samplelessNode.ariaLabel).not.toContain(strings.boardStatus.untested);
    expect(samplelessNode.ariaLabel).not.toContain(strings.boardStatus.noTest);

    const branchesDrafting = buildBranchNodeViewModels(midDraftScene, "all", true);
    const samplelessBranchId = midDraftScene.map.features.find(f => f.featureId === secondFeatureId)!.branchId;
    const samplelessBranch = branchesDrafting.find(b => b.branchId === samplelessBranchId)!;
    expect(samplelessBranch.statusLine).not.toContain("untested");
    expect(samplelessBranch.statusLine).not.toContain("没测");
    expect(samplelessBranch.statusLine).not.toContain("没有测试");

    const branchRailDrafting = buildBranchRailViewModel(midDraftScene, samplelessBranchId, undefined, true);
    if (branchRailDrafting) {
      const leaf = branchRailDrafting.leaves.find(l => l.featureId === secondFeatureId);
      if (leaf) expect(leaf.status.label).toBe(strings.boardStatus.drafting);
    }

    const l1Drafting = buildL1RailViewModel(midDraftScene, secondFeatureId, undefined, true)!;
    expect(l1Drafting.header.status.label).toBe(strings.boardStatus.drafting);

    const stub = createM8StubRuntime();
    const midBoardHtml = renderToStaticMarkup(
      <BoardView
        api={stub.api}
        project={PROJECT}
        view="tree"
        onSetView={() => {}}
        lastSeq={1}
        profiles={[]}
        agents={[]}
        sessions={[]}
        boardSignal={null}
        modalOpen={false}
        onOpenAddProject={() => {}}
        onAskAgent={() => {}}
        onJumpToSession={() => {}}
        conversation={DRAFTING_CONVERSATION}
        conversationEntries={DRAFTING_ENTRIES}
        cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(midDraftScene, 1) }}
      />,
    );
    expect(midBoardHtml).toContain(strings.board.empty.draftBranchesProgress);
    expect(midBoardHtml).not.toContain(strings.boardTruth.checksNotSetUp);
    expect(midBoardHtml).not.toContain(strings.boardTruth.askConfigure);
  });

  test.each(["en", "zh"] as UiLocale[])("2. Board header shows the number of features beside work counts (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const base = await loadStubScene();
    const nineFeatures = Array.from({ length: 9 }, (_, i) => ({
      ...base.map.features[0]!,
      featureId: `feat-${i + 1}`,
      name: `Feature ${i + 1}`,
      place: i,
    }));
    const scene: BoardScene = {
      ...base,
      map: { ...base.map, features: nineFeatures },
      m8: {
        ...base.m8!,
        filterCounts: { working: 0, planned: 0, merged: 0, problems: 0, verified: 0 },
        filterFeatureIds: { working: [], planned: [], merged: [], problems: [], verified: [] },
      },
    };
    const stub = createM8StubRuntime();
    const html = renderToStaticMarkup(
      <BoardView
        api={stub.api}
        project={PROJECT}
        view="tree"
        onSetView={() => {}}
        lastSeq={1}
        profiles={[]}
        agents={[]}
        sessions={[]}
        boardSignal={null}
        modalOpen={false}
        onOpenAddProject={() => {}}
        onAskAgent={() => {}}
        onJumpToSession={() => {}}
        cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(scene, 1) }}
      />,
    );
    expect(html).toContain('data-board-feature-count="9"');
    expect(html).toContain(`title="${strings.board.featureCount(9)}"`);
    expect(html).toContain(`<span>${strings.boardFilters.featuresPrefix}</span><strong>9</strong>`);
  });

  test.each(["en", "zh"] as UiLocale[])("3. 'Not tested' in More menu includes only untested features, never passed features with skipped/untested samples (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const base = await loadStubScene();
    const passedWithSkipped = base.map.features[0]!.featureId;
    const trulyUntested = base.map.features[1]!.featureId;
    const scene: BoardScene = {
      ...base,
      map: {
        ...base.map,
        features: [
          { ...base.map.features[0]!, featureId: passedWithSkipped, status: { code: "passed_unfalsified", text: "Passed" } },
          { ...base.map.features[1]!, featureId: trulyUntested, status: { code: "untested", text: "Untested" } },
        ],
      },
      rail: {
        ...base.rail,
        features: [
          {
            ...base.rail.features[0]!,
            featureId: passedWithSkipped,
            status: { code: "passed_unfalsified", text: "Passed" },
            sampleCounts: { failed: 0, stale: 0, untested: 1, passed_unfalsified: 3, passed_verified: 0 },
          },
          {
            ...base.rail.features[1]!,
            featureId: trulyUntested,
            status: { code: "untested", text: "Untested" },
            sampleCounts: { failed: 0, stale: 0, untested: 2, passed_unfalsified: 0, passed_verified: 0 },
          },
        ],
      },
    };

    expect(doesFeatureMatchBoardFilter(scene, passedWithSkipped, "untested")).toBe(false);
    expect(doesFeatureMatchBoardFilter(scene, trulyUntested, "untested")).toBe(true);

    const hud = buildBoardFilterHud(scene, null, strings);
    const untestedItem = hud.moreFilters.find(item => item.key === "untested")!;
    expect(untestedItem.count).toBe(1);
  });

  test.each(["en", "zh"] as UiLocale[])("4. multi-line behaviours and examples preserve line breaks/spaces with monospace styling (%s)", async locale => {
    setUiLocale(locale);
    const base = await loadStubScene();
    const tableBehaviour = "Expected box_cn output:\n┌──┬──┐\n│ 名称 │ 数量 │\n└──┴──┘";
    const singleBehaviour = "Plain single-line behaviour.";
    const multiInput = "headers: [a, b]\nrows:    [[1, 2]]";
    const multiOutput = "┌──┬──┐\n│  1 │  2 │\n└──┴──┘";

    const featureId = base.rail.features[0]!.featureId;
    const sampleId = base.rail.features[0]!.samples.items[0]!.id;
    const scene: BoardScene = {
      ...base,
      rail: {
        ...base.rail,
        features: base.rail.features.map(f =>
          f.featureId !== featureId
            ? f
            : {
                ...f,
                behaviours: {
                  count: 2,
                  visibleCount: 2,
                  items: [
                    { id: "b1", text: singleBehaviour, layer: { code: "intent", text: "Intent" } },
                    { id: "b2", text: tableBehaviour, layer: { code: "verdict", text: "Verdict" } },
                  ],
                },
                samples: {
                  count: 1,
                  visibleCount: 1,
                  items: [
                    {
                      ...f.samples.items[0]!,
                      text: "Renders table:\nline 2",
                      input: multiInput,
                      output: multiOutput,
                    },
                  ],
                },
              },
        ),
      },
    };

    const l1 = buildL1RailViewModel(scene, featureId)!;
    const l1Html = renderToStaticMarkup(<L1FeatureRail rail={l1} mutationBusy={false} onDispatchIntent={() => {}} onJumpToSession={() => {}} />);
    expect(l1Html).toContain(`class="board-layer-text ">${singleBehaviour}</span>`);
    expect(l1Html).toContain(`class="board-layer-text is-multiline" data-multiline="true">${tableBehaviour}</span>`);
    expect(l1Html).toContain(`class="board-sample-text is-multiline" data-multiline="true">Renders table:\nline 2</span>`);
    expect(l1Html).toContain(multiOutput);

    const sampleScene: BoardSampleScene = {
      version: 1,
      featureId,
      id: sampleId,
      text: "Renders table:\nline 2",
      input: multiInput,
      output: multiOutput,
      layer: { code: "verdict", text: "Verdict" },
      boundBy: null,
      status: { code: "passed_unfalsified", text: "Passed" },
      reasons: [],
      failureMessage: null,
      source: { code: "not_found", text: "Source not found." },
      history: [],
      intents: [],
    };
    const l2 = buildL2RailViewModel(sampleScene, scene);
    const l2Html = renderToStaticMarkup(<L2SampleRail rail={l2} onDispatchIntent={() => {}} />);
    expect(l2Html).toContain('class="board-detail-title is-multiline" data-multiline="true"');
    expect(l2Html).toContain("board-l2-io is-highlighted is-multiline");
    expect(l2Html).toContain(multiInput);
    expect(l2Html).toContain(multiOutput);

    const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    expect(styles).toContain(".board-layer-text.is-multiline");
    expect(styles).toContain("white-space: pre-wrap;");
    expect(styles).toContain("font-family: var(--font-mono);");
  });

  test.each(["en", "zh"] as UiLocale[])("5. Stop stays anchored at the trailing end of the live bar regardless of text length (%s)", locale => {
    setUiLocale(locale);
    const shortBar = buildLiveBarViewModel({
      coordinator: {
        profileId: "default:claude",
        sessionId: "s1",
        status: "running",
        activeTurnId: "t1",
        activity: { kind: "thinking", turnStartedAt: "2027-01-02T05:00:00.000Z" },
      },
      workItems: [],
      pendingDecisions: [],
      nowMs: Date.parse("2027-01-02T05:00:05.000Z"),
    });
    const longBar = buildLiveBarViewModel({
      coordinator: {
        profileId: "default:claude",
        sessionId: "s1",
        status: "running",
        activeTurnId: "t1",
        activity: {
          kind: "thinking",
          turnStartedAt: "2027-01-02T05:00:00.000Z",
          lastStep: { kind: "looked", at: "2027-01-02T05:02:19.000Z" },
          lastSignAt: "2027-01-02T05:02:20.000Z",
        },
      },
      workItems: [{ id: "w1", state: "working", number: 1, title: "Work" } as WorkItem],
      pendingDecisions: [],
      nowMs: Date.parse("2027-01-02T05:02:21.000Z"),
    });

    for (const bar of [shortBar, longBar]) {
      const html = renderToStaticMarkup(<ConversationLiveBar liveBar={bar} onStop={() => {}} />);
      const stopIdx = html.indexOf('data-action="stop-coordinator"');
      const leftStackEnd = html.indexOf("</div>", html.indexOf('class="m8-live-bar-left"'));
      expect(stopIdx).toBeGreaterThan(leftStackEnd);
      if (bar.countsText) {
        expect(stopIdx).toBeGreaterThan(html.indexOf('class="m8-live-bar-counts"'));
      }
    }
    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(shellCss).toMatch(/\.m8-live-bar-stop-btn\s*\{[^}]*flex-shrink:\s*0;/);
  });

  test.each(["en", "zh"] as UiLocale[])("6. Settings Tab order skips ModelCombobox listbox and includes summary disclosures (%s)", locale => {
    setUiLocale(locale);
    const comboHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="Model"
        value=""
        defaultOpen={true}
        options={[
          { id: "", label: "Agent default", isDefault: true },
          { id: "m1", label: "Model 1", isDefault: false },
          { id: "m2", label: "Model 2", isDefault: false },
        ]}
        onChange={() => {}}
      />,
    );
    expect(comboHtml).toContain('role="listbox" tabindex="-1"');

    // Verify trapDialogFocus includes summary elements in its query selector so Tab does not wrap early.
    let queriedSelector = "";
    const makeEl = (id: string) => ({
      id,
      isConnected: true,
      closest: () => null,
      getClientRects: () => ({ length: 1 }),
      focus: () => { active = node; },
    });
    const body = { id: "body" };
    let active: unknown = body;
    const node = makeEl("summary");
    const first = { ...makeEl("first"), focus: () => { active = first; } };
    const last = { ...makeEl("last"), focus: () => { active = last; } };
    const items = [first, node, last] as unknown as HTMLElement[];
    const listeners = new Set<(event: KeyboardEvent) => void>();
    const dlg = {
      isConnected: true,
      focus: () => { active = dlg; },
      querySelectorAll: (sel: string) => {
        queriedSelector = sel;
        return items;
      },
      contains: (t: unknown) => t === dlg || items.includes(t as HTMLElement),
    } as unknown as HTMLElement;
    const doc = {
      get activeElement() { return active; },
      body,
      addEventListener: (_t: string, fn: (e: KeyboardEvent) => void) => listeners.add(fn),
      removeEventListener: (_t: string, fn: (e: KeyboardEvent) => void) => listeners.delete(fn),
    } as unknown as Document;

    const detach = trapDialogFocus(dlg, {}, doc);
    // When focus is on a <summary> in the middle, Tab and Shift+Tab let native order proceed (not prevented).
    active = node;
    let prevented = false;
    for (const fn of listeners) fn({ key: "Tab", shiftKey: false, preventDefault: () => { prevented = true; } } as KeyboardEvent);
    expect(queriedSelector).toContain("summary");
    expect(prevented).toBe(false);
    for (const fn of listeners) fn({ key: "Tab", shiftKey: true, preventDefault: () => { prevented = true; } } as KeyboardEvent);
    expect(prevented).toBe(false);
    detach();
  });

  test.each(["en", "zh"] as UiLocale[])("7. clicking a feature dismisses an open Task panel and shows that feature (%s)", async locale => {
    setUiLocale(locale);
    const scene = await loadStubScene();
    const targetFeature = scene.map.features[0]!;
    const selectIntent = targetFeature.intents.find(i => i.code === "zoom_to_feature")!;
    let panelOpen = true;
    const navigated: string[] = [];

    await dispatchBoardIntent(selectIntent, {
      projectId: "records",
      scene,
      sampleScene: null,
      lastSeq: 1,
      api: createM8StubRuntime().api,
      navigate: next => {
        if (panelOpen) panelOpen = false;
        if (next.level === "L1") navigated.push(next.featureId);
      },
      zoomOut: () => {},
      setLens: () => {},
      setView: () => {},
      confirmGraphRearrange: () => false,
      onDraftBoard: () => {},
      openMoveDialog: () => {},
      onAskAgent: () => {},
      onSceneUpdate: () => {},
      refetchScene: async () => {},
      onConflict: () => {},
      onError: () => {},
    });

    expect(panelOpen).toBe(false);
    expect(navigated).toEqual([targetFeature.featureId]);

    const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    expect(appSource).toContain("onDismissRightPanel={handleCloseRightPanel}");
    const boardSource = readFileSync(new URL("../views/BoardView.tsx", import.meta.url), "utf8");
    expect(boardSource).toContain("if (rightPanelOverride) onDismissRightPanel?.();");
  });

  test.each(["en", "zh"] as UiLocale[])("8. file-level sample in a shared test file does not claim 'all tests in' that file (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const base = await loadStubScene();
    const f0 = base.rail.features[0]!;
    const f1 = base.rail.features[1]!;

    const sharedScene: BoardScene = {
      ...base,
      rail: {
        ...base.rail,
        features: [
          {
            ...f0,
            samples: {
              count: 1,
              visibleCount: 1,
              items: [{ ...f0.samples.items[0]!, id: "s-catchall", covers: { file: "test/test_output.py" } }],
            },
          },
          {
            ...f1,
            samples: {
              count: 1,
              visibleCount: 1,
              items: [{ ...f1.samples.items[0]!, id: "s-prefix", covers: { file: "test/test_output.py", prefix: "test_grid_" } }],
            },
          },
        ],
      },
    };

    const catchallSample: BoardSampleScene = {
      version: 1,
      featureId: f0.featureId,
      id: "s-catchall",
      text: "Other output formats",
      covers: { file: "test/test_output.py" },
      tests: { passed: 12, failed: 0, skipped: 0 },
      layer: { code: "fact", text: "Fact" },
      boundBy: null,
      status: { code: "passed_unfalsified", text: "Passed" },
      reasons: [],
      failureMessage: null,
      source: { code: "not_found", text: "Source not found." },
      history: [],
      intents: [],
    };
    const sharedL2 = buildL2RailViewModel(catchallSample, sharedScene);
    expect(sharedL2.groupDescription).toBe(strings.board.sampleGroup.otherTestsInFile("test/test_output.py"));
    expect(sharedL2.groupDescription).not.toContain("All tests in");
    expect(sharedL2.groupDescription).not.toContain("全部测试");

    // When no other sample covers that file, "All tests in ..." is preserved.
    const soleSample: BoardSampleScene = {
      ...catchallSample,
      covers: { file: "test/test_no_wcwidth.py" },
    };
    const soleL2 = buildL2RailViewModel(soleSample, sharedScene);
    expect(soleL2.groupDescription).toBe(strings.board.sampleGroup.allTestsInFile("test/test_no_wcwidth.py"));
  });

  test.each(["en", "zh"] as UiLocale[])("9. after a Merge, an m8_refresh carrying the new HEAD with old counts never flashes between updating and the new scene (%s)", async locale => {
    setUiLocale(locale);
    const base = await loadStubScene();
    const SHA_OLD = "1".repeat(40);
    const SHA_NEW = "2".repeat(40);

    const preScene: BoardScene = {
      ...base,
      hud: { ...base.hud, head: SHA_OLD },
      m8: { ...base.m8!, revision: 10, filterCounts: { working: 0, planned: 0, merged: 0, problems: 0, verified: 0 } },
    };
    // Stale m8_refresh from while Task was landing: git HEAD already moved, but old working=2 / 518 passed counts remain.
    const staleLandingNewHeadScene: BoardScene = {
      ...base,
      hud: { ...base.hud, head: SHA_NEW },
      m8: { ...base.m8!, revision: 11, filterCounts: { working: 2, planned: 0, merged: 0, problems: 0, verified: 0 } },
    };
    const postMergeScene: BoardScene = {
      ...base,
      hud: { ...base.hud, head: SHA_NEW },
      m8: { ...base.m8!, revision: 12, filterCounts: { working: 0, planned: 0, merged: 1, problems: 0, verified: 0 } },
    };

    // Pure state check: reconcilePostMergeUpdate never clears on m8_refresh or pre-generation full_scene.
    const updatingState = { updating: true, preMergeHead: SHA_OLD, generation: 2 };
    expect(
      reconcilePostMergeUpdate(updatingState, { kind: "m8_refresh", head: SHA_NEW, startedAtGeneration: 1 }).updating,
    ).toBe(true);
    expect(
      reconcilePostMergeUpdate(updatingState, { kind: "m8_refresh", head: SHA_NEW, startedAtGeneration: 2 }).updating,
    ).toBe(true);
    expect(
      reconcilePostMergeUpdate(updatingState, { kind: "full_scene", head: SHA_NEW, startedAtGeneration: 1 }).updating,
    ).toBe(true);
    expect(
      reconcilePostMergeUpdate(updatingState, { kind: "full_scene", head: SHA_NEW, startedAtGeneration: 2 }).updating,
    ).toBe(false);

    // Sync controller race: m8_refresh started before Merge resolves AFTER markPostMergeUpdating with new HEAD + old counts.
    let resolveM8!: (v: Awaited<ReturnType<BoardSceneSyncApi["getBoardSceneM8"]>>) => void;
    let resolvePostFull!: (v: Awaited<ReturnType<BoardSceneSyncApi["getBoardScene"]>>) => void;
    let fullCalls = 0;
    let m8Calls = 0;
    const seenWorkingCounts: number[] = [];
    const updatingTransitions: boolean[] = [];

    const sync = createBoardSceneSyncController(
      {
        getBoardScene: async () =>
          ++fullCalls === 1
            ? { status: "ok", scene: preScene, baseSeq: 1 }
            : new Promise(r => { resolvePostFull = r; }),
        getBoardSceneM8: () => { m8Calls += 1; return new Promise(r => { resolveM8 = r; }); },
      },
      {
        onState: (_id, state) => {
          seenWorkingCounts.push(state.scene.m8?.filterCounts?.working ?? -1);
        },
        onNotFound: () => {},
        onError: () => {},
        onUpdatingChange: (_id, updating) => updatingTransitions.push(updating),
      },
    );

    await sync.fetchFullScene("records", { showLoading: true });
    const inFlightM8 = sync.refreshM8("records");
    sync.markPostMergeUpdating("records", SHA_OLD);
    const postFull = sync.fetchFullScene("records", { showLoading: false });

    // Stale m8_refresh resolves with new HEAD + old working=2 counts while updating.
    resolveM8({
      status: "ok",
      data: {
        base: { seq: 2, head: SHA_NEW, boardRev: 1, runId: null, seenCommit: null },
        revision: 11,
        scene: staleLandingNewHeadScene,
      },
    });
    await inFlightM8;
    expect(sync.isPostMergeUpdating()).toBe(true);
    expect(seenWorkingCounts).toEqual([0]); // working=2 never flashed!

    // Post-merge full scene resolves cleanly with new counts.
    resolvePostFull({ status: "ok", scene: postMergeScene, baseSeq: 3 });
    await postFull;
    expect(sync.isPostMergeUpdating()).toBe(false);
    expect(seenWorkingCounts).toEqual([0, 0]);
    expect(sync.getState()?.scene.m8?.filterCounts?.merged).toBe(1);
    expect(updatingTransitions).toEqual([true, false]);
    // The skipped refresh can have been newer than the scene, so it is asked for again.
    expect(m8Calls).toBe(2);
  });

  test("new Chinese UI strings avoid forbidden character '说'", () => {
    for (const text of [
      STRINGS_ZH.board.empty.draftOutlineProgress,
      STRINGS_ZH.board.empty.draftBranchesProgress,
      STRINGS_ZH.board.sampleGroup.otherTestsInFile("test/test_output.py"),
      STRINGS_ZH.boardStatus.drafting,
    ]) {
      expect(text).not.toContain("说");
    }
  });
});
