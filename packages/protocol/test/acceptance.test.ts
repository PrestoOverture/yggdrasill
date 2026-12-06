import { expect, test } from "bun:test";
import {
  acceptanceCancelInputSchema, acceptanceCancelOutputSchema, acceptanceFailedConfirmationRequiredSchema,
  acceptanceFreezeInputSchema, acceptanceFreezeOutputSchema, acceptanceReviseInputSchema, acceptanceReviseOutputSchema,
  acceptanceStatusInputSchema, acceptanceStatusOutputSchema, acceptanceSummarySchema, boardSceneSchema,
  createWorkItemRequestSchema, landWorkItemRequestSchema, projectSettingsSchema, sampleVerificationSchema,
  taskOutcomeSchema, updateProjectSettingsRequestSchema, workItemCandidateSchema, workItemSchema,
} from "../src/index.js";

const golden = await Bun.file(new URL("../fixtures/m8/project.json", import.meta.url)).json();
const task = golden.workItems.find((value: { state: string }) => value.state === "ready");
const { baseSha, targetSha, tipSha, candidateSha, diffStat, checks } = task;
const candidate = { baseSha, targetSha, tipSha, candidateSha, diffStat, checks };
const ref = { packageId: "package-1", version: 1, state: "checking" };

test("Tasks and candidates preserve an optional count-only public acceptance summary", () => {
  const base = { outcome: "fail", counts: { pass: 1, fail: 1, error: 0 } };
  const pass = { outcome: "pass", counts: { pass: 2, fail: 0, error: 0 } };
  const acceptance = {
    ...ref, state: "frozen", isolation: "separated", base, patch: pass, merged: pass,
    packageExposed: false, stalled: false, overlapCount: 0,
  };
  expect(workItemSchema.parse(task)).toEqual(task);
  expect(workItemSchema.parse({ ...task, acceptance })).toEqual({ ...task, acceptance });
  expect(workItemCandidateSchema.parse(candidate)).toEqual(candidate);
  expect(workItemCandidateSchema.parse({ ...candidate, acceptance })).toEqual({ ...candidate, acceptance });
  const minimal = { ...ref, isolation: "in-process" };
  expect(acceptanceSummarySchema.parse(minimal)).toEqual(minimal);
  expect(acceptanceSummarySchema.parse({
    ...acceptance, base: { ...base, tests: [{ test: "private test" }] }, tests: [{ test: "private test" }],
  })).toEqual(acceptance);
});

test("Task create, Land and project settings parse old and new request shapes", () => {
  const create = { title: "Task", profileId: "worker", brief: "Brief" };
  expect(createWorkItemRequestSchema.parse(create)).toEqual(create);
  const packaged = { ...create, acceptancePackageId: ref.packageId };
  expect(createWorkItemRequestSchema.parse(packaged)).toEqual(packaged);
  expect(landWorkItemRequestSchema.parse({ candidateSha })).toEqual({ candidateSha });
  expect(landWorkItemRequestSchema.parse({ candidateSha, confirmAcceptanceFailed: true }))
    .toEqual({ candidateSha, confirmAcceptanceFailed: true });
  const conflict = { candidateSha, error: "Confirm Land", code: "acceptance_failed_confirmation_required" };
  expect(acceptanceFailedConfirmationRequiredSchema.parse(conflict)).toEqual(conflict);

  const acceptance = {
    image: "alpine:3.20", setupCommands: ["true"], network: "bridge",
    cacheMounts: [{ hostPath: "/download-cache", containerPath: "/cache" }],
  };
  expect(projectSettingsSchema.parse(golden.settings)).toEqual(golden.settings);
  expect(projectSettingsSchema.parse({ ...golden.settings, acceptance })).toEqual({ ...golden.settings, acceptance });
  expect(updateProjectSettingsRequestSchema.parse({})).toEqual({});
  expect(updateProjectSettingsRequestSchema.parse({ acceptance })).toEqual({ acceptance });
  expect(updateProjectSettingsRequestSchema.parse({ acceptance: {} })).toEqual({ acceptance: {} });
});

