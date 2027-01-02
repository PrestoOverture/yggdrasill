import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, BoardSyncIntent, ConversationCardEntry } from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { DEMO_ACCEPTANCE_UNAVAILABLE, type DemoBoardOptions } from "../api/m8-stub-board.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { BoardHealthBadge, BoardPublicationBadge, CoordinatorAskButton, UnboundTests, UnmappedFiles } from "../views/BoardTruth.js";
import { L0AttentionRail, L2SampleRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { buildBoardFilterHud, doesFeatureMatchBoardFilter, type BoardFeatureFilterKey } from "./board-filters.js";
import { buildGraphViewModel } from "./board-graph.js";
import { buildBranchNodeViewModels, buildBranchRailViewModel, buildFeatureNodeViewModels, buildHudViewModel, buildL0RailViewModel, buildL2RailViewModel, localizeBoardReason } from "./board-scene.js";
import {
  buildBoardPublication,
  buildCheckHealthView,
  buildDecisionSummary,
  buildProjectProblems,
  buildProjectUnlinkedTestsView,
  buildUnboundTestsView,
  candidateFrozenBindingRev,
  formatBoardSyncRefusal,
  createBoardSyncController,
  createCoordinatorRequestStore,
  featureUnboundTests,
  type BoardSyncActionResult,
  type BoardSyncActionState,
} from "./board-truth.js";

afterEach(() => setUiLocale("en"));

async function loadDemo(options: DemoBoardOptions = {}) {
  const runtime = createM8StubRuntime(options);
  const read = async () => {
    const result = await runtime.api.getBoardScene("records");
    if (result.status !== "ok") throw new Error("demo scene missing");
    return result.scene as BoardScene;
  };
  return { runtime, read, scene: await read() };
}

const highlighted = (scene: BoardScene, filter: BoardFeatureFilterKey) =>
  scene.map.features.map(feature => feature.featureId).filter(id => doesFeatureMatchBoardFilter(scene, id, filter));

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const noop: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

describe("counts and the facts under No decisions pending", () => {
  test("each count highlights exactly the server's features, including a planned one without a Task", async () => {
    const { scene } = await loadDemo({ decisions: "none" });
    for (const key of ["working", "planned", "merged", "problems", "verified"] as const) {
      expect(highlighted(scene, key).sort()).toEqual([...scene.m8!.filterFeatureIds![key]].sort());
      expect(highlighted(scene, key)).toHaveLength(scene.m8!.filterCounts![key]);
    }
    expect(scene.m8!.upcoming.some(item => item.featureIds.includes("import"))).toBe(false);
    expect(highlighted(scene, "planned")).toContain("import");
  });

  test("a problem that exists only on a Task is listed under Problems and highlights no feature", async () => {
    const { scene } = await loadDemo();
    const task = scene.m8!.ready[0]!;
    const only: BoardScene = {
      ...scene,
      m8: {
        ...scene.m8!,
        problems: [{ kind: "failed_task", featureIds: [], task }],
        filterFeatureIds: { ...scene.m8!.filterFeatureIds!, problems: [] },
      },
    };
    expect(highlighted(only, "problems")).toEqual([]);
    expect(buildProjectProblems(only)).toEqual([expect.objectContaining({ text: "Task failed", task })]);
  });

  test("facts name only nonzero counts, and the untested fact highlights the server's list", async () => {
    const { scene } = await loadDemo({ decisions: "none" });
    const summary = scene.m8!.decisionSummary!;
    expect(buildDecisionSummary(scene, "en")!.facts.map(fact => fact.text)).toEqual([
      `${summary.failedTasks} failed Tasks`, `${summary.planned} planned`, `${summary.untested} untested`,
    ]);
    expect(buildDecisionSummary(scene, "zh")!.title).toBe("暂无待决定事项");
    expect(highlighted(scene, "untested_fact").sort()).toEqual([...summary.untestedFeatureIds].sort());
    const hud = buildBoardFilterHud(scene, "untested_fact");
    expect(hud.activeMoreFilter?.count).toBe(summary.untestedFeatureIds.length);
    const none: BoardScene = {
      ...scene, m8: { ...scene.m8!, decisionSummary: { ...summary, failedTasks: 0 } },
    };
    expect(buildDecisionSummary(none, "en")!.facts.map(fact => fact.key)).toEqual(["planned", "untested"]);
  });

  test("the rail says No decisions pending with the facts, and lists merged Tasks on their own line", async () => {
    const { scene } = await loadDemo({ decisions: "none" });
    const html = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(scene)}
        truth={{
          scene, health: null, unbound: null, activeFact: null, showProjectProblems: false, onSelectFact: () => {},
        }}
        onDispatchIntent={() => {}}
      />,
    );
    expect(text(html)).toContain("No decisions pending");
    expect(text(html)).toContain(`${scene.m8!.mergedTasks!.length} Tasks merged`);
    expect(html).not.toContain("Nothing needs you");
  });

  test("while something waits there is no summary", async () => {
    const { scene } = await loadDemo();
    expect(buildDecisionSummary(scene)).toBeNull();
  });
});

