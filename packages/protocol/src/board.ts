import { z } from "zod";
import { acceptanceCheckSchema, acceptanceIsolationSchema } from "./acceptance.js";
import { eventCursorSchema } from "./events.js";

export const layerSchema = z.enum(["fact", "inference", "hypothesis", "verdict", "intent"]);

// These object schemas strip legacy approval flags when parsing stored boards.
export const behaviourSchema = z.object({
  id: z.string(),
  text: z.string(),
  layer: layerSchema,
});

export const testIdentitySchema = z.object({
  file: z.string(),
  name: z.string(),
});

/**
 * A group of tests that one sample stands for: a file; a suite or class in it; or the tests of a file or suite whose own
 * names start with a prefix that ends at a separator. `file` is repository-relative, `suite` is a pytest class or the
 * enclosing suites joined with " > ".
 */
export const testGroupSchema = z.object({
  file: z.string().min(1),
  suite: z.string().min(1).optional(),
  prefix: z.string().min(1).optional(),
});

export const testCountsSchema = z.object({
  passed: z.int().nonnegative(), failed: z.int().nonnegative(), skipped: z.int().nonnegative(),
});

export const sampleSchema = behaviourSchema.extend({
  /** Instead of `test`, which wins if a stored sample has both. */
  covers: testGroupSchema.optional(),
  input: z.string().optional(),
  output: z.string().optional(),
  test: testIdentitySchema.extend({ bodyHash: z.string().optional() }).optional(),
  place: z.int().nonnegative().optional().catch(undefined),
});

export const featureScopeSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.enum(["planned", "partial", "deferred"]) }),
  z.strictObject({ state: z.literal("complete"), candidateSha: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/) }),
]);

export const featureSchema = z.object({
  scope: featureScopeSchema.optional(),
  id: z.string(),
  title: z.string(),
  summary: z.string().optional(),
  slot: z.object({ row: z.number(), col: z.number() }).optional(),
  branchId: z.string().optional(),
  shortName: z.string().optional(),
  place: z.int().nonnegative().optional(),
  paths: z.array(z.string()),
  behaviours: z.array(behaviourSchema),
  samples: z.array(sampleSchema),
});

export const UNSORTED_BRANCH_ID = "_unsorted";
export const SAMPLE_COLS = 24;
export const SAMPLES_PER_ROW = 2 * SAMPLE_COLS;
export const GRAPH_COLS = 5;
export const MAX_GRAPH_ROWS = 200;
export const graphCellSchema = z.object({
  col: z.int().min(0).max(GRAPH_COLS - 1),
  row: z.int().nonnegative(),
});
export type GraphCell = z.infer<typeof graphCellSchema>;
export type GraphPlaces = Record<string, GraphCell>;
const graphPlaceEntries = (places: GraphPlaces | undefined) => places && typeof places === "object" && !Array.isArray(places)
  ? Object.entries(places) : undefined;
const storedGraphCellSchema = graphCellSchema.extend({ row: graphCellSchema.shape.row.max(MAX_GRAPH_ROWS - 1) });
const storedGraphPlacesSchema = z.preprocess(
  graphPlaceEntries,
  z.array(z.tuple([z.string(), storedGraphCellSchema.optional().catch(undefined)]))
    .transform(entries => Object.fromEntries(entries.flatMap(([id, cell]) => cell ? [[id, cell] as const] : [])))
    .optional(),
);
const resolvedGraphPlacesSchema = z.preprocess(
  graphPlaceEntries, z.array(z.tuple([z.string(), graphCellSchema])).transform(entries => Object.fromEntries(entries)),
).optional();
export const branchSchema = z.object({ id: z.string(), name: z.string(), summary: z.string().optional() });
export const relationEvidenceSchema = z.object({ path: z.string(), quote: z.string() });
export const relationSchema = z.object({
  featureId: z.string(),
  reliesOn: z.string(),
  text: z.string(),
  evidence: z.array(relationEvidenceSchema),
});
export const relationViewSchema = relationSchema.extend({
  evidence: z.array(relationEvidenceSchema.extend({ found: z.boolean() })),
  verified: z.boolean(),
});
const storedSpanListSchema = z.array(z.int().positive().catch(0)).catch([]);
const rowSpansSchema = z.preprocess(
  (stored: Record<string, number[]> | undefined) => stored && typeof stored === "object" && !Array.isArray(stored)
    ? Object.entries(stored) : undefined,
  z.array(z.tuple([z.string(), storedSpanListSchema])).transform(entries => Object.fromEntries(entries)).optional(),
);
const treeFields = {
  trunk: z.string().optional(),
  language: z.string().optional(),
  branches: z.array(branchSchema).optional(),
  rowSpans: rowSpansSchema,
};

