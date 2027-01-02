import { z } from "zod";
import { acceptanceConcernSchema, type AcceptanceConcern } from "./acceptance.js";
import { boardPositionSchema, boardVerifyRequestSchema, commitBoardRequestSchema, resolveBoardRequestSchema } from "./api.js";
import {
  boardViewSchema, featureScopeSchema, checkHealthSchema, testIdentitySchema, graphCellSchema, GRAPH_COLS, layerSchema, placeBoardFeatures, placeBoardSamples,
  relationViewSchema, resolveBoardRowSpans, runningBoardVerifySchema, SAMPLES_PER_ROW, sampleStatusSchema, sampleVerificationSchema,
  MAX_JUNIT_DEPTH, MAX_JUNIT_REPORTS, testCountsSchema, testGroupSchema, testResultFailureKindSchema, testResultSchema,
  UNSORTED_BRANCH_ID, plannedSampleSchema, validBoardRelations,
  type Behaviour, type BoardView, type FeatureView, type ReportProblem, type SampleStatus, type SampleView, type TestCounts,
  type UnlocatedResult,
} from "./board.js";
import { resolveGraphPlaces } from "./board-graph-places.js";
import { MAX_SKIP_MESSAGE } from "./work-items.js";
import {
  boardM8IntentCodeSchema, boardM8MarkersSchema, boardM8RailFeatureFieldsSchema, boardSceneM8Schema, compileBoardSceneM8,
  type BoardM8Snapshot, type BoardSceneM8,
} from "./board-m8.js";
import {
  compareGraphEdges, GRAPH_CELL_H, GRAPH_CELL_W, GRAPH_NODE_H, GRAPH_NODE_W, routeGraphEdges,
} from "./board-graph-routes.js";

const rectSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const pointSchema = z.object({ x: z.number(), y: z.number() });
const segmentSchema = z.object({ from: pointSchema, to: pointSchema });
const statusTokenSchema = z.object({
  code: sampleStatusSchema,
  text: z.string(),
});
const layerTokenSchema = z.object({ code: layerSchema, text: z.string().nullable() });
const reasonTokenSchema = z.object({ code: z.string(), text: z.string() });
const salienceSchema = z.enum(["urgent", "active", "changed", "needs_you", "normal", "quiet"]);
const sessionSchema = z.object({ sessionId: z.string(), title: z.string() });
const lastRunSchema = boardViewSchema.shape.lastRun.unwrap().extend({ text: z.string() });
const commitSchema = z.object({ sha: z.string(), subject: z.string() });

const intentAvailability = z.union([
  z.object({ enabled: z.literal(true), disabledReason: z.null() }),
  z.object({ enabled: z.literal(false), disabledReason: z.string() }),
]);
const featureParams = z.object({ featureId: z.string() });
const branchParams = boardPositionSchema.pick({ branchId: true });
const sampleParams = featureParams.extend({ sampleId: z.string() });
const featureWriteParams = featureParams.extend({ expectedRev: z.number() });

const sceneControlCodeSchema = z.discriminatedUnion("code", [
  z.object({ code: z.enum(["zoom_to_map", "zoom_out", "run_tests", "mark_seen"]) }),
  z.object({ code: z.literal("zoom_to_branch"), params: branchParams }),
  z.object({ code: z.literal("zoom_to_feature"), params: featureParams }),
  z.object({ code: z.literal("zoom_to_sample"), params: sampleParams }),
  z.object({ code: z.literal("set_lens"), params: z.object({ lens: z.enum(["all", "attention"]) }) }),
  z.object({ code: z.literal("set_view"), params: z.object({ view: z.enum(["tree", "graph"]) }) }),
  z.object({ code: z.literal("rearrange_graph"), params: featureWriteParams.pick({ expectedRev: true }) }),
  z.object({ code: z.literal("draft_board"), params: z.object({ profileId: z.string().optional() }) }),
  z.object({ code: z.literal("move_feature"), params: featureWriteParams.extend(boardPositionSchema.shape) }),
  z.object({ code: z.literal("ask_agent"), params: z.object({ anchor: sampleParams.partial({ sampleId: true }) }) }),
]);
const verifySampleCodeSchema = z.object({
  code: z.literal("verify_sample"), params: boardVerifyRequestSchema.omit({ baseSha: true }),
});
const sceneControlIntentSchema = sceneControlCodeSchema.and(intentAvailability);
const verifySampleIntentSchema = verifySampleCodeSchema.and(intentAvailability);
const boardSyncCodeSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("commit_board"), params: commitBoardRequestSchema }),
  z.object({ code: z.literal("keep_board"), params: resolveBoardRequestSchema.extend({ choice: z.literal("keep_board") }) }),
  z.object({ code: z.literal("use_branch"), params: resolveBoardRequestSchema.extend({ choice: z.literal("use_branch") }) }),
]);
export const boardSyncIntentSchema = boardSyncCodeSchema.and(intentAvailability);
export type BoardSyncIntent = z.infer<typeof boardSyncIntentSchema>;

export const boardIntentSchema = z.discriminatedUnion("code", [
  sceneControlCodeSchema, verifySampleCodeSchema, boardM8IntentCodeSchema, boardSyncCodeSchema,
]).and(intentAvailability);

const intentsSchema = z.array(sceneControlIntentSchema);
const intentLinkSchema = z.object({ text: z.string(), intent: sceneControlIntentSchema });
const attentionItemSchema = z.discriminatedUnion("code", [
  intentLinkSchema.extend({ code: z.literal("failed") }),
  intentLinkSchema.extend({ ...acceptanceConcernSchema.shape, featureId: z.string().min(1) }),
  intentLinkSchema.extend({ code: z.literal("pending_decision"), cardId: z.string().min(1), featureIds: z.array(z.string()) }),
  intentLinkSchema.extend({ code: z.literal("active"), sessions: z.array(sessionSchema) }),
  intentLinkSchema.extend({ code: z.literal("changed_since_seen"), commitCount: z.number() }),
]);
const signalSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("failed_since_seen"), text: z.string() }),
  z.object({ code: z.literal("active"), text: z.string(), sessions: z.array(sessionSchema) }),
  z.object({ code: z.literal("changed_since_seen"), text: z.string(), commitCount: z.number() }),
]);
const sampleCountsSchema = z.object({
  failed: z.number(), stale: z.number(), untested: z.number(), passed_unfalsified: z.number(),
  passed_verified: z.number().optional(),
});
const itemSchema = z.object({
  id: z.string(), text: z.string(), layer: layerTokenSchema,
});
/** Set on an agreed behaviour that comes with an open Task. Its status stays "untested" and counts nowhere. */
const plannedTokenSchema = plannedSampleSchema.extend({ text: z.string() });
const sampleSceneFields = itemSchema.extend({
  input: z.string().optional(), output: z.string().optional(), status: statusTokenSchema,
  reasons: z.array(reasonTokenSchema),
  /** Present when the sample stands for a group of tests. */
  covers: testGroupSchema.optional(),
  /** Tests of the last run behind the sample. */
  tests: testCountsSchema.optional(),
  planned: plannedTokenSchema.optional(),
});
/**
 * The numbers beside a state: the last run's tests, the samples that have no test, and both as one line in the Board's
 * language. Each is absent when there is nothing to count.
 */
const tallyFields = {
  tests: testCountsSchema.optional(), withoutTest: z.int().positive().optional(), tally: z.string().optional(),
};
const sampleDetailSchema = sampleSceneFields.extend({ summary: z.string().nullable(), intents: intentsSchema });
const countAndItems = <T extends z.ZodType>(item: T) => z.object({
  count: z.number(), visibleCount: z.number(), items: z.array(item),
});
const railRelationSchema = featureParams.extend({
  name: z.string(), status: statusTokenSchema, text: z.string(), verified: z.boolean(),
  recheck: z.string().nullable(), evidence: relationViewSchema.shape.evidence, intent: sceneControlIntentSchema,
});
const featureDetailSchema = z.object({
  scope: featureScopeSchema.optional(),
  unboundTests: z.array(testIdentitySchema).optional(),
  featureId: z.string(), title: z.string(), status: statusTokenSchema, statusSentence: z.string(), intents: intentsSchema,
  branch: intentLinkSchema,
  summary: z.string().nullable(),
  sampleCounts: sampleCountsSchema,
  ...tallyFields,
  primaryReason: reasonTokenSchema.nullable(),
  concern: acceptanceConcernSchema.optional(),
  sinceLastSeen: z.object({
    commits: z.array(commitSchema).max(5), remainingCommits: z.number(),
    sampleStatusChanges: z.array(z.object({
      sampleId: z.string(), text: z.string(), before: statusTokenSchema, now: statusTokenSchema,
      intent: sceneControlIntentSchema,
    })),
  }).nullable(),
  workingNow: z.array(sessionSchema),
  relations: z.object({ checkNext: countAndItems(railRelationSchema), dependsOn: countAndItems(railRelationSchema) }),
  behaviours: countAndItems(itemSchema),
  samples: countAndItems(sampleDetailSchema),
  paths: countAndItems(z.string()),
  ...boardM8RailFeatureFieldsSchema.shape,
});