describe("publication", () => {
  const pendingScene = async () => (await loadDemo({ sync: "pending" })).scene;

  test("a published Board has no badge", async () => {
    expect(buildBoardPublication((await loadDemo()).scene)).toBeNull();
  });

  test("a double click sends one request and stays busy until the Board is read again", async () => {
    const intent = (buildBoardPublication(await pendingScene()) as { commit: BoardSyncIntent }).commit;
    let calls = 0;
    let finishRefresh = () => {};
    let state: BoardSyncActionState = { busy: false, error: null };
    const controller = createBoardSyncController({
      run: async () => {
        calls += 1;
        return { status: "ok" };
      },
      refresh: () => new Promise<void>(resolve => { finishRefresh = resolve; }),
      onChange: next => { state = next; },
    });
    const first = controller.dispatch("records", intent);
    await controller.dispatch("records", intent);
    await Bun.sleep(0);
    await controller.dispatch("records", intent);
    expect(calls).toBe(1);
    expect(state.busy).toBe(true);
    finishRefresh();
    await first;
    expect(state).toEqual({ busy: false, error: null });
  });

  async function demoController(options: DemoBoardOptions) {
    const demo = await loadDemo(options);
    let scene = demo.scene;
    let state: BoardSyncActionState = { busy: false, error: null };
    const results: BoardSyncActionResult[] = [];
    const controller = createBoardSyncController({
      run: async (id, intent) => {
        results.push(await demo.runtime.api.syncBoard(id, intent));
        return results.at(-1)!;
      },
      refresh: async () => { scene = await demo.read(); },
      onChange: next => { state = next; },
    });
    return { controller, scene: () => scene, state: () => state, publication: () => buildBoardPublication(scene) };
  }

  test("committing clears the badge; a refusal names the path and keeps it", async () => {
    const ok = await demoController({ sync: "pending" });
    await ok.controller.dispatch("records", (ok.publication() as { commit: BoardSyncIntent }).commit);
    expect(ok.publication()).toBeNull();

    const blocked = await demoController({ sync: "blocked" });
    await blocked.controller.dispatch("records", (blocked.publication() as { commit: BoardSyncIntent }).commit);
    expect(blocked.publication()?.state).toBe("pending");
    expect(blocked.state().error).toContain(".yggdrasill/board.json");
    const html = renderToStaticMarkup(
      <BoardPublicationBadge
        publication={blocked.publication()!} action={blocked.state()} onDispatch={() => {}} locale="en"
      />,
    );
    expect(text(html)).toContain("Commit to main");
    expect(text(html)).toContain(".yggdrasill/board.json");
  });

  test("keeping the Board edits returns to the quiet badge; the branch version clears it", async () => {
    const keep = await demoController({ sync: "diverged" });
    const diverged = keep.publication();
    if (diverged?.state !== "diverged") throw new Error("expected two versions");
    expect([diverged.boardRev, diverged.branchRev]).toEqual([4, 5]);
    await keep.controller.dispatch("records", diverged.keep!);
    expect(keep.publication()?.state).toBe("pending");

    const branch = await demoController({ sync: "diverged" });
    await branch.controller.dispatch("records", (branch.publication() as { useBranch: BoardSyncIntent }).useBranch);
    expect(branch.publication()).toBeNull();
  });

  test("a stale choice shows the refusal and refreshes the choices", async () => {
    const moved = await demoController({ sync: "moved" });
    const before = moved.publication() as { keep: BoardSyncIntent };
    await moved.controller.dispatch("records", before.keep);
    expect(moved.state().error).toContain("changed");
    const after = moved.publication();
    if (after?.state !== "diverged") throw new Error("expected two versions");
    expect(after.keep!.params.expectedRev).not.toBe((before.keep.params as { expectedRev: number }).expectedRev);
    await moved.controller.dispatch("records", after.keep!);
    expect(moved.publication()?.state).toBe("pending");
  });

  test.each(["en", "zh"] as UiLocale[])("a refusal is in the interface language and keeps file and branch names (%s)", locale => {
    const chinese = /[\u4e00-\u9fff]/;
    const texts = [
      formatBoardSyncRefusal("server text", { kind: "local_changes", paths: [".yggdrasill/board.json"], more: 0 }, locale),
      formatBoardSyncRefusal("server text", { kind: "wrong_branch", expectedBranch: "main" }, locale),
      formatBoardSyncRefusal("server text", { kind: "git_operation" }, locale),
      formatBoardSyncRefusal("The branch or Board changed. Refresh before trying again", undefined, locale),
      formatBoardSyncRefusal("The checkout changed branches. Refresh the Board", undefined, locale),
    ];
    expect(texts[0]).toContain(".yggdrasill/board.json");
    expect(texts[1]).toContain("main");
    for (const value of texts) {
      expect(value).not.toContain("server text");
      expect(chinese.test(value)).toBe(locale === "zh");
    }
    expect(formatBoardSyncRefusal("Something else", { kind: "other" }, locale)).toBe("Something else");
  });

  test.each(["en", "zh"] as UiLocale[])("an interrupted publication gives its own next step (%s)", locale => {
    const boardPath = ".yggdrasill/board.json";
    const refuse = (details: object) =>
      formatBoardSyncRefusal("server text", { kind: "recovery_needed", paths: [boardPath], more: 0, ...details }, locale);
    const ordinary = formatBoardSyncRefusal("", { kind: "local_changes", paths: [boardPath], more: 0 }, locale);
    const restore = `git restore --staged --worktree ${boardPath}`;
    expect(refuse({})).toContain(restore);
    expect(refuse({ hasTracked: true })).toContain(restore);
    expect(refuse({ hasTracked: false })).not.toContain("git restore");
    expect(refuse({ expectedBranch: "main", currentBranch: "topic" })).toContain("main");
    expect(refuse({ expectedBranch: "main", currentBranch: "topic" })).not.toContain("git restore");
    for (const value of [refuse({}), refuse({ hasTracked: false }), refuse({ expectedBranch: "main" })]) {
      expect(value).toContain(boardPath);
      expect(value).not.toBe(ordinary);
      expect(value).not.toContain("server text");
      expect(/[\u4e00-\u9fff]/.test(value)).toBe(locale === "zh");
    }
  });

  test("a demo Board edit leaves something to commit", async () => {
    const demo = await loadDemo();
    await demo.runtime.api.moveBoardFeature("records", "links", { branchId: "records", place: 2 }, 4);
    expect(buildBoardPublication(await demo.read())?.state).toBe("pending");
  });
});

