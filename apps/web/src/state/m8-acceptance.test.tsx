import { afterEach, expect, mock, test } from "bun:test";
import {
  boardSampleSceneSchema,
  conversationEntrySchema,
  type AcceptanceSummary,
  type SampleVerification,
  type TaskOutcome,
} from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiClientError } from "../api/client.js";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS, setUiLocale } from "../i18n/strings.js";
import { AgentQuotaHint } from "../views/AgentQuotaHint.js";
import { ConcernMarker, StatusIcon } from "../views/BoardNodeContent.js";
import { L2SampleRail } from "../views/BoardView.js";
import { AcceptanceEvidence, LandConfirmationBox } from "../views/CheckEvidence.js";
import { ConversationView } from "../views/ConversationView.js";
import { AcceptanceSettingsFields } from "../views/AcceptanceSettingsFields.js";
import { buildGraphViewModel } from "./board-graph.js";
import {
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildL1RailViewModel,
  buildL2RailViewModel,
  describeL2Verification,
  getBoardConcern,
  getStatusVisual,
} from "./board-scene.js";
import { describeAcceptance, isCheckingAcceptance, wasForceLanded } from "./m8-acceptance.js";
import {
  executeLandAttempt,
  executeLandConfirmation,
  getInitialLandConfirmation,
  getLandConfirmationFromResponse,
  resolveVisibleLandConfirmation,
  type LandTaskFn,
} from "./m8-checks.js";
import { buildProjectSettingsPatch, createAcceptanceSettingsDraft } from "./m8-settings.js";
import {
  createInitialM8ProjectState,
  executeM8ProjectSync,
  executeTaskOutcomesRefresh,
  shouldRefetchTaskOutcomes,
} from "./m8-store.js";

afterEach(() => {
  setUiLocale("en");
});

const pass: AcceptanceSummary = {
  packageId: "private-package-id",
  version: 2,
  state: "frozen",
  isolation: "in-process",
  base: { outcome: "fail", counts: { pass: 1, fail: 2, error: 0 } },
  patch: { outcome: "pass", counts: { pass: 3, fail: 0, error: 0 } },
};
const fail: AcceptanceSummary = {
  ...pass,
  merged: { outcome: "error", counts: { pass: 0, fail: 2, error: 1 } },
};
const noop = () => {};
const sha = "a".repeat(40);

test("acceptance line uses the latest candidate report and reveals only base counts on expand", () => {
  expect(describeAcceptance()).toMatchObject({ status: "notRun", label: "not run" });
  expect(describeAcceptance({ ...pass, patch: undefined }).label).toBe("not run");
  expect(describeAcceptance(pass).label).toBe("passed");
  expect(describeAcceptance(fail).label).toBe("failing (3)");
  expect(describeAcceptance({ ...pass, state: "checking" }).label).toBe("checking");
  const checking = isCheckingAcceptance({ state: "working", detail: "Running acceptance on the candidate" });
  expect(describeAcceptance(pass, checking).label).toBe("checking");
  expect(isCheckingAcceptance({ state: "working", detail: "Running confined checks" })).toBe(false);
  expect(describeAcceptance({ ...pass, state: "checking", stalled: true }).label).toBe("stalled");
  expect(describeAcceptance({ ...pass, packageExposed: true, stalled: true }).label).toBe("exposed");
  const html = renderToStaticMarkup(<AcceptanceEvidence acceptance={pass} />);
  expect(html).toContain("in-process");
  expect(html).toContain("<details><summary>Base report</summary>");
  expect(html).toContain("1 passed · 2 failed · 0 errors");
  expect(html).not.toContain(pass.packageId);
});

test("known acceptance failure waits for explicit confirmation and retains it across same-SHA gates", async () => {
  const onLand = mock<LandTaskFn>(async (_, candidateSha, confirm) =>
    confirm?.confirmChecksUnavailable ? { status: "accepted" } : {
      status: "confirmation_required",
      confirmation: {
        code: "checks_unavailable_confirmation_required",
        candidateSha,
        error: "Confirm landing without checks",
      },
    });
  const { pendingConfirmation: pending } = await executeLandAttempt({
    workItemId: "task", candidateSha: sha, checks: undefined, acceptance: fail, onLand,
  });
  expect(onLand).not.toHaveBeenCalled();
  expect(pending).toMatchObject({ kind: "acceptance", source: "local", failingCount: 3, candidateSha: sha });
  const html = renderToStaticMarkup(
    <LandConfirmationBox confirmation={pending!} busy={false} onConfirm={noop} onCancel={noop} />,
  );
  expect(html).toContain("Acceptance failing (3). Merge anyway? This will not be verified and the affected features will be flagged.");

  const { pendingConfirmation: next } = await executeLandConfirmation({
    workItemId: "task", pending: pending!, onLand,
  });
  expect(next?.kind).toBe("unavailable");
  await executeLandConfirmation({ workItemId: "task", pending: next!, onLand });
  expect(onLand.mock.calls).toEqual([
    ["task", sha, { confirmAcceptanceFailed: true }],
    ["task", sha, { confirmAcceptanceFailed: true, confirmChecksUnavailable: true }],
  ]);

  const stub = createM8StubRuntime();
  const { workItem } = await stub.m8.getWorkItemDetail("records", "task-31");
  expect(resolveVisibleLandConfirmation(next, {
    ...workItem, candidateSha: sha, acceptance: { ...fail, version: 3 },
  })).toBeNull();
});

