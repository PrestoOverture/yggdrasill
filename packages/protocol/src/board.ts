import { z } from "zod";
import { eventCursorSchema } from "./events.js";

export const layerSchema = z.enum(["fact", "inference", "hypothesis", "verdict"]);

export const behaviourSchema = z.object({
  id: z.string(),
  text: z.string(),
  layer: layerSchema,
});

export const testIdentitySchema = z.object({
  file: z.string(),
  name: z.string(),
});

export const sampleSchema = behaviourSchema.extend({
  input: z.string().optional(),
  output: z.string().optional(),
  test: testIdentitySchema.extend({ bodyHash: z.string().optional() }).optional(),
});

export const featureSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string().optional(),
  slot: z.object({ row: z.number(), col: z.number() }),
  confirmed: z.boolean(),
  paths: z.array(z.string()),
  behaviours: z.array(behaviourSchema),
  samples: z.array(sampleSchema),
});

export const DEFAULT_TEST_TIMEOUT_SEC = 900;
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
  features: z.array(featureSchema),
});

export const testResultSchema = testIdentitySchema.extend({
  status: z.enum(["passed", "failed", "skipped"]),
  message: z.string().optional(),
  durationMs: z.number().optional(),
});

const boardRunBaseSchema = z.object({
  id: z.string(),
  commit: z.string(),
  startedAt: z.string(),
  exitCode: z.number().nullable(),
  timedOut: z.boolean().optional(),
  timeoutSec: z.number().optional(),
  error: z.string().optional(),
});

const boardRunSummarySchema = boardRunBaseSchema.extend({
  resultCount: z.number(),
});

export const runningBoardRunSchema = z.object({
  id: z.string(),
  startedAt: z.string(),
});

export const boardRunSchema = boardRunBaseSchema.extend({
  dirty: z.boolean(),
  dirtyFiles: z.array(z.string()).optional(),
  results: z.array(testResultSchema),
});

export const boardStateSchema = z.object({
  runs: z.array(boardRunSchema),
  lastSeen: z.object({ eventSeq: eventCursorSchema, commit: z.string(), ts: z.string() }).optional(),
});

export const sampleStatusSchema = z.enum(["failed", "passed_unfalsified", "stale", "untested"]);

export const sampleViewSchema = sampleSchema.extend({
  status: sampleStatusSchema,
  result: testResultSchema.optional(),
  runCommit: z.string().optional(),
});

export const featureViewSchema = featureSchema.extend({
  status: sampleStatusSchema,
  changedSinceSeen: z.boolean(),
  active: z.boolean(),
  activeBy: z.array(z.object({ sessionId: z.string(), title: z.string() })).readonly().optional(),
  samples: z.array(sampleViewSchema),
});

export const boardViewSchema = z.object({
  head: z.string(),
  boardRev: z.number(),
  features: z.array(featureViewSchema),
  unlinked: z.object({ files: z.array(z.string()), commits: z.array(z.string()) }),
  sinceLastSeen: z.object({
    commits: z.array(z.object({ sha: z.string(), subject: z.string(), files: z.array(z.string()) })),
    changedFeatureIds: z.array(z.string()),
  }).nullable(),
  lastRun: boardRunSummarySchema.optional(),
  runningRun: runningBoardRunSchema.optional(),
});

export type Layer = z.infer<typeof layerSchema>;
export type Behaviour = z.infer<typeof behaviourSchema>;
export type TestIdentity = z.infer<typeof testIdentitySchema>;
export type Sample = z.infer<typeof sampleSchema>;
export type Feature = z.infer<typeof featureSchema>;
export type Board = z.infer<typeof boardSchema>;
export type TestResult = z.infer<typeof testResultSchema>;
export type BoardRun = z.infer<typeof boardRunSchema>;
export type RunningBoardRun = z.infer<typeof runningBoardRunSchema>;
export type BoardState = z.infer<typeof boardStateSchema>;
export type SampleStatus = z.infer<typeof sampleStatusSchema>;
export type SampleView = z.infer<typeof sampleViewSchema>;
export type FeatureView = z.infer<typeof featureViewSchema>;
export type BoardView = z.infer<typeof boardViewSchema>;