describe("check health", () => {
  test("healthy checks show nothing", async () => {
    expect(buildCheckHealthView((await loadDemo()).scene)).toBeNull();
  });

  test.each([
    ["missing", "Checks not set up", "Ask coordinator to configure", "检查还没配置"],
    ["report", "No test report", "Ask coordinator to fix", "没有测试报告"],
    ["unlocated", "Some test results can't be tied to a file", "Ask coordinator to fix", "有些测试结果对不上文件"],
    ["runner", "The check run failed", "Ask coordinator to fix", "检查运行出错"],
  ] as const)("%s", async (checks, title, action, zhTitle) => {
    const { scene } = await loadDemo({ checks });
    const health = buildCheckHealthView(scene, "en")!;
    expect([health.title, health.action]).toEqual([title, action]);
    expect(health.message.length).toBeGreaterThan(20);
    expect(buildCheckHealthView(scene, "zh")!.title).toBe(zhTitle);
    expect(text(renderToStaticMarkup(<BoardHealthBadge health={health} locale="en" />))).toContain(title);
  });
});

describe("results without a file", () => {
  test("the problem names the test and its files, is listed under Problems and explains the sample", async () => {
    const { scene } = await loadDemo({ checks: "unlocated" });
    const health = buildCheckHealthView(scene, "en")!;
    for (const part of ["saves trimmed title", "test/edit.test.ts", "test/title.test.ts", "1 of 2 failed"]) {
      expect(health.detail).toContain(part);
      expect(health.message).toContain(part);
    }
    for (const locale of ["en", "zh"] as const) {
      const title = getStrings(locale).boardTruth.reportProblems.unlocated;
      expect(buildProjectProblems(scene, locale).map(problem => problem.text)).toContain(title);
      const [reason] = scene.rail.features.find(feature => feature.featureId === "edit")!.samples.items[0]!.reasons;
      expect(reason!.code).toBe("result_not_located");
      expect(getStrings(locale).board.reasons.result_not_located).toBe(localizeBoardReason(reason!, locale).text);
      expect(/[\u4e00-\u9fff]/.test(localizeBoardReason(reason!, locale).text)).toBe(locale === "zh");
    }
  });

  test("a run that exited zero isn't called failed for it", async () => {
    const { scene } = await loadDemo({ checks: "unlocated" });
    const lastRun = { ...scene.hud.lastRun!, exitCode: 0 };
    const hud = buildHudViewModel({ ...scene, hud: { ...scene.hud, lastRun } }, "all");
    expect(hud.lastRun?.isFailure).toBe(false);
    expect(hud.lastRun?.text).toContain("Last run completed");
  });
});

