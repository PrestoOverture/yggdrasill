import { readFile, stat } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  behaviourSchema, layerSchema, sampleSchema, testIdentitySchema, testTimeoutSecSchema,
  type Behaviour, type Board, type Feature, type Layer,
} from "@ygg/protocol";
import { z } from "zod";
import { inspectTestBinding } from "../board/body-hash.js";
import { boardDir, boardPath, isMissing, loadBoard, validatePathspec } from "../board/files.js";
import { BoardError, openRepository } from "../board/git.js";
import { boardStatePath, readBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import { nextFeatureSlot, updateBoard } from "../board/write.js";

const id = z.string().min(1);
const expectedRev = z.int().nonnegative();
const target = { featureId: id, expectedRev };
const editableLayer = layerSchema.extract(["intent", "inference", "hypothesis"]);
const editableBehaviour = behaviourSchema.extend({ id, layer: editableLayer }).strict();
const editableSample = sampleSchema.omit({ test: true }).extend({ id, layer: editableLayer }).strict();
const testCommand = z.string()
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
  featureId: id,
  title: z.string().min(1),
  summary: z.string().optional(),
  behaviours: z.array(editableBehaviour).optional(),
  samples: z.array(editableSample).optional(),
};
const removeFeatureFields = { featureId: id };
const removeItemFields = { ...removeFeatureFields, itemId: id };
const setMappingFields = { featureId: id, paths: z.array(z.string().min(1)) };
const bindSampleFields = {
  featureId: id,
  sampleId: id,
  test: testIdentitySchema.extend({ file: id, name: id }).strict(),
};
const setTestCommandFields = { testCommand, testCwd, junitPath, testTimeoutSec };

const boardChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("upsert_feature"), ...upsertFeatureFields }),
  z.strictObject({ op: z.literal("remove_feature"), ...removeFeatureFields }),
  z.strictObject({ op: z.literal("remove_item"), ...removeItemFields }),
  z.strictObject({ op: z.literal("set_mapping"), ...setMappingFields }),
  z.strictObject({ op: z.literal("bind_sample"), ...bindSampleFields }),
  z.strictObject({ op: z.literal("set_test_command"), ...setTestCommandFields }),
]);

type BoardChange = z.infer<typeof boardChangeSchema>;
type BoardChangeError = { index: number; op: BoardChange["op"]; error: string; status?: number };
type BindingResult = { verified: boolean };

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
  features: Feature[],
  args: Omit<Extract<BoardChange, { op: "upsert_feature" }>, "op">,
): Feature {
  const index = features.findIndex(feature => feature.id === args.featureId);
  const feature = (index < 0 ? undefined : features[index]) ?? {
    id: args.featureId, slot: nextFeatureSlot(features),
    paths: [], behaviours: [], samples: [],
  };
  const updated: Feature = {
    ...feature,
    title: args.title,
    ...(args.summary === undefined ? {} : { summary: args.summary }),
    behaviours: args.behaviours ? mergeItems(feature.behaviours, args.behaviours) : feature.behaviours,
    samples: args.samples ? mergeItems(feature.samples, args.samples) : feature.samples,
  };
  features[index < 0 ? features.length : index] = updated;
  return updated;
}

function removeItem(features: Feature[], { featureId, itemId }: { featureId: string; itemId: string }): void {
  const feature = requireFeature(features.find(feature => feature.id === featureId));
  const matches = [feature.behaviours, feature.samples].flatMap(items =>
    items.flatMap((item, index) => item.id === itemId ? [{ items, item, index }] : []));
  if (!matches.length) throw new BoardError(404, "Board item not found");
  if (matches.length > 1) throw new BoardError(400, "Ambiguous board item ID");
  const [{ items, item, index }] = matches;
  requireEditableLayer(item.layer);
  items.splice(index, 1);
}

