import { readFile, stat } from "node:fs/promises";
import { severalReportsGuidance } from "../board/reports.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  featureScopeSchema, behaviourSchema, layerSchema, placeBoardSamples, relationEvidenceSchema, sampleSchema, testGroupSchema,
  testIdentitySchema, testTimeoutSecSchema, UNSORTED_BRANCH_ID,
  type Behaviour, type Board, type Feature, type Layer, type SampleStatus, type SampleView,
} from "@ygg/protocol";
import { z } from "zod";
import { inspectTestBinding } from "../board/body-hash.js";
import { boardDir, boardPath, isMissing, loadBoard, readTestSource, reportFile, validatePathspec } from "../board/files.js";
import { BoardError, openRepository } from "../board/git.js";
import { countTests, emptyGroupReason, listTestGroups } from "../board/groups.js";
import { boardOverview } from "../board/overview.js";
import { relationIndex, removeRelation, upsertRelation } from "../board/relations.js";
import { boardStatePath, readBoardState } from "../board/state.js";
import { boardTestClaims, createBoardView, MAX_AGENT_UNMAPPED_FILES, sampleKey } from "../board/view.js";
import type { BoardVerificationRecord } from "../board/verification.js";
import { requireBoardBranch, updateBoard } from "../board/write.js";

const id = z.string().min(1);
const expectedRev = z.int().nonnegative();
const target = { featureId: id, expectedRev };
const commitSummary = z.string().max(120).refine(value => value.trim().length > 0 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value),
  "Commit summary must be a single nonempty line").optional().describe("Short summary for the Board commit subject.");
const boardWriteFields = { expectedRev, commitSummary };
const editableLayer = layerSchema.extract(["intent", "inference", "hypothesis"]);
const editableBehaviour = behaviourSchema.extend({ id, layer: editableLayer }).strict();
const covers = testGroupSchema.strict().describe('A group of existing tests instead of one. {file} is every test of the file; '
  + 'suite narrows to a pytest class or a describe path joined with " > "; prefix to the tests whose own name starts with it, '
  + 'ending at _ or another separator, such as "test_grid_". Each test counts for one sample: an exact test binding first, then '
  + "the longest prefix, the suite, the file. The write returns how many tests each group caught and refuses one that catches none.");
const editableSample = sampleSchema.omit({ test: true, place: true })
  .extend({ id, layer: editableLayer, covers: covers.optional() }).strict();
export const testCommand = z.string()
  .min(1, "Test command must not be empty")
  .max(500, "Test command must be at most 500 characters")
  .refine(value => value.trim().length > 0, "Test command must not be empty")
  .refine(value => !/[\r\n\0]/.test(value), "Test command must not contain newlines");
const junitPath = z.string()
  .min(1, "JUnit path must not be empty")
  .refine(value => value.trim().length > 0 && !/[\r\n\0]/.test(value), "Invalid JUnit path")
  .optional();
const testCwd = z.string()
  .min(1, "Test working directory must not be empty")
  .refine(value => value.trim().length > 0 && !/[\r\n\0]/.test(value), "Invalid test working directory")
  .optional();
const testTimeoutSec = testTimeoutSecSchema.optional();

const upsertFeatureFields = {
  scope: featureScopeSchema.optional().describe("Save agreed scope before dispatch. Mark partial or deferred explicitly. Complete requires the exact candidateSha that delivered the feature."),
  featureId: id,
  title: z.string().min(1),
  summary: z.string().optional(),
  branchId: id.optional(),
  shortName: z.string().optional(),
  behaviours: z.array(editableBehaviour).optional(),
  samples: z.array(editableSample).optional(),
};
const removeFeatureFields = { featureId: id };
const removeItemFields = { ...removeFeatureFields, itemId: id, kind: z.enum(["behaviour", "sample"]).optional() };
const setBoardMetaFields = { trunk: z.string().optional(), language: id.optional(), coverageIgnore: z.array(id).optional() };
const removeBranchFields = { branchId: id };
const upsertBranchFields = { ...removeBranchFields, name: id, summary: z.string().optional() };
const removeRelationFields = { featureId: id, reliesOn: id };
const upsertRelationFields = { ...removeRelationFields, text: z.string(), evidence: z.array(relationEvidenceSchema.strict()) };
const relationEvidenceRule = "Write one sentence in the board language naming the behaviour (1–120 characters, single line). Give 1–3 verbatim single-line quotes (8 non-whitespace characters minimum, 200 characters maximum) from repo-relative tracked regular files of at most 1 MiB, with no symlinks.";
const setMappingFields = { featureId: id, paths: z.array(z.string().min(1)) };
const bindSampleFields = {
  featureId: id,
  sampleId: id,
  test: testIdentitySchema.extend({ file: id, name: id }).strict().optional(),
  covers: covers.optional(),
};
const setTestCommandFields = { testCommand, testCwd, junitPath, testTimeoutSec };

const boardChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("upsert_feature"), ...upsertFeatureFields }),
  z.strictObject({ op: z.literal("remove_feature"), ...removeFeatureFields }),
  z.strictObject({ op: z.literal("remove_item"), ...removeItemFields }),
  z.strictObject({ op: z.literal("set_mapping"), ...setMappingFields }),
  z.strictObject({ op: z.literal("bind_sample"), ...bindSampleFields }),
  z.strictObject({ op: z.literal("set_test_command"), ...setTestCommandFields }),
  z.strictObject({ op: z.literal("set_board_meta"), ...setBoardMetaFields }),
  z.strictObject({ op: z.literal("upsert_branch"), ...upsertBranchFields }),
  z.strictObject({ op: z.literal("remove_branch"), ...removeBranchFields }),
  z.strictObject({ op: z.literal("upsert_relation"), ...upsertRelationFields }),
  z.strictObject({ op: z.literal("remove_relation"), ...removeRelationFields }),
]);

type BoardChange = z.infer<typeof boardChangeSchema>;
type BoardChangeError = { index: number; op: BoardChange["op"]; error: string; status?: number };
type BindingResult = { verified: boolean };
/** A sample whose group a write set, with the change that set it. */
type WrittenGroup = { featureId: string; sampleId: string; index: number };
/** Without `tests`, the group is kept and no run has counted it yet. */
type CaughtGroup = { featureId: string; sampleId: string; tests?: number; skipped?: number; failed?: number };

class BatchBoardError extends Error {
  constructor(readonly errors: BoardChangeError[]) {
    super("Invalid board changes");
  }
}

function requireFeature(feature: Feature | undefined): Feature {
  if (!feature) throw new BoardError(404, "Feature not found");
  return feature;
}

function requireEditableLayer(layer: Layer): void {
  if (layer === "fact") throw new BoardError(400, "Fact entries cannot be edited");
  if (layer === "verdict") throw new BoardError(400, "Verdict entries cannot be edited");
}

function mergeItems<T extends Behaviour>(existing: T[], changes: T[]): T[] {
  const entries = [...existing];
  for (const change of changes) {
    const index = entries.findIndex(entry => entry.id === change.id);
    if (index === -1) entries.push(change);
    else {
      const prior = entries[index];
      requireEditableLayer(prior.layer);
      if (entries.some((entry, position) => position > index && entry.id === change.id)) {
        throw new BoardError(400, "Ambiguous board item ID");
      }
      entries[index] = { ...prior, ...change };
    }
  }
  return entries;
}

function upsertFeature(
  board: Board,
  args: Omit<Extract<BoardChange, { op: "upsert_feature" }>, "op">,
): Feature {
  const { features } = board;
  if (args.branchId !== undefined) requireBoardBranch(board, args.branchId);
  const index = features.findIndex(feature => feature.id === args.featureId);
  const previous = features[index];
  const branchId = args.branchId ?? previous?.branchId ?? UNSORTED_BRANCH_ID;
  const place = previous?.branchId === branchId && previous.place !== undefined
    ? previous.place
    : features.reduce((end, feature) => feature.branchId === branchId
      ? Math.max(end, (feature.place ?? -1) + 1) : end, 0);
  const feature = previous ?? {
    id: args.featureId,
    paths: [], behaviours: [], samples: [],
  };
  // A group takes the place of the one test that a sample was bound to.
  const grouped = new Set(args.samples?.flatMap(sample => sample.covers ? [sample.id] : []));
  const updated: Feature = {
    ...feature,
    branchId, place,
    title: args.title,
    ...(args.scope && { scope: args.scope }),
    ...(args.summary === undefined ? {} : { summary: args.summary }),
    ...(args.shortName === undefined ? {} : { shortName: args.shortName }),
    behaviours: args.behaviours ? mergeItems(feature.behaviours, args.behaviours) : feature.behaviours,
    samples: args.samples ? placeBoardSamples(mergeItems(feature.samples, args.samples)
      .map(({ test, ...sample }) => grouped.has(sample.id) || !test ? sample : { ...sample, test })) : feature.samples,
  };
  features[index < 0 ? features.length : index] = updated;
  return updated;
}