describe("asking the coordinator", () => {
  const messages = async (runtime: ReturnType<typeof createM8StubRuntime>) =>
    (await runtime.m8.getConversation("records")).entries.filter(
      entry => entry.kind === "message" && entry.message.role === "user",
    );
  const storeFor = (runtime: ReturnType<typeof createM8StubRuntime>) =>
    createCoordinatorRequestStore(async (projectId, message) => {
      await runtime.m8.sendConversationMessage(projectId, { text: message, anchors: [], route: "coordinator" });
    });

  test("a request is sent once", async () => {
    const { runtime } = await loadDemo();
    const before = (await messages(runtime)).length;
    const store = storeFor(runtime);
    await Promise.all([store.request("records", "k", "Fix the checks"), store.request("records", "k", "Fix the checks")]);
    await store.request("records", "k", "Fix the checks");
    expect(await messages(runtime)).toHaveLength(before + 1);
    expect(store.get("records", "k")).toEqual({ status: "sent" });
    const html = renderToStaticMarkup(
      <CoordinatorAskButton
        ask={{ store, projectId: "records", onOpenAgentSettings: () => {} }}
        requestKey="k" message="Fix the checks" label="Ask coordinator to fix" locale="en"
      />,
    );
    expect(text(html)).toContain("Sent to coordinator");
    expect(html).toContain("disabled");
  });

  test.each([
    ["offline", "Not sent: The coordinator could not be reached"],
    ["none", "No coordinator is set up. Open agent settings"],
  ] as const)("a failure (%s) shows next to the button and can be retried", async (coordinator, shown) => {
    const { runtime } = await loadDemo({ coordinator });
    const store = storeFor(runtime);
    await store.request("records", "k", "Fix the checks");
    expect(store.get("records", "k")).toMatchObject({ status: "failed", noCoordinator: coordinator === "none" });
    const html = renderToStaticMarkup(
      <CoordinatorAskButton
        ask={{ store, projectId: "records", onOpenAgentSettings: () => {} }}
        requestKey="k" message="Fix the checks" label="Ask" locale="en"
      />,
    );
    expect(text(html).replace(/ +/g, " ")).toContain(shown);
    expect(html).not.toContain("disabled");
  });

  test("a problem that went away can be asked about again", async () => {
    let sent = 0;
    const store = createCoordinatorRequestStore(async () => {
      sent += 1;
      if (sent === 1) throw new ApiClientError(502, "offline");
    });
    await store.request("p", "checks:not_set_up", "a");
    await store.request("p", "checks:not_set_up", "a");
    await store.request("p", "bind:x", "b");
    store.forget("p", "checks:");
    expect(store.get("p", "checks:not_set_up")).toBeUndefined();
    expect(store.get("p", "bind:x")?.status).toBe("sent");
    expect(sent).toBe(3);
  });
});

