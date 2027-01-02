import { expect, test } from "bun:test";
import {
  applyBoardSceneM8, boardIntentSchema, boardM8IntentSchema, boardSceneM8Schema, boardSceneSchema, boardViewSchema,
  compileBoardScene, compileBoardSceneM8, conversationCardEntrySchema, workItemSchema,
  type BoardM8Snapshot, type BoardM8TaskContext, type BoardScene, type BoardView, type CheckSkips,
} from "../src/index.js";

function fixtureFile(name: string, filename: string) {
  return Bun.file(new URL(`../fixtures/board-scene/${name}/${filename}.json`, import.meta.url));
}

async function view(name = "failed"): Promise<BoardView> {
  return boardViewSchema.parse(await fixtureFile(name, "view").json());
}

async function snapshot(): Promise<BoardM8Snapshot> {
  const raw = await fixtureFile("m8", "snapshot").json() as {
    revision: number; workItems: unknown[]; cards: unknown[]; tasks: Record<string, BoardM8TaskContext>;
  };
  return {
    revision: raw.revision,
    workItems: raw.workItems.map(item => workItemSchema.parse(item)),
    cards: raw.cards.map(card => conversationCardEntrySchema.parse(card)),
    tasks: new Map(Object.entries(raw.tasks)),
  };
}

const rects = (scene: BoardScene) => ({
  trunk: scene.map.trunkNode.rect, bounds: scene.map.bounds, graph: scene.graph.bounds,
  branches: scene.map.branches.map(({ branchId, rect }) => ({ branchId, rect })),
  features: scene.map.features.map(({ featureId, rect, twigs, samples }) =>
    ({ featureId, rect, twigs, points: samples.map(({ point }) => point) })),
  nodes: scene.graph.nodes.map(({ featureId, rect, cell }) => ({ featureId, rect, cell })),
  edges: scene.graph.edges.map(({ from, to, points }) => ({ from, to, points })),
  freePlaces: scene.map.freePlaces,
});
const feature = (scene: BoardScene, id: string) => scene.map.features.find(({ featureId }) => featureId === id)!;
const detail = (scene: BoardScene, id: string) => scene.rail.features.find(({ featureId }) => featureId === id)!;

test("a Task that names features works on and builds only those, and the rest is also touched", async () => {
  const facts = await view();
  const ready = (await snapshot()).workItems.find(item => item.state === "ready")!;
  const worker = (await snapshot()).workItems.find(item => item.state === "working")!;
  const [move, save, draft] = facts.features.map(feature => feature.id);
  const first = workItemSchema.parse({ ...worker, id: "first", number: 1, featureIds: [move, save] });
  const second = workItemSchema.parse({ ...worker, id: "second", number: 2, featureIds: [draft], state: "waiting",
    wait: { reason: "dependency", detail: "waits", owner: { kind: "server" }, since: worker.updatedAt, nextCheckAt: worker.updatedAt },
    dependsOn: ["first"] });
  const scene = (items: unknown[], tasks: [string, BoardM8TaskContext][]) => {
    const full = compileBoardScene(facts, { m8: { revision: 1, cards: [], includeWorkStatus: true,
      workItems: items.map(item => workItemSchema.parse(item)), tasks: new Map(tasks) } });
    expect(boardSceneSchema.parse(full)).toEqual(full);
    return full.m8!;
  };

  const running = scene([first, second], [["first", { executing: true, observedFeatureIds: [draft, move] }]]);
  expect(running.working?.map(ref => ref.featureId)).toEqual([move, save]);
  expect(running.filterFeatureIds?.working).toEqual([move, save]);
  expect(running.filterFeatureIds?.planned).toContain(draft);
  expect(running.alsoTouched).toEqual([{ workItemId: "first", featureIds: [draft] }]);

  const failed = scene([{ ...first, state: "failed" }], [["first", { observedFeatureIds: [draft] }]]);
  expect(failed.filterFeatureIds?.problems).not.toContain(draft);
  expect(failed.alsoTouched).toEqual([{ workItemId: "first", featureIds: [draft] }]);

  const landed = (id: string, number: number, featureIds: string[], landedAt: string) => ({ ...ready, id, number, featureIds,
    state: "landed", landedAt });
  const built = { touchedFeatureIds: [move, save], mergedFeatureIds: [move, save] };
  const merged = scene([
    landed("comments", 1, [save], "2026-12-30T10:00:00.000Z"), landed("unnamed", 2, [], "2026-12-30T09:00:00.000Z"),
  ], [["comments", built], ["unnamed", built]]);
  expect(merged.mergedTasks?.map(task => [task.number, task.mergedAt])).toEqual([
    [1, "2026-12-30T10:00:00.000Z"], [2, "2026-12-30T09:00:00.000Z"],
  ]);
  expect(merged.merged?.map(ref => [ref.featureId, ref.task.number])).toEqual([[save, 1], [move, 2], [save, 2]]);
  expect(merged.touched?.map(ref => [ref.featureId, ref.task.number, ref.task.mergedAt])).toEqual([
    [move, 1, "2026-12-30T10:00:00.000Z"],
  ]);
  expect(merged.alsoTouched).toEqual([{ workItemId: "comments", featureIds: [move] }]);
});