function removeFeature(features: Feature[], { featureId }: { featureId: string }): void {
  const index = features.findIndex(feature => feature.id === featureId);
  const feature = requireFeature(index < 0 ? undefined : features[index]);
  for (const item of [...feature.behaviours, ...feature.samples]) requireEditableLayer(item.layer);
  features.splice(index, 1);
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
): Promise<BindingResult> {
  const index = features.findIndex(feature => feature.id === args.featureId);
  const feature = requireFeature(index < 0 ? undefined : features[index]);
  const sampleIndex = feature.samples.findIndex(sample => sample.id === args.sampleId);
  if (sampleIndex === -1) throw new BoardError(404, "Sample not found");
  const sample = feature.samples[sampleIndex];
  requireEditableLayer(sample.layer);
  const { file, name } = args.test;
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
  samples[sampleIndex] = {
    ...sample,
    test: { ...args.test, ...(binding.bodyHash && { bodyHash: binding.bodyHash }) },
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
      upsertFeature(draft.features, change);
      return;
    case "remove_item":
      removeItem(draft.features, change);
      return;
    case "remove_feature":
      removeFeature(draft.features, change);
      return;
    case "set_mapping":
      await setMapping(projectPath, draft.features, change);
      return;
    case "bind_sample":
      return bindSample(projectPath, draft.features, change);
    case "set_test_command":
      await setTestCommand(projectPath, draft, change);
      return;
  }
}