function removeItem(features: Feature[], { featureId, itemId, kind }:
  Omit<Extract<BoardChange, { op: "remove_item" }>, "op">): void {
  const feature = requireFeature(features.find(feature => feature.id === featureId));
  const groups = { behaviour: feature.behaviours, sample: feature.samples };
  const matches = (kind ? [kind] : (["behaviour", "sample"] as const)).flatMap(group => {
    const items = groups[group];
    return items.flatMap((item, index) => item.id === itemId ? [{ group, items, item, index }] : []);
  });
  if (!matches.length) throw new BoardError(404, "Board item not found");
  if (matches.length > 1) {
    const kinds = [...new Set(matches.map(match => match.group))].join(" and ");
    throw new BoardError(400, `Ambiguous board item ID "${itemId}" matches ${kinds}`);
  }
  const [{ items, item, index }] = matches;
  requireEditableLayer(item.layer);
  items.splice(index, 1);
}

async function setBoardMeta(
  projectPath: string, board: Board,
  { trunk, language, coverageIgnore }: Omit<Extract<BoardChange, { op: "set_board_meta" }>, "op">,
): Promise<void> {
  if (coverageIgnore !== undefined) {
    await Promise.all(coverageIgnore.map(path => validatePathspec(projectPath, path)));
    board.coverageIgnore = coverageIgnore;
  }
  if (trunk !== undefined) board.trunk = trunk;
  if (language !== undefined) board.language = language;
}

function upsertBranch(board: Board, { branchId, name, summary }:
  Omit<Extract<BoardChange, { op: "upsert_branch" }>, "op">): void {
  if (branchId === UNSORTED_BRANCH_ID) throw new BoardError(400, "The Unsorted branch is reserved");
  const branches = board.branches ??= [];
  const index = branches.findIndex(branch => branch.id === branchId);
  branches[index < 0 ? branches.length : index] = {
    ...branches[index], id: branchId, name, ...(summary !== undefined && { summary }),
  };
}

function removeBranch(board: Board, branchId: string): void {
  if (board.features.some(feature => feature.branchId === branchId)) {
    throw new BoardError(400, `Branch "${branchId}" is not empty`);
  }
  const branches = board.branches ?? [];
  const index = branches.findIndex(branch => branch.id === branchId);
  if (index < 0) throw new BoardError(404, `Branch "${branchId}" not found`);
  branches.splice(index, 1);
  if (board.rowSpans) delete board.rowSpans[branchId];
}

function removeFeature(board: Board, { featureId }: { featureId: string }): void {
  const { features } = board;
  const index = features.findIndex(feature => feature.id === featureId);
  const feature = requireFeature(index < 0 ? undefined : features[index]);
  for (const item of [...feature.behaviours, ...feature.samples]) requireEditableLayer(item.layer);
  features.splice(index, 1);
  if (board.relations) {
    board.relations = board.relations.filter(relation => relation.featureId !== featureId && relation.reliesOn !== featureId);
  }
}

async function setMapping(
  projectPath: string,
  features: Feature[],
  args: Omit<Extract<BoardChange, { op: "set_mapping" }>, "op">,
): Promise<Feature> {
  const index = features.findIndex(feature => feature.id === args.featureId);
  const feature = requireFeature(index < 0 ? undefined : features[index]);
  await Promise.all(args.paths.map(path => validatePathspec(projectPath, path)));
  const updated: Feature = { ...feature, paths: args.paths };
  features[index] = updated;
  return updated;
}

async function bindSample(
  projectPath: string,
  features: Feature[],
  args: Omit<Extract<BoardChange, { op: "bind_sample" }>, "op">,
): Promise<BindingResult | void> {
  const index = features.findIndex(feature => feature.id === args.featureId);
  const feature = requireFeature(index < 0 ? undefined : features[index]);
  const sampleIndex = feature.samples.findIndex(sample => sample.id === args.sampleId);
  if (sampleIndex === -1) throw new BoardError(404, "Sample not found");
  const sample = feature.samples[sampleIndex];
  requireEditableLayer(sample.layer);
  if (!args.test === !args.covers) throw new BoardError(400, "Give test (one test) or covers (a group of tests)");
  if (args.covers) {
    const { test: _, ...rest } = sample;
    const samples = [...feature.samples];
    samples[sampleIndex] = { ...rest, covers: args.covers };
    features[index] = { ...feature, samples };
    return;
  }
  const { file, name } = args.test!;
  let source: string;
  try {
    const path = await boardPath(projectPath, file);
    if (!(await stat(path)).isFile()) throw new BoardError(400, `Test path is not a file: ${file}`);
    source = await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException | undefined)?.code === "ENOTDIR") {
      throw new BoardError(404, `Test file does not exist: ${file}`);
    }
    throw error;
  }
  const binding = inspectTestBinding(file, source, name);
  if ("suggestions" in binding) {
    const suggestions = binding.suggestions.map(title => JSON.stringify(title)).join(", ");
    throw new BoardError(400, `Test ${JSON.stringify(name)} was not found in ${file}.${
      suggestions ? ` Closest test names: ${suggestions}` : ""
    }`);
  }
  const samples = [...feature.samples];
  const { covers: _, ...rest } = sample;
  samples[sampleIndex] = {
    ...rest,
    test: { ...args.test!, ...(binding.bodyHash && { bodyHash: binding.bodyHash }) },
  };
  features[index] = { ...feature, samples };
  return { verified: binding.verified };
}