test("a completion that names a Task's candidate counts, also for a feature the Task doesn't name", async () => {
  const facts = await view();
  const ready = (await snapshot()).workItems.find(item => item.state === "ready")!;
  const [move, save] = facts.features;
  move.scope = { state: "complete", candidateSha: ready.candidateSha! };
  const item = workItemSchema.parse({ ...ready, featureIds: [save.id], state: "landed", landedAt: "2026-12-30T10:00:00.000Z" });
  const { m8 } = compileBoardScene(facts, { m8: { revision: 1, cards: [], includeWorkStatus: true, workItems: [item],
    tasks: new Map([[item.id, { touchedFeatureIds: [move.id, save.id], mergedFeatureIds: [save.id] }]]) } });
  expect(m8?.merged?.map(ref => ref.featureId)).toEqual([move.id, save.id]);
  expect(m8?.alsoTouched).toEqual([]);
});

test("a running Task that only names deferred features stays listed", async () => {
  const facts = await view();
  const worker = (await snapshot()).workItems.find(item => item.state === "working")!;
  const [move, save] = facts.features;
  save.scope = { state: "deferred" };
  const item = workItemSchema.parse({ ...worker, featureIds: [save.id] });
  const { m8 } = compileBoardScene(facts, { m8: { revision: 1, cards: [], includeWorkStatus: true, workItems: [item],
    tasks: new Map([[item.id, { observedFeatureIds: [move.id] }]]) } });
  expect(m8?.working).toEqual([]);
  expect(m8?.withoutFeature?.map(task => task.workItemId)).toEqual([item.id]);
  expect(m8?.alsoTouched).toEqual([{ workItemId: item.id, featureIds: [move.id] }]);
});

test("M8 golden is byte-identical and schema-valid", async () => {
  const scene = compileBoardScene(await view(), { m8: await snapshot() });
  expect(JSON.stringify(scene, null, 2) + "\n").toBe(await fixtureFile("m8", "scene").text());
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
});

test("work status links executing and paused Tasks to scope, and landed Tasks only to confirmed diff matches", async () => {
  const facts = await view();
  const snap = await snapshot();
  const ready = snap.workItems.find(item => item.state === "ready")!;
  const worker = snap.workItems.find(item => item.state === "working")!;
  const landed = { ...ready, featureIds: [], state: "landed", landedAt: ready.updatedAt };
  const tasks = new Map(snap.tasks);
  tasks.set(worker.id, { executing: true, observedFeatureIds: ["move", "save", "save", "gone"] });
  tasks.set("review", { executing: false });
  tasks.set("landing", { executing: true, mergedFeatureIds: ["draft"] });
  tasks.set("stalled", { executing: true });
  tasks.set("landed", { touchedFeatureIds: ["move", "move", "gone"], mergedFeatureIds: ["move"] });
  tasks.set("other-branch", { observedFeatureIds: ["draft"] });
  const m8: BoardM8Snapshot = {
    ...snap, tasks, includeWorkStatus: true,
    workItems: [
      ...snap.workItems,
      workItemSchema.parse({ ...ready, id: "review", number: 9, state: "reviewing" }),
      workItemSchema.parse({ ...ready, id: "landing", number: 10, state: "landing" }),
      workItemSchema.parse({ ...worker, id: "stalled", number: 11, stall: { reason: "no_activity", since: worker.updatedAt } }),
      workItemSchema.parse({ ...landed, id: "landed", number: 12 }),
      workItemSchema.parse({ ...landed, id: "other-branch", number: 13 }),
    ],
  };
  const scene = compileBoardScene(facts, { m8 });
  const section = scene.m8!;
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
  expect(compileBoardSceneM8(compileBoardScene(facts), m8)).toEqual(section);
  expect(section.working).toMatchObject([
    { featureId: "move", task: { workItemId: worker.id }, declared: true, observed: true, executing: true },
    { featureId: "draft", task: { workItemId: "review" }, declared: true, observed: false, executing: false },
    { featureId: "draft", task: { workItemId: "landing" }, declared: true, observed: false, executing: true },
    { featureId: "move", task: { workItemId: "stalled" }, executing: false },
  ]);
  expect(section.merged).toMatchObject([{
    featureId: "move", task: { workItemId: "landed", number: 12, title: ready.title, openIntent: { code: "open_task" } },
  }]);
  // The worker names "move", so "save" is only something it also touched.
  expect(section.alsoTouched).toContainEqual({ workItemId: worker.id, featureIds: ["save"] });
  expect(section.filterFeatureIds?.working).toEqual(["move", "draft"]);
  expect(section.filterCounts).toEqual({ working: 2, planned: 2, merged: 1, problems: 3, verified: 0 });
});

test("filter counts include overlapping evidence and outstanding overrides, excluding stale and unfalsified", async () => {
  const facts = await view();
  const [move, save, draft] = facts.features;
  save.status = "passed_verified";
  for (const sample of save.samples) sample.status = "passed_verified";
  draft.status = draft.samples[0].status = "stale";
  const concern = { code: "acceptance_overridden" as const, workItemId: "old", taskNumber: 9, failingCount: 1 };
  const scene = compileBoardScene(facts, {
    m8: { revision: 0, workItems: [], cards: [], includeWorkStatus: true },
    acceptanceConcerns: new Map([move, save].map(({ id }) => [id, { concern, unseen: false }])),
  });
  // One feature has two verified samples and an override. The failure with an override counts just once.
  expect(scene.m8).toMatchObject({
    working: [], merged: [], filterCounts: { working: 0, planned: 0, merged: 0, problems: 3, verified: 1 },
  });
});