describe("unbound tests", () => {
  test("a feature lists its own, several stay collapsed, and the rest show at L0", async () => {
    const { scene } = await loadDemo();
    const one = buildUnboundTestsView(featureUnboundTests(scene, "lookup"), "Search by record ID", "en")!;
    expect(one.summary).toBe("1 unbound test");
    expect(one.intent).toBe("bind_tests");
    expect(one.message).toBe("Bind the unbound tests for “Search by record ID”.");
    expect(text(renderToStaticMarkup(<UnboundTests view={one} locale="en" />)))
      .toContain("ignores surrounding spaces in an ID");
    const several = buildUnboundTestsView(featureUnboundTests(scene, "csv"), "CSV export", "zh")!;
    expect(several.summary).toBe("3 个测试未绑定");
    expect(renderToStaticMarkup(<UnboundTests view={several} locale="zh" />)).not.toContain("<li");
    expect(buildProjectUnlinkedTestsView(scene, "en")?.tests.map(entry => entry.name)).toEqual([
      "ignores surrounding spaces in an ID",
      "quotes values that contain commas",
      "writes one row per record",
      "keeps the column order",
      "starts with an empty project",
    ]);
  });
});

describe("older binding and unverified wording", () => {
  test.each([
    ["en", "Checked with frozen binding (rev 4)"],
    ["zh", "按冻结时的绑定检查（版本 4）"],
  ] as [UiLocale, string][])("the Ready entry, Ready card and sample name the revision (%s)", async (locale, note) => {
    setUiLocale(locale);
    const { runtime, scene } = await loadDemo();
    expect(text(renderToStaticMarkup(<L0AttentionRail rail={buildL0RailViewModel(scene)} onDispatchIntent={() => {}} />)))
      .toContain(note);

    const { workItems } = await runtime.m8.listWorkItems("records");
    const item = workItems.find(entry => entry.id === "task-1")!;
    const { entries } = await runtime.m8.getConversation("records");
    const card = entries.find((entry): entry is ConversationCardEntry =>
      entry.kind === "card" && entry.card.kind === "task_ready" && entry.card.workItemId === "task-1")!;
    expect(candidateFrozenBindingRev(item, item.candidateSha, null)).toBe(4);
    // A binding that matches again clears the note everywhere, not only on the Board.
    const matching = { ...scene, m8: { ...scene.m8!, ready: scene.m8!.ready.map(({ frozenBindingRev: _, ...entry }) => entry) } };
    expect(candidateFrozenBindingRev(item, item.candidateSha, matching)).toBeUndefined();
    const cardHtml = renderToStaticMarkup(
      <ConversationCardView entry={card} workItemsById={new Map([[item.id, item]])} callbacks={noop} />,
    );
    expect(text(cardHtml)).toContain(note);

    const sample = await runtime.api.getBoardSampleScene("records", "lookup", "exact-match");
    if (sample.status !== "ok") throw new Error("demo sample missing");
    const sampleHtml = renderToStaticMarkup(
      <L2SampleRail rail={buildL2RailViewModel(sample.sample, scene)} onDispatchIntent={() => {}} />,
    );
    expect(text(sampleHtml)).toContain(note);
    expect(text(sampleHtml)).toContain(
      locale === "en" ? "no independent acceptance check has proved it" : "还没有独立的验收来证明",
    );
    expect(text(sampleHtml)).not.toMatch(/unfalsified|not falsified|未证伪/i);
  });

  test("a zero Verified count carries the server's reason", async () => {
    const { scene } = await loadDemo({ verified: "none" });
    expect(scene.m8!.filterCounts!.verified).toBe(0);
    expect(scene.hud.verifiedReason).toBe(DEMO_ACCEPTANCE_UNAVAILABLE);
  });

  test("the demo URL picks only known states", () => {
    expect(parseDemoConfig("?demo=m8&sync=diverged&checks=nope&decisions=none")!.board)
      .toEqual({ sync: "diverged", decisions: "none" });
  });
});