function toolResult(data: Record<string, unknown>): CallToolResult {
  return {
    isError: "error" in data,
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function registerBoardReadTool(server: McpServer, projectPath: string): void {
  server.registerTool("get_board", {
    description: "Read the current board revision, feature and sample IDs, test statuses, and board-wide coverage gap. Pass featureId to read one feature.",
    inputSchema: z.strictObject({ featureId: z.string().optional() }),
    annotations: { readOnlyHint: true },
  }, async ({ featureId }) => {
    try {
      const repo = await openRepository(projectPath);
      const board = await loadBoard(repo.root);
      if (featureId !== undefined) requireFeature(board.features.find(feature => feature.id === featureId));
      const { runs } = readBoardState(await boardStatePath(repo));
      const view = await createBoardView(repo.root, board, { runs }, new Map());
      const features = view.features.filter(feature => featureId === undefined || feature.id === featureId);
      return toolResult({
        rev: view.boardRev,
        ...(board.testCommand !== undefined && { testCommand: board.testCommand }),
        ...(board.testCwd !== undefined && { testCwd: board.testCwd }),
        coverageGap: view.coverageGap,
        features: features.map(({ id, title, summary, paths, behaviours, samples, status }) => ({
          id, title, ...(summary !== undefined && { summary }), paths, behaviours, status,
          samples: samples.map(({ id, text, layer, test, status, reasons }) => ({
            id, text, layer, ...(test !== undefined && { test }), status, reasons,
          })),
        })),
      });
    } catch (error) {
      return error instanceof BoardError
        ? toolResult({ error: error.message, status: error.status })
        : toolResult({ error: "Could not read board" });
    }
  });
}

export function registerBoardTools(
  server: McpServer,
  { projectPath, onBoardWrite }: { projectPath: string; onBoardWrite?: (rev: number) => void },
): void {
  async function write(
    { featureId, expectedRev: rev }: { featureId: string; expectedRev: number },
    update: (features: Feature[]) => void | Promise<BindingResult | void>,
    includeErrorStatus = false,
  ) {
    try {
      const result: Partial<BindingResult> = {};
      const { board, conflict } = await updateBoard(projectPath, rev, async ({ features }) => {
        Object.assign(result, await update(features));
      }, onBoardWrite);
      return toolResult({
        ...(conflict && { error: "Revision mismatch" }),
        rev: board.rev,
        feature: board.features.find(feature => feature.id === featureId) ?? null,
        ...result,
      });
    } catch (error) {
      return error instanceof BoardError
        ? toolResult({ error: error.message, ...(includeErrorStatus && { status: error.status }) })
        : toolResult({ error: "Could not write board" });
    }
  }

  server.registerTool("upsert_feature", {
    description: "Create or update a feature immediately. Behaviours and samples are merged by ID.",
    inputSchema: z.strictObject({ expectedRev, ...upsertFeatureFields }),
  }, args => write(args, features => { upsertFeature(features, args); }));

  server.registerTool("remove_item", {
    description: "Remove a behaviour or sample by ID. Fact and verdict items are protected.",
    inputSchema: z.strictObject({ expectedRev, ...removeItemFields }),
  }, args => write(args, features => removeItem(features, args), true));

  server.registerTool("remove_feature", {
    description: "Remove a feature and free its slot. Features containing fact or verdict items are protected.",
    inputSchema: z.strictObject({ expectedRev, ...removeFeatureFields }),
  }, args => write(args, features => removeFeature(features, args), true));

  server.registerTool("set_mapping", {
    description: "Replace a feature's Git pathspecs with repository-relative paths.",
    inputSchema: z.strictObject({ expectedRev, ...setMappingFields }),
  }, args => write(args, async features => { await setMapping(projectPath, features, args); }));

  server.registerTool("bind_sample", {
    description: "Bind an existing sample to a repository-relative test file and full test name.",
    inputSchema: z.strictObject({ expectedRev, ...bindSampleFields }),
  }, args => write(args, features => bindSample(projectPath, features, args)));

  server.registerTool("no_semantic_change", {
    description: "Acknowledge a feature at the expected board revision without changing its contents.",
    inputSchema: z.strictObject(target),
  }, args => write(args, features => { requireFeature(features.find(feature => feature.id === args.featureId)); }));

  server.registerTool("set_test_command", {
    description: "Store the repository test command, optional repo-relative working directory (testCwd), optional repo-relative JUnit report path, and optional timeout in whole seconds (testTimeoutSec, 10–3600, default 900) without running it.",
    inputSchema: z.strictObject({ expectedRev, ...setTestCommandFields }),
  }, async args => {
    try {
      const { board, conflict } = await updateBoard(
        projectPath,
        args.expectedRev,
        board => setTestCommand(projectPath, board, args),
        onBoardWrite,
      );
      return toolResult({
        ...(conflict && { error: "Revision mismatch" }),
        rev: board.rev,
        ...(board.testCommand !== undefined && { testCommand: board.testCommand }),
        ...(board.testCwd !== undefined && { testCwd: board.testCwd }),
        ...(board.junitPath !== undefined && { junitPath: board.junitPath }),
        ...(board.testTimeoutSec !== undefined && { testTimeoutSec: board.testTimeoutSec }),
      });
    } catch (error) {
      return toolResult({ error: error instanceof BoardError ? error.message : "Could not write board" });
    }
  });

  server.registerTool("apply_board_changes", {
    description: "Apply multiple board changes (upsert_feature, remove_item, remove_feature, set_mapping, bind_sample, set_test_command) atomically in one write and revision bump.",
    inputSchema: z.strictObject({ expectedRev, changes: z.array(boardChangeSchema).min(1) }),
  }, async args => {
    try {
      let verified: boolean | undefined;
      const { board, conflict } = await updateBoard(projectPath, args.expectedRev, async board => {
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
              ...((change.op === "remove_item" || change.op === "remove_feature") && { status: error.status }),
            });
          }
        }
        if (errors.length > 0) throw new BatchBoardError(errors);
        board.features = draft.features;
        if (draft.testCommand !== undefined) board.testCommand = draft.testCommand;
        if (draft.testCwd !== undefined) board.testCwd = draft.testCwd;
        else delete board.testCwd;
        if (draft.junitPath !== undefined) board.junitPath = draft.junitPath;
        else delete board.junitPath;
        if (draft.testTimeoutSec !== undefined) board.testTimeoutSec = draft.testTimeoutSec;
        else delete board.testTimeoutSec;
      }, onBoardWrite);
      if (conflict) {
        return toolResult({ error: "Revision mismatch", rev: board.rev, features: board.features });
      }
      const touchedIds = new Set<string>();
      let touchedTestCommand = false;
      for (const change of args.changes) {
        if (change.op === "set_test_command") touchedTestCommand = true;
        else touchedIds.add(change.featureId);
      }
      return toolResult({
        rev: board.rev,
        applied: args.changes.length,
        features: board.features.filter(feature => touchedIds.has(feature.id)),
        ...(verified !== undefined && { verified }),
        ...(touchedTestCommand && {
          testCommand: board.testCommand,
          ...(board.testCwd !== undefined && { testCwd: board.testCwd }),
          ...(board.junitPath !== undefined && { junitPath: board.junitPath }),
          ...(board.testTimeoutSec !== undefined && { testTimeoutSec: board.testTimeoutSec }),
        }),
      });
    } catch (error) {
      if (error instanceof BatchBoardError) {
        return toolResult({ error: "Invalid board changes", errors: error.errors });
      }
      return toolResult({ error: error instanceof BoardError ? error.message : "Could not write board" });
    }
  });
}