test("the HTTP client's acceptance 409 opens a confirmation and sends the new request field", async () => {
  const stub = createM8StubRuntime();
  const { workItem } = await stub.m8.getWorkItemDetail("records", "task-31");
  const candidateSha = workItem.candidateSha!;
  const sent: unknown[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(mock(async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    sent.push(body);
    return body.confirmAcceptanceFailed
      ? Response.json({ ...workItem, state: "landing" })
      : Response.json({
          error: "Confirm landing with failed acceptance",
          code: "acceptance_failed_confirmation_required",
          candidateSha,
        }, { status: 409 });
  }), { preconnect: originalFetch.preconnect });
  try {
    const client = createHttpM8Client(null);
    const onLand: LandTaskFn = async (task, candidateSha, confirm) => {
      const result = await client.landWorkItem("records", task, { candidateSha, ...confirm });
      if (result.status === "candidate_changed") throw new Error("Unexpected candidate change");
      return result;
    };
    const { pendingConfirmation } = await executeLandAttempt({
      workItemId: workItem.id, candidateSha, checks: workItem.checks, onLand,
    });
    expect(pendingConfirmation).toMatchObject({ kind: "acceptance", source: "server", candidateSha });
    expect(pendingConfirmation?.kind === "acceptance" && pendingConfirmation.failingCount).toBeUndefined();
    await executeLandConfirmation({ workItemId: workItem.id, pending: pendingConfirmation!, onLand });
    expect(sent).toEqual([{ candidateSha }, { candidateSha, confirmAcceptanceFailed: true }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("L2 describes acceptance proof and isolation while keeping revert provenance", async () => {
  const stub = createM8StubRuntime();
  const { workItem } = await stub.m8.getWorkItemDetail("records", "task-29");
  const verdict: SampleVerification = {
    state: "verified", source: "acceptance", isolation: "in-process",
    candidateSha: workItem.candidateSha, workItemId: workItem.id,
  };
  const tasks = new Map([[workItem.id, workItem]]);
  expect(describeL2Verification(verdict, undefined, tasks)?.fullText)
    .toBe("Acceptance-verified @eeeeeee (Task #29, v2) · in-process");
  expect(describeL2Verification({ ...verdict, isolation: "separated" }, undefined, tasks)?.fullText)
    .toBe("Acceptance-verified @eeeeeee (Task #29, v2)");
  expect(describeL2Verification({ ...verdict, candidateSha: sha }, undefined, tasks)?.fullText)
    .toBe("Acceptance-verified @aaaaaaa (Task #29) · in-process");
  expect(describeL2Verification({ ...verdict, source: "revert" }, new Map([[workItem.id, 29]]))?.fullText)
    .toBe("Revert-checked @eeeeeee (reference only) via Task #29");

  const result = await stub.api.getBoardSampleScene("records", "links", "encoded-permalink");
  if (result.status !== "ok") throw new Error("Missing demo acceptance sample");
  const rail = buildL2RailViewModel(result.sample, null, undefined, { acceptanceTasksById: tasks });
  const html = renderToStaticMarkup(<L2SampleRail rail={rail} onDispatchIntent={noop} onOpenTask={noop} />);
  expect(html).toContain("Acceptance-verified @eeeeeee (");
  expect(html).toContain("Task #29</button>, v2)");
  expect(html).toContain("in-process");
  expect(html).not.toContain("Test source");
});

test("Board concern is a persistent diamond distinct from failed and stale and zooms from the attention rail", async () => {
  const stub = createM8StubRuntime();
  const before = await stub.api.getBoardScene("records");
  if (before.status !== "ok") throw new Error("Missing demo board");
  const attention = before.scene.rail.attention.find(item => item.code === "acceptance_overridden");
  expect(attention?.intent).toMatchObject({ enabled: true, code: "zoom_to_feature", params: { featureId: "csv" } });
  const tree = buildFeatureNodeViewModels(before.scene, "all");
  const concern = tree.find(feature => feature.featureId === "csv")?.concern;
  if (!concern) throw new Error("Missing demo concern");
  expect(concern).toMatchObject({ code: "acceptance_overridden", emphasized: true });
  expect(tree.find(feature => feature.featureId === "edit")?.concern).toBeUndefined();
  expect(buildGraphViewModel(before.scene, { level: "L0" }, "all").nodes.find(node => node.featureId === "csv")?.concern)
    .toEqual(concern);
  expect(buildBranchRailViewModel(before.scene, "export")?.leaves.find(leaf => leaf.featureId === "csv")?.concern)
    .toEqual(concern);
  expect(buildL1RailViewModel(before.scene, "csv")?.header.concern).toEqual(concern);
  const sample = await stub.api.getBoardSampleScene("records", "csv", "csv-row");
  if (sample.status !== "ok") throw new Error("Missing demo CSV sample");
  expect(buildL2RailViewModel(sample.sample, before.scene).concern).toEqual(concern);

  const svg = renderToStaticMarkup(<ConcernMarker concern={concern} />);
  expect(svg).toContain("M8 1.5L14.5 8 8 14.5 1.5 8Z");
  expect(svg).toContain("M8 4.7V8.4");
  expect(svg).not.toEqual(renderToStaticMarkup(<StatusIcon visual={getStatusVisual("failed")} />));
  expect(svg).not.toEqual(renderToStaticMarkup(<StatusIcon visual={getStatusVisual("stale")} />));
  expect(renderToStaticMarkup(<ConcernMarker />)).toBe("");

  await stub.api.markBoardSeen("records", { commit: before.scene.hud.head, eventSeq: 0 });
  const after = await stub.api.getBoardScene("records");
  if (after.status !== "ok") throw new Error("Missing demo board after Mark seen");
  expect(after.scene.rail.attention.some(item => item.code === "acceptance_overridden")).toBe(false);
  expect(buildFeatureNodeViewModels(after.scene, "attention").find(feature => feature.featureId === "csv")?.concern)
    .toEqual({ ...concern, emphasized: false });
  expect(buildGraphViewModel(after.scene, { level: "L0" }, "attention").nodes.find(node => node.featureId === "csv")?.concern)
    .toEqual({ ...concern, emphasized: false });
});

test("demo force-Land records the exact outcome used by conversation and Board", async () => {
  const { m8, api } = createM8StubRuntime();
  const { workItem } = await m8.getWorkItemDetail("records", "task-31");
  const candidateSha = workItem.candidateSha!;
  expect((await m8.landWorkItem("records", workItem.id, { candidateSha })).status)
    .toBe("confirmation_required");
  expect((await m8.landWorkItem("records", workItem.id, { candidateSha, confirmAcceptanceFailed: true })).status)
    .toBe("accepted");
  const { cards } = await m8.getWorkItemDetail("records", workItem.id);
  const card = cards.find(entry => entry.card.kind === "task_landed")?.card;
  if (card?.kind !== "task_landed") throw new Error("Missing demo landed card");
  const outcomes = await m8.listTaskOutcomes("records");
  expect(wasForceLanded(card, outcomes)).toBe(true);
  expect(wasForceLanded({ ...card, candidateSha: sha }, outcomes)).toBe(false);
  const board = await api.getBoardScene("records");
  if (board.status !== "ok") throw new Error("Missing demo board");
  expect(board.scene.rail.features.find(feature => feature.featureId === "edit")?.concern?.workItemId)
    .toBe(workItem.id);
});

test("Project acceptance fields round-trip through settings PATCH and can be cleared", async () => {
  const { m8 } = createM8StubRuntime();
  const { settings: current } = await m8.getProjectSettings("records");
  const draft = {
    ...current,
    maxConcurrentTasks: String(current.maxConcurrentTasks),
    workerAutonomy: current.workerAutonomy ?? "ask" as const,
    acceptance: {
      ...createAcceptanceSettingsDraft(current.acceptance),
      image: "oven/bun:1.4",
      setupCommands: ["export BUILD_MODE=test\nbun install", "bun run setup"],
      network: "none" as const,
      cacheMounts: [{ hostPath: "/data/download cache", containerPath: "/cache/bun" }],
    },
  };
  const patch = buildProjectSettingsPatch(current, draft);
  if (!patch.ok) throw new Error(patch.error);
  expect(patch.patch).toEqual({ acceptance: draft.acceptance });
  const { settings } = await m8.updateProjectSettings("records", patch.patch);
  expect(createAcceptanceSettingsDraft(settings.acceptance)).toEqual(draft.acceptance);
  expect(buildProjectSettingsPatch(settings, draft)).not.toMatchObject({ patch: { acceptance: expect.anything() } });
  const html = renderToStaticMarkup(<AcceptanceSettingsFields draft={draft.acceptance} onChange={noop} disabled={false} />);
  expect(html).toContain("Read-only cache mounts");
  expect(html).toContain('<option value="none" selected="">None</option>');
  expect(html).toContain("oven/bun:1.4");

  const clear = buildProjectSettingsPatch(settings, { ...draft, acceptance: createAcceptanceSettingsDraft() });
  if (!clear.ok) throw new Error(clear.error);
  const cleared = await m8.updateProjectSettings("records", clear.patch);
  expect(createAcceptanceSettingsDraft(cleared.settings.acceptance)).toEqual(createAcceptanceSettingsDraft());
  expect(buildProjectSettingsPatch(current, {
    ...draft, acceptance: { ...draft.acceptance, cacheMounts: [{ hostPath: "relative", containerPath: "/cache" }] },
  })).toMatchObject({ ok: false });
});

test("zero-count infra_error, test-set-mismatch error, and patch: undefined omit (0) everywhere", () => {
  const infraErrorSummary: AcceptanceSummary = {
    ...pass,
    patch: { outcome: "infra_error", counts: { pass: 0, fail: 0, error: 0 } },
  };
  const packageInfraError: AcceptanceSummary = {
    ...pass,
    state: "infra_error",
    patch: undefined,
  };
  const mismatchError: AcceptanceSummary = {
    ...pass,
    patch: { outcome: "error", counts: { pass: 2, fail: 0, error: 0 } },
  };
  const patchUndefined: AcceptanceSummary = {
    ...pass,
    patch: undefined,
  };

  expect(describeAcceptance(infraErrorSummary)).toMatchObject({
    status: "infra_error",
    label: "infrastructure error",
  });
  expect(describeAcceptance(packageInfraError)).toMatchObject({
    status: "infra_error",
    label: "infrastructure error",
  });
  expect(describeAcceptance(mismatchError)).toMatchObject({
    status: "failing",
    label: "failing",
  });
  expect(describeAcceptance(patchUndefined)).toMatchObject({
    status: "notRun",
    label: "not run",
  });

  const infraConfirm = getInitialLandConfirmation(undefined, sha, undefined, undefined, "ready", infraErrorSummary);
  expect(infraConfirm).toMatchObject({ kind: "acceptance", candidateSha: sha, infraError: true });
  expect(infraConfirm?.kind === "acceptance" && infraConfirm.failingCount).toBeUndefined();
  const infraConfirmHtml = renderToStaticMarkup(
    <LandConfirmationBox confirmation={infraConfirm!} busy={false} onConfirm={noop} onCancel={noop} />,
  );
  expect(infraConfirmHtml).toContain("Acceptance hit an infrastructure error.");
  expect(infraConfirmHtml).not.toContain("(0)");

  const mismatchConfirm = getInitialLandConfirmation(undefined, sha, undefined, undefined, "ready", mismatchError);
  expect(mismatchConfirm).toMatchObject({ kind: "acceptance", candidateSha: sha });
  expect(mismatchConfirm?.kind === "acceptance" && mismatchConfirm.failingCount).toBeUndefined();
  expect(mismatchConfirm?.kind === "acceptance" && mismatchConfirm.infraError).toBeUndefined();
  const mismatchHtml = renderToStaticMarkup(
    <LandConfirmationBox confirmation={mismatchConfirm!} busy={false} onConfirm={noop} onCancel={noop} />,
  );
  expect(mismatchHtml).toContain("Acceptance failing. Merge anyway?");
  expect(mismatchHtml).not.toContain("(0)");

  const serverConfirmPatchUndefined = getLandConfirmationFromResponse(
    {
      code: "acceptance_failed_confirmation_required",
      candidateSha: sha,
      error: "Confirm landing with failed acceptance",
    },
    sha,
    undefined,
    undefined,
    patchUndefined,
  );
  expect(serverConfirmPatchUndefined).toMatchObject({ kind: "acceptance", source: "server", candidateSha: sha });
  expect(
    serverConfirmPatchUndefined.kind === "acceptance" && serverConfirmPatchUndefined.failingCount,
  ).toBeUndefined();

  const serverConfirmInfra = getLandConfirmationFromResponse(
    {
      code: "acceptance_failed_confirmation_required",
      candidateSha: sha,
      error: "Confirm landing with failed acceptance",
    },
    sha,
    undefined,
    undefined,
    infraErrorSummary,
  );
  expect(serverConfirmInfra).toMatchObject({ kind: "acceptance", source: "server", infraError: true });
  expect(serverConfirmInfra.kind === "acceptance" && serverConfirmInfra.failingCount).toBeUndefined();

  const zeroConcern = getBoardConcern([], "csv", {
    code: "acceptance_overridden",
    workItemId: "task-31",
    taskNumber: 31,
    failingCount: 0,
  });
  expect(zeroConcern?.label).toBe("Task #31 force-merged · acceptance failing");
  expect(zeroConcern?.label).not.toContain("(0)");
});

test("resolveVisibleLandConfirmation closes an open acceptance confirmation when acceptance passes on the same SHA", async () => {
  const stub = createM8StubRuntime();
  const { workItem } = await stub.m8.getWorkItemDetail("records", "task-31");
  if (workItem.state !== "ready") throw new Error("Expected demo task-31 to be ready");
  const candidateSha = workItem.candidateSha;

  const localPending = getInitialLandConfirmation(
    workItem.checks,
    candidateSha,
    workItem.diffFlags,
    workItem.hostCheck,
    "ready",
    fail,
  );
  expect(localPending?.kind).toBe("acceptance");

  // Still failing on same SHA + same version stays open
  expect(
    resolveVisibleLandConfirmation(localPending, {
      ...workItem,
      candidateSha,
      acceptance: fail,
    }),
  ).toEqual(localPending);

  // Same SHA + same version now passes (e.g. after acceptance_retry) -> closes
  expect(
    resolveVisibleLandConfirmation(localPending, {
      ...workItem,
      candidateSha,
      acceptance: pass,
    }),
  ).toBeNull();

  // Server-origin acceptance confirmation also closes when acceptance now passes on same SHA
  const serverPending = getLandConfirmationFromResponse(
    {
      code: "acceptance_failed_confirmation_required",
      candidateSha,
      error: "Confirm",
    },
    candidateSha,
  );
  expect(
    resolveVisibleLandConfirmation(serverPending, {
      ...workItem,
      candidateSha,
      acceptance: pass,
    }),
  ).toBeNull();

  // Chained confirmation carrying confirmAcceptanceFailed also closes when acceptance passes on same SHA
  const chainedPending = {
    kind: "unavailable" as const,
    candidateSha,
    source: "server" as const,
    originCandidateSha: candidateSha,
    confirmed: { confirmAcceptanceFailed: true as const },
    confirmedAcceptanceVersion: pass.version,
  };
  expect(
    resolveVisibleLandConfirmation(chainedPending, {
      ...workItem,
      candidateSha,
      acceptance: pass,
    }),
  ).toBeNull();
});

test("isCheckingAcceptance follows structured acceptanceActivity and falls back to legacy detail match when absent", () => {
  // Structured acceptanceActivity takes precedence regardless of detail text
  expect(isCheckingAcceptance({ state: "working", acceptanceActivity: "candidate", detail: undefined })).toBe(true);
  expect(isCheckingAcceptance({ state: "working", acceptanceActivity: "candidate", detail: "Some other text" })).toBe(true);
  expect(isCheckingAcceptance({ state: "working", acceptanceActivity: "base_revision", detail: undefined })).toBe(true);
  expect(isCheckingAcceptance({ state: "working", acceptanceActivity: "base_revision", detail: "Localized text" })).toBe(true);
  expect(isCheckingAcceptance({ state: "ready", acceptanceActivity: "candidate", detail: undefined })).toBe(false);
  expect(isCheckingAcceptance({ state: "reviewing", acceptanceActivity: "base_revision", detail: undefined })).toBe(false);

  // Legacy fallback when acceptanceActivity is absent
  expect(isCheckingAcceptance({ state: "working", detail: "Running acceptance on the candidate" })).toBe(true);
  expect(isCheckingAcceptance({ state: "working", detail: "Checking an acceptance revision on the base" })).toBe(true);
  expect(isCheckingAcceptance({ state: "working", detail: "Running confined checks" })).toBe(false);
  expect(isCheckingAcceptance({ state: "working", detail: undefined })).toBe(false);
  expect(isCheckingAcceptance({ state: "ready", detail: "Running acceptance on the candidate" })).toBe(false);
  expect(isCheckingAcceptance({ state: "reviewing", detail: "Checking an acceptance revision on the base" })).toBe(false);
});

test("describeL2Verification handles non-verified acceptance states and missing workItemId, and buildL2RailViewModel keeps passed_verified verbatim", async () => {
  const nonVerifiedStates = ["unfalsified", "error", "missing", "declined", "changed_since"] as const;
  for (const state of nonVerifiedStates) {
    const vm = describeL2Verification({
      state,
      source: "acceptance",
      isolation: "separated",
      candidateSha: sha,
      reason: `Reason for ${state}`,
    });
    expect(vm).toEqual({
      state,
      acceptance: { version: undefined, inProcess: false },
      headline: "Acceptance verification withheld @aaaaaaa",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Acceptance verification withheld @aaaaaaa",
      detail: `Reason for ${state}`,
    });
  }

  // Verified acceptance with no workItemId omits Task provenance cleanly
  expect(
    describeL2Verification({
      state: "verified",
      source: "acceptance",
      isolation: "in-process",
      commit: sha,
    }),
  ).toEqual({
    state: "verified",
    acceptance: { version: undefined, inProcess: true },
    headline: "Acceptance-verified @aaaaaaa",
    taskNumber: null,
    taskLabel: null,
    workItemId: null,
    fullText: "Acceptance-verified @aaaaaaa · in-process",
    detail: null,
  });

  // buildL2RailViewModel must never rewrite sample.status from passed_verified to passed_unfalsified
  const stub = createM8StubRuntime();
  const res = await stub.api.getBoardSampleScene("records", "links", "encoded-permalink");
  if (res.status !== "ok") throw new Error("Missing demo sample");
  const sampleWithRevertVerdict = boardSampleSceneSchema.parse({
    ...res.sample,
    status: { code: "passed_verified", text: "passed · verified" },
    verification: { state: "verified", source: "revert", commit: sha },
  });
  const rail = buildL2RailViewModel(sampleWithRevertVerdict);
  expect(rail.status.token).toEqual({ code: "passed_verified", text: "passed · verified" });
  expect(rail.verification?.referenceLabel).toBe("Revert evidence");
  const html = renderToStaticMarkup(<L2SampleRail rail={rail} onDispatchIntent={noop} />);
  expect(html).toContain('data-board-status="passed_verified"');
  expect(html).toContain('data-status-symbol="solid-tick"');
  expect(html).toContain('data-reference-only="true"');
});

test("Tree and Graph align salience for unseen concerns: promote only under attention lens", async () => {
  const stub = createM8StubRuntime();
  const before = await stub.api.getBoardScene("records");
  if (before.status !== "ok") throw new Error("Missing demo board");

  const quietConcernScene = {
    ...before.scene,
    map: {
      ...before.scene.map,
      features: before.scene.map.features.map(feature =>
        feature.featureId === "csv" ? { ...feature, salience: "quiet" as const } : feature,
      ),
    },
  };

  // Under "all" lens: both Tree and Graph preserve the scene's quiet salience
  const treeAll = buildFeatureNodeViewModels(quietConcernScene, "all").find(f => f.featureId === "csv");
  const graphAll = buildGraphViewModel(quietConcernScene, { level: "L0" }, "all").nodes.find(n => n.featureId === "csv");
  expect(treeAll?.concern?.emphasized).toBe(true);
  expect(treeAll?.effectiveSalience).toBe("quiet");
  expect(graphAll?.salience).toBe("quiet");

  // Under "attention" lens: both Tree and Graph promote an emphasized concern to normal
  const treeAttn = buildFeatureNodeViewModels(quietConcernScene, "attention").find(f => f.featureId === "csv");
  const graphAttn = buildGraphViewModel(quietConcernScene, { level: "L0" }, "attention").nodes.find(n => n.featureId === "csv");
  expect(treeAttn?.effectiveSalience).toBe("normal");
  expect(graphAttn?.salience).toBe("normal");
});

test("Chinese UI locale (?lang=zh) renders acceptance, confirmation, settings, concern, L2 provenance, revert heading, and quota UI", async () => {
  setUiLocale("zh");
  const stub = createM8StubRuntime();
  const { workItem: task29 } = await stub.m8.getWorkItemDetail("records", "task-29");
  const { conversation } = await stub.m8.getConversation("records");
  const tasks = new Map([[task29.id, task29]]);

  // AcceptanceEvidence in ZH (passed, failing with count, zero-count failing, infra_error, stalled, exposed, isolation)
  const passHtml = renderToStaticMarkup(<AcceptanceEvidence acceptance={pass} />);
  expect(passHtml).toContain("验收 · <strong>通过</strong>");
  expect(passHtml).toContain('data-isolation="in-process">进程内</span>');
  expect(passHtml).toContain("<summary>基线报告</summary>");
  expect(passHtml).toContain("1 通过 · 2 失败 · 0 错误");

  const separatedFailHtml = renderToStaticMarkup(
    <AcceptanceEvidence acceptance={{ ...fail, isolation: "separated" }} />,
  );
  expect(separatedFailHtml).toContain("验收 · <strong>失败（3）</strong>");
  expect(separatedFailHtml).toContain('data-isolation="separated">隔离运行</span>');

  const zeroFailHtml = renderToStaticMarkup(
    <AcceptanceEvidence acceptance={{ ...pass, patch: { outcome: "error", counts: { pass: 1, fail: 0, error: 0 } } }} />,
  );
  expect(zeroFailHtml).toContain("验收 · <strong>失败</strong>");
  expect(zeroFailHtml).not.toContain("（0）");

  const infraHtml = renderToStaticMarkup(
    <AcceptanceEvidence acceptance={{ ...pass, patch: { outcome: "infra_error", counts: { pass: 0, fail: 0, error: 0 } } }} />,
  );
  expect(infraHtml).toContain('data-acceptance-status="infra_error"');
  expect(infraHtml).toContain("验收 · <strong>基础设施错误</strong>");
  expect(infraHtml).not.toContain("（0）");

  const stalledHtml = renderToStaticMarkup(
    <AcceptanceEvidence acceptance={{ ...pass, state: "checking", stalled: true }} />,
  );
  expect(stalledHtml).toContain('data-acceptance-status="stalled"');
  expect(stalledHtml).toContain("已卡住");

  const exposedHtml = renderToStaticMarkup(
    <AcceptanceEvidence acceptance={{ ...pass, packageExposed: true }} />,
  );
  expect(exposedHtml).toContain('data-acceptance-status="exposed"');
  expect(exposedHtml).toContain("存在风险");

  // LandConfirmationBox in ZH (counted, uncounted, infra_error)
  const confirmCountHtml = renderToStaticMarkup(
    <LandConfirmationBox
      confirmation={{ kind: "acceptance", candidateSha: sha, originCandidateSha: sha, source: "local", failingCount: 2 }}
      busy={false}
      onConfirm={noop}
      onCancel={noop}
    />,
  );
  expect(confirmCountHtml).toContain("验收测试失败（2）。仍要合并吗？");
  expect(confirmCountHtml).toContain(">仍要合并</button>");
  expect(confirmCountHtml).toContain(">取消</button>");

  const confirmZeroHtml = renderToStaticMarkup(
    <LandConfirmationBox
      confirmation={{ kind: "acceptance", candidateSha: sha, originCandidateSha: sha, source: "local", failingCount: 0 }}
      busy={false}
      onConfirm={noop}
      onCancel={noop}
    />,
  );
  expect(confirmZeroHtml).toContain("验收测试失败。仍要合并吗？");
  expect(confirmZeroHtml).not.toContain("（0）");

  const confirmInfraHtml = renderToStaticMarkup(
    <LandConfirmationBox
      confirmation={{ kind: "acceptance", candidateSha: sha, originCandidateSha: sha, source: "local", infraError: true }}
      busy={false}
      onConfirm={noop}
      onCancel={noop}
    />,
  );
  expect(confirmInfraHtml).toContain("验收测试发生基础设施错误。仍要合并吗？");
  expect(confirmInfraHtml).not.toContain("（0）");

  // AcceptanceSettingsFields in ZH with row-numbered aria-labels
  const settingsHtml = renderToStaticMarkup(
    <AcceptanceSettingsFields
      draft={{
        image: "oven/bun:1.4",
        setupCommands: ["bun install", "bun run build"],
        network: "none",
        cacheMounts: [{ hostPath: "/host/cache", containerPath: "/container/cache" }],
      }}
      onChange={noop}
      disabled={false}
    />,
  );
  expect(settingsHtml).toContain("<legend>验收</legend>");
  expect(settingsHtml).toContain("默认镜像");
  expect(settingsHtml).toContain("准备阶段网络");
  expect(settingsHtml).toContain('<option value="bridge">桥接</option>');
  expect(settingsHtml).toContain('<option value="none" selected="">无网络</option>');
  expect(settingsHtml).toContain('aria-label="准备命令 1"');
  expect(settingsHtml).toContain('aria-label="准备命令 2"');
  expect(settingsHtml).toContain('aria-label="移除准备命令 1"');
  expect(settingsHtml).toContain('aria-label="移除准备命令 2"');
  expect(settingsHtml).toContain('aria-label="移除缓存挂载 1"');
  expect(settingsHtml).toContain("只读缓存挂载");

  // ConcernMarker in ZH (with count and zero count)
  const concernWithCount = getBoardConcern([], "csv", {
    code: "acceptance_overridden", workItemId: "task-31", taskNumber: 31, failingCount: 2,
  });
  const concernZero = getBoardConcern([], "csv", {
    code: "acceptance_overridden", workItemId: "task-31", taskNumber: 31, failingCount: 0,
  });
  expect(renderToStaticMarkup(<ConcernMarker concern={concernWithCount} showLabel />))
    .toContain("任务 #31 已强制合并 · 验收失败（2）");
  const concernZeroHtml = renderToStaticMarkup(<ConcernMarker concern={concernZero} showLabel />);
  expect(concernZeroHtml).toContain("任务 #31 已强制合并 · 验收失败");
  expect(concernZeroHtml).not.toContain("（0）");

  // describeL2Verification in ZH UI locale on both en and zh-CN boards
  const accVerdict: SampleVerification = {
    state: "verified",
    source: "acceptance",
    isolation: "in-process",
    candidateSha: task29.candidateSha,
    workItemId: task29.id,
  };
  expect(describeL2Verification(accVerdict, undefined, tasks, "en")?.fullText)
    .toBe("已通过验收验证 @eeeeeee (任务 #29, v2) · 进程内");
  expect(describeL2Verification(accVerdict, undefined, tasks, "zh-CN")?.fullText)
    .toBe("已通过验收验证 @eeeeeee (任务 #29, v2) · 进程内");

  const revertVerdict: SampleVerification = {
    state: "verified",
    source: "revert",
    commit: sha,
    workItemId: "task-8",
  };
  const taskNumbers = new Map([["task-8", 8]]);
  const revertOnEnBoard = describeL2Verification(revertVerdict, taskNumbers, undefined, "en");
  expect(revertOnEnBoard).toMatchObject({
    referenceLabel: "回退检查记录",
    headline: "已做回退检查 @aaaaaaa（仅供参考）",
    taskLabel: "来自任务 #8",
    fullText: "已做回退检查 @aaaaaaa（仅供参考） 来自任务 #8",
  });

  const revertOnZhBoard = describeL2Verification(revertVerdict, taskNumbers, undefined, "zh-CN");
  expect(revertOnZhBoard).toMatchObject({
    referenceLabel: "回退检查记录",
    headline: "已做回退检查 @aaaaaaa（仅供参考）",
    taskLabel: "来自任务 #8",
    fullText: "已做回退检查 @aaaaaaa（仅供参考） 来自任务 #8",
  });

  const sampleRes = await stub.api.getBoardSampleScene("records", "links", "encoded-permalink");
  if (sampleRes.status !== "ok") throw new Error("Missing demo sample");
  const zhL2AccHtml = renderToStaticMarkup(
    <L2SampleRail
      rail={buildL2RailViewModel(sampleRes.sample, null, undefined, { acceptanceTasksById: tasks })}
      onDispatchIntent={noop}
      onOpenTask={noop}
    />,
  );
  expect(zhL2AccHtml).toContain(">验证记录</h3>");
  expect(zhL2AccHtml).toContain("任务 #29</button>");
  expect(zhL2AccHtml).toContain('data-isolation="in-process">进程内</span>');

  const zhL2RevertHtml = renderToStaticMarkup(
    <L2SampleRail
      rail={buildL2RailViewModel(
        boardSampleSceneSchema.parse({ ...sampleRes.sample, language: "en", verification: revertVerdict }),
        null,
        undefined,
        { taskNumberById: taskNumbers },
      )}
      onDispatchIntent={noop}
      onOpenTask={noop}
    />,
  );
  expect(zhL2RevertHtml).toContain(">回退检查记录</h3>");
  expect(zhL2RevertHtml).toContain("来自任务 #8</button>");

  // AgentQuotaHint and ConversationView quota banner in ZH: structured code localizes, legacy without code falls back to hint
  const codedQuota = {
    model: "claude-sonnet-4",
    hint: "Choose another model in the profile",
    code: "choose_another_model" as const,
  };
  const codedHintHtml = renderToStaticMarkup(<AgentQuotaHint {...codedQuota} />);
  expect(codedHintHtml).toContain("模型： <strong>claude-sonnet-4</strong>");
  expect(codedHintHtml).toContain(STRINGS.coordinator.quotaHints.choose_another_model);
  expect(codedHintHtml).not.toContain(codedQuota.hint);

  for (const [locale, shown] of [["en", "Agent default"], ["zh", "Agent 默认"]] as const) {
    const html = renderToStaticMarkup(<AgentQuotaHint {...codedQuota} model="agent default" locale={locale} />);
    expect(html).toContain(`<strong>${shown}</strong>`);
  }

  const legacyQuota = { model: "claude-sonnet-4", hint: "Legacy server quota hint" };
  const legacyHintHtml = renderToStaticMarkup(<AgentQuotaHint {...legacyQuota} />);
  expect(legacyHintHtml).toContain("模型： <strong>claude-sonnet-4</strong>");
  expect(legacyHintHtml).toContain(legacyQuota.hint);

  const bannerHtml = renderToStaticMarkup(
    <ConversationView
      conversation={{
        ...conversation,
        coordinator: { ...conversation.coordinator!, status: "error", quotaError: codedQuota },
      }}
      entries={[]}
      nextBeforeSeq={null}
      loadingHistory={false}
      workItems={[]}
      boardScene={null}
      profiles={[]}
      agents={[]}
      composerAnchors={[]}
      coordinatorBusy={false}
      coordinatorError={null}
      onSelectCoordinator={async () => {}}
      onOpenAgentSettings={noop}
      onLoadEarlier={async () => {}}
      onSendMessage={async () => {}}
      onRemoveAnchor={noop}
      onOpenBoardAnchor={noop}
      cardCallbacks={{
        onOpenTask: noop,
        onResolveApproval: async () => {},
        onAnswerQuestion: async () => {},
        onReassignRoute: async () => {},
        onLandTask: async () => ({ status: "accepted" }),
        onRunHostCheckTask: async () => {},
        onRebaseRetestTask: async () => {},
        onCancelTask: async () => {},
        onDiscardTask: async () => {},
      }}
    />,
  );
  expect(bannerHtml).toContain("<strong>主 Agent 配额已用尽</strong>");
  expect(bannerHtml).toContain("模型： <strong>claude-sonnet-4</strong>");
  expect(bannerHtml).toContain(">打开 Agent 设置</button>");
});

test("buildProjectSettingsPatch validates invalid image, network reset, and blank setup/mount rows", async () => {
  const { m8 } = createM8StubRuntime();
  const { settings: current } = await m8.getProjectSettings("records");
  const baseDraft = {
    ...current,
    maxConcurrentTasks: String(current.maxConcurrentTasks),
    workerAutonomy: current.workerAutonomy ?? ("ask" as const),
    acceptance: createAcceptanceSettingsDraft(current.acceptance),
  };

  // Invalid image (leading hyphen / whitespace)
  expect(
    buildProjectSettingsPatch(current, {
      ...baseDraft,
      acceptance: { ...baseDraft.acceptance, image: "-invalid-flag" },
    }),
  ).toEqual({ ok: false, error: STRINGS.acceptance.invalidImage });
  expect(
    buildProjectSettingsPatch(current, {
      ...baseDraft,
      acceptance: { ...baseDraft.acceptance, image: "oven/bun 1.4" },
    }),
  ).toEqual({ ok: false, error: STRINGS.acceptance.invalidImage });

  // Network reset from stored "none" back to "bridge" emits acceptance.network: "bridge"
  const withNone = { ...current, acceptance: { image: "oven/bun:1.4", network: "none" as const } };
  const resetNetwork = buildProjectSettingsPatch(withNone, {
    ...baseDraft,
    acceptance: { ...createAcceptanceSettingsDraft(withNone.acceptance), network: "bridge" },
  });
  expect(resetNetwork).toEqual({
    ok: true,
    patch: { acceptance: { image: "oven/bun:1.4", network: "bridge" } },
  });

  // Blank setup command rows and blank cache mount rows are stripped cleanly
  const currentWithoutAcceptance = { ...current, acceptance: undefined };
  const withBlanks = buildProjectSettingsPatch(currentWithoutAcceptance, {
    ...baseDraft,
    acceptance: {
      image: "  oven/bun:1.4  ",
      network: "bridge",
      setupCommands: ["", "   ", "bun install --frozen-lockfile", ""],
      cacheMounts: [
        { hostPath: "", containerPath: "" },
        { hostPath: "   ", containerPath: "" },
        { hostPath: "/tmp/cache", containerPath: "/cache" },
      ],
    },
  });
  expect(withBlanks).toEqual({
    ok: true,
    patch: {
      acceptance: {
        image: "oven/bun:1.4",
        setupCommands: ["bun install --frozen-lockfile"],
        cacheMounts: [{ hostPath: "/tmp/cache", containerPath: "/cache" }],
      },
    },
  });

  // Partially filled cache mount row still fails validation
  expect(
    buildProjectSettingsPatch(current, {
      ...baseDraft,
      acceptance: {
        ...baseDraft.acceptance,
        cacheMounts: [{ hostPath: "/tmp/cache", containerPath: "" }],
      },
    }),
  ).toEqual({ ok: false, error: STRINGS.acceptance.invalidMount });
});

test("M8ProjectState owns taskOutcomes, reloads on sync/m8_ready/landed frames, and surfaces transient errors", async () => {
  const { m8 } = createM8StubRuntime();
  const [conversation, settings, workItems] = await Promise.all([
    m8.getConversation("records"),
    m8.getProjectSettings("records"),
    m8.listWorkItems("records"),
  ]);
  const outcome1: TaskOutcome = {
    id: "out-1",
    projectId: "records",
    workItemId: "task-31",
    taskNumber: 31,
    attempt: 1,
    at: "2026-12-05T10:00:00.000Z",
    event: "landed",
    caughtBy: "acceptance",
    override: "acceptance_failed",
    candidateSha: sha,
  };

  let state = createInitialM8ProjectState("records");
  let lastError: string | null = null;
  await executeM8ProjectSync({
    projectId: "records",
    syncId: 1,
    isCurrentSync: () => true,
    fetchSnapshots: async () => ({ conversation, settings, workItems, taskOutcomes: [outcome1] }),
    updateState: (_pid, updater) => {
      state = updater(state);
    },
    setLoading: () => {},
    setUnavailable: () => {},
    setError: (_pid, err) => {
      lastError = err;
    },
  });
  expect(state.taskOutcomes).toEqual([outcome1]);
  expect(lastError).toBeNull();

  // Frame triggers for outcome refresh
  expect(shouldRefetchTaskOutcomes({ type: "m8_ready" })).toBe(true);
  const landedItem = workItems.workItems.find(item => item.state === "landed")!;
  const workingItem = workItems.workItems.find(item => item.state !== "landed")!;
  expect(shouldRefetchTaskOutcomes({ type: "m8_work_item", revision: 9, workItem: landedItem })).toBe(true);
  expect(shouldRefetchTaskOutcomes({ type: "m8_work_item", revision: 9, workItem: workingItem })).toBe(false);
  const landedCardEntry = conversationEntrySchema.parse({
    id: "card-landed-1",
    projectId: "records",
    seq: 999,
    createdAt: "2026-12-05T10:01:00.000Z",
    kind: "card",
    card: {
      kind: "task_landed",
      workItemId: landedItem.id,
      taskNumber: landedItem.number,
      candidateSha: sha,
      targetBranch: "main",
    },
  });
  expect(
    shouldRefetchTaskOutcomes({ type: "m8_conversation_entry", revision: 10, entry: landedCardEntry }),
  ).toBe(true);
  expect(
    shouldRefetchTaskOutcomes({ type: "m8_project_settings", revision: 11, settings: settings.settings }),
  ).toBe(false);

  // Transient error during refresh is surfaced (never silently swallowed) and recovers on retry
  const refreshErrors: string[] = [];
  let clearedCount = 0;
  const failed = await executeTaskOutcomesRefresh({
    projectId: "records",
    requestId: 1,
    isLatestRequest: () => true,
    fetchOutcomes: async () => {
      throw new Error("Temporary 503");
    },
    updateState: (_pid, updater) => {
      state = updater(state);
    },
    onError: (_pid, err) => {
      refreshErrors.push(err);
    },
  });
  expect(failed).toBe(false);
  expect(refreshErrors).toEqual(["Temporary 503"]);
  expect(state.taskOutcomes).toEqual([outcome1]);

  // 404/501 from older server does not raise a banner error
  refreshErrors.length = 0;
  const notImplemented = await executeTaskOutcomesRefresh({
    projectId: "records",
    requestId: 2,
    isLatestRequest: () => true,
    fetchOutcomes: async () => {
      throw new ApiClientError(404, "Not found");
    },
    updateState: (_pid, updater) => {
      state = updater(state);
    },
    onError: (_pid, err) => {
      refreshErrors.push(err);
    },
  });
  expect(notImplemented).toBe(false);
  expect(refreshErrors).toEqual([]);

  // Subsequent successful refresh updates outcomes and clears error
  const outcome2: TaskOutcome = { ...outcome1, id: "out-2", taskNumber: 32 };
  const ok = await executeTaskOutcomesRefresh({
    projectId: "records",
    requestId: 3,
    isLatestRequest: () => true,
    fetchOutcomes: async () => [outcome1, outcome2],
    updateState: (_pid, updater) => {
      state = updater(state);
    },
    onSuccess: () => {
      clearedCount += 1;
    },
    onError: (_pid, err) => {
      refreshErrors.push(err);
    },
  });
  expect(ok).toBe(true);
  expect(clearedCount).toBe(1);
  expect(refreshErrors).toEqual([]);
  expect(state.taskOutcomes).toEqual([outcome1, outcome2]);
});

test("L2 distinguishes structural acceptance proofs (with and without compiler text) while keeping behavioural proof and sample status unchanged", async () => {
  const stub = createM8StubRuntime();
  const { workItem: task29 } = await stub.m8.getWorkItemDetail("records", "task-29");
  const tasks = new Map([[task29.id, task29]]);
  const res = await stub.api.getBoardSampleScene("records", "links", "encoded-permalink");
  if (res.status !== "ok") throw new Error("Missing demo acceptance sample");
  const proofSha = "abc1234" + "0".repeat(33);

  // 1. Structural proof WITH compiler-written text (EN board & ZH board)
  const enStructureSample = boardSampleSceneSchema.parse({
    ...res.sample,
    language: "en",
    status: { code: "passed_verified", text: "passed · verified" },
    verification: {
      state: "verified",
      source: "acceptance",
      isolation: "separated",
      proofKind: "structure",
      commit: proofSha,
      candidateSha: proofSha,
      workItemId: task29.id,
      text: "Acceptance (structure) @abc1234",
    },
  });
  const enStructureRail = buildL2RailViewModel(enStructureSample, null, undefined, { acceptanceTasksById: tasks });
  expect(enStructureRail.status.token).toEqual({ code: "passed_verified", text: "passed · verified" });
  expect(enStructureRail.verification).toEqual({
    state: "verified",
    acceptance: { version: undefined, inProcess: false, proofKind: "structure" },
    headline: "Acceptance (structure) @abc1234",
    taskNumber: 29,
    taskLabel: "Task #29",
    workItemId: task29.id,
    fullText: "Acceptance (structure) @abc1234 (Task #29)",
    detail: null,
  });
  const enStructureHtml = renderToStaticMarkup(
    <L2SampleRail rail={enStructureRail} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  expect(enStructureHtml).toContain("Acceptance (structure) @abc1234");
  expect(enStructureHtml).toContain('data-proof-kind="structure"');
  expect(enStructureHtml).not.toContain("board-verification-proof-kind");
  expect(enStructureHtml).toContain('data-board-status="passed_verified"');
  expect(enStructureHtml).toContain('data-status-symbol="solid-tick"');

  const zhStructureSample = boardSampleSceneSchema.parse({
    ...enStructureSample,
    language: "zh-CN",
    status: { code: "passed_verified", text: "通过 · 已验证" },
    verification: {
      ...enStructureSample.verification!,
      text: "验收（结构）@abc1234",
    },
  });
  const zhStructureRailEnUi = buildL2RailViewModel(zhStructureSample, null, undefined, { acceptanceTasksById: tasks });
  expect(zhStructureRailEnUi.status.token).toEqual({ code: "passed_verified", text: "通过 · 已验证" });
  expect(zhStructureRailEnUi.verification?.headline).toBe("Acceptance (structure) @abc1234");
  expect(zhStructureRailEnUi.verification?.acceptance?.proofLabel).toBeUndefined();
  const zhStructureEnHtml = renderToStaticMarkup(
    <L2SampleRail rail={zhStructureRailEnUi} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  expect(zhStructureEnHtml).toContain("Acceptance (structure) @abc1234");
  expect(zhStructureEnHtml).not.toContain("board-verification-proof-kind");
  expect(zhStructureEnHtml).toContain('data-board-status="passed_verified"');

  setUiLocale("zh");
  try {
    const zhStructureRail = buildL2RailViewModel(zhStructureSample, null, undefined, { acceptanceTasksById: tasks });
    expect(zhStructureRail.verification?.headline).toBe("验收（结构）@abc1234");
    const zhStructureHtml = renderToStaticMarkup(
      <L2SampleRail rail={zhStructureRail} onDispatchIntent={noop} onOpenTask={noop} />,
    );
    expect(zhStructureHtml).toContain("验收（结构）@abc1234");
  } finally {
    setUiLocale("en");
  }

  // 2. Structural proof WITHOUT compiler text (older payload) — EN & ZH UI locales
  const legacyStructureSample = boardSampleSceneSchema.parse({
    ...enStructureSample,
    verification: {
      state: "verified",
      source: "acceptance",
      isolation: "separated",
      proofKind: "structure",
      commit: proofSha,
      candidateSha: proofSha,
      workItemId: task29.id,
    },
  });
  const legacyEnRail = buildL2RailViewModel(legacyStructureSample, null, undefined, { acceptanceTasksById: tasks });
  expect(legacyEnRail.status.token).toEqual({ code: "passed_verified", text: "passed · verified" });
  expect(legacyEnRail.verification).toEqual({
    state: "verified",
    acceptance: { version: undefined, inProcess: false, proofKind: "structure", proofLabel: "structure" },
    headline: "Acceptance-verified @abc1234",
    taskNumber: 29,
    taskLabel: "Task #29",
    workItemId: task29.id,
    fullText: "Acceptance-verified @abc1234 (Task #29) · structure",
    detail: null,
  });
  const legacyEnHtml = renderToStaticMarkup(
    <L2SampleRail rail={legacyEnRail} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  expect(legacyEnHtml).toContain("Acceptance-verified @abc1234");
  expect(legacyEnHtml).toContain('<span class="board-verification-proof-kind" data-proof-kind="structure">structure</span>');
  expect(legacyEnHtml).toContain('data-board-status="passed_verified"');
  expect(legacyEnHtml).toContain('data-status-symbol="solid-tick"');

  setUiLocale("zh");
  const legacyZhRail = buildL2RailViewModel(legacyStructureSample, null, undefined, { acceptanceTasksById: tasks });
  expect(legacyZhRail.status.token).toEqual({ code: "passed_verified", text: "passed · verified" });
  expect(legacyZhRail.verification).toEqual({
    state: "verified",
    acceptance: { version: undefined, inProcess: false, proofKind: "structure", proofLabel: "结构" },
    headline: "已通过验收验证 @abc1234",
    taskNumber: 29,
    taskLabel: "任务 #29",
    workItemId: task29.id,
    fullText: "已通过验收验证 @abc1234 (任务 #29) · 结构",
    detail: null,
  });
  const legacyZhHtml = renderToStaticMarkup(
    <L2SampleRail rail={legacyZhRail} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  expect(legacyZhHtml).toContain("已通过验收验证 @abc1234");
  expect(legacyZhHtml).toContain('<span class="board-verification-proof-kind" data-proof-kind="structure">结构</span>');
  expect(legacyZhHtml).toContain('data-board-status="passed_verified"');
  setUiLocale("en");

  // 3. Behavioural proof — unchanged output and status code
  const baselineSample = boardSampleSceneSchema.parse({
    ...res.sample,
    status: { code: "passed_verified", text: "passed · verified" },
    verification: {
      state: "verified",
      source: "acceptance",
      isolation: "separated",
      commit: task29.candidateSha,
      candidateSha: task29.candidateSha,
      workItemId: task29.id,
    },
  });
  const behaviouralSample = boardSampleSceneSchema.parse({
    ...baselineSample,
    verification: {
      ...baselineSample.verification!,
      proofKind: "behaviour",
    },
  });
  const baselineRail = buildL2RailViewModel(baselineSample, null, undefined, { acceptanceTasksById: tasks });
  const behaviouralRail = buildL2RailViewModel(behaviouralSample, null, undefined, { acceptanceTasksById: tasks });
  expect(behaviouralRail.status.token).toEqual({ code: "passed_verified", text: "passed · verified" });
  expect(behaviouralRail.verification).toEqual({
    state: "verified",
    acceptance: { version: 2, inProcess: false },
    headline: "Acceptance-verified @eeeeeee",
    taskNumber: 29,
    taskLabel: "Task #29",
    workItemId: task29.id,
    fullText: "Acceptance-verified @eeeeeee (Task #29, v2)",
    detail: null,
  });
  expect(behaviouralRail).toEqual(baselineRail);
  const baselineHtml = renderToStaticMarkup(
    <L2SampleRail rail={baselineRail} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  const behaviouralHtml = renderToStaticMarkup(
    <L2SampleRail rail={behaviouralRail} onDispatchIntent={noop} onOpenTask={noop} />,
  );
  expect(behaviouralHtml).toBe(baselineHtml);
  expect(behaviouralHtml).not.toContain("data-proof-kind");
  expect(behaviouralHtml).not.toContain("board-verification-proof-kind");
  expect(behaviouralHtml).toContain('data-board-status="passed_verified"');
});