const branchContentSchema = branchParams.extend({
  name: z.string(), statusLine: z.string(), status: statusTokenSchema, ...tallyFields,
});
const leafContentSchema = featureParams.extend({
  scope: featureScopeSchema.optional(),
  name: z.string(), status: statusTokenSchema, concern: acceptanceConcernSchema.optional(), ...tallyFields,
});
const nodeSchema = z.object({ rect: rectSchema, status: statusTokenSchema, salience: salienceSchema, intents: intentsSchema });
const mapSampleSchema = z.object({
  sampleId: z.string(), place: z.int().nonnegative(), point: pointSchema,
  status: statusTokenSchema, salience: salienceSchema, intents: intentsSchema,
  planned: plannedTokenSchema.optional(),
});
const mapEdgeSchema = z.discriminatedUnion("kind", [
  branchParams.extend({ kind: z.literal("trunk_branch") }),
  branchParams.extend({ kind: z.literal("branch_feature"), featureId: z.string() }),
]).and(segmentSchema.extend({
  weightClass: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  status: statusTokenSchema, salience: salienceSchema,
}));
const graphSchema = z.object({
  bounds: rectSchema,
  nodes: z.array(featureParams.extend({
    cell: graphCellSchema, rect: rectSchema, branchName: z.string(), checkNext: z.boolean(),
    concern: acceptanceConcernSchema.optional(),
    markers: boardM8MarkersSchema.optional(),
  })),
  edges: z.array(z.object({
    from: z.string(), to: z.string(), points: z.array(pointSchema).min(2),
    overview: z.boolean(), verified: z.boolean(), checkNext: z.boolean(), text: z.string(),
  })),
  empty: z.object({ text: z.string() }).nullable(),
  intents: intentsSchema,
});

export const MAX_SCENE_UNMAPPED_FILES = 50;

export const boardSceneSchema = z.object({
  version: z.literal(4),
  language: z.enum(["zh", "en"]).optional(),
  hud: z.object({
    boardSync: boardViewSchema.shape.boardSync,
    boardSyncIntents: z.array(boardSyncIntentSchema).optional(),
    checkHealth: checkHealthSchema.optional(),
    verifiedReason: z.string().optional(),
    unboundTests: z.array(testIdentitySchema).optional(),
    unscopedFailures: z.array(testIdentitySchema).optional(),
    counts: z.object({
      failed: z.number(), stale: z.number(), untested: z.number(),
      passed: z.number(), changed: z.number(), active: z.number(),
      passed_verified: z.number().optional(), passed_unfalsified: z.number().optional(),
      /** Features that were put off. They are in no other count, so with them the counts add up to the map. */
      deferred: z.number().optional(),
    }),
    /** As beside a feature, for all features that aren't deferred. */
    ...tallyFields,
    head: z.string(), lastRun: lastRunSchema.nullable(), running: z.boolean(),
    runningVerify: runningBoardVerifySchema.optional(),
    /** How many tracked files belong to no feature, and the first of their paths. */
    coverageGap: z.number(), unmappedFiles: z.array(z.string()).optional(), intents: intentsSchema,
  }),
  map: z.object({
    trunk: z.string(),
    trunkNode: nodeSchema,
    bounds: rectSchema,
    freePlaces: z.array(boardPositionSchema.extend({ rect: rectSchema })),
    branches: z.array(branchContentSchema.extend({ ...nodeSchema.shape, sampleCount: z.int().nonnegative() })),
    features: z.array(leafContentSchema.extend({
      ...boardPositionSchema.shape, ...nodeSchema.shape, signal: signalSchema.nullable(),
      sampleCount: z.int().nonnegative(), twigs: z.array(segmentSchema), samples: z.array(mapSampleSchema),
      markers: boardM8MarkersSchema.optional(),
    })),
    edges: z.array(mapEdgeSchema),
    intents: intentsSchema,
  }),
  graph: graphSchema,
  rail: z.object({
    attention: z.array(attentionItemSchema),
    empty: z.object({ text: z.string(), lastRunLine: z.string() }).nullable(),
    branches: z.array(branchContentSchema.extend({
      summary: z.string().nullable(),
      leaves: z.array(leafContentSchema.extend({ line: z.string().nullable(), intent: sceneControlIntentSchema })),
      intents: intentsSchema,
    })),
    titles: z.object({
      attention: z.string(), sinceLastSeen: z.string(), workingNow: z.string(),
      checkNext: z.string(), dependsOn: z.string(),
      behaviours: z.string(), samples: z.string(), paths: z.string(),
    }),
    features: z.array(featureDetailSchema),
  }),
  m8: boardSceneM8Schema.optional(),
});

export const MAX_SAMPLE_GROUP_TESTS = 100;

export const boardSampleSceneSchema = sampleSceneFields.extend({
  version: z.literal(1),
  featureId: z.string(),
  language: z.string().optional(),
  /** Public tests behind this group's counts, with suite-qualified names. Failures first, then skips, then passes. */
  groupTests: z.object({
    items: z.array(z.object({
      name: z.string(), status: testResultSchema.shape.status,
      /** Why a skipped test was skipped, if the report says. */
      message: z.string().max(MAX_SKIP_MESSAGE).optional(),
    })).max(MAX_SAMPLE_GROUP_TESTS),
    remaining: z.int().nonnegative(),
  }).optional(),
  boundBy: z.string().nullable(),
  failureMessage: z.string().nullable(),
  failureKind: testResultFailureKindSchema.optional(),
  verification: sampleVerificationSchema.extend({ text: z.string().optional() }).optional(),
  runningVerify: runningBoardVerifySchema.optional(),
  verifyIntent: verifySampleIntentSchema.optional(),
  frozenBindingRev: z.int().nonnegative().optional(),
  source: z.discriminatedUnion("code", [
    z.object({
      code: z.literal("found"), file: z.string(), startLine: z.int().positive(), endLine: z.int().positive(),
      commit: z.string(), text: z.string(),
    }),
    z.object({ code: z.literal("not_found"), text: z.string() }),
  ]),
  history: z.array(z.object({
    commit: z.string(), startedAt: z.string(),
    result: z.object({
      code: testResultSchema.shape.status, text: z.string(), failureKind: testResultFailureKindSchema.optional(),
    }),
    durationMs: z.number().nullable(),
  })).max(5),
  intents: intentsSchema,
});

/** Intents for shared scene controls. L2 supplies its Verify action through verifyIntent. */
export type BoardIntent = z.infer<typeof sceneControlIntentSchema>;
export type BoardScene = z.infer<typeof boardSceneSchema>;
export type BoardSampleScene = z.infer<typeof boardSampleSceneSchema>;
type Signal = z.infer<typeof signalSchema>;
type AttentionItem = z.infer<typeof attentionItemSchema>;
type FeatureDetail = z.infer<typeof featureDetailSchema>;
type FeatureDetailDraft = Omit<FeatureDetail, "relations">;
type RailRelation = z.infer<typeof railRelationSchema>;
type SceneCommit = z.infer<typeof commitSchema>;

export type BoardSceneOptions = {
  hasTestCommand?: boolean;
  /** Git pathspec matches, keyed by feature ID. The view alone supports literal path and directory mappings. */
  commitShasByFeature?: ReadonlyMap<string, readonly string[]>;
  acceptanceConcerns?: ReadonlyMap<string, { concern: AcceptanceConcern; unseen: boolean }>;
  /** M12 Board mode. Without it the scene has no M8 section and is unchanged. */
  m8?: BoardM8Snapshot;
};

type Tally = Partial<TestCounts> & { withoutTest?: number };

