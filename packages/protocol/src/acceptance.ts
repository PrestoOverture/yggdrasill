import { z } from "zod";

const id = z.string().min(1);
const count = z.int().nonnegative();
const version = z.int().positive();

export const acceptancePackageStateSchema = z.enum(["checking", "frozen", "rejected", "infra_error"]);
export const acceptanceIsolationSchema = z.enum(["separated", "in-process"]);
export const acceptanceNetworkSchema = z.enum(["bridge", "none"]);
export const acceptanceRunOutcomeSchema = z.enum(["pass", "fail", "error", "infra_error"]);
export const acceptanceCheckSchema = z.enum(["behaviour", "structure"]);
export const acceptanceRunSummarySchema = z.object({
  outcome: acceptanceRunOutcomeSchema,
  counts: z.object({ pass: count, fail: count, error: count }),
});

export const acceptanceSummarySchema = z.object({
  packageId: id,
  version,
  state: acceptancePackageStateSchema,
  base: acceptanceRunSummarySchema.optional(),
  patch: acceptanceRunSummarySchema.optional(),
  merged: acceptanceRunSummarySchema.optional(),
  isolation: acceptanceIsolationSchema,
  overlapCount: count.optional(),
  packageExposed: z.boolean().optional(),
  stalled: z.boolean().optional(),
});

const containerPath = z.string().regex(/^\/(?:[^,/\u0000-\u001f]+\/)*[^,/\u0000-\u001f]+\/?$/);
export const acceptanceCacheMountSchema = z.strictObject({
  hostPath: z.string().startsWith("/"),
  containerPath,
});
export const acceptanceSettingsSchema = z.strictObject({
  image: z.string().regex(/^[^-\s\u0000][^\s\u0000]*$/).optional(),
  setupCommands: z.array(z.string().min(1)).optional(),
  network: acceptanceNetworkSchema.optional(),
  cacheMounts: z.array(acceptanceCacheMountSchema).optional(),
});

export const acceptanceResultDetailLimit = 1_000;
export const acceptanceTestResultSchema = z.object({
  test: z.string(),
  item: z.string().optional(),
  kind: z.enum(["new", "keep"]),
  check: acceptanceCheckSchema.optional(),
  outcome: z.enum(["pass", "fail", "error"]),
  detail: z.string().optional(),
}).refine(({ kind, check }) => kind === "new" || check !== "structure", {
  path: ["check"], message: 'Only "new" acceptance tests may use check: "structure"',
});

export const acceptanceRunStepSchema = z.enum([
  "disk", "snapshot", "container", "digest", "setup", "network_off", "test", "results", "cleanup",
]);

export const acceptanceRunReportSchema = z.object({
  outcome: acceptanceRunOutcomeSchema,
  tests: z.array(acceptanceTestResultSchema),
  infraError: z.string().min(1).optional(),
  setupDurationMs: count,
  testDurationMs: count.optional(),
  exitCode: z.int().nullable().optional(),
  scratchBytes: count,
});

export const acceptanceConcernSchema = z.object({
  code: z.literal("acceptance_overridden"),
  workItemId: id,
  taskNumber: z.int().positive(),
  failingCount: count,
});

const packageTarget = z.strictObject({ packageId: id });
const packageRef = packageTarget.extend({ version, state: acceptancePackageStateSchema });

export const MAX_ACCEPTANCE_FILES = 128;
export const MAX_ACCEPTANCE_FILE_BYTES = 4 * 1024 * 1024;
const packagePath = z.string().max(1024).refine(path =>
  !/[\\\u0000-\u001f\u007f]/.test(path) && path.split("/").every(part => part !== "" && part !== "." && part !== ".."),
"Expected a relative package file path");
const packageFileUpdates = z.record(packagePath, z.string()).superRefine((files, ctx) => {
  const paths = Object.keys(files);
  const utf8 = new TextEncoder();
  const bytes = Object.values(files).reduce((total, content) => total + utf8.encode(content).byteLength, 0);
  if (paths.length > MAX_ACCEPTANCE_FILES || bytes > MAX_ACCEPTANCE_FILE_BYTES) {
    ctx.addIssue({ code: "custom", message: "Acceptance package exceeds its file count or byte limit" });
  }
  for (const path of paths) {
    for (let split = path.lastIndexOf("/"); split > 0; split = path.lastIndexOf("/", split - 1)) {
      if (!Object.hasOwn(files, path.slice(0, split))) continue;
      ctx.addIssue({ code: "custom", path: [path], message: "A package file cannot also be a directory" });
      break;
    }
  }
});
const packageFiles = packageFileUpdates.refine(files => Object.hasOwn(files, "run.sh"), "Acceptance package needs run.sh");
const bindings = z.record(id, z.strictObject({ featureId: id, sampleId: id.optional() }));
const baseSha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
export const acceptanceCheckDescription = 'The optional field "check" defaults to "behaviour" and may be "structure" only for "new" tests that assert code structure. ' +
  'A sample mapped only to structural tests earns verification only when the candidate run includes at least one "keep" test and all "keep" tests pass.';
