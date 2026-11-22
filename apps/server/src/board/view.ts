import { readFile } from "node:fs/promises";
import type {
  Board, BoardState, BoardView, FeatureView, RunningBoardRun, Sample, SampleStatus, SampleView, TestResult,
} from "@ygg/protocol";
import { bodyHash } from "./body-hash.js";
import { boardPath, isMissing, reportFile } from "./files.js";
import { git, gitFields, gitLine, isCommitId } from "./git.js";
import { matchFeaturesByPaths } from "./pathspecs.js";

const statusRank: Record<SampleStatus, number> = {
  passed_unfalsified: 0,
  untested: 1,
  stale: 2,
  failed: 3,
};

function testKey({ file, name }: Pick<TestResult, "file" | "name">): string {
  return JSON.stringify([file, name]);
}

function diffPaths(root: string, range: string, paths: string[] = []): Promise<string[]> {
  return git(root, "diff", "--name-only", "-z", "--no-renames", range, "--", ...paths).then(gitFields);
}

async function changedBody(root: string, file: string, test: NonNullable<Sample["test"]>, commit: string) {
  const source = await readFile(await boardPath(root, file), "utf8").catch(error => {
    if (!isMissing(error)) throw error;
    return undefined;
  });
  const current = source === undefined ? undefined : bodyHash(file, source, test.name);
  if (test.bodyHash !== undefined && test.bodyHash !== current) return true;

  const previous = await git(root, "cat-file", "blob", `${commit}:${file}`).catch(error => {
    if (error.code !== 128) throw error;
    return undefined;
  });
  const previousHash = previous === undefined ? undefined : bodyHash(file, previous, test.name);
  return current !== previousHash;
}

async function sinceLastSeen(root: string, head: string, board: Board, lastSeen: BoardState["lastSeen"]) {
  const unlinkedFiles = new Set<string>();
  const unlinkedCommits: string[] = [];
  if (!lastSeen) return { sinceLastSeen: null, unlinked: { files: [], commits: [] } };
  if (!isCommitId(lastSeen.commit)) throw new Error("Invalid board last-seen commit");

  const changed = new Set<string>();
  const fields = gitFields(await git(root, "log", "-z", "--format=%H%x00%s", `${lastSeen.commit}..${head}`, "--"));
  const commits: NonNullable<BoardView["sinceLastSeen"]>["commits"] = [];
  for (let i = 0; i < fields.length; i += 2) {
    const [sha, subject] = [fields[i], fields[i + 1]];
    const args = ["diff-tree", "--root", "--no-commit-id", "--name-only", "-z", "-r",
      "--no-renames", "--diff-merges=first-parent", sha, "--"];
    const files = [...new Set(gitFields(await git(root, ...args)))];
    const owned = new Set<string>();
    if (files.length) {
      for (const { id, paths } of board.features) {
        if (!paths.length) continue;
        const matched = gitFields(await git(root, ...args, ...paths));
        if (matched.length) changed.add(id);
        for (const file of matched) owned.add(file);
      }
    }
    const unmatched = files.filter(file => !owned.has(file));
    for (const file of unmatched) unlinkedFiles.add(file);
    if (unmatched.length) unlinkedCommits.push(sha);
    commits.push({ sha, subject, files });
  }

  return {
    sinceLastSeen: { commits, changedFeatureIds: board.features.filter(f => changed.has(f.id)).map(f => f.id) },
    unlinked: { files: [...unlinkedFiles], commits: unlinkedCommits },
  };
}

export async function createBoardView(
  root: string, board: Board, state: BoardState, activity: ReadonlyMap<string, FeatureView["activeBy"]>,
  runningRun?: RunningBoardRun,
): Promise<BoardView> {
  const head = await gitLine(root, "rev-parse", "--verify", "HEAD");
  const run = state.runs.at(-1);
  if (run && !isCommitId(run.commit)) throw new Error("Invalid board run commit");
  const range = run && run.commit !== head ? `${run.commit}..${head}` : undefined;
  const changedFiles = new Set(range ? await diffPaths(root, range) : []);
  const dirtyEverywhere = Boolean(run && run.dirty && run.dirtyFiles === undefined);
  const dirtyFiles = (run?.dirtyFiles ?? []).map(path => path.replace(/\/+$/, "")).filter(Boolean);
  const dirtyFileSet = new Set(dirtyFiles);
  const dirtyFeatures = new Set(
    run && dirtyFiles.length
      ? await matchFeaturesByPaths(root, dirtyFiles, board.features, head)
      : [],
  );
  const changes = await sinceLastSeen(root, head, board, state.lastSeen);
  const changedFeatures = new Set(changes.sinceLastSeen?.changedFeatureIds);
  const results = new Map(run?.results.map(result => [testKey(result), result]));

  const features = await Promise.all(board.features.map(async feature => {
    const featureDirty = dirtyEverywhere || dirtyFeatures.has(feature.id);
    const featureChanged = !!(range && changedFiles.size && feature.paths.length
      && (await diffPaths(root, range, feature.paths)).length);
    const samples: SampleView[] = await Promise.all(feature.samples.map(async sample => {
      const test = sample.test;
      const file = test && reportFile(root, test.file);
      const result = file && test && results.get(testKey({ file, name: test.name }));
      if (!result || !run || !test || !file) return { ...sample, status: "untested" };

      let status: SampleStatus = "untested";
      if (run.commit === head && result.status === "failed") status = "failed";
      else if (result.status !== "skipped") {
        const stale = featureDirty || dirtyFileSet.has(file) || featureChanged || changedFiles.has(file)
          || await changedBody(root, file, test, run.commit);
        if (stale) status = "stale";
        else status = result.status === "failed" ? "failed" : "passed_unfalsified";
      }

      return { ...sample, status, result, runCommit: run.commit };
    }));

    const status = samples.length ? samples.reduce((worst, sample) =>
      statusRank[sample.status] > statusRank[worst] ? sample.status : worst, samples[0].status)
      : "untested";
    const activeBy = activity.get(feature.id);
    return { ...feature, samples, status, changedSinceSeen: changedFeatures.has(feature.id),
      active: !!activeBy?.length, ...(activeBy?.length && { activeBy }) };
  }));

  return {
    head,
    boardRev: board.rev,
    features,
    ...changes,
    ...(run && {
      lastRun: {
        id: run.id,
        commit: run.commit,
        startedAt: run.startedAt,
        exitCode: run.exitCode,
        ...(run.timedOut !== undefined && { timedOut: run.timedOut }),
        ...(run.timeoutSec !== undefined && { timeoutSec: run.timeoutSec }),
        ...(run.error !== undefined && { error: run.error }),
        resultCount: run.results.length,
      },
    }),
    ...(runningRun && { runningRun }),
  };
}