const TEXT = {
  en: {
    status: {
      failed: "failed", stale: "stale", untested: "untested",
      passed_unfalsified: "passed · unverified", passed_verified: "passed · verified",
    },
    layer: { intent: null, fact: "fact", inference: null, hypothesis: "unverified", verdict: "decided by human" },
    reasons: {
      test_changed_since_binding: "The test changed after it was bound.",
      test_changed_since_run: "The test changed after it ran.",
      feature_code_changed_since_run: "The feature code changed after the test ran.",
      run_had_uncommitted_changes: "The test run included uncommitted changes.",
      no_test_bound: "No test is bound to this sample.",
      not_in_last_run: "The test was absent from the last run.",
      result_not_located: "The test ran, but its result can't be tied to this file.",
      skipped: "The test was skipped.",
      no_run_yet: "The tests have not run yet.",
    },
    titles: {
      attention: "Needs your attention", sinceLastSeen: "Since you last looked", workingNow: "Working now",
      checkNext: "Check next", dependsOn: "Depends on",
      behaviours: "Expected behaviours", samples: "Samples", paths: "Paths",
    },
    sampleScene: {
      sourceMissing: "Source not found.", bindingAuthor: "Binding author unknown.",
      groupSource: "This sample stands for a group of tests.",
      result: { passed: "passed", failed: "failed", skipped: "skipped" },
      structureProof: (sha: string) => `Acceptance (structure) @${sha.slice(0, 7)}`,
    },
    reportProblems: {
      missing: "The check did not write a fresh JUnit report.",
      empty: "The JUnit report contains no test cases.",
      invalid: "The JUnit report could not be read as valid XML test results.",
      unmatched: "No JUnit test case matched a Board sample. Check file paths, names and bindings.",
    },
    omissions: {
      count: `JUnit reports beyond the ${MAX_JUNIT_REPORTS}-file limit were omitted.`,
      depth: `JUnit folders beyond the depth limit of ${MAX_JUNIT_DEPTH} were omitted.`,
      folder: "The JUnit reports folder was removed or replaced.",
      single: "The report at YGG_JUNIT_PATH was unreadable.",
      entry: "An entry in YGG_JUNIT_DIR was unreadable.",
      xml: "A JUnit report was empty or invalid.",
    },
    unlocated: {
      test: (name: string, files: string, failed: number, total: number) =>
        `${name}${files && ` (${files})`}${!failed ? "" : total === 1 ? ", failed" : `, ${failed} of ${total} failed`}`,
      list: (tests: string[], more: number) => `${tests.join("; ")}${more ? `; and ${more} more` : ""}`,
      repeated: (tests: string, count: number) =>
        `Node's report doesn't say which file ${count === 1 ? "this test is" : "these tests are"} in, and more than one fits: ${tests}. ` +
        "Use different names, put each file's tests in its own describe, or use Node 24.12 or later.",
      undeclared: (tests: string, count: number) =>
        `The report doesn't say which file ${count === 1 ? "this test is" : "these tests are"} in: ${tests}. ` +
        "Use a report that names the file. Node's does from version 24.12.",
      packages: (names: string, count: number) =>
        `${count === 1 ? "This package" : "These packages"} failed outside the tests, for example to build: ${names}.`,
    },
    reasonUnavailable: "The reason is unavailable.",
    unsorted: "Unsorted",
    featureCount: (count: number) => `${count} ${count === 1 ? "feature" : "features"}`,
    statusCount: (count: number, status: SampleStatus) =>
      `${count} ${status === "passed_verified" ? "verified" : status === "passed_unfalsified" ? "unverified" : status}`,
    passedCount: (count: number) => `${count} passed`,
    verifiedCount: (count: number) => `${count} verified`,
    noSamples: "No samples yet.",
    skippedTests: (count: number) => `${count} ${count === 1 ? "test" : "tests"} skipped`,
    planned: (numbers: number[]) => `Planned · ${numbers.map(number => `Task #${number}`).join(", ")}`,
    tally: ({ withoutTest, failed, passed, skipped }: Tally) => [
      withoutTest && `${withoutTest} without a test`, failed && `${failed} failed`,
      passed && `${passed} passed`, skipped && `${skipped} skipped`,
    ].filter(Boolean).join(" · "),
    statusSentence: (count: number, total: number, status: SampleStatus, explanation?: string) => {
      const phrase = status === "passed_unfalsified" ? "passed without independent acceptance proof"
        : status === "passed_verified" ? "passed and earned verification"
        : status === "failed" ? "failed" : `${count === 1 ? "is" : "are"} ${status}`;
      const subject = `${count} of ${total} ${total === 1 ? "sample" : "samples"} ${phrase}`;
      return explanation ? `${subject}: ${explanation[0].toLowerCase()}${explanation.slice(1)}` : `${subject}.`;
    },
    lastRun: (run: NonNullable<BoardView["lastRun"]>) => {
      const results = `${run.resultCount} ${run.resultCount === 1 ? "result" : "results"}`;
      const outcome = run.timedOut
        ? `timed out${run.timeoutSec === undefined ? "" : ` after ${run.timeoutSec} s`}`
        : run.exitCode ? `failed (exit ${run.exitCode})`
          : run.error ? "failed" : run.exitCode === null ? "did not finish" : "completed";
      return `Last run ${outcome} · ${run.commit.slice(0, 7)} · ${run.startedAt} · ${results}`;
    },
    commits: (count: number) => `+${count} ${count === 1 ? "commit" : "commits"}`,
    changed: "Changed since you last looked",
    failedSinceSeen: "Failed since you last looked",
    testFailed: "The test failed.",
    testsRunning: "Tests are already running.",
    verifyRunning: "Board verification is already running.",
    noTestCommand: "No test command is configured.",
    noCommit: "There is no project commit to mark.",
    nothingNeedsYou: "No decisions pending",
    noRuns: "No test runs yet.",
    noRelations: "There are no relations on this board yet.",
    recheckRelation: "This relation needs rechecking.",
  },
  zh: {
    status: { failed: "失败", stale: "已过期", untested: "没测", passed_unfalsified: "通过 · 未验证", passed_verified: "通过 · 已验证" },
    layer: { intent: null, fact: "事实", inference: null, hypothesis: "待验证", verdict: "由人裁决" },
    reasons: {
      test_changed_since_binding: "测试在绑定后发生了变化。",
      test_changed_since_run: "测试在运行后发生了变化。",
      feature_code_changed_since_run: "功能代码在测试运行后发生了变化。",
      run_had_uncommitted_changes: "测试运行时有未提交的更改。",
      no_test_bound: "此样例尚未绑定测试。",
      not_in_last_run: "上次运行未包含此测试。",
      result_not_located: "测试运行了，但无法确定结果属于哪个文件。",
      skipped: "此测试被跳过了。",
      no_run_yet: "尚未运行测试。",
    },
    titles: {
      attention: "需要关注", sinceLastSeen: "自上次查看以来", workingNow: "正在处理",
      checkNext: "接下来检查", dependsOn: "依赖于",
      behaviours: "预期行为", samples: "样例", paths: "路径",
    },
    sampleScene: {
      sourceMissing: "未找到测试源码。", bindingAuthor: "绑定者未知。",
      groupSource: "此样例代表一组测试。",
      result: { passed: "通过", failed: "失败", skipped: "跳过" },
      structureProof: (sha: string) => `验收（结构）@${sha.slice(0, 7)}`,
    },
    reportProblems: {
      missing: "检查没有写出新的 JUnit 报告。",
      empty: "JUnit 报告里没有测试用例。",
      invalid: "JUnit 报告不是有效的 XML 测试结果，无法读取。",
      unmatched: "JUnit 报告里没有测试用例对得上看板样例。请检查文件路径、名称和绑定。",
    },
    omissions: {
      count: `JUnit 报告超过 ${MAX_JUNIT_REPORTS} 个，超出的文件未读取。`,
      depth: `JUnit 报告目录超过 ${MAX_JUNIT_DEPTH} 层，更深的目录未读取。`,
      folder: "JUnit 报告目录已被移除或替换。",
      single: "无法读取 YGG_JUNIT_PATH 指定的报告。",
      entry: "无法读取 YGG_JUNIT_DIR 中的文件或目录。",
      xml: "有 JUnit 报告为空或无效。",
    },
    unlocated: {
      test: (name: string, files: string, failed: number, total: number) =>
        `${name}${files && `（${files}）`}${!failed ? "" : total === 1 ? "，失败" : `，${total} 个结果中 ${failed} 个失败`}`,
      list: (tests: string[], more: number) => `${tests.join("；")}${more ? `；还有 ${more} 个` : ""}`,
      repeated: (tests: string) =>
        `Node 的报告没有写明测试在哪个文件，而符合的文件不止一个：${tests}。` +
        "请改用不同的名称，把每个文件的测试放进各自的 describe，或使用 Node 24.12 及以上版本。",
      undeclared: (tests: string) =>
        `报告没有写明测试在哪个文件：${tests}。请使用写明文件的报告，Node 从 24.12 版起会写明。`,
      packages: (names: string) => `这些包在测试之外失败了，比如无法编译：${names}。`,
    },
    reasonUnavailable: "原因未知。",
    unsorted: "未分类",
    featureCount: (count: number) => `${count} 项`,
    statusCount: (count: number, status: SampleStatus) =>
      `${count} 项${({ failed: "失败", stale: "已过期", untested: "没测", passed_unfalsified: "通过但无独立验收证明", passed_verified: "已验证" })[status]}`,
    passedCount: (count: number) => `${count} 个样例通过`,
    verifiedCount: (count: number) => `${count} 个样例有独立验收证明`,
    noSamples: "暂无样例。",
    skippedTests: (count: number) => `${count} 项测试跳过`,
    planned: (numbers: number[]) => `计划中 · ${numbers.map(number => `任务 #${number}`).join("、")}`,
    tally: ({ withoutTest, failed, passed, skipped }: Tally) => [
      withoutTest && `${withoutTest} 项没有测试`, failed && `${failed} 项失败`,
      passed && `${passed} 项通过`, skipped && `${skipped} 项跳过`,
    ].filter(Boolean).join(" · "),
    statusSentence: (count: number, total: number, status: SampleStatus, explanation?: string) => {
      const outcome = ({ failed: "失败", stale: "已过期", untested: "没测", passed_unfalsified: "通过但无独立验收证明", passed_verified: "通过且已验证" })[status];
      return `${total} 个样例中有 ${count} 个${outcome}${explanation ? `：${explanation}` : "。"}`;
    },
    lastRun: (run: NonNullable<BoardView["lastRun"]>) => {
      const outcome = run.timedOut
        ? run.timeoutSec === undefined ? "超时" : `在 ${run.timeoutSec} 秒后超时`
        : run.exitCode ? `失败（退出码 ${run.exitCode}）`
          : run.error ? "失败" : run.exitCode === null ? "未完成" : "已完成";
      return `上次运行${outcome} · ${run.commit.slice(0, 7)} · ${run.startedAt} · ${run.resultCount} 条结果`;
    },
    commits: (count: number) => `+${count} 次提交`,
    changed: "上次查看后有更改",
    failedSinceSeen: "上次查看后失败",
    testFailed: "测试失败。",
    testsRunning: "测试正在运行。",
    verifyRunning: "看板验证正在运行。",
    noTestCommand: "未配置测试命令。",
    noCommit: "项目暂无可标记的提交。",
    nothingNeedsYou: "暂无待决定事项",
    noRuns: "尚无测试运行记录。",
    noRelations: "此看板暂无功能关系。",
    recheckRelation: "此关系需要重新核查。",
  },
};