test("Land outcome and Board scene retain acceptance provenance and concerns", async () => {
  const event = {
    id: "event", projectId: "project", workItemId: "task", taskNumber: 1, attempt: 1,
    at: "2026-12-04T10:00:00Z", event: "landed",
  };
  expect(taskOutcomeSchema.parse(event)).toEqual(event);
  expect(taskOutcomeSchema.parse({ ...event, override: "unreviewed" })).toEqual({ ...event, override: "unreviewed" });
  const overridden = { ...event, caughtBy: "acceptance", override: "acceptance_failed" };
  expect(taskOutcomeSchema.parse(overridden)).toEqual(overridden);
  const failed = { ...event, event: "failed", caughtBy: "acceptance" };
  expect(taskOutcomeSchema.parse(failed)).toEqual(failed);
  expect(sampleVerificationSchema.parse({ state: "verified" })).toEqual({ state: "verified" });
  expect(sampleVerificationSchema.parse({ state: "verified", source: "revert" })).toEqual({ state: "verified", source: "revert" });
  const verification = { state: "verified", source: "acceptance", isolation: "separated" };
  expect(sampleVerificationSchema.parse(verification)).toEqual(verification);

  const scene = await Bun.file(new URL("../fixtures/board-scene/relations/scene.json", import.meta.url)).json();
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
  const featureId = scene.map.features[0].featureId;
  const concern = { code: "acceptance_overridden", workItemId: "task", taskNumber: 1, failingCount: 2 };
  scene.map.features[0].concern = concern;
  scene.rail.features[0].concern = concern;
  scene.rail.branches[0].leaves[0].concern = concern;
  scene.graph.nodes[0].concern = concern;
  scene.rail.attention.push({
    ...concern, featureId, text: "Landed with a concern",
    intent: { code: "zoom_to_feature", params: { featureId }, enabled: true, disabledReason: null },
  });
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
});

test("coordinator acceptance inputs and outputs carry bounded files and private results", () => {
  const files = { "run.sh": "true", "fixtures/input.json": "{}" };
  for (const schema of [acceptanceFreezeInputSchema, acceptanceReviseInputSchema]) {
    expect(schema.shape.files.description).toContain("check?: behaviour|structure");
    expect(schema.shape.files.description).toContain('at least one "keep" test and all "keep" tests pass');
  }
  const bindings = { "private test": { featureId: "feature", sampleId: "sample" } };
  const target = { packageId: ref.packageId };
  const config = { image: "alpine:3.20", network: "none", setupCommands: [], cacheMounts: [], baseSha, isolation: "separated" };
  const freeze = { files, bindings, ...config };
  expect(acceptanceFreezeInputSchema.parse({ files })).toEqual({ files });
  expect(acceptanceFreezeInputSchema.parse(freeze)).toEqual(freeze);
  expect(acceptanceFreezeInputSchema.safeParse({ files: { ...files, "../secret": "bad" } }).success).toBe(false);
  expect(acceptanceFreezeInputSchema.safeParse({ files: { ...files, fixtures: "bad" } }).success).toBe(false);
  expect(acceptanceFreezeInputSchema.safeParse({ files: { other: "true" } }).success).toBe(false);
  expect(acceptanceFreezeOutputSchema.parse(ref)).toEqual(ref);
  expect(acceptanceStatusInputSchema.parse(target)).toEqual(target);
  const minimum = { ...ref, baseSha, isolation: config.isolation };
  expect(acceptanceStatusOutputSchema.parse(minimum)).toEqual(minimum);
  const status = {
    ...minimum, state: "rejected", stalled: true, step: "test",
    baseRuns: [{
      outcome: "pass", setupDurationMs: 5, testDurationMs: 9, scratchBytes: 14, exitCode: 0,
      tests: [{ test: "private test", item: "SC1", kind: "new", check: "structure", outcome: "pass", detail: "diagnostic" }],
    }],
    problems: [{ test: "private test", code: "new_passes_on_base" }],
  };
  expect(acceptanceStatusOutputSchema.parse(status)).toEqual(status);
  const interrupted = {
    ...minimum, state: "infra_error", infraError: "interrupted",
    baseRuns: [{ outcome: "infra_error", tests: [], infraError: "cancelled", setupDurationMs: 0, scratchBytes: 0 }],
  };
  expect(acceptanceStatusOutputSchema.parse(interrupted)).toEqual(interrupted);
  const revise = { ...target, files, reason: "Fix assertion" };
  expect(acceptanceReviseInputSchema.parse(revise)).toEqual(revise);
  expect(acceptanceReviseInputSchema.parse({ ...revise, bindings })).toEqual({ ...revise, bindings });
  expect(acceptanceReviseOutputSchema.parse({ ...ref, version: 2 })).toEqual({ ...ref, version: 2 });
  expect(acceptanceCancelInputSchema.parse(target)).toEqual(target);
  expect(acceptanceCancelInputSchema.parse({ ...target, version: 1 })).toEqual({ ...target, version: 1 });
  expect(acceptanceCancelOutputSchema.parse({ ...ref, cancelled: true })).toEqual({ ...ref, cancelled: true });
});
