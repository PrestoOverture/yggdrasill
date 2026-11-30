import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { validBoardRelations, type Board, type Relation, type RelationView } from "@ygg/protocol";
import { boardPath, validateRelativeBoardPath } from "./files.js";
import { BoardError, git, gitFields } from "./git.js";

const maxEvidenceBytes = 1024 * 1024;
const lineBreak = /[\r\n\v\f\u0085\u2028\u2029]/u;
type RelationPair = Pick<Relation, "featureId" | "reliesOn">;

export function relationIndex(board: Board, { featureId, reliesOn }: RelationPair): number {
  return board.relations?.findIndex(relation => relation.featureId === featureId && relation.reliesOn === reliesOn) ?? -1;
}

function validateEndpoints(board: Board, { featureId, reliesOn }: RelationPair): void {
  if (featureId === reliesOn) throw new BoardError(400, "A feature cannot rely on itself");
  for (const endpoint of [featureId, reliesOn]) {
    if (!board.features.some(feature => feature.id === endpoint)) {
      throw new BoardError(400, `Unknown relation endpoint: ${endpoint}`);
    }
  }
}

async function readTrackedEvidence(root: string, path: string): Promise<Buffer | undefined> {
  const entries = gitFields(await git(root, "--literal-pathspecs", "ls-files", "--stage", "-z", "--", path));
  if (!entries.some(entry => (entry.startsWith("100644 ") || entry.startsWith("100755 "))
    && entry.slice(entry.indexOf("\t") + 1) === path)) return;

  const resolved = await boardPath(root, path);
  if (resolved !== resolve(root, path)) return;
  const expected = await lstat(resolved);
  if (!expected.isFile() || expected.size > maxEvidenceBytes) return;
  const file = await open(resolved, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxEvidenceBytes || info.dev !== expected.dev || info.ino !== expected.ino
      || await boardPath(root, path) !== resolved) return;

    // The extra byte detects a file that grows during the read.
    const data = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (bytesRead === 0) return data.subarray(0, offset);
      offset += bytesRead;
    }
  } finally {
    await file.close();
  }
}

function evidenceMatcher(root: string) {
  const files = new Map<string, Promise<Buffer | undefined>>();
  return async ({ path, quote }: Relation["evidence"][number]): Promise<boolean> => {
    try {
      validateRelativeBoardPath(path);
    } catch {
      return false;
    }
    const normalized = posix.normalize(path);
    let source = files.get(normalized);
    if (!source) {
      source = readTrackedEvidence(root, normalized).catch(() => undefined);
      files.set(normalized, source);
    }
    const bytes = Buffer.from(quote);
    return bytes.toString("utf8") === quote && (await source)?.includes(bytes) === true;
  };
}

export async function viewBoardRelations(root: string, board: Board): Promise<RelationView[]> {
  const matches = evidenceMatcher(root);
  return Promise.all(validBoardRelations(board).map(async relation => {
    const evidence = await Promise.all(relation.evidence.map(async item => ({ ...item, found: await matches(item) })));
    return { ...relation, evidence, verified: evidence.length > 0 && evidence.every(item => item.found) };
  }));
}

export async function upsertRelation(
  root: string, board: Board, { featureId, reliesOn, text, evidence }: Relation,
): Promise<void> {
  validateEndpoints(board, { featureId, reliesOn });
  const sentence = text.trim();
  if (!sentence || [...sentence].length > 120 || lineBreak.test(text)) {
    throw new BoardError(400, "Relation text must be one line of 1–120 characters after trimming");
  }
  if (evidence.length < 1 || evidence.length > 3) {
    throw new BoardError(400, "A relation requires 1–3 evidence items");
  }
  const matches = evidenceMatcher(root);
  for (const item of evidence) {
    const { path, quote } = item;
    if ([...quote].length > 200 || lineBreak.test(quote) || [...quote.replace(/\s/gu, "")].length < 8) {
      throw new BoardError(400, `Evidence quote must be one line of at most 200 characters with at least 8 non-whitespace characters: ${path}`);
    }
    if (!await matches(item)) {
      throw new BoardError(400, `Evidence quote was not found in a tracked, readable, non-symlink file of at most 1 MiB: ${path}`);
    }
  }
  const relations = board.relations ??= [];
  const index = relationIndex(board, { featureId, reliesOn });
  relations[index < 0 ? relations.length : index] = { featureId, reliesOn, text: sentence, evidence };
}

export function removeRelation(board: Board, pair: RelationPair): void {
  validateEndpoints(board, pair);
  const index = relationIndex(board, pair);
  if (index < 0) throw new BoardError(404, "Relation not found");
  board.relations!.splice(index, 1);
}