test("Tasks without a Board feature are listed by number with their state and never counted as features", async () => {
  const facts = await view();
  const snap = await snapshot();
  const ready = snap.workItems.find(item => item.state === "ready")!;
  const worker = snap.workItems.find(item => item.state === "working")!;
  const task = (from: object, number: number, fields: object) =>
    workItemSchema.parse({ ...from, id: `t${number}`, number, featureIds: [], stall: undefined, ...fields });
  const wait = (reason: string) => ({ reason, detail: "waits", owner: { kind: "server" }, since: worker.updatedAt, nextCheckAt: worker.updatedAt });
  const blocker = { workItemId: "t1", taskNumber: 1, state: "failed" };
  const blockedBy = { kind: "coordinator_approval", cardId: "card" };
  const scene = compileBoardScene(facts, { m8: {
    revision: 1, cards: [], includeWorkStatus: true,
    tasks: new Map([
      ["t2", { executing: true }], ["t3", { executing: true }], ["t9", { executing: true, observedFeatureIds: ["move"] }],
      ["t11", { executing: true, observedFeatureIds: ["gone"] }],
    ]),
    workItems: [
      task(worker, 11, { featureIds: ["gone"] }), task(worker, 1, { state: "failed" }), task(worker, 2, {}),
      task(ready, 3, { state: "reviewing", blockedBy }), task(ready, 4, { state: "landing" }), task(worker, 5, { state: "queued" }),
      task(worker, 6, { state: "waiting", wait: { ...wait("dependency"), blocker }, dependsOn: ["t1"] }),
      task(worker, 7, { state: "waiting", wait: wait("approval") }), task(ready, 8, { state: "ready", readyAt: worker.updatedAt }),
      task(worker, 9, {}), task(worker, 10, { featureIds: ["save"] }),
    ],
  } });
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
  const m8 = scene.m8!;
  expect(m8.withoutFeature?.map(({ number, state, executing }) => [number, state.code, state.text, executing])).toEqual([
    [2, "working", "Working", true], [3, "reviewing", "Reviewing", false], [4, "landing", "Merging", false],
    [5, "queued", "Queued", false], [6, "waiting", "Waiting for dependencies", false], [11, "working", "Working", true],
  ]);
  expect(m8.withoutFeature![1].blockedBy).toEqual(blockedBy as never);
  expect(m8.withoutFeature![4]).toMatchObject({ blocker: { taskNumber: 1, text: "Task #1 failed" }, dependsOnNumbers: [1] });
  expect(m8.filterFeatureIds?.working).toEqual(["move", "save"]);
  expect(m8.upcoming).toEqual([]);
  expect(m8.ready[0].since).toBe(worker.updatedAt);
});

test("finished features count as Merged without a Task reference, except partial and deferred ones", async () => {
  const facts = await view();
  const [move, save, draft] = facts.features;
  move.scope = { state: "planned" };
  save.scope = { state: "partial" };
  draft.scope = { state: "deferred" };
  const m8 = { revision: 0, workItems: [], cards: [], includeWorkStatus: true, finishedFeatureIds: [draft.id, save.id, move.id, "gone"] };
  expect(compileBoardScene(facts, { m8 }).m8).toMatchObject({
    merged: [], filterFeatureIds: { merged: [move.id], planned: [save.id] }, filterCounts: { merged: 1, planned: 1 },
  });
});

test("the Verified filter is offered for a proof or a hidden package", async () => {
  const facts = await view();
  const offered = (independentAcceptance?: boolean) => compileBoardScene(facts, {
    m8: { revision: 0, workItems: [], cards: [], includeWorkStatus: true, independentAcceptance },
  }).m8?.verifiedAvailable;
  expect([offered(), offered(false), offered(true)]).toEqual([false, false, true]);
  facts.features[0].samples[0].status = "passed_verified";
  expect(offered(false)).toBe(true);
});

test("older M8 sections omit work status and new sections reject invalid refs and counts", async () => {
  const base = compileBoardScene(await view());
  const legacy = compileBoardSceneM8(base, await snapshot());
  expect(boardSceneM8Schema.parse(legacy)).toEqual(legacy);
  const task = legacy.decisions[0].task!;
  const ref = { featureId: "move", task };
  const working = { ...ref, declared: true, observed: false, executing: true };
  const filterCounts = { working: 1, planned: 2, merged: 1, problems: 3, verified: 0 };
  const section = { ...legacy, working: [working], merged: [ref], filterCounts };
  expect(boardSceneM8Schema.parse(section)).toEqual(section);
  for (const invalid of [
    { working: [{ ...working, declared: false }] }, { working: [{ ...working, executing: undefined }] },
    { working: [{ ...working, observed: "yes" }] }, { working: [{ ...working, task: undefined }] },
    { merged: [{ featureId: "move" }] }, { merged: [{ ...ref, featureId: "" }] },
    { filterCounts: { ...filterCounts, problems: -1 } }, { filterCounts: { ...filterCounts, planned: 0.5 } },
    { filterCounts: { ...filterCounts, verified: undefined } }, { filterCounts: { ...filterCounts, stale: 0 } },
  ]) {
    expect(boardSceneM8Schema.safeParse({ ...section, ...invalid }).success).toBe(false);
  }
});