type SceneText = typeof TEXT.en;

function sceneLanguage(language?: string): keyof typeof TEXT {
  return /^zh(?:-|$)/i.test(language ?? "") ? "zh" : "en";
}

function sceneText(language?: string): SceneText {
  return TEXT[sceneLanguage(language)];
}

export function boardSampleSceneText(language?: string) {
  return sceneText(language).sampleScene;
}

const MAX_UNLOCATED_SHOWN = 3;

function unlocatedText(results: readonly UnlocatedResult[], text: SceneText["unlocated"]) {
  const tests = new Map<string, { name: string; files: string[]; failed: number; total: number }>();
  const packages = [...new Set(results.filter(result => result.packageFailure).map(result => result.name))];
  for (const { name, files, status } of results.filter(result => !result.packageFailure)) {
    const key = JSON.stringify([name, files]);
    const test = tests.get(key) ?? { name, files, failed: 0, total: 0 };
    test.total++;
    if (status === "failed") test.failed++;
    tests.set(key, test);
  }
  const failedFirst = [...tests.values()].sort((a, b) => Number(b.failed > 0) - Number(a.failed > 0));
  const shorten = (name: string) => JSON.stringify(name.length > 120 ? `${name.slice(0, 120)}…` : name);
  const describe = (group: typeof failedFirst, sentence: (tests: string, count: number) => string) => {
    if (!group.length) return [];
    const shown = group.slice(0, MAX_UNLOCATED_SHOWN).map(({ name, files, failed, total }) => text.test(shorten(name),
      files.slice(0, MAX_UNLOCATED_SHOWN).join(", ") + (files.length > MAX_UNLOCATED_SHOWN ? ", …" : ""), failed, total));
    return [sentence(text.list(shown, group.length - shown.length), group.length)];
  };
  return [
    ...(packages.length ? [text.packages(text.list(packages.slice(0, MAX_UNLOCATED_SHOWN).map(shorten),
      Math.max(0, packages.length - MAX_UNLOCATED_SHOWN)), packages.length)] : []),
    ...describe(failedFirst.filter(test => test.files.length), text.repeated),
    ...describe(failedFirst.filter(test => !test.files.length), text.undeclared),
  ].join(" ");
}

export function incompleteReports(omissions: NonNullable<ReportProblem["omissions"]>, language?: string): ReportProblem {
  const text = sceneText(language).omissions;
  return { kind: "invalid", omissions, text: omissions.map(reason => text[reason]).join(" ") };
}

/** `unlocated` holds the results the text should name. Only the kinds about matching use it. */
export function reportProblem(kind: ReportProblem["kind"], language?: string, unlocated: readonly UnlocatedResult[] = []): ReportProblem {
  const text = sceneText(language);
  const named = kind === "unmatched" || kind === "unlocated" ? unlocatedText(unlocated, text.unlocated) : "";
  return { kind, text: [kind === "unlocated" ? "" : text.reportProblems[kind], named].filter(Boolean).join(" ") };
}

function statusToken(code: SampleStatus, text: SceneText) {
  return { code, text: text.status[code] };
}

function reasons(sample: SampleView, text: SceneText) {
  const table: Readonly<Record<string, string>> = text.reasons;
  return sample.reasons.map(code => ({ code, text: Object.hasOwn(table, code) ? table[code] : text.reasonUnavailable }));
}

function itemFields(item: Behaviour, text: SceneText) {
  return { id: item.id, text: item.text, layer: { code: item.layer, text: text.layer[item.layer] } };
}

export function boardSampleSceneFields(sample: SampleView, language?: string): z.infer<typeof sampleSceneFields> {
  return sampleFields(sample, sceneText(language));
}

function sampleFields(sample: SampleView, text: SceneText) {
  return {
    ...itemFields(sample, text),
    ...(sample.input !== undefined && { input: sample.input }),
    ...(sample.output !== undefined && { output: sample.output }),
    status: statusToken(sample.status, text), reasons: reasons(sample, text),
    ...(sample.covers && !sample.test && { covers: sample.covers }),
    ...(sample.tests && { tests: sample.tests }),
    ...(sample.planned && { planned: {
      ...sample.planned, text: text.planned(sample.planned.tasks.map(task => task.taskNumber)),
    } }),
  };
}

function sumTests(counts: readonly (TestCounts | undefined)[]): TestCounts | undefined {
  let sum: TestCounts | undefined;
  for (const tests of counts) {
    if (!tests) continue;
    sum ??= { passed: 0, failed: 0, skipped: 0 };
    sum.passed += tests.passed;
    sum.failed += tests.failed;
    sum.skipped += tests.skipped;
  }
  return sum;
}

function tallyOf(tests: TestCounts | undefined, withoutTest: number, text: SceneText) {
  const tally = text.tally({ ...tests, withoutTest });
  return { ...(tests && { tests }), ...(withoutTest && { withoutTest }), ...(tally && { tally }) };
}

const available = { enabled: true, disabledReason: null } as const;

function availability(disabledReason?: string) {
  return disabledReason === undefined ? available : { enabled: false as const, disabledReason };
}

function zoomToFeature(featureId: string) {
  return { code: "zoom_to_feature" as const, params: { featureId }, ...available };
}

function zoomToSample(featureId: string, sampleId: string) {
  return { code: "zoom_to_sample" as const, params: { featureId, sampleId }, ...available };
}

function oneLine(text: string, limit = 80): string {
  const line = text.trim().replace(/\s+/gu, " ");
  if (line.length <= limit) return line;
  // Do not split a surrogate pair at the truncation point.
  return line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, "").trimEnd() + "…";
}

