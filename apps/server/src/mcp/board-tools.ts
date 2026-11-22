import { readFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { behaviourSchema, layerSchema, sampleSchema, testIdentitySchema, type Feature } from "@ygg/protocol";
import { z } from "zod";
import { bodyHash } from "../board/body-hash.js";
import { boardPath, isMissing, validatePathspec } from "../board/files.js";
import { BoardError } from "../board/git.js";
import { nextFeatureSlot, updateBoard } from "../board/write.js";

const id = z.string().min(1);
const target = { featureId: id, expectedRev: z.int().nonnegative() };
const draftLayer = layerSchema.exclude(["fact"]);
const draftBehaviour = behaviourSchema.extend({ id, layer: draftLayer }).strict();
const draftSample = sampleSchema.omit({ test: true }).extend({ id, layer: draftLayer }).strict();

function requireFeature(feature: Feature | undefined): Feature {
  if (!feature) throw new BoardError(404, "Feature not found");
  return feature;
}

function mergeDrafts<T extends { id: string; layer: string }>(existing: T[], changes: T[]): T[] {
  const entries = new Map(existing.map(entry => [entry.id, entry]));
  for (const change of changes) {
    const prior = entries.get(change.id);
    if (prior?.layer === "fact") throw new BoardError(400, "Fact entries cannot be edited");
    entries.set(change.id, { ...prior, ...change });
  }
  return [...entries.values()];
}

function toolResult(data: Record<string, unknown>): CallToolResult {
  return {
    isError: "error" in data,
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function registerBoardTools(
  server: McpServer,
  { projectPath, onBoardWrite }: { projectPath: string; onBoardWrite?: (rev: number) => void },
): void {
  async function write(
    { featureId, expectedRev }: { featureId: string; expectedRev: number },
    update: (feature: Feature | undefined, features: Feature[]) => Feature | Promise<Feature>,
  ) {
    try {
      const { board, conflict } = await updateBoard(projectPath, expectedRev, async ({ features }) => {
        const index = features.findIndex(feature => feature.id === featureId);
        features[index < 0 ? features.length : index] = await update(features[index], features);
      }, onBoardWrite);
      return toolResult({
        ...(conflict && { error: "Revision mismatch" }),
        rev: board.rev,
        feature: board.features.find(feature => feature.id === featureId) ?? null,
      });
    } catch (error) {
      return toolResult({ error: error instanceof BoardError ? error.message : "Could not write board" });
    }
  }

  server.registerTool("upsert_feature", {
    description: "Create or update a feature draft. Behaviours and samples are merged by ID.",
    inputSchema: z.strictObject({
      ...target, title: z.string().min(1), summary: z.string().optional(),
      behaviours: z.array(draftBehaviour).optional(), samples: z.array(draftSample).optional(),
    }),
  }, (args) => write(args, (current, features) => {
    const feature = current ?? {
      id: args.featureId, slot: nextFeatureSlot(features), confirmed: false,
      paths: [], behaviours: [], samples: [],
    };
    return {
      ...feature,
      title: args.title,
      ...(args.summary === undefined ? {} : { summary: args.summary }),
      behaviours: args.behaviours ? mergeDrafts(feature.behaviours, args.behaviours) : feature.behaviours,
      samples: args.samples ? mergeDrafts(feature.samples, args.samples) : feature.samples,
    };
  }));

  server.registerTool("set_mapping", {
    description: "Replace a feature's Git pathspecs with repository-relative paths.",
    inputSchema: z.strictObject({ ...target, paths: z.array(z.string().min(1)) }),
  }, (args) => write(args, async current => {
    const feature = requireFeature(current);
    await Promise.all(args.paths.map(path => validatePathspec(projectPath, path)));
    return { ...feature, paths: args.paths };
  }));

  server.registerTool("bind_sample", {
    description: "Bind an existing sample to a repository-relative test file and full test name.",
    inputSchema: z.strictObject({
      ...target, sampleId: id, test: testIdentitySchema.extend({ file: id, name: id }).strict(),
    }),
  }, (args) => write(args, async current => {
    const feature = requireFeature(current);
    const index = feature.samples.findIndex(sample => sample.id === args.sampleId);
    if (index === -1) throw new BoardError(404, "Sample not found");
    const path = await boardPath(projectPath, args.test.file);
    const source = await readFile(path, "utf8").catch(error => {
      if (!isMissing(error)) throw error;
    });
    const hash = source === undefined ? undefined : bodyHash(args.test.file, source, args.test.name);
    const samples = [...feature.samples];
    samples[index] = { ...samples[index], test: { ...args.test, ...(hash && { bodyHash: hash }) } };
    return { ...feature, samples };
  }));

  server.registerTool("no_semantic_change", {
    description: "Acknowledge a feature at the expected board revision without changing its contents.",
    inputSchema: z.strictObject(target),
  }, args => write(args, requireFeature));
}
