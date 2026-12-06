import { expect, mock, test } from "bun:test";
import type { AcceptanceSummary, SampleVerification } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { ConcernMarker, StatusIcon } from "../views/BoardNodeContent.js";
import { L2SampleRail } from "../views/BoardView.js";
import { AcceptanceEvidence, LandConfirmationBox } from "../views/CheckEvidence.js";
import { AcceptanceSettingsFields } from "../views/AcceptanceSettingsFields.js";
import { buildGraphViewModel } from "./board-graph.js";
import {
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildL1RailViewModel,
  buildL2RailViewModel,
  describeL2Verification,
  getStatusVisual,
} from "./board-scene.js";
import { describeAcceptance, isCheckingAcceptance, wasForceLanded } from "./m8-acceptance.js";
import {
  executeLandAttempt,
  executeLandConfirmation,
  resolveVisibleLandConfirmation,
  type LandTaskFn,
} from "./m8-checks.js";
import { buildProjectSettingsPatch, createAcceptanceSettingsDraft } from "./m8-settings.js";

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