function commitsFor(feature: FeatureView, view: BoardView, opts: BoardSceneOptions): SceneCommit[] {
  const commits = view.sinceLastSeen?.commits ?? [];
  const shas = new Set(opts.commitShasByFeature?.get(feature.id));
  const paths = feature.paths.filter(path => !path.startsWith(":") && !/[*?[\]\\]/.test(path))
    .map(path => path.replace(/\/+$/g, "").replace(/^(?:\.\/)+/g, ""));
  return commits.filter(({ sha, files }) => opts.commitShasByFeature ? shas.has(sha) :
    files.some(file => paths.some(path => path === "." || file === path || file.startsWith(path + "/"))))
    .map(({ sha, subject }) => ({ sha, subject }));
}

export const MAP_W = 30;
export const ROW_H = 1.5;
export const BRANCH_GAP = 0.5;
export const NODE_H = 1.5;
export const TRUNK_X = 0;
export const TRUNK_W = 2.6;
export const BRANCH_X = 4.6;
export const BRANCH_W = 4.8;
export const FEATURE_X = 11.4;
export const FEATURE_W = 5.6;
export const SAMPLE_X = 17.75;
export const SAMPLE_PITCH = 0.5;
export const SAMPLE_Y_OFFSET = 0.3;
export const TWIG_X = 17.25;

const STATUS_WORST_FIRST = ["failed", "stale", "untested", "passed_unfalsified", "passed_verified"] as const;
type Salience = z.infer<typeof salienceSchema>;
const SALIENCE_RANK: readonly Salience[] = ["quiet", "normal", "needs_you", "changed", "active", "urgent"];

function maxSalience(nodes: readonly { salience: Salience }[]): Salience {
  return nodes.reduce<Salience>((max, { salience }) =>
    SALIENCE_RANK.indexOf(salience) > SALIENCE_RANK.indexOf(max) ? salience : max,
  nodes.length ? "quiet" : "normal");
}

function nodeRect(x: number, y: number, w: number) {
  return { x, y, w, h: NODE_H };
}

function zoomToBranch(branchId: string) {
  return { code: "zoom_to_branch" as const, params: { branchId }, ...available };
}

function nodeName(name: string, cjkLimit: number, latinLimit: number): string {
  const line = name.trim().replace(/\s+/gu, " ");
  const limit = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(line)
    ? cjkLimit : latinLimit;
  const chars = Array.from(line);
  return chars.length > limit ? chars.slice(0, limit - 1).join("").trimEnd() + "…" : line;
}

type MapFeature = BoardScene["map"]["features"][number];
type MapSampleDraft = Omit<MapFeature["samples"][number], "point">;
type MapFeatureDraft = Omit<MapFeature, "rect" | "twigs" | "samples"> & { samples: MapSampleDraft[] };
type Edge = BoardScene["map"]["edges"][number];

function positionMapFeature(feature: MapFeatureDraft, top: number): MapFeature {
  const lastColumnByRow = new Map<number, number>();
  const samples = [...feature.samples].sort((a, b) => a.place - b.place).map(sample => {
    const row = Math.floor(sample.place / SAMPLES_PER_ROW);
    const i = sample.place % SAMPLES_PER_ROW;
    const x = SAMPLE_X + SAMPLE_PITCH * Math.floor(i / 2);
    const centre = top + ROW_H * row + ROW_H / 2;
    lastColumnByRow.set(row, x);
    return { ...sample, point: { x, y: centre + (i % 2 ? SAMPLE_Y_OFFSET : -SAMPLE_Y_OFFSET) } };
  });
  const twigs = [...lastColumnByRow].map(([row, x]) => {
    const y = top + ROW_H * row + ROW_H / 2;
    return { from: { x: TWIG_X, y }, to: { x, y } };
  });
  const lastTwig = twigs.at(-1);
  const firstRowCentre = top + ROW_H / 2;
  if (lastTwig && lastTwig.to.y > firstRowCentre) {
    twigs.push({ from: { x: TWIG_X, y: firstRowCentre }, to: lastTwig.from });
  }
  return { ...feature, rect: nodeRect(FEATURE_X, top, FEATURE_W), twigs, samples };
}

function edgeBetween(parent: MapFeature["rect"], child: Pick<MapFeature, "rect" | "status" | "salience" | "sampleCount">) {
  const { rect, status, salience, sampleCount } = child;
  const weightClass = sampleCount >= 40 ? 4 : sampleCount >= 20 ? 3 : sampleCount >= 8 ? 2 : 1;
  return {
    from: { x: Number((parent.x + parent.w).toFixed(2)), y: parent.y + parent.h / 2 },
    to: { x: rect.x, y: rect.y + rect.h / 2 }, weightClass, status, salience,
  } satisfies Omit<Edge, "kind" | "branchId">;
}

function mapTree(view: BoardView, rowSpans: Record<string, number[]>, byBranch: Map<string, MapFeatureDraft[]>,
  details: FeatureDetailDraft[], text: SceneText, legacy: boolean) {
  let top = 0;
  const branches: BoardScene["map"]["branches"] = [];
  const railBranches: BoardScene["rail"]["branches"] = [];
  const features: MapFeature[] = [];
  const freePlaces: BoardScene["map"]["freePlaces"] = [];
  const detailsById = new Map(details.map(feature => [feature.featureId, feature]));
  const configured = (view.branches ?? []).filter(branch => branch.id !== UNSORTED_BRANCH_ID);
  const unsorted = byBranch.has(UNSORTED_BRANCH_ID)
    ? [{ id: UNSORTED_BRANCH_ID, name: text.unsorted, summary: undefined }] : [];
  for (const { id: branchId, name, summary } of [...configured, ...unsorted]) {
    const branchFeatures = new Map((byBranch.get(branchId) ?? []).map(feature => [feature.place, feature]));
    const spans = rowSpans[branchId];
    const counts = { failed: 0, stale: 0, untested: 0, passed_unfalsified: 0, passed_verified: 0 };
    const ordered: MapFeature[] = [];
    let rows = 0;
    let sampleCount = 0;

    for (let place = 0; place <= spans.length; place++) {
      const rowTop = top + ROW_H * rows;
      const feature = branchFeatures.get(place);
      if (feature) {
        if (feature.scope?.state !== "deferred") counts[feature.status.code]++;
        sampleCount += feature.sampleCount;
        ordered.push(positionMapFeature(feature, rowTop));
      } else {
        freePlaces.push({ branchId, place, rect: nodeRect(FEATURE_X, rowTop, FEATURE_W) });
      }
      rows += spans[place] ?? 0;
    }
    features.push(...ordered);
    const height = ROW_H * Math.max(1, rows);
    const worst = STATUS_WORST_FIRST.find(status => counts[status] > 0) ?? "untested";
    const passedCount = (status: "passed_verified" | "passed_unfalsified") => legacy
      ? ordered.reduce((sum, feature) => sum + (detailsById.get(feature.featureId)!.sampleCounts[status] ?? 0), 0)
      : counts[status];
    const verified = passedCount("passed_verified"), unverified = passedCount("passed_unfalsified");
    // The live line says how many samples passed, with proof or without. Which lack it is told where one is opened.
    const samplesPassed = { passed_verified: 0, passed_unfalsified: 0 };
    for (const { featureId, scope } of legacy ? [] : ordered) {
      if (scope?.state === "deferred") continue;
      const { sampleCounts } = detailsById.get(featureId)!;
      samplesPassed.passed_verified += sampleCounts.passed_verified ?? 0;
      samplesPassed.passed_unfalsified += sampleCounts.passed_unfalsified ?? 0;
    }
    const passed = samplesPassed.passed_verified + samplesPassed.passed_unfalsified;
    const counted = ordered.filter(feature => feature.scope?.state !== "deferred");
    const tests = view.tests ? view.tests.branches[branchId] : sumTests(counted.map(feature => feature.tests));
    const withoutTest = counted.reduce((sum, feature) => sum + (feature.withoutTest ?? 0), 0);
    const statusLine = [
      text.featureCount(ordered.length),
      ...(["failed", "stale", "untested"] as const).flatMap(status =>
        counts[status] ? [text.statusCount(counts[status], status)] : []),
      ...(tests?.skipped ? [text.skippedTests(tests.skipped)] : []),
      ...(legacy ? [
        ...(verified ? [text.statusCount(verified, "passed_verified")] : []),
        ...(verified && unverified ? [text.statusCount(unverified, "passed_unfalsified")] : []),
      ] : [
        ...(passed ? [text.passedCount(passed)] : []),
        ...(samplesPassed.passed_verified ? [text.verifiedCount(samplesPassed.passed_verified)] : []),
      ]),
    ].join(" · ");
    const content = { branchId, name, statusLine, status: statusToken(worst, text), ...tallyOf(tests, withoutTest, text) };
    branches.push({ ...content, name: nodeName(name, 8, 24),
      rect: nodeRect(BRANCH_X, top + (height - NODE_H) / 2, BRANCH_W),
      salience: maxSalience(ordered), sampleCount, intents: [zoomToBranch(branchId)] });
    railBranches.push({ ...content, summary: summary ?? null,
      leaves: ordered.map(({ featureId, name, status, signal, concern, tests, withoutTest, tally, scope }) => ({
        featureId, name, status, ...(concern && { concern }),
        ...(tests && { tests }), ...(withoutTest && { withoutTest }), ...(tally && { tally }),
        // Numbers that qualify the state come before its reason.
        line: signal?.text ?? (scope?.state !== "deferred" && (tests?.skipped || (withoutTest && tests)) ? tally : undefined)
          ?? detailsById.get(featureId)?.primaryReason?.text ?? null,
        intent: zoomToFeature(featureId),
      })),
      intents: [{ code: "zoom_out", ...available }, { code: "zoom_to_map", ...available }],
    });
    top += height + BRANCH_GAP;
  }
  const height = Math.max(NODE_H, top - BRANCH_GAP);
  const worst = STATUS_WORST_FIRST.find(status => features.some(feature => feature.status.code === status)) ?? "untested";
  const trunkNode = {
    rect: nodeRect(TRUNK_X, (height - NODE_H) / 2, TRUNK_W),
    status: statusToken(worst, text), salience: maxSalience(features),
    intents: [{ code: "zoom_to_map" as const, ...available }],
  };
  const branchesById = new Map(branches.map(branch => [branch.branchId, branch]));
  const edges: Edge[] = [
    ...branches.map(branch => ({
      kind: "trunk_branch" as const, branchId: branch.branchId, ...edgeBetween(trunkNode.rect, branch),
    })),
    ...features.map(feature => ({
      kind: "branch_feature" as const, branchId: feature.branchId, featureId: feature.featureId,
      ...edgeBetween(branchesById.get(feature.branchId)!.rect, feature),
    })),
  ];
  return {
    bounds: { x: 0, y: 0, w: MAP_W, h: height },
    trunkNode, branches, features, edges, freePlaces, railBranches,
  };
}