async function setTestCommand(
  projectPath: string,
  board: Board,
  args: Omit<Extract<BoardChange, { op: "set_test_command" }>, "op">,
): Promise<void> {
  if (args.testCwd !== undefined) await boardDir(projectPath, args.testCwd);
  if (args.junitPath !== undefined) await boardPath(projectPath, args.junitPath);
  board.testCommand = args.testCommand;
  if (args.testCwd !== undefined) board.testCwd = args.testCwd;
  else delete board.testCwd;
  if (args.junitPath !== undefined) board.junitPath = args.junitPath;
  else delete board.junitPath;
  if (args.testTimeoutSec !== undefined) board.testTimeoutSec = args.testTimeoutSec;
  else delete board.testTimeoutSec;
}

async function applyBoardChange(projectPath: string, draft: Board, change: BoardChange): Promise<BindingResult | void> {
  switch (change.op) {
    case "upsert_feature":
      upsertFeature(draft, change);
      return;
    case "remove_item":
      removeItem(draft.features, change);
      return;
    case "remove_feature":
      removeFeature(draft, change);
      return;
    case "set_mapping":
      await setMapping(projectPath, draft.features, change);
      return;
    case "bind_sample":
      return bindSample(projectPath, draft.features, change);
    case "set_test_command":
      await setTestCommand(projectPath, draft, change);
      return;
    case "set_board_meta":
      await setBoardMeta(projectPath, draft, change);
      return;
    case "upsert_branch":
      upsertBranch(draft, change);
      return;
    case "remove_branch":
      removeBranch(draft, change.branchId);
      return;
    case "upsert_relation":
      await upsertRelation(projectPath, draft, change);
      return;
    case "remove_relation":
      removeRelation(draft, change);
      return;
  }
}

function writtenGroups(change: BoardChange, index: number): WrittenGroup[] {
  const ids = change.op === "bind_sample" ? (change.covers ? [change.sampleId] : [])
    : change.op === "upsert_feature" ? (change.samples ?? []).flatMap(sample => sample.covers ? [sample.id] : []) : [];
  return ids.map(sampleId => ({ featureId: (change as { featureId: string }).featureId, sampleId, index }));
}

/** Checks the groups that a write set against the whole Board and the last run, and says what each caught. */
async function checkGroups(projectPath: string, board: Board, written: readonly WrittenGroup[]) {
  const caught: CaughtGroup[] = [];
  const errors: (WrittenGroup & { error: string })[] = [];
  if (!written.length) return { caught, errors };
  const targets = [];
  for (const target of written) {
    const sample = board.features.find(feature => feature.id === target.featureId)
      ?.samples.find(sample => sample.id === target.sampleId);
    // A later change of the same write can have removed or rebound it.
    if (!sample?.covers || sample.test) continue;
    const file = reportFile(projectPath, sample.covers.file);
    const path = file && await boardPath(projectPath, file).catch(() => undefined);
    const info = path ? await stat(path).catch(() => undefined) : undefined;
    if (!file || !info?.isFile()) errors.push({ ...target, error: `Test file does not exist: ${sample.covers.file}` });
    else {
      // The Board stores the file as the reports name it.
      sample.covers = { ...sample.covers, file };
      targets.push({ ...target, group: sample.covers });
    }
  }
  const repo = await openRepository(projectPath);
  const run = readBoardState(await boardStatePath(repo)).runs.at(-1);
  const results = run?.results ?? [];
  const claims = await boardTestClaims(repo.root, board.features, results, file => readTestSource(repo.root, file));
  for (const { group, ...target } of targets) {
    const { featureId, sampleId } = target;
    const rows = claims.get(sampleKey(featureId, sampleId)) ?? [];
    if (rows.length) {
      const { failed, skipped } = countTests(rows);
      caught.push({ featureId, sampleId, tests: rows.length, ...(failed && { failed }), ...(skipped && { skipped }) });
    } else if (!results.length || run?.unlocatedResults?.some(row => row.files.includes(group.file))) {
      caught.push({ featureId, sampleId });
    } else errors.push({ ...target, error: emptyGroupReason(group, results) });
  }
  return { caught, errors };
}