test("the Board carries an approval's tool kind when supplied", async () => {
  const snap = await snapshot();
  const cards = snap.cards.map(entry => entry.card.kind === "approval"
    ? { ...entry, card: { ...entry.card, toolKind: "edit" as const } } : entry);
  const section = compileBoardSceneM8(compileBoardScene(await view()), { ...snap, cards });
  expect(boardSceneM8Schema.parse(section).decisions[0]).toMatchObject({ kind: "approval", toolKind: "edit" });
  const invalid = { ...section.decisions[0], toolKind: "write file" };
  expect(boardSceneM8Schema.safeParse({ ...section, decisions: [invalid] }).success).toBe(false);
});

test("M8 input changes no rect, point, status or sample salience", async () => {
  for (const name of ["failed", "calm", "twelve", "relations", "tree"]) {
    const facts = await view(name);
    const base = compileBoardScene(facts);
    const scene = compileBoardScene(facts, { m8: await snapshot() });
    expect(rects(scene)).toEqual(rects(base));
    expect(scene.map.features.map(({ status, samples }) => ({ status, samples })))
      .toEqual(base.map.features.map(({ status, samples }) => ({ status, samples })));
    expect(scene.hud).toEqual(base.hud);
  }
});

test("a multi-feature approval is one L0 entry with a marker and an L1 entry on each feature", async () => {
  const scene = compileBoardScene(await view(), { m8: await snapshot() });
  const m8 = scene.m8!;
  expect(m8.revision).toBe(42);
  const approval = m8.decisions.find(({ cardId }) => cardId === "card-approval")!;
  // Declared then observed, deduplicated, unknown IDs dropped, in Board order.
  expect(approval.featureIds).toEqual(["move", "draft", "existing"]);
  expect(approval).toMatchObject({ kind: "approval", text: "Task #1 · Write apps/drafts/store.ts", task: { number: 1, label: "Task #1" } });
  expect(scene.rail.attention.filter(item => item.code === "pending_decision" && item.cardId === "card-approval"))
    .toHaveLength(1);
  for (const id of approval.featureIds) {
    expect(feature(scene, id).markers?.needsYou).toBeDefined();
    expect(scene.graph.nodes.find(({ featureId }) => featureId === id)!.markers?.needsYou).toBeDefined();
    expect(detail(scene, id).waitingForYou!.items).toContainEqual({
      kind: "decision", cardId: "card-approval", alsoAffects: approval.featureIds.filter(other => other !== id),
    });
  }
  expect(detail(scene, "draft").waitingForYou!.title).toBe("Waiting for you");
});

test("unscoped coordinator approvals and questions appear in L0 and resolved cards disappear", async () => {
  const scene = compileBoardScene(await view(), { m8: await snapshot() });
  expect(scene.m8!.titles.projectWide).toBe("Project-wide");
  const question = scene.m8!.decisions.find(({ cardId }) => cardId === "card-question")!;
  expect(question).toMatchObject({ kind: "question", featureIds: [], text: "Coordinator · Should exports keep the old file names as aliases?" });
  expect(question).not.toHaveProperty("task");
  expect(scene.rail.attention.find(item => item.code === "pending_decision" && item.cardId === "card-question"))
    .toMatchObject({ featureIds: [], intent: { code: "zoom_to_map" } });
  for (const { waitingForYou } of scene.rail.features) {
    expect(waitingForYou?.items ?? []).not.toContainEqual(expect.objectContaining({ cardId: "card-question" }));
  }
  expect(scene.m8!.decisions.map(({ cardId }) => cardId)).toEqual(["card-approval", "card-question", "card-task-question", "card-shell"]);
  expect(scene.m8!.decisions.at(-1)).toMatchObject({ kind: "approval", featureIds: [], text: "Coordinator · Run git status" });
  expect(scene.m8!.decisions.at(-1)).not.toHaveProperty("task");
  expect(scene.rail.attention.filter(item => item.code === "pending_decision" && item.cardId === "card-shell")).toHaveLength(1);
});

test("pending decisions rank after failed and before active, and Ready Tasks are not attention items", async () => {
  const scene = compileBoardScene(await view(), { m8: await snapshot() });
  const codes = scene.rail.attention.map(({ code }) => code);
  const first = codes.indexOf("pending_decision"), last = codes.lastIndexOf("pending_decision");
  expect(codes.slice(0, first).every(code => code === "failed" || code === "acceptance_overridden")).toBe(true);
  expect(codes.slice(first, last + 1).every(code => code === "pending_decision")).toBe(true);
  expect(codes.slice(last + 1).every(code => code === "active" || code === "changed_since_seen")).toBe(true);
  expect(codes.filter(code => code === "pending_decision")).toHaveLength(4);
  expect(scene.rail.attention.some(item => item.text.includes("Rename exports"))).toBe(false);

  const concern = { code: "acceptance_overridden" as const, workItemId: "old", taskNumber: 9, failingCount: 1 };
  const withConcern = compileBoardScene(await view(), {
    m8: await snapshot(), acceptanceConcerns: new Map([["draft", { concern, unseen: true }]]),
  });
  const ordered = withConcern.rail.attention.map(({ code }) => code);
  expect(ordered.indexOf("acceptance_overridden")).toBeLessThan(ordered.indexOf("pending_decision"));
});