function collapse<T>(items: T[], limit: number) {
  return { count: items.length, visibleCount: Math.min(limit, items.length), items };
}

function compileGraph(
  view: BoardView, features: MapFeature[], details: FeatureDetailDraft[], changedOrFailed: Set<string>, text: SceneText,
): { graph: BoardScene["graph"]; features: FeatureDetail[] } {
  const relations = validBoardRelations(view);
  const places = resolveGraphPlaces(view);
  const byId = new Map(features.map(feature => [feature.featureId, feature]));
  const ranks = new Map(features.map(({ featureId }, index) => [featureId, index]));
  const checks = new Map(features.map(({ featureId }) => [featureId, [] as RailRelation[]]));
  const dependencies = new Map(features.map(({ featureId }) => [featureId, [] as RailRelation[]]));
  const checkNext = new Set<string>();
  const edges = relations.map(({ reliesOn: from, featureId: to, text: sentence, evidence, verified }) => {
    const needsCheck = changedOrFailed.has(from);
    if (needsCheck) checkNext.add(to);
    const item = ({ featureId, name, status }: MapFeature) => ({
      featureId, name, status, text: sentence, verified, recheck: verified ? null : text.recheckRelation,
      evidence: evidence.map(({ path, quote, found }) => ({ path, quote, found })), intent: zoomToFeature(featureId),
    });
    checks.get(from)!.push(item(byId.get(to)!));
    dependencies.get(to)!.push(item(byId.get(from)!));
    return { from, to, verified, checkNext: needsCheck, text: sentence, overview: false };
  });

  const crossBranch = ({ from, to }: (typeof edges)[number]) => byId.get(from)!.branchId !== byId.get(to)!.branchId;
  const incident = new Map<string, number>();
  let remaining = Math.min(24, features.length);
  edges.sort((a, b) => Number(crossBranch(b)) - Number(crossBranch(a)) || compareGraphEdges(a, b));
  // First give every related feature an edge, so that none looks isolated in the overview, then fill up.
  for (const connecting of [true, false]) {
    for (const edge of edges) {
      if (!remaining) break;
      const from = incident.get(edge.from) ?? 0, to = incident.get(edge.to) ?? 0;
      if (edge.overview || from >= 4 || to >= 4 || (connecting && from && to)) continue;
      edge.overview = true;
      incident.set(edge.from, from + 1);
      incident.set(edge.to, to + 1);
      remaining--;
    }
  }

  const branchNames = new Map(details.map(({ featureId, branch }) => [featureId, branch.text]));
  const nodes = features.map(({ featureId, concern }) => {
    const { col, row } = places[featureId];
    return {
      featureId, cell: { col, row },
      rect: { x: col * GRAPH_CELL_W, y: row * GRAPH_CELL_H, w: GRAPH_NODE_W, h: GRAPH_NODE_H },
      branchName: branchNames.get(featureId)!, checkNext: checkNext.has(featureId), ...(concern && { concern }),
    };
  });
  const rows = nodes.reduce((max, { cell }) => Math.max(max, cell.row + 1), 1);
  const empty = relations.length ? null : { text: text.noRelations };
  const treeOrdered = (items: RailRelation[]) => collapse(items.sort((a, b) =>
    ranks.get(a.featureId)! - ranks.get(b.featureId)!), 8);
  return {
    graph: {
      bounds: { x: 0, y: 0, w: GRAPH_COLS * GRAPH_CELL_W, h: rows * GRAPH_CELL_H }, nodes,
      edges: routeGraphEdges(places, edges).map(({ from, to, points, overview, verified, checkNext, text }) =>
        ({ from, to, points, overview, verified, checkNext, text })),
      empty,
      intents: [{ code: "rearrange_graph", params: { expectedRev: view.boardRev }, ...availability(empty?.text) }],
    },
    features: details.map(detail => ({ ...detail, relations: {
      checkNext: treeOrdered(checks.get(detail.featureId)!),
      dependsOn: treeOrdered(dependencies.get(detail.featureId)!),
    } })),
  };
}

export function compileBoardScene(view: BoardView, opts: BoardSceneOptions = {}): BoardScene {
  const { m8, ...rest } = opts;
  if (!m8) return compileBaseScene(view, rest);
  const base = compileBaseScene(view, rest);
  return applyBoardSceneM8(base, compileBoardSceneM8(base, m8, view.language));
}

/**
 * Overlay an M8 section on a scene compiled without M8 input. Pure: adds markers, raises the salience of
 * features with a pending decision to `needs_you` (never above `changed`), inserts `pending_decision`
 * attention items before `active`, and adds L1 references. Rects, points and statuses never change.
 */