describe("unmapped files", () => {
  test("the entry is named as files, and choosing it changes nothing on either map", async () => {
    const { scene } = await loadDemo();
    for (const [locale, label] of [["en", "Unmapped files"], ["zh", "未归属的文件"]] as const) {
      const entry = buildBoardFilterHud(scene, "unmapped", getStrings(locale)).activeMoreFilter;
      expect(entry).toMatchObject({ label, count: 1, active: true });
    }
    expect(buildFeatureNodeViewModels(scene, "all", "unmapped")).toEqual(buildFeatureNodeViewModels(scene, "all", null));
    // Another filter does dim, so the comparison means something.
    expect(buildFeatureNodeViewModels(scene, "all", "stale").some(feature => feature.filterDimmed)).toBe(true);
    const graph = (activeFilter: "unmapped" | "stale" | null) =>
      buildGraphViewModel(scene, { level: "L0" }, "all", { activeFilter });
    expect(graph("unmapped")).toEqual(graph(null));
    expect(graph("stale")).not.toEqual(graph(null));
  });

  const render = (scene: BoardScene, locale: UiLocale = "en") => text(renderToStaticMarkup(<UnmappedFiles scene={scene} locale={locale} />));

  test("the rail lists the files, counts those it doesn't show, and has only the number from an older server", async () => {
    const { scene } = await loadDemo();
    const one = render(scene);
    expect(one).toContain("1 file belongs to no feature");
    expect(one).toContain("src/cli.ts");
    expect(one).not.toContain("more");

    const many = { ...scene, hud: { ...scene.hud, coverageGap: 62, unmappedFiles: ["docs/a.md", "docs/b.md"] } };
    expect(render(many)).toContain("62 files belong to no feature docs/a.md docs/b.md and 60 more");
    expect(render(many, "zh")).toContain("62 个文件不属于任何功能 docs/a.md docs/b.md 还有 60 个");

    const { unmappedFiles: _, ...hud } = many.hud;
    expect(render({ ...scene, hud }).trim()).toBe("62 files belong to no feature");
    expect(render({ ...scene, hud: { ...hud, coverageGap: 0 } }).trim()).toBe("Every file belongs to a feature");
  });
});

test.each([["en", "3 samples passed", "with independent proof"], ["zh", "3 个样例通过", "独立验收证明"]] as const)(
  "a branch counts passing samples without naming proof when none is verified (%s)", async (locale, passed, verified) => {
    setUiLocale(locale);
    const { scene } = await loadDemo({ verified: "none" });
    for (const feature of scene.rail.features) expect(feature.sampleCounts.passed_verified ?? 0).toBe(0);
    const node = buildBranchNodeViewModels(scene, "all").find(branch => branch.branchId === "records")!;
    const rail = buildBranchRailViewModel(scene, "records")!;
    expect(rail.sampleCountTotals.passed_unfalsified).toBeGreaterThan(0);
    const count = `${rail.sampleCountTotals.passed_unfalsified}${passed.slice(1)}`;
    for (const line of [node.statusLine, node.ariaLabel, rail.statusLine]) {
      expect(line).toContain(count);
      expect(line).not.toContain(verified);
    }
  });