test("a pending decision never makes a feature urgent and keeps it non-quiet when something else is urgent", async () => {
  const facts = await view();
  const base = compileBoardScene(facts);
  const scene = compileBoardScene(facts, { m8: await snapshot() });
  // The board has failures, so the passing feature is quiet without M8 input.
  expect(feature(base, "existing").salience).toBe("quiet");
  expect(feature(scene, "existing").salience).toBe("needs_you");
  expect(feature(scene, "draft").salience).toBe("needs_you");
  // Higher salience wins; failed and active features keep theirs.
  expect(feature(scene, "move").salience).toBe(feature(base, "move").salience);
  expect(scene.map.features.some(({ featureId, salience }) =>
    salience === "urgent" && feature(base, featureId).salience !== "urgent")).toBe(false);

  // On a calm board a decision does not dim the passing features around it.
  const calm = await view("calm");
  const only = { ...await snapshot(), workItems: [], cards: [(await snapshot()).cards[1]] };
  const tasks = (await snapshot()).workItems.filter(({ id }) => id === "t1").map(item => ({ ...item, featureIds: ["lookup"] }));
  const calmScene = compileBoardScene(calm, { m8: { ...only, workItems: tasks, tasks: new Map() } });
  expect(calmScene.map.features.map(({ featureId, salience }) => [featureId, salience]))
    .toEqual([["lookup", "needs_you"], ["search", "normal"]]);
  expect(calmScene.map.branches[0].salience).toBe("needs_you");
  expect(calmScene.map.trunkNode.salience).toBe("needs_you");
  expect(calmScene.map.edges.find(edge => edge.kind === "branch_feature" && edge.featureId === "lookup")!.salience)
    .toBe("needs_you");
  expect(calmScene.rail.empty).toBeNull();
});

test("a Ready Task sits in the calm group with base-behind, overdue, confirmations and a Merge intent", async () => {
  const scene = compileBoardScene(await view(), { m8: await snapshot() });
  const [renamed, tooling] = scene.m8!.ready;
  expect(renamed).toMatchObject({
    workItemId: "t2", number: 2, featureIds: ["draft"], candidateSha: "c".repeat(40),
    baseBehind: { commits: 3, text: "Base is 3 commits behind" },
    overdue: { since: "2026-12-06T10:00:00.000Z", text: "Waiting for Merge longer than expected" },
    reviewVerdict: { code: "approved", text: "Review approved" },
    checks: { code: "partial", text: "Checks passed · 2 skipped", counts: { passed: 12, failed: 0, skipped: 2 } },
    acceptance: { outcome: "pass", counts: { pass: 4, fail: 0, error: 0 }, text: "Acceptance passed · 4/4" },
    requiredConfirmations: [{ flag: "confirmPartialChecks", text: "Merge with 2 skipped checks" }],
    mergeIntent: { enabled: true, params: { workItemId: "t2", candidateSha: "c".repeat(40), confirmPartialChecks: true } },
    diffIntent: { code: "open_task", params: { workItemId: "t2", tab: "diff" } },
  });
  expect(detail(scene, "draft").waitingForYou!.items).toContainEqual({ kind: "ready", workItemId: "t2", alsoAffects: [] });
  // Unscoped Ready Task: L0 group only, Merge disabled while the host check runs.
  expect(tooling).toMatchObject({
    workItemId: "t7", featureIds: [],
    requiredConfirmations: [{ flag: "confirmAcceptanceFailed" }, { flag: "confirmChecksUnavailable" }],
    mergeIntent: { enabled: false, disabledReason: "A host check is running." },
  });
  // Private acceptance data never enters the scene.
  const json = JSON.stringify(scene);
  expect(json).not.toContain("pkg-secret");
  expect(json).not.toContain("packageId");
});

test("queued and dependency-waiting Tasks are upcoming: marker and L1 list, no salience, not attention", async () => {
  const facts = await view();
  const base = compileBoardScene(facts);
  const snap = await snapshot();
  const scene = compileBoardScene(facts, { m8: snap });
  expect(scene.m8!.upcoming).toMatchObject([
    { workItemId: "t3", number: 3, title: "Tidy saved layouts", featureIds: ["existing"],
      state: { code: "queued", text: "Queued" }, scope: { code: "planned", text: "Planned scope" }, dependsOnNumbers: [] },
    { workItemId: "t4", number: 4, featureIds: ["draft", "existing"], state: { code: "waiting", text: "Waiting for dependencies" },
      blocker: { taskNumber: 5, state: "failed", text: "Task #5 failed" }, dependsOnNumbers: [2, 5] },
  ]);
  expect(feature(scene, "existing").markers?.upcoming).toEqual({ count: 2, text: "Planned work coming up" });
  expect(detail(scene, "existing").comingUp).toEqual({ title: "Coming up", items: [{ workItemId: "t3" }, { workItemId: "t4" }] });
  expect(scene.rail.attention.some(item => item.text.includes("Tidy saved layouts"))).toBe(false);

  // Upcoming alone changes no salience.
  const upcomingOnly = compileBoardScene(facts, { m8: {
    ...snap, cards: [], workItems: snap.workItems.filter(({ id }) => ["t3", "t4", "t5"].includes(id)),
  } });
  expect(upcomingOnly.map.features.map(({ salience }) => salience)).toEqual(base.map.features.map(({ salience }) => salience));
  expect(feature(upcomingOnly, "existing").markers).toEqual({ upcoming: { count: 2, text: "Planned work coming up" } });
  expect(feature(upcomingOnly, "draft").markers).toEqual({ upcoming: { count: 1, text: "Planned work coming up" } });
  expect(upcomingOnly.rail.attention).toEqual(base.rail.attention);
});