export function applyBoardSceneM8(base: BoardScene, m8: BoardSceneM8): BoardScene {
  if (base.m8) throw new Error("The base scene already has an M8 section");
  const scene = structuredClone(base);
  type RailItems = NonNullable<FeatureDetail["waitingForYou"]>["items"];
  const waiting = new Map<string, RailItems>();
  const comingUp = new Map<string, string[]>();
  const push = <T>(map: Map<string, T[]>, featureId: string, item: T) => map.set(featureId, [...map.get(featureId) ?? [], item]);
  const others = (featureIds: readonly string[], featureId: string) => featureIds.filter(other => other !== featureId);
  for (const { cardId, featureIds } of m8.decisions) {
    for (const featureId of featureIds) {
      push(waiting, featureId, { kind: "decision", cardId, alsoAffects: others(featureIds, featureId) });
    }
  }
  for (const { workItemId, featureIds } of m8.ready) {
    for (const featureId of featureIds) {
      push(waiting, featureId, { kind: "ready", workItemId, alsoAffects: others(featureIds, featureId) });
    }
  }
  for (const { workItemId, featureIds } of m8.upcoming) {
    for (const featureId of featureIds) push(comingUp, featureId, workItemId);
  }
  const markers = (featureId: string) => {
    const needsYou = waiting.get(featureId)?.length, upcoming = comingUp.get(featureId)?.length;
    return needsYou || upcoming ? {
      ...(needsYou && { needsYou: { count: needsYou, text: m8.titles.needsYou } }),
      ...(upcoming && { upcoming: { count: upcoming, text: m8.titles.upcomingMarker } }),
    } : undefined;
  };

  const { map } = scene;
  for (const feature of map.features) {
    const marker = markers(feature.featureId);
    if (!marker) continue;
    feature.markers = marker;
    // A pending decision keeps its feature visible but never dims or outranks anything else.
    if (marker.needsYou && (feature.salience === "normal" || feature.salience === "quiet")) feature.salience = "needs_you";
  }
  for (const node of scene.graph.nodes) {
    const marker = markers(node.featureId);
    if (marker) node.markers = marker;
  }
  const features = new Map(map.features.map(feature => [feature.featureId, feature]));
  for (const branch of map.branches) {
    branch.salience = maxSalience(map.features.filter(feature => feature.branchId === branch.branchId));
  }
  map.trunkNode.salience = maxSalience(map.features);
  const branches = new Map(map.branches.map(branch => [branch.branchId, branch]));
  for (const edge of map.edges) {
    edge.salience = edge.kind === "branch_feature" ? features.get(edge.featureId)!.salience : branches.get(edge.branchId)!.salience;
  }

  const { rail } = scene;
  const decisions: AttentionItem[] = m8.decisions.map(({ cardId, featureIds, text }) => ({
    code: "pending_decision", cardId, featureIds, text,
    intent: featureIds.length ? zoomToFeature(featureIds[0]) : { code: "zoom_to_map", ...available },
  }));
  const at = rail.attention.findIndex(({ code }) => code === "active" || code === "changed_since_seen");
  rail.attention.splice(at < 0 ? rail.attention.length : at, 0, ...decisions);
  if (rail.attention.length || m8.ready.length) rail.empty = null;
  for (const detail of rail.features) {
    const items = waiting.get(detail.featureId), upcoming = comingUp.get(detail.featureId);
    if (items) detail.waitingForYou = { title: m8.titles.waitingForYou, items };
    if (upcoming) detail.comingUp = { title: m8.titles.comingUp, items: upcoming.map(workItemId => ({ workItemId })) };
  }
  if (m8.checkHealth) scene.hud.checkHealth = m8.checkHealth;
  if (m8.verifiedReason) scene.hud.verifiedReason = m8.verifiedReason;
  scene.m8 = m8;
  return scene;
}

function compileBaseScene(view: BoardView, opts: Omit<BoardSceneOptions, "m8">): BoardScene {
  const language = sceneLanguage(view.language);
  const hasTestCommand = opts.hasTestCommand ?? view.hasTestCommand;
  const current = TEXT[language];
  // Standalone v4 views predate command availability. Preserve their token labels for older renderers.
  const text: SceneText = hasTestCommand !== undefined ? current : {
    ...current,
    status: { ...current.status, passed_unfalsified: language === "zh" ? "通过 · 未证伪" : "passed · not falsified" },
    statusCount: (count, status) => status === "passed_unfalsified" && language === "en"
      ? `${count} unfalsified` : current.statusCount(count, status),
  };
  const counts = { failed: 0, stale: 0, untested: 0, passed: 0, passed_verified: 0, passed_unfalsified: 0, changed: 0, active: 0 };
  let deferredFeatures = 0;
  const lastRun = view.lastRun ? lastRunSchema.parse({
    ...view.lastRun,
    text: text.lastRun(view.lastRun) + (view.lastRun.error ? ` · ${oneLine(view.lastRun.error)}` : ""),
  }) : null;
  const running = Boolean(view.runningRun || view.runningVerify);
  const runTests = {
    code: "run_tests" as const,
    ...availability(view.runningRun ? text.testsRunning : view.runningVerify ? text.verifyRunning
      : hasTestCommand === false ? text.noTestCommand : undefined),
  };
  const changedIds = new Set(view.sinceLastSeen?.changedFeatureIds);
  const changesByFeature = new Map<string, NonNullable<NonNullable<BoardView["sinceLastSeen"]>["sampleStatusChanges"]>>();
  for (const change of view.sinceLastSeen?.sampleStatusChanges ?? []) {
    const changes = changesByFeature.get(change.featureId) ?? [];
    changes.push(change);
    changesByFeature.set(change.featureId, changes);
  }

  const byBranch = new Map<string, MapFeatureDraft[]>();
  const branchNames = new Map(view.branches?.map(branch => [branch.id, branch.name]));
  branchNames.set(UNSORTED_BRANCH_ID, text.unsorted);
  const features: FeatureDetailDraft[] = [];
  const changedOrFailed = new Set<string>();
  const failures: AttentionItem[] = [], concerns: AttentionItem[] = [], active: AttentionItem[] = [], changed: AttentionItem[] = [];
  const positioned = placeBoardFeatures(view.features, view.branches).map(feature => ({
    ...feature, samples: placeBoardSamples(feature.samples),
  }));
  const rowSpans = resolveBoardRowSpans({ ...view, features: positioned });
  for (const feature of positioned) {
    const { id: featureId, title, branchId, place, scope } = feature;
    const deferred = scope?.state === "deferred";
    const status = deferred ? "untested" : feature.status;
    const concern = deferred ? undefined : opts.acceptanceConcerns?.get(featureId)?.concern;
    const zoom = zoomToFeature(featureId);
    if (concern && opts.acceptanceConcerns?.get(featureId)?.unseen) {
      const label = language === "zh" ? `任务 #${concern.taskNumber} 验收失败后强制合并` :
        `Task #${concern.taskNumber} landed with failed acceptance`;
      concerns.push({ ...concern, featureId, text: `${title} · ${label}`, intent: zoom });
    }
    const params = { featureId, branchId, place, expectedRev: view.boardRev };
    const sampleCounts = { failed: 0, stale: 0, untested: 0, passed_unfalsified: 0, passed_verified: 0 };
    // Planned behaviours come with an open Task, so no number or state says anything about them yet.
    const present = feature.samples.filter(sample => !sample.planned);
    const samples = feature.samples.map(sample => {
      if (!sample.planned) sampleCounts[sample.status]++;
      const fields = sampleFields(sample, text);
      const sampleZoom = zoomToSample(featureId, sample.id);
      if (!deferred && sample.status === "failed") {
        failures.push({ code: "failed", text: `${title} · ${sample.text}`, intent: sampleZoom });
      }
      const summary = sample.status === "failed" ? sample.result?.message?.trim() || text.testFailed : fields.reasons[0]?.text;
      return { ...fields, summary: summary ? oneLine(summary) : null, intents: [sampleZoom] };
    });
    const primaryReason = deferred ? { code: "deferred", text: language === "zh" ? "已推迟。" : "Deferred." } :
      samples.find(sample => !sample.planned && sample.status.code === status && sample.reasons.length)?.reasons[0] ??
      (status !== "untested" ? null : !samples.length ? { code: "no_samples", text: text.noSamples }
        : { code: "not_in_last_run", text: text.reasons.not_in_last_run });
    const ownedFailure = status === "failed" && !samples.length;
    const failureText = language === "zh" ? "此功能独有路径下的测试失败。" : "A test under paths only this feature owns failed.";
    if (ownedFailure) failures.push({ code: "failed", text: `${title} · ${failureText}`, intent: zoom });
    const samplesById = new Map(samples.map(sample => [sample.id, sample]));
    const statusChanges = (changesByFeature.get(featureId) ?? []).flatMap(({ sampleId, before, now }) => {
      const sample = samplesById.get(sampleId);
      return sample ? [{ sampleId, text: sample.text, before: statusToken(before, text), now: statusToken(now, text),
        intent: zoomToSample(featureId, sampleId) }] : [];
    });

    const withoutTest = present.filter(sample => sample.reasons.includes("no_test_bound")).length;
    const tally = tallyOf(feature.tests, withoutTest, text);

    const commits = commitsFor(feature, view, opts);
    const sessions = feature.active ? (feature.activeBy ?? []).map(({ sessionId, title }) => ({ sessionId, title })) : [];
    const workingText = sessions.length
      ? `${text.titles.workingNow} · ${sessions.map(session => session.title).join(", ")}` : text.titles.workingNow;
    const changedSinceSeen = feature.changedSinceSeen || changedIds.has(featureId);
    if (status === "failed" || changedSinceSeen) changedOrFailed.add(featureId);
    const changedText = commits.length ? text.commits(commits.length) : text.changed;
    if (feature.active) {
      counts.active++;
      active.push({ code: "active", text: `${title} · ${workingText}`, sessions, intent: zoom });
    }
    if (changedSinceSeen) {
      counts.changed++;
      changed.push({ code: "changed_since_seen", text: `${title} · ${changedText}`, commitCount: commits.length, intent: zoom });
    }
    if (deferred) deferredFeatures++;
    else counts[status]++;
    if (status === "passed_unfalsified" || status === "passed_verified") counts.passed++;

    const signal: Signal | null = statusChanges.some(({ now }) => now.code === "failed")
      ? { code: "failed_since_seen", text: text.failedSinceSeen }
      : feature.active ? { code: "active", text: text.titles.workingNow, sessions }
        : changedSinceSeen ? { code: "changed_since_seen", text: changedText, commitCount: commits.length } : null;

    const token = statusToken(status, text);
    const changedSampleIds = new Set(statusChanges.filter(({ before, now }) => before.code !== now.code)
      .map(({ sampleId }) => sampleId));
    const mapSamples: MapSampleDraft[] = feature.samples.map(({ id: sampleId, place, status }, index) => ({
      sampleId, place, status: samples[index].status,
      ...(samples[index].planned && { planned: samples[index].planned }),
      salience: status === "failed" ? "urgent" : changedSampleIds.has(sampleId) ? "changed" : "normal",
      intents: samples[index].intents,
    }));
    const branchFeatures = byBranch.get(branchId) ?? [];
    branchFeatures.push({
      ...(scope && { scope }),
      featureId, branchId, place, name: nodeName(feature.shortName?.trim() || title, 6, 20), status: token, signal,
      ...(concern && { concern }),
      ...tally,
      salience: status === "failed" ? "urgent" : feature.active ? "active"
        : changedSinceSeen || changedSampleIds.size ? "changed" : "normal",
      sampleCount: samples.length, samples: mapSamples,
      intents: [zoom, { code: "move_feature", params, ...available }],
    });
    byBranch.set(branchId, branchFeatures);
    features.push({
      featureId, title, status: token, ...(concern && { concern }),
      ...(scope && { scope }),
      ...(feature.unboundTests && { unboundTests: feature.unboundTests }),
      statusSentence: deferred ? primaryReason!.text : ownedFailure ? failureText : samples.length
        ? text.statusSentence(sampleCounts[status], present.length, status, primaryReason?.text) : text.noSamples,
      branch: { text: branchNames.get(branchId)!, intent: zoomToBranch(branchId) },
      summary: feature.summary ?? null, sampleCounts, ...tally, primaryReason,
      intents: [
        { code: "zoom_out", ...available }, { code: "zoom_to_map", ...available },
        { code: "ask_agent", params: { anchor: { featureId } }, ...available }, runTests,
      ],
      sinceLastSeen: commits.length || statusChanges.length ? {
        commits: commits.slice(0, 5), remainingCommits: Math.max(0, commits.length - 5), sampleStatusChanges: statusChanges,
      } : null,
      workingNow: sessions,
      behaviours: collapse(feature.behaviours.filter(item => item.layer === "intent").map(item => itemFields(item, text)), 8),
      samples: collapse(samples, 8),
      paths: collapse([...feature.paths], 0),
    });
  }

  const mapFeatures = [...byBranch.values()].flat();
  if (mapFeatures.some(({ salience }) => salience === "urgent" || salience === "active" || salience === "changed")) {
    for (const feature of mapFeatures) {
      for (const node of [feature, ...feature.samples]) {
        if (node.salience === "normal" && (node.status.code === "passed_unfalsified" || node.status.code === "passed_verified")) {
          node.salience = "quiet";
        }
      }
    }
  }

  const counted = view.features.filter(feature => feature.scope?.state !== "deferred");
  const totals = tallyOf(view.tests ? view.tests.all : sumTests(counted.map(feature => feature.tests)),
    counted.reduce((sum, feature) =>
      sum + feature.samples.filter(sample => !sample.planned && sample.reasons.includes("no_test_bound")).length, 0),
    text);
  const attention = [...failures, ...concerns, ...active, ...changed];
  const run = view.lastRun;
  const checkHealth = hasTestCommand === false
    ? { state: "not_set_up" as const, text: language === "zh" ? "未配置检查" : "Checks not set up" }
    : run?.timedOut || run?.runnerError || (run?.error && !run.reportProblem)
    ? { state: "runner_error" as const, text: run.timedOut
      ? (language === "zh" ? "检查超时" : "The check timed out.")
      : (language === "zh" ? "检查运行出错" : "The check runner failed.") }
    : run?.reportProblem ? { state: "report_problem" as const, ...run.reportProblem } : undefined;
  const { railBranches, ...map } = mapTree(view, rowSpans, byBranch, features, text, hasTestCommand === undefined);
  const { graph, features: railFeatures } = compileGraph(view, map.features, features, changedOrFailed, text);
  return {
    version: 4,
    language,
    hud: {
      counts: { ...counts, ...(deferredFeatures && { deferred: deferredFeatures }) }, ...totals, head: view.head, lastRun, running, coverageGap: view.coverageGap.count,
      ...(view.coverageGap.paths.length && { unmappedFiles: view.coverageGap.paths.slice(0, MAX_SCENE_UNMAPPED_FILES) }),
      ...(view.boardSync && { boardSync: view.boardSync, boardSyncIntents: syncIntents(view) }),
      ...(checkHealth && { checkHealth }),
      ...(view.unboundTests && { unboundTests: view.unboundTests }),
      ...(view.unscopedFailures && { unscopedFailures: view.unscopedFailures }),
      ...(view.runningVerify && { runningVerify: runningBoardVerifySchema.parse(view.runningVerify) }),
      intents: [
        runTests,
        { code: "mark_seen", ...availability(view.head ? undefined : text.noCommit) },
        { code: "draft_board", params: {}, ...available },
      ],
    },
    map: {
      trunk: view.trunk ?? "", ...map,
      intents: [
        { code: "set_lens", params: { lens: "all" }, ...available },
        { code: "set_lens", params: { lens: "attention" }, ...available },
        { code: "set_view", params: { view: "tree" }, ...available },
        { code: "set_view", params: { view: "graph" }, ...available },
      ],
    },
    graph,
    rail: { attention, empty: attention.length ? null : {
      text: text.nothingNeedsYou, lastRunLine: lastRun?.text ?? text.noRuns,
    }, branches: railBranches, titles: { ...text.titles }, features: railFeatures },
  };
}