export const DEFAULT_TEST_TIMEOUT_SEC = 900;
export const MAX_JUNIT_REPORTS = 100;
export const MAX_JUNIT_DEPTH = 6;
export const MIN_TEST_TIMEOUT_SEC = 10;
export const MAX_TEST_TIMEOUT_SEC = 3600;

export const testTimeoutSecSchema = z.int().min(MIN_TEST_TIMEOUT_SEC).max(MAX_TEST_TIMEOUT_SEC);

export const boardSchema = z.object({
  version: z.literal(1),
  rev: z.number(),
  testCommand: z.string().optional(),
  testCwd: z.string().optional(),
  junitPath: z.string().optional(),
  testTimeoutSec: testTimeoutSecSchema.optional(),
  coverageIgnore: z.array(z.string()).optional(),
  ...treeFields,
  branches: treeFields.branches.unwrap().default([]),
  features: z.array(featureSchema),
  relations: z.array(relationSchema).optional(),
  graphPlaces: storedGraphPlacesSchema,
});

export const testResultFailureKindSchema = z.enum(["assertion", "error"]);
export type TestResultFailureKind = z.infer<typeof testResultFailureKindSchema>;

export const testResultSchema = testIdentitySchema.extend({
  caseName: z.string().optional(),
  /** The class of a Python test, which its name leaves out; "" for a module's own function. */
  suite: z.string().optional(),
  status: z.enum(["passed", "failed", "skipped"]),
  failureKind: testResultFailureKindSchema.optional(),
  message: z.string().optional(),
  durationMs: z.number().optional(),
}).refine(result => result.failureKind === undefined || result.status === "failed", {
  path: ["failureKind"],
  message: "Only failed test results can include a failure kind",
});

/** A named result that the report ties to no file. It is counted, but it is never evidence for a sample. */
export const unlocatedResultSchema = z.object({
  name: z.string(),
  /** The files that could own it. Empty when no source declares its name. */
  files: z.array(z.string()),
  suite: z.string().optional(),
  status: testResultSchema.shape.status,
  failureKind: testResultFailureKindSchema.optional(),
  message: z.string().optional(),
  /** Not a test: a Go package, named here, that failed outside its tests, such as one that didn't build. */
  packageFailure: z.literal(true).optional(),
});
export type UnlocatedResult = z.infer<typeof unlocatedResultSchema>;

export const reportProblemSchema = z.object({
  /** `unlocated` is decided when the Board is read, so runs and checks never store it. */
  kind: z.enum(["missing", "empty", "invalid", "unmatched", "unlocated"]), text: z.string(),
  omissions: z.array(z.enum(["count", "depth", "folder", "single", "entry", "xml"])).optional(),
});
export type ReportProblem = z.infer<typeof reportProblemSchema>;
export const checkHealthSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("not_set_up"), text: z.string() }),
  reportProblemSchema.extend({ state: z.literal("report_problem") }),
  z.object({ state: z.literal("runner_error"), text: z.string() }),
]);
export type CheckHealth = z.infer<typeof checkHealthSchema>;

const boardRunBaseSchema = z.object({
  reportProblem: reportProblemSchema.optional(),
  runnerError: z.boolean().optional(),
  id: z.string(),
  commit: z.string(),
  startedAt: z.string(),
  exitCode: z.number().nullable(),
  timedOut: z.boolean().optional(),
  timeoutSec: z.number().optional(),
  error: z.string().optional(),
  source: z.enum(["land", "verify"]).optional(),
});