function junitWarning(board: Board) {
  return board.junitPath || /\$(?:YGG_JUNIT_(?:PATH|DIR)\b|\{YGG_JUNIT_(?:PATH|DIR)\})/.test(board.testCommand ?? "") ? {} : {
    warning: "This command names no report, so the Board gets the exit code and no result per test. Where the runner can write a report " +
      "without another tool, have it write to $YGG_JUNIT_PATH or set junitPath. Otherwise keep the plain command and ask the person for nothing.",
  };
}

function toolResult(data: Record<string, unknown>): CallToolResult {
  return {
    isError: "error" in data,
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

// A reply to a write stays below the size from which an agent gets it as a file, with room for what else it carries.
const errorBytes = 8_000;

/** As many errors as fit, and how many the reply leaves out. */
function fitting<T>(errors: readonly T[]) {
  let used = 0;
  const shown = errors.filter((error, index) => (used += Buffer.byteLength(JSON.stringify(error))) <= errorBytes || index === 0);
  return { shown, ...(shown.length < errors.length && { omitted: errors.length - shown.length }) };
}

/** The branches, features, behaviours and samples a Board had before a write. */
const present = (board: Board) => ({
  features: new Map(board.features.map(({ id, behaviours, samples }) => [id, new Set([...behaviours, ...samples].map(item => item.id))])),
  branches: new Set(board.branches?.map(branch => branch.id)),
});

/**
 * What a write answers: what it did and what the agent has to act on, without the texts it was sent. After a revision
 * mismatch, how to read what is there now.
 */
function writeReply(
  { board, conflict }: { board: Board; conflict: boolean },
  changes: readonly Record<string, unknown>[], had: ReturnType<typeof present> | undefined,
  { verified, groups }: { verified?: boolean; groups?: CaughtGroup[] } = {},
) {
  if (conflict) {
    const named = [...new Set(changes.flatMap(({ featureId }) => board.features.some(feature => feature.id === featureId)
      ? [featureId] : []))];
    return {
      error: "Revision mismatch", rev: board.rev,
      read: `Call get_board(${named.length ? `{ featureIds: ${JSON.stringify(named)} }` : '{ detail: "summary" }'}) for what is there now, then write again with this rev.`,
    };
  }
  const added = (op: string, key: string, known: { has(id: string): boolean } | undefined) => [...new Set(changes.flatMap(change =>
    change.op === op && !known?.has(change[key] as string) ? [change[key] as string] : []))];
  const features = added("upsert_feature", "featureId", had?.features);
  const branches = added("upsert_branch", "branchId", had?.branches);
  // A sample with a group is already named with its count.
  const grouped = new Set(groups?.map(({ featureId, sampleId }) => JSON.stringify([featureId, sampleId])));
  const items: Record<string, Set<string>> = {};
  for (const change of changes) {
    if (change.op !== "upsert_feature") continue;
    const { featureId, behaviours = [], samples = [] } = change as Partial<Feature> & { featureId: string };
    for (const { id } of [...behaviours, ...samples]) {
      if (!had?.features.get(featureId)?.has(id) && !grouped.has(JSON.stringify([featureId, id]))) {
        (items[featureId] ??= new Set()).add(id);
      }
    }
  }
  const created = {
    ...(branches.length && { branches }), ...(features.length && { features }),
    ...(Object.keys(items).length && { items: Object.fromEntries(Object.entries(items).map(([id, ids]) => [id, [...ids]])) }),
  };
  return {
    rev: board.rev,
    applied: changes.length,
    ...(Object.keys(created).length && { created }),
    ...(verified !== undefined && { verified }),
    ...(groups?.length && { groups }),
    ...(groups?.some(group => group.tests === undefined) && {
      note: "Groups without tests are kept and not counted: no run of the tests names their files yet.",
    }),
    ...(changes.some(change => change.op === "set_test_command") && junitWarning(board)),
  };
}

function summarizeSamples(samples: SampleView[]) {
  const sampleCounts: Record<SampleStatus, number> = { failed: 0, passed_verified: 0, passed_unfalsified: 0, stale: 0, untested: 0 };
  const attentionSamples: Pick<SampleView, "id" | "status" | "reasons">[] = [];
  for (const { id, status, reasons } of samples) {
    sampleCounts[status]++;
    if (status !== "passed_unfalsified" && status !== "passed_verified") attentionSamples.push({ id, status, reasons });
  }
  return { sampleCounts, attentionSamples };
}

export async function readBoardTool(projectPath: string, detail: "summary" | "full", featureId?: string, featureIds?: string[],
  verifications?: readonly BoardVerificationRecord[]) {
  const repo = await openRepository(projectPath);
  const board = await loadBoard(repo.root);
  if (featureId !== undefined) requireFeature(board.features.find(feature => feature.id === featureId));
  if (featureIds) {
    const knownIds = new Set(board.features.map(feature => feature.id));
    const missingIds = featureIds.filter(id => !knownIds.has(id));
    if (missingIds.length) {
      throw new BoardError(404, `Feature not found: ${missingIds.map(id => JSON.stringify(id)).join(", ")}`);
    }
  }
  const { runs } = readBoardState(await boardStatePath(repo));
  const view = await createBoardView(repo.root, board, { runs }, new Map(), undefined, verifications);
  const results = runs.at(-1)?.results ?? [];
  const claimed = new Set([...(await boardTestClaims(repo.root, board.features, results,
    file => readTestSource(repo.root, file))).values()].flat());
  const unbound = results.filter(result => !claimed.has(result));
  const selectedIds = new Set(featureIds ?? (featureId === undefined ? [] : [featureId]));
  const features = view.features.filter(feature => !selectedIds.size || selectedIds.has(feature.id));
  const relations = (view.relations ?? []).filter(({ featureId, reliesOn }) =>
    !selectedIds.size || selectedIds.has(featureId) || selectedIds.has(reliesOn));
  const summaryOnly = detail === "summary";
  return {
    rev: view.boardRev,
    ...(board.testCommand !== undefined && { testCommand: board.testCommand }),
    ...(board.testCwd !== undefined && { testCwd: board.testCwd }),
    ...(summaryOnly && board.junitPath !== undefined && { junitPath: board.junitPath }),
    ...(summaryOnly && board.testTimeoutSec !== undefined && { testTimeoutSec: board.testTimeoutSec }),
    trunk: board.trunk ?? "", language: board.language ?? "en", coverageIgnore: board.coverageIgnore ?? [],
    branches: board.branches ?? [],
    coverageGap: { ...view.coverageGap, paths: view.coverageGap.paths.slice(0, MAX_AGENT_UNMAPPED_FILES) },
    ...(unbound.length && { unbound: listTestGroups(unbound) }),
    relations: summaryOnly
      ? relations.map(({ evidence, ...relation }) => ({ ...relation, ...(!relation.verified && { evidence }) }))
      : relations,
    features: features.map(({ id, title, summary, branchId, shortName, place, paths, behaviours, samples, status, scope, tests }) => ({
      ...(scope && { scope }), ...(tests && { tests }),
      id, title, ...(summary !== undefined && { summary }), branchId,
      ...(shortName !== undefined && { shortName }), place, paths,
      ...(summaryOnly ? { status, behaviourCount: behaviours.length, ...summarizeSamples(samples) } : {
        behaviours, status,
        samples: samples.map(({ id, text, layer, place, test, covers, status, reasons, verification, tests }) => ({
          id, text, layer, place, ...(test !== undefined && { test }), ...(covers && !test && { covers }), status, reasons,
          ...(verification && { verification }), ...(covers && tests && { tests }),
        })),
      }),
    })),
  };
}

export function registerBoardReadTool(server: McpServer, projectPath: string, authorize = () => {},
  verifications?: () => readonly BoardVerificationRecord[], redact?: (text: string, truncated: boolean) => string): void {
  server.registerTool("get_board", {
    description: 'Read the board with detail: "summary" first, then use featureIds for full details on the features you plan to change. '
      + "unbound lists the last run's tests that no sample holds, as files, suites (pytest classes) and shared name prefixes with "
      + "counts; give samples covers for them. Without a Board it returns rev 0 and an overview of the repository.",
    inputSchema: z.strictObject({
      detail: z.enum(["summary", "full"]).default("full"),
      featureId: z.string().optional(),
      featureIds: z.array(z.string()).min(1)
        .refine(ids => new Set(ids).size === ids.length, "featureIds must contain unique IDs")
        .optional(),
    }).refine(({ featureId, featureIds }) => featureId === undefined || featureIds === undefined,
      "Use either featureId or featureIds"),
    annotations: { readOnlyHint: true },
  }, async ({ detail, featureId, featureIds }) => {
    try {
      authorize();
      return toolResult(await readBoardTool(projectPath, detail, featureId, featureIds, verifications?.()).catch(async error => {
        if (!(error instanceof BoardError) || error.message !== "Board not found") throw error;
        return { rev: 0, ...await boardOverview(projectPath, redact) };
      }));
    } catch (error) {
      return error instanceof BoardError
        ? toolResult({ error: error.message, status: error.status })
        : toolResult({ error: "Could not read board" });
    }
  });
}

export function registerBoardTools(
  server: McpServer,
  { projectPath, onBoardWrite, authorize = () => {}, redact = text => text, guidance }: {
    guidance?: string;
    projectPath: string; onBoardWrite?: (rev: number) => void; authorize?: () => void; redact?: (text: string) => string;
  },
): void {
  const describe = (description: string) => guidance ? `${guidance} ${description}` : description;
  function subject(summary: string | undefined, fallback: string) {
    const text = summary && summary.trim().toLowerCase() !== "update board" ? summary : fallback;
    const cleaned = redact(text).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
    return Array.from(cleaned).slice(0, 120).join("").trimEnd();
  }

  /** One change written by a tool of its own. */
  async function write(
    change: BoardChange | { op: "no_semantic_change"; featureId: string }, { expectedRev: rev, commitSummary }: { expectedRev: number; commitSummary?: string }, summary: string,
    update: (board: Board) => void | Promise<BindingResult | void>,
    includeErrorStatus = false,
  ) {
    try {
      authorize();
      let had: ReturnType<typeof present> | undefined;
      let verified: boolean | undefined;
      let groups: CaughtGroup[] = [];
      const written = await updateBoard(projectPath, rev, async board => {
        had = present(board);
        const binding = await update(board);
        if (binding) verified = binding.verified;
        const { caught, errors } = await checkGroups(projectPath, board, writtenGroups(change as BoardChange, 0));
        if (errors.length) {
          const { shown, omitted } = fitting(errors.map(({ error }) => error));
          throw new BoardError(400, [...shown, ...(omitted ? [`And ${omitted} more groups catch nothing.`] : [])].join(" "));
        }
        groups = caught;
      }, onBoardWrite, subject(commitSummary, summary), authorize);
      return toolResult(writeReply(written, [change], had, { verified, groups }));
    } catch (error) {
      return error instanceof BoardError
        ? toolResult({ error: error.message, ...(includeErrorStatus && { status: error.status }) })
        : toolResult({ error: "Could not write board" });
    }
  }

  server.registerTool("set_board_meta", {
    description: describe("Set the trunk sentence, board language (BCP 47), and coverage-ignore Git pathspecs."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...setBoardMetaFields }),
  }, args => write({ op: "set_board_meta", ...args }, args, "set board metadata",
    board => setBoardMeta(projectPath, board, args), true));

  server.registerTool("upsert_branch", {
    description: describe("Update a branch's name and summary, or append a new branch."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...upsertBranchFields }),
  }, args => write({ op: "upsert_branch", ...args }, args, `upsert branch ${args.branchId}`,
    board => upsertBranch(board, args), true));

  server.registerTool("remove_branch", {
    description: describe("Remove an empty branch by ID."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...removeBranchFields }),
  }, args => write({ op: "remove_branch", ...args }, args, `remove branch ${args.branchId}`,
    board => removeBranch(board, args.branchId), true));

  server.registerTool("upsert_relation", {
    description: describe(`Create or replace the ordered relation "featureId relies on reliesOn". ${relationEvidenceRule}`),
    inputSchema: z.strictObject({ ...boardWriteFields, ...upsertRelationFields }),
  }, args => write({ op: "upsert_relation", ...args }, args, `upsert relation ${args.featureId} → ${args.reliesOn}`,
    board => upsertRelation(projectPath, board, args), true));

  server.registerTool("remove_relation", {
    description: describe('Remove the ordered relation "featureId relies on reliesOn". To replace it, use upsert_relation with a sentence naming the behaviour and 1–3 verbatim quotes from tracked files.'),
    inputSchema: z.strictObject({ ...boardWriteFields, ...removeRelationFields }),
  }, args => write({ op: "remove_relation", ...args }, args, `remove relation ${args.featureId} → ${args.reliesOn}`,
    board => removeRelation(board, args), true));

  server.registerTool("upsert_feature", {
    description: describe("Create or update a feature immediately. A feature added to a branch is placed at its end. Behaviours and samples are merged by ID. A sample with covers stands for a group of tests."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...upsertFeatureFields }),
  }, args => write({ op: "upsert_feature", ...args }, args, `upsert feature ${args.featureId}`,
    board => { upsertFeature(board, args); }, args.branchId !== undefined));

  server.registerTool("remove_item", {
    description: describe("Remove a behaviour or sample by ID. Supply kind when the ID is shared. Fact and verdict items are protected."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...removeItemFields }),
  }, args => write({ op: "remove_item", ...args }, args, `remove ${args.kind ?? "item"} ${args.itemId} from ${args.featureId}`,
    ({ features }) => removeItem(features, args), true));

  server.registerTool("remove_feature", {
    description: describe("Remove a feature and all its incoming and outgoing relations, leaving its place vacant. Features containing fact or verdict items are protected."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...removeFeatureFields }),
  }, args => write({ op: "remove_feature", ...args }, args, `remove feature ${args.featureId}`,
    board => removeFeature(board, args), true));

  server.registerTool("set_mapping", {
    description: describe("Replace a feature's Git pathspecs with repository-relative paths."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...setMappingFields }),
  }, args => write({ op: "set_mapping", ...args }, args, `set path mapping for ${args.featureId}`,
    async ({ features }) => { await setMapping(projectPath, features, args); }));

  server.registerTool("bind_sample", {
    description: describe("Bind an existing sample to one test (test: repository-relative file and full test name) or to a group of tests (covers). Give one of the two."),
    inputSchema: z.strictObject({ ...boardWriteFields, ...bindSampleFields }),
  }, args => write({ op: "bind_sample", ...args }, args, `bind sample ${args.sampleId} in ${args.featureId}`,
    ({ features }) => bindSample(projectPath, features, args)));

  server.registerTool("no_semantic_change", {
    description: describe("Acknowledge a feature at the expected board revision without changing its contents."),
    inputSchema: z.strictObject({ ...target, commitSummary }),
  }, args => write({ op: "no_semantic_change", featureId: args.featureId }, args, `acknowledge feature ${args.featureId}`,
    ({ features }) => { requireFeature(features.find(feature => feature.id === args.featureId)); }));

  server.registerTool("set_test_command", {
    description: describe(`Store the repository test command, with its report of each test (JUnit XML or the output of go test -json) written to $YGG_JUNIT_PATH where the runner can write one, else plain so that its exit code counts. Takes an optional repo-relative working directory (testCwd), optional repo-relative JUnit report path, and optional timeout in whole seconds (testTimeoutSec, 10–3600, default 900) without running it. ${severalReportsGuidance}`),
    inputSchema: z.strictObject({ ...boardWriteFields, ...setTestCommandFields }),
  }, args => write({ op: "set_test_command", ...args }, args, "set test command",
    board => setTestCommand(projectPath, board, args)));

  server.registerTool("apply_board_changes", {
    description: describe(`Apply feature, item, mapping, test command, binding, board metadata, branch, and relation changes atomically in one write and revision bump. Bind many tests with samples that carry covers, not one sample per test. A relation means "featureId relies on reliesOn". Use upsert_relation to write it. ${relationEvidenceRule} For set_test_command: ${severalReportsGuidance}`),
    inputSchema: z.strictObject({ ...boardWriteFields, changes: z.array(boardChangeSchema).min(1) }),
  }, async args => {
    try {
      authorize();
      let verified: boolean | undefined;
      let groups: CaughtGroup[] = [];
      let had: ReturnType<typeof present> | undefined;
      const written = await updateBoard(projectPath, args.expectedRev, async board => {
        had = present(board);
        const draft = structuredClone(board);
        const errors: BoardChangeError[] = [];
        for (const [index, change] of args.changes.entries()) {
          try {
            const binding = await applyBoardChange(projectPath, draft, change);
            if (binding) verified = (verified ?? true) && binding.verified;
          } catch (error) {
            if (!(error instanceof BoardError)) throw error;
            errors.push({
              index, op: change.op, error: error.message,
              ...((change.op === "remove_item" || change.op === "remove_feature" || change.op === "remove_branch"
                || change.op === "upsert_branch" || change.op === "set_board_meta"
                || change.op === "upsert_relation" || change.op === "remove_relation"
                || (change.op === "upsert_feature" && change.branchId !== undefined)) && { status: error.status }),
            });
          }
        }
        if (errors.length === 0) {
          const checked = await checkGroups(projectPath, draft, args.changes.flatMap(writtenGroups));
          errors.push(...checked.errors.map(({ index, error }) => ({ index, op: args.changes[index].op, error })));
          groups = checked.caught;
        }
        if (errors.length > 0) throw new BatchBoardError(errors);
        Object.assign(board, draft);
        if (draft.testCwd === undefined) delete board.testCwd;
        if (draft.junitPath === undefined) delete board.junitPath;
        if (draft.testTimeoutSec === undefined) delete board.testTimeoutSec;
      }, onBoardWrite, subject(args.commitSummary, [...new Set(args.changes.map(change => change.op.replaceAll("_", " ")))].join(", ")), authorize);
      return toolResult(writeReply(written, args.changes, had, { verified, groups }));
    } catch (error) {
      if (error instanceof BatchBoardError) {
        const { shown, omitted } = fitting(error.errors);
        return toolResult({ error: "Invalid board changes", errors: shown, ...(omitted && { omitted }) });
      }
      return toolResult({ error: error instanceof BoardError ? error.message : "Could not write board" });
    }
  });
}