function syncIntents(view: BoardView): BoardSyncIntent[] {
  const sync = view.boardSync;
  if (!sync?.refSha || sync.state === "in_sync") return [];
  const params = { branch: sync.branch, expectedHead: view.head, expectedRev: view.boardRev, expectedRefSha: sync.refSha };
  if (sync.state === "pending") return [{ code: "commit_board", params, ...available }];
  return [
    { code: "keep_board", params: { ...params, choice: "keep_board" }, ...available },
    { code: "use_branch", params: { ...params, choice: "use_branch" }, ...available },
  ];
}

/** Response header on `GET /board/scene` with the base scene's `seq` (see `boardSceneBaseSchema`). */
export const BOARD_SCENE_BASE_SEQ_HEADER = "Ygg-Board-Base-Seq";

/** Identity of the Git-derived base scene that an M8 section was applied to (M12). */
export const boardSceneBaseSchema = z.object({
  /** Increases with every base compile in this server launch. A higher seq is a newer base. */
  seq: z.int().nonnegative(),
  head: z.string(),
  boardRev: z.number(),
  /** Latest recorded Board run, or the running one. */
  runId: z.string().nullable(),
  seenCommit: z.string().nullable(),
});

/**
 * `GET /api/projects/:id/board/scene/m8[?fresh=1]`: the full scene with a freshly read M8 section on the cached base.
 * The base is recompiled when its inputs changed, when it is older than the server's limit, or with `fresh=1`.
 */
export const boardSceneM8RefreshResponseSchema = z.object({
  base: boardSceneBaseSchema,
  /** Equals `scene.m8.revision`. */
  revision: z.int().nonnegative(),
  scene: boardSceneSchema,
});

/**
 * WS frame (M12), sent to every live peer: Tasks or decision cards changed, coalesced per project. Refetch
 * `GET /board/scene/m8`. Kept out of `serverMessageSchema` so existing exhaustive client switches still compile.
 */
export const boardM8SignalSchema = z.object({
  type: z.literal("board_m8"),
  projectId: z.string().min(1),
  revision: z.int().nonnegative(),
});

export type BoardM8Signal = z.infer<typeof boardM8SignalSchema>;
export type BoardSceneBase = z.infer<typeof boardSceneBaseSchema>;
export type BoardSceneM8RefreshResponse = z.infer<typeof boardSceneM8RefreshResponseSchema>;