const boardRunSummarySchema = boardRunBaseSchema.extend({
  resultCount: z.number(),
  /**
   * The whole run by outcome, results without a file included: they add up to `resultCount`. One result is one case, so
   * an expanded case or a subtest counts once. Absent from older servers.
   */
  counts: testCountsSchema.optional(),
  /**
   * The results of `counts` that no sample of any feature holds, so that linked and not linked are the run. A result that
   * only a deferred feature holds is linked, although `tests` below leaves deferred features out. A result without a file
   * is never linked. Absent from older servers.
   */
  unlinkedCount: z.int().nonnegative().optional(),
});

export const runningBoardRunSchema = z.object({
  id: z.string(),
  startedAt: z.string(),
});

export const runningBoardVerifySchema = runningBoardRunSchema.extend({
  featureId: z.string(),
  sampleId: z.string(),
  head: z.string(),
  baseSha: z.string(),
});

export const boardRunSchema = boardRunBaseSchema.extend({
  dirty: z.boolean(),
  dirtyFiles: z.array(z.string()).optional(),
  results: z.array(testResultSchema),
  unlocatedResults: z.array(unlocatedResultSchema).optional(),
});

export const sampleStatusSchema = z.enum(["failed", "passed_unfalsified", "stale", "untested", "passed_verified"]);

export const sampleVerificationSchema = z.object({
  state: z.enum(["verified", "unfalsified", "error", "missing", "declined", "changed_since"]),
  source: z.enum(["revert", "acceptance"]).optional(),
  isolation: acceptanceIsolationSchema.optional(),
  proofKind: acceptanceCheckSchema.optional(),
  commit: z.string().optional(),
  candidateSha: z.string().optional(),
  workItemId: z.string().optional(),
  reason: z.string().optional(),
});

export const falsificationCaseSchema = testIdentitySchema.extend({
  caseName: z.string().optional(),
  verdict: z.enum(["falsified", "unfalsified", "error", "missing"]),
});

export const falsificationSummarySchema = z.object({
  outcome: z.enum(["completed", "declined", "skipped", "error"]),
  reason: z.string().optional(),
  reasonCode: z.literal("auto_falsify_disabled").optional(),
  counts: z.object({
    falsified: z.int().nonnegative(), unfalsified: z.int().nonnegative(),
    error: z.int().nonnegative(), missing: z.int().nonnegative(),
  }),
  finishedAt: z.iso.datetime(),
  cases: z.array(falsificationCaseSchema).max(200),
});

const sampleStatusSnapshotSchema = z.object({
  featureId: z.string(),
  sampleId: z.string(),
  status: sampleStatusSchema,
});

export const boardStateSchema = z.object({
  runs: z.array(boardRunSchema),
  lastSeen: z.object({
    eventSeq: eventCursorSchema,
    commit: z.string(),
    ts: z.string(),
    sampleStatuses: z.array(sampleStatusSnapshotSchema).optional(),
  }).optional(),
});

/**
 * The open Tasks that name the feature of an agreed behaviour without a test. Present only if the feature has other
 * tests: then the behaviour is planned and counts in no state or number of the feature, its branch or the overview.
 */
export const plannedSampleSchema = z.object({
  tasks: z.array(z.object({ workItemId: z.string().min(1), taskNumber: z.int().positive() })).min(1),
});

export const sampleViewSchema = sampleSchema.extend({
  planned: plannedSampleSchema.optional(),
  status: sampleStatusSchema,
  reasons: z.array(z.string()),
  result: testResultSchema.optional(),
  /** The tests of the last run that this sample stands for. */
  tests: testCountsSchema.optional(),
  runCommit: z.string().optional(),
  verification: sampleVerificationSchema.optional(),
});

export const featureViewSchema = featureSchema.extend({
  unboundTests: z.array(testIdentitySchema).optional(),
  status: sampleStatusSchema,
  /** The tests of the last run behind this feature's samples, each counted once. */
  tests: testCountsSchema.optional(),
  changedSinceSeen: z.boolean(),
  active: z.boolean(),
  activeBy: z.array(z.object({ sessionId: z.string(), title: z.string() })).readonly().optional(),
  samples: z.array(sampleViewSchema),
});