test("Chinese boards get Chinese M8 text", async () => {
  const snap = await snapshot();
  const tasks = snap.workItems.map(item => ({ ...item, featureIds: item.featureIds.length ? ["edit"] : [] }));
  const scene = compileBoardScene(await view("tree"), { m8: { ...snap, workItems: tasks } });
  const m8 = scene.m8!;
  expect(m8.titles).toEqual({
    needsYou: "需要你处理", readyToMerge: "可合并", waitingForYou: "等你处理", comingUp: "即将开始",
    alsoAffects: "也影响", upcomingMarker: "计划中的工作即将开始", projectWide: "全项目", coordinator: "协调者",
  });
  expect(m8.decisions[0].text).toBe("任务 #1 · Write apps/drafts/store.ts");
  expect(m8.decisions[1].text).toStartWith("协调者 · ");
  expect(m8.ready[0]).toMatchObject({
    label: "任务 #2", baseBehind: { text: "基准落后 3 个提交" }, checks: { text: "检查通过 · 跳过 2 项" },
    reviewVerdict: { text: "评审通过" }, acceptance: { text: "验收通过 · 4/4" }, overdue: { text: "等待合并的时间超出预期" },
    requiredConfirmations: [{ text: "跳过了 2 项检查，仍要合并" }],
  });
  expect(m8.ready[1].mergeIntent).toMatchObject({ enabled: false, disabledReason: "主机检查正在运行。" });
  expect(m8.ready[1].requiredConfirmations.map(({ text }) => text)).toEqual(["验收失败，仍要合并", "没有检查结果，仍要合并"]);
  expect(m8.upcoming.map(({ state, scope }) => [state.text, scope.text])).toEqual([["排队中", "计划范围"], ["等待依赖任务", "计划范围"]]);
  expect(m8.upcoming[1].blocker!.text).toBe("任务 #5 已失败");
  expect(detail(scene, "edit").waitingForYou!.title).toBe("等你处理");
});

test("the M8 coordinator title follows the Board language and is optional in older scenes", async () => {
  const base = compileBoardScene(await view());
  const snap = await snapshot();
  const section = compileBoardSceneM8(base, snap, "en");
  expect(section.titles.coordinator).toBe("Coordinator");
  for (const language of ["zh", "zh-CN", "zh-TW"]) {
    expect(compileBoardSceneM8(base, snap, language).titles.coordinator).toBe("协调者");
  }
  const { coordinator: _, ...titles } = section.titles;
  const older = { ...section, titles };
  expect(boardSceneM8Schema.parse(older)).toEqual(older);
});

test("the M8-only compile returns the full compile's M8 section, and overlaying it equals the full compile", async () => {
  for (const name of ["failed", "tree", "calm"]) {
    const facts = await view(name);
    const snap = await snapshot();
    const full = compileBoardScene(facts, { m8: snap });
    const base = compileBoardScene(facts);
    const section = compileBoardSceneM8(base, snap, facts.language);
    expect(section).toEqual(full.m8!);
    expect(boardSceneM8Schema.parse(section)).toEqual(section);
    expect(applyBoardSceneM8(base, section)).toEqual(full);
    // Pure: the base scene is not mutated, and a second overlay is refused.
    expect(base).toEqual(compileBoardScene(facts));
    expect(() => applyBoardSceneM8(full, section)).toThrow();
  }
});

test("M8 intents carry only what the write routes need and are never keyed by a feature", async () => {
  const { m8 } = compileBoardScene(await view(), { m8: await snapshot() });
  const intents = [
    ...m8!.decisions.flatMap(decision => decision.kind === "approval"
      ? [...decision.options.map(({ intent }) => intent), ...(decision.task ? [decision.task.openIntent] : [])] : [decision.intent]),
    ...m8!.ready.flatMap(ready => [ready.mergeIntent, ready.diffIntent, ready.openIntent]),
    ...m8!.upcoming.map(({ openIntent }) => openIntent),
  ];
  for (const intent of intents) {
    expect(boardM8IntentSchema.parse(intent)).toEqual(intent);
    expect(boardIntentSchema.parse(intent)).toEqual(intent);
    expect(Object.keys(intent.params)).not.toContain("featureId");
  }
  const approval = m8!.decisions.find(({ kind }) => kind === "approval")!;
  expect(approval.kind === "approval" && approval.options[0].intent).toEqual({
    code: "resolve_approval", params: { cardId: "card-approval", optionId: "allow" }, enabled: true, disabledReason: null,
  });
  expect(m8!.decisions.find(({ cardId }) => cardId === "card-question")).toMatchObject({
    intent: { code: "answer_question", params: { cardId: "card-question" } },
  });
  expect(Object.keys(m8!.ready[0].mergeIntent.params).sort()).toEqual(["candidateSha", "confirmPartialChecks", "workItemId"]);
  expect(Object.keys(m8!.ready[1].mergeIntent.params).sort())
    .toEqual(["candidateSha", "confirmAcceptanceFailed", "confirmChecksUnavailable", "workItemId"]);
  // Strict params: a feature-keyed variant does not parse.
  expect(() => boardM8IntentSchema.parse({
    code: "merge_task", params: { workItemId: "t2", candidateSha: "c".repeat(40), featureId: "draft" }, enabled: true, disabledReason: null,
  })).toThrow();
  expect(() => boardM8IntentSchema.parse({
    code: "merge_task", params: { workItemId: "t2", candidateSha: "c".repeat(40), confirmUnreviewed: true }, enabled: true, disabledReason: null,
  })).toThrow();
});