const filesDescription = "Package files as UTF-8 text keyed by relative path. run.sh at the root is the entry script; it must write " +
  "one JSON line per test to $YGG_OUT/results.jsonl: {test, kind: new|keep, check?: behaviour|structure, outcome: pass|fail|error, item?, detail?}. " +
  acceptanceCheckDescription;
const bindingsDescription = "Map a new test name to a Board featureId and optional sampleId. keep tests cannot be bound.";
export const acceptanceFreezeInputSchema = acceptanceSettingsSchema.extend({
  files: packageFiles.describe(filesDescription),
  baseSha: baseSha.optional().describe("Base commit for the two base checks. Defaults to the registered checkout's HEAD."),
  isolation: acceptanceIsolationSchema.optional()
    .describe("in-process (default) or separated: setup and /usr/local/bin/ygg-candidate commands run as an unprivileged user."),
  bindings: bindings.optional().describe(bindingsDescription),
  setupCommands: acceptanceSettingsSchema.shape.setupCommands
    .describe("Shell commands run with sh -ec in /work before run.sh. They may use the network unless network is none."),
  network: acceptanceSettingsSchema.shape.network
    .describe("Network during setup only. run.sh always runs with the external network off."),
});
export const acceptanceReadinessSchema = z.discriminatedUnion("ready", [
  z.object({ ready: z.literal(true) }),
  z.object({ ready: z.literal(false), reason: z.string().min(1) }),
]);
export type AcceptanceReadiness = z.infer<typeof acceptanceReadinessSchema>;
export const acceptanceFreezeOutputSchema = packageRef.extend({
  state: z.literal("checking"),
  readiness: acceptanceReadinessSchema.optional(),
});

export const acceptanceStatusInputSchema = packageTarget;
export const acceptanceStatusOutputSchema = packageRef.extend({
  activeVersion: version.optional(),
  retired: z.literal(true).optional(),
  baseSha,
  isolation: acceptanceIsolationSchema,
  step: acceptanceRunStepSchema.optional(),
  stalled: z.boolean().optional(),
  baseRuns: z.array(acceptanceRunReportSchema).max(2).optional(),
  problems: z.array(z.object({
    code: z.enum([
      "new_passes_on_base", "new_error_on_base", "keep_not_passing_on_base", "unstable", "test_set_changed", "no_new_tests",
      "binding_unknown_feature", "binding_unknown_sample", "binding_not_new_test",
    ]),
    test: z.string().optional(),
    featureId: id.optional(),
    sampleId: id.optional(),
  })).optional(),
  infraError: z.string().min(1).optional(),
});

export const acceptanceReviseInputSchema = packageTarget.extend({
  files: packageFileUpdates.optional().describe(filesDescription),
  reason: id,
  bindings: bindings.optional().describe(bindingsDescription),
  fromVersion: version.optional(),
  deleteFiles: z.array(packagePath).max(MAX_ACCEPTANCE_FILES).optional(),
}).superRefine(({ fromVersion, files, deleteFiles }, ctx) => {
  if (fromVersion === undefined) {
    if (!files || !Object.hasOwn(files, "run.sh")) {
      ctx.addIssue({ code: "custom", path: ["files"], message: "Acceptance package needs run.sh" });
    }
    if (deleteFiles !== undefined) {
      ctx.addIssue({ code: "custom", path: ["deleteFiles"], message: "Deleting files requires fromVersion" });
    }
  }
});
export const acceptanceReviseOutputSchema = acceptanceFreezeOutputSchema;

export const acceptanceCancelInputSchema = packageTarget.extend({ version: version.optional() });
export const acceptanceCancelOutputSchema = packageRef.extend({ cancelled: z.boolean() });

export const acceptanceRetireInputSchema = packageTarget;
export const acceptanceRetireOutputSchema = packageTarget.extend({ retired: z.literal(true) });

export type AcceptancePackageState = z.infer<typeof acceptancePackageStateSchema>;
export type AcceptanceIsolation = z.infer<typeof acceptanceIsolationSchema>;
export type AcceptanceSettings = z.infer<typeof acceptanceSettingsSchema>;
export type AcceptanceCacheMount = z.infer<typeof acceptanceCacheMountSchema>;
export type AcceptanceSummary = z.infer<typeof acceptanceSummarySchema>;
export type AcceptanceConcern = z.infer<typeof acceptanceConcernSchema>;
export type AcceptanceCheck = z.infer<typeof acceptanceCheckSchema>;
export type AcceptanceTestResult = z.infer<typeof acceptanceTestResultSchema>;
export type AcceptanceRunStep = z.infer<typeof acceptanceRunStepSchema>;
export type AcceptanceRunReport = z.infer<typeof acceptanceRunReportSchema>;