export const boardSyncSchema = z.object({
  /** True only for a Board file in the branch commit, irrespective of local edits or checkout files. */
  branchHasBoard: z.boolean().optional(),
  state: z.enum(["in_sync", "pending", "diverged"]),
  branch: z.string(),
  refSha: z.string().optional(),
  pendingRevs: z.int().nonnegative().optional(),
  branchRev: z.int().nonnegative().optional(),
  refRev: z.int().nonnegative().optional(),
});
export type BoardSync = z.infer<typeof boardSyncSchema>;

export const boardViewSchema = z.object({
  boardSync: boardSyncSchema.optional(),
  head: z.string(),
  boardRev: z.number(),
  hasTestCommand: z.boolean().optional(),
  ...treeFields,
  features: z.array(featureViewSchema),
  relations: z.array(relationViewSchema).optional(),
  graphPlaces: resolvedGraphPlacesSchema,
  unlinked: z.object({ files: z.array(z.string()), commits: z.array(z.string()) }),
  coverageGap: z.object({ count: z.number(), paths: z.array(z.string()) }),
  sinceLastSeen: z.object({
    commits: z.array(z.object({ sha: z.string(), subject: z.string(), files: z.array(z.string()) })),
    changedFeatureIds: z.array(z.string()),
    sampleStatusChanges: z.array(sampleStatusSnapshotSchema.omit({ status: true }).extend({
      before: sampleStatusSchema,
      now: sampleStatusSchema,
    })).optional(),
  }).nullable(),
  lastRun: boardRunSummarySchema.optional(),
  unboundTests: z.array(testIdentitySchema).optional(),
  unscopedFailures: z.array(testIdentitySchema).optional(),
  runningRun: runningBoardRunSchema.optional(),
  runningVerify: runningBoardVerifySchema.optional(),
  /** Tests behind the features that aren't deferred, each counted once: in all and by branch ID. */
  tests: z.object({ all: testCountsSchema, branches: z.record(z.string(), testCountsSchema) }).optional(),
});

export type Layer = z.infer<typeof layerSchema>;
export type Behaviour = z.infer<typeof behaviourSchema>;
export type TestIdentity = z.infer<typeof testIdentitySchema>;
export type TestGroup = z.infer<typeof testGroupSchema>;
export type TestCounts = z.infer<typeof testCountsSchema>;
export type Sample = z.infer<typeof sampleSchema>;
export type Feature = z.infer<typeof featureSchema>;
export type Branch = z.infer<typeof branchSchema>;
export type Relation = z.infer<typeof relationSchema>;
export type RelationView = z.infer<typeof relationViewSchema>;
export type Board = z.input<typeof boardSchema>;
export type TestResult = z.infer<typeof testResultSchema>;
export type BoardRun = z.infer<typeof boardRunSchema>;
export type RunningBoardRun = z.infer<typeof runningBoardRunSchema>;
export type RunningBoardVerify = z.infer<typeof runningBoardVerifySchema>;
export type SampleVerification = z.infer<typeof sampleVerificationSchema>;
export type FalsificationCase = z.infer<typeof falsificationCaseSchema>;
export type FalsificationSummary = z.infer<typeof falsificationSummarySchema>;
export type BoardState = z.infer<typeof boardStateSchema>;
export type SampleStatus = z.infer<typeof sampleStatusSchema>;
export type PlannedSample = z.infer<typeof plannedSampleSchema>;
export type SampleView = z.infer<typeof sampleViewSchema>;
export type FeatureView = z.infer<typeof featureViewSchema>;
export type BoardView = z.infer<typeof boardViewSchema>;