test("a landed stub is Touched, partial wins over tests, complete needs the right candidate and deferred stays grey", async () => {
  const facts = await view();
  const ready = (await snapshot()).workItems.find(item => item.state === "ready")!;
  const landed = workItemSchema.parse({ ...ready, state: "landed", landedAt: ready.updatedAt });
  const [stub, partial, complete, test, deferred] = facts.features;
  landed.featureIds = facts.features.map(feature => feature.id);
  partial.scope = { state: "partial" };
  complete.scope = { state: "complete", candidateSha: ready.candidateSha };
  deferred.scope = { state: "deferred" };
  const m8 = { revision: 1, workItems: [landed], cards: [], includeWorkStatus: true,
    tasks: new Map([[landed.id, { touchedFeatureIds: facts.features.map(f => f.id),
      mergedFeatureIds: [partial.id, test.id, deferred.id] }]]) };
  const scene = compileBoardScene(facts, { m8 });
  expect(scene.m8?.mergedTasks).toHaveLength(1);
  expect(scene.m8?.touched?.map(ref => ref.featureId)).toEqual([stub.id, partial.id]);
  expect(scene.m8?.filterFeatureIds).toMatchObject({ merged: [complete.id, test.id], planned: [partial.id] });
  expect(feature(scene, deferred.id).status.code).toBe("untested");
  expect(scene.m8?.filterFeatureIds?.problems).not.toContain(deferred.id);
  complete.scope.candidateSha = "0".repeat(40);
  // A Task that declared the feature stays merged for it once something else completed it. Another doesn't.
  expect(compileBoardScene(facts, { m8 }).m8?.filterFeatureIds?.merged).toEqual([complete.id, test.id]);
  landed.featureIds = [];
  expect(compileBoardScene(facts, { m8 }).m8?.filterFeatureIds?.merged).toEqual([test.id]);
});

test("no decisions pending retains planned scope, failed and parked Tasks and unscoped problems", async () => {
  const facts = await view();
  const worker = (await snapshot()).workItems.find(item => item.state === "working")!;
  const [move, save, draft] = facts.features;
  move.scope = draft.scope = { state: "planned" };
  const tasks = [[move.id], [move.id, save.id], []].map((featureIds, i) => workItemSchema.parse({
    ...worker, id: String(i), number: i + 1, state: i ? "interrupted" : "failed", featureIds,
  }));
  const scene = compileBoardScene(facts, { m8: { revision: 1, workItems: tasks, cards: [], includeWorkStatus: true,
    acceptanceUnavailable: "Docker is not running." } });
  expect(scene.m8?.decisionSummary).toEqual({ text: "No decisions pending", failedTasks: 1, planned: 2,
    untested: 1, untestedFeatureIds: [draft.id] });
  expect(scene.m8?.filterCounts).toMatchObject({ problems: 3, planned: 2, verified: 0 });
  expect(scene.m8?.problems).toContainEqual(expect.objectContaining({ kind: "parked_task", featureIds: [] }));
  expect(scene.hud.verifiedReason).toBe("Docker is not running.");
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
});

test("what is being worked on leaves Planned, unless the scope is partial or a further Task waits", async () => {
  const facts = await view();
  const worker = (await snapshot()).workItems.find(item => item.state === "working")!;
  const [move, save, draft] = facts.features;
  move.scope = save.scope = draft.scope = { state: "planned" };
  const running = (featureIds: string[]) => workItemSchema.parse({ ...worker, id: "running", number: 1, featureIds });
  const scene = (...workItems: ReturnType<typeof running>[]) =>
    compileBoardScene(facts, { m8: { revision: 1, cards: [], includeWorkStatus: true, workItems } }).m8!;

  const both = scene(running([move.id, save.id]));
  expect(both.filterFeatureIds).toMatchObject({ working: [move.id, save.id], planned: [draft.id] });
  expect(both.filterCounts).toMatchObject({ working: 2, planned: 1 });

  save.scope = { state: "partial" };
  const waiting = workItemSchema.parse({ ...worker, id: "waiting", number: 2, featureIds: [move.id], state: "queued" });
  expect(scene(running([move.id, save.id]), waiting).filterFeatureIds)
    .toMatchObject({ working: [move.id, save.id], planned: [move.id, save.id, draft.id] });
});