/** Read only the first relation per ordered pair of distinct, live features. */
export function validBoardRelations<T extends Relation>(
  { features, relations }: { features: readonly Pick<Feature, "id">[]; relations?: readonly T[] },
): T[] {
  if (!relations?.length) return [];
  const ids = new Set(features.map(feature => feature.id));
  const seen = new Set<string>();
  return relations.filter(({ featureId, reliesOn }) => {
    if (featureId === reliesOn || !ids.has(featureId) || !ids.has(reliesOn)) return false;
    const pair = JSON.stringify([featureId, reliesOn]);
    if (seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });
}

/** Resolve legacy and incomplete positions without mutating or reordering the source features. */
export function placeBoardFeatures<T extends Feature>(
  features: readonly T[], branches: readonly Branch[] = [],
): (Omit<T, "slot" | "branchId" | "place"> & { branchId: string; place: number })[] {
  const knownBranches = new Set(branches.map(branch => branch.id));
  const placesByBranch = new Map<string, Set<number>>();
  const positioned = features.map(({ slot, branchId, place, ...feature }) => {
    const branch = branchId && knownBranches.has(branchId) ? branchId : UNSORTED_BRANCH_ID;
    const used = placesByBranch.get(branch) ?? new Set<number>();
    placesByBranch.set(branch, used);
    if (place !== undefined && !used.has(place)) used.add(place);
    else place = undefined;
    return { feature, slot, branchId: branch, place, used };
  });
  const unplaced = positioned.filter(entry => entry.place === undefined).sort((a, b) => {
    if (branches.length === 0 && (a.slot || b.slot)) {
      if (!a.slot || !b.slot) return a.slot ? -1 : 1;
      const order = a.slot.row - b.slot.row || a.slot.col - b.slot.col;
      if (order) return order;
    }
    return a.feature.id < b.feature.id ? -1 : a.feature.id > b.feature.id ? 1 : 0;
  });
  const next = new Map([...placesByBranch].map(([id, used]) =>
    [id, [...used].reduce((end, place) => Math.max(end, place + 1), 0)]));
  for (const entry of unplaced) {
    entry.place = next.get(entry.branchId)!;
    next.set(entry.branchId, entry.place + 1);
  }
  return positioned.map(({ feature, branchId, place }) => ({ ...feature, branchId, place: place! }));
}

/** Keep the first claim to each place and append unplaced samples in array order. */
export function placeBoardSamples<T extends Sample>(
  samples: readonly T[],
): (Omit<T, "place"> & { place: number })[] {
  const used = new Set<number>();
  let next = 0;
  const positioned = samples.map(sample => {
    const { place } = sample;
    if (place === undefined || !Number.isSafeInteger(place) || place < 0 || used.has(place)) {
      return { sample, place: undefined };
    }
    used.add(place);
    next = Math.max(next, place + 1);
    return { sample, place };
  });
  return positioned.map(({ sample, place }) => {
    const position = place ?? next++;
    if (!Number.isSafeInteger(position)) throw new RangeError("No sample places remain in the safe integer range");
    return { ...sample, place: position };
  });
}

/** Derive spans for positioned features and retain allocations left vacant by edits. */
export function resolveBoardRowSpans(
  { branches, features, rowSpans = {} }: Pick<Board, "branches" | "features" | "rowSpans">,
): Record<string, number[]> {
  const spansByBranch = new Map<string, number[]>();
  for (const id of [...(branches ?? []).map(branch => branch.id), UNSORTED_BRANCH_ID]) {
    const stored = Object.hasOwn(rowSpans, id) ? rowSpans[id] : undefined;
    const spans = (stored ?? []).map(span => Number.isSafeInteger(span) && span > 0 ? span : 0);
    // An invalid tail entry alone is not evidence that a row was allocated there.
    while (spans.at(-1) === 0) spans.pop();
    spansByBranch.set(id, spans);
  }
  for (const { branchId, place, samples } of features) {
    if (place === undefined) continue;
    const spans = spansByBranch.get(branchId ?? UNSORTED_BRANCH_ID) ?? spansByBranch.get(UNSORTED_BRANCH_ID)!;
    while (spans.length <= place) spans.push(1);
    const maxSamplePlace = samples.reduce((max, sample) => Math.max(max, sample.place ?? 0), 0);
    spans[place] = Math.max(spans[place], 1 + Math.floor(maxSamplePlace / SAMPLES_PER_ROW));
  }
  // Unsorted is always last, so nothing below it can move when its rows are released.
  const isUnsorted = ({ branchId }: Feature) => !branchId || branchId === UNSORTED_BRANCH_ID || !spansByBranch.has(branchId);
  if (!features.some(isUnsorted)) spansByBranch.set(UNSORTED_BRANCH_ID, []);
  return Object.fromEntries([...spansByBranch].map(([id, spans]) => [id, spans.map(span => span || 1)]));
}