test("a Ready Task is neither in progress nor planned, and each names only its own features", async () => {
  const facts = await view();
  const ready = (await snapshot()).workItems.find(item => item.state === "ready")!;
  const features = facts.features.slice(0, 3);
  for (const feature of features) feature.scope = { state: "planned" };
  const [move, save, draft] = features.map(feature => feature.id);
  const task = (id: string, number: number, featureIds: string[]) => workItemSchema.parse({ ...ready, id, number, featureIds });
  const compile = (workItems: ReturnType<typeof task>[], tasks: [string, BoardM8TaskContext][] = []) => {
    const full = compileBoardScene(facts, { m8: { revision: 1, cards: [], includeWorkStatus: true, workItems, tasks: new Map(tasks) } });
    expect(boardSceneSchema.parse(full)).toEqual(full);
    return full.m8!;
  };
  // All three changed the same script, which belongs to all three features.
  const shared = { observedFeatureIds: [move, save, draft] };
  const items = [task("one", 1, [move]), task("two", 2, [save]), task("three", 3, [draft])];
  const m8 = compile(items, items.map(item => [item.id, shared]));

  expect(m8.ready.map(entry => entry.featureIds)).toEqual([[move], [save], [draft]]);
  // Each feature names its Ready Task, and neither the name nor the checkout counts it as being worked on.
  expect(m8.filterFeatureIds).toMatchObject({ working: [], planned: [] });
  expect(m8.filterCounts).toMatchObject({ working: 0, planned: 0 });
  expect(m8.working).toEqual([]);
  expect(m8.alsoTouched).toEqual([
    { workItemId: "one", featureIds: [save, draft] }, { workItemId: "two", featureIds: [move, draft] },
    { workItemId: "three", featureIds: [move, save] },
  ]);
  const before = compile([]);
  expect([m8.filterCounts!.merged, m8.filterCounts!.verified]).toEqual([before.filterCounts!.merged, before.filterCounts!.verified]);

  // A Task that names none lists what it touches.
  const unnamed = compile([task("unnamed", 4, [])], [["unnamed", { observedFeatureIds: [save, move] }]]);
  expect(unnamed.ready[0].featureIds).toEqual([move, save]);
  expect(unnamed.filterFeatureIds).toMatchObject({ working: [], planned: [draft] });

  // A second Task that works on one of them puts that one back.
  const worker = (await snapshot()).workItems.find(item => item.state === "working")!;
  const second = compile([items[0], task("two", 2, [save]), workItemSchema.parse({ ...worker, id: "more", number: 5, featureIds: [move] })]);
  expect(second.filterFeatureIds).toMatchObject({ working: [move], planned: [draft] });
  expect(second.working?.map(ref => [ref.featureId, ref.task.number])).toEqual([[move, 5]]);
});

test("the Board shows a Merge that waits for its rebuild, and why an earlier one did not happen", async () => {
  const facts = await view();
  const snap = await snapshot();
  const at = "2026-12-26T00:00:00.000Z";
  const pendingMerge = { clickedAt: at };
  const mergeFallback = { code: "checks_incomplete" as const, reason: "The new checks skipped 2 test cases.", at };
  const workItems = snap.workItems.map(item => item.state === "working" ? { ...item, pendingMerge } :
    item.state === "ready" ? { ...item, mergeFallback } : item);
  const { m8, ...scene } = compileBoardScene(facts, { m8: { ...snap, workItems, includeWorkStatus: true } });
  expect(boardSceneSchema.parse({ ...scene, m8 }).m8).toEqual(m8!);
  const working = workItems.filter(item => item.state === "working").map(item => item.id);
  expect(m8!.working!.filter(ref => working.includes(ref.task.workItemId)).map(ref => ref.pendingMerge)).toContainEqual(pendingMerge);
  expect(m8!.ready.map(ready => ready.mergeFallback)).toContainEqual(mergeFallback);
});

test("both Tasks that built a feature stay merged for it when the later one completes it", async () => {
  const facts = await view();
  const ready = (await snapshot()).workItems.find(item => item.state === "ready")!;
  const [built] = facts.features;
  const landed = (id: string, number: number, candidateSha: string) => workItemSchema.parse(
    { ...ready, id, number, featureIds: [built.id], candidateSha, checks: { outcome: "unavailable", candidateSha },
      state: "landed", landedAt: ready.updatedAt });
  const first = landed("first", 2, "1".repeat(40));
  const second = landed("second", 3, "2".repeat(40));
  built.scope = { state: "complete", candidateSha: second.candidateSha! };
  const m8 = { revision: 1, workItems: [first, second], cards: [], includeWorkStatus: true,
    tasks: new Map([first, second].map(item => [item.id, { touchedFeatureIds: [built.id], mergedFeatureIds: [] }])) };
  const merged = () => compileBoardScene(facts, { m8 }).m8?.merged?.map(ref => ref.task.number);
  expect(merged()).toEqual([2, 3]);
  built.scope = { state: "partial" };
  expect(merged()).toEqual([]);
});

test("a Ready Task says which skips are new, and asks nothing for those of the target", async () => {
  const base = await snapshot();
  const card = async (comparison: CheckSkips["comparison"], language?: string) => {
    const workItems = base.workItems.map(item => item.id === "t2" && item.state === "ready" && item.checks.outcome === "partial"
      ? { ...item, checks: { ...item.checks, skips: { tests: [], omitted: 2, comparison } } } : item);
    return compileBoardScene({ ...await view(), ...(language && { language }) }, { m8: { ...base, workItems } }).m8!.ready[0];
  };
  const targetSha = "b".repeat(40);
  const known = await card({ state: "compared", targetSha, known: 2, new: 0 });
  expect(known).toMatchObject({ checks: { code: "partial", text: "Checks passed · 2 skipped", clean: true }, requiredConfirmations: [] });
  expect(known.mergeIntent.params).not.toHaveProperty("confirmPartialChecks");
  expect(await card({ state: "compared", targetSha, known: 1, new: 1 })).toMatchObject({
    checks: { text: "Checks passed · 2 skipped · 1 newly skipped or missing" },
    requiredConfirmations: [{ flag: "confirmPartialChecks", text: "Merge with 1 test newly skipped or missing" }],
  });
  expect(await card({ state: "not_compared", reason: "target_failed" }, "zh")).toMatchObject({
    checks: { text: "检查通过 · 跳过 2 项 · 未能与目标分支对比" },
    requiredConfirmations: [{ flag: "confirmPartialChecks", text: "跳过了 2 项检查，仍要合并" }],
  });
});
