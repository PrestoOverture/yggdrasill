import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, resolve } from "node:path";
import type { Board, FeatureView, SessionInfo } from "@ygg/protocol";
import { readManagedWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { isMissing, reportFile } from "./files.js";
import { git, gitLine, repositoryEnv, type Repository } from "./git.js";

type Activity = Map<string, NonNullable<FeatureView["activeBy"]>[number][]>;
type Features = Board["features"];

function currentLocations(store: Store, session: SessionInfo): string[] {
  if (session.status !== "running" && session.status !== "awaiting_approval") return [];
  const locations = new Set<string>();
  for (const { event } of store.replayEvents(0, session.id).reverse()) {
    if (event.kind === "turn_end") return [];
    if (event.kind === "user_message") return [...locations];
    if (event.kind === "tool_call") {
      for (const path of event.locations ?? []) {
        if (path && !path.includes("\0")) locations.add(resolve(session.cwd, path));
      }
    }
  }
  return [];
}

async function gitPathspecMatches(root: string, locations: string[], features: Features): Promise<string[]> {
  // Git can match pathspecs against an index even when a reported file no longer exists.
  const dir = await mkdtemp(join(tmpdir(), "ygg-locations-"));
  try {
    const oid = await gitLine(root, "rev-parse", "--verify", "HEAD");
    const matches = new Set<string>();
    const batches = new Map<number, string[]>();
    for (const path of locations) {
      // Index entries at a common depth cannot shadow one another as file/directory conflicts.
      const depth = path.split("/").length;
      const batch = batches.get(depth) ?? [];
      batch.push(path);
      batches.set(depth, batch);
    }
    for (const [depth, batch] of batches) {
      const env = { ...repositoryEnv(), GIT_INDEX_FILE: join(dir, String(depth)) };
      const stdin = new Blob(batch.map(path => `100644 ${oid}\t${path}\0`));
      const index = Bun.spawn(["git", "-C", root, "update-index", "-z", "--index-info"], {
        env, stdin, stdout: "ignore", stderr: "ignore",
      });
      if (await index.exited) throw new Error("Could not index tool locations");
      await Promise.all(features.filter(feature => !matches.has(feature.id)).map(async feature => {
        const list = Bun.spawn(["git", "-C", root, "ls-files", "-z", "--", ...feature.paths], {
          env, stdout: "pipe", stderr: "ignore",
        });
        const files = await new Response(list.stdout).text();
        if (await list.exited) throw new Error("Could not match tool locations");
        if (files) matches.add(feature.id);
      }));
    }
    return [...matches];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function toolMatches(root: string, locations: string[], features: Features): Promise<string[]> {
  if (!locations.length) return [];
  const matched: string[] = [];
  const pathspecs: Features = [];
  for (const feature of features) {
    if (feature.paths.some(path => path.startsWith(":") || /[*?[\]\\]/.test(path))) {
      pathspecs.push(feature);
    } else if (feature.paths.some(path => {
      const prefix = posix.normalize(path).replace(/\/$/, "");
      return prefix === "." || locations.some(file => file === prefix || file.startsWith(prefix + "/"));
    })) {
      matched.push(feature.id);
    }
  }
  if (pathspecs.length) matched.push(...await gitPathspecMatches(root, locations, pathspecs));
  return matched;
}

async function worktreeMatches(path: string, mainHead: string, features: Features): Promise<string[]> {
  try {
    const head = await gitLine(path, "rev-parse", "--verify", "HEAD");
    const commonBase = await gitLine(path, "merge-base", mainHead, head);
    // A managed worktree's initial HEAD reflog entry records the commit it was created from.
    const reflog = await gitLine(path, "reflog", "show", "--format=%H", "HEAD");
    const base = reflog.split("\n").at(-1) || commonBase;
    if (head !== base && head === commonBase) return [];

    const matches = await Promise.all(features.map(async ({ id, paths }) => {
      const [tracked, untracked] = await Promise.all([
        git(path, "diff", "--name-only", "--no-renames", "-z", base, "--", ...paths),
        git(path, "ls-files", "--others", "--exclude-standard", "-z", "--", ...paths),
      ]);
      return tracked || untracked ? [id] : [];
    }));
    return matches.flat();
  } catch (error) {
    // A run can discard its worktree while the board is being read.
    const exists = await stat(path).then(() => true, statError => {
      if (isMissing(statError)) return false;
      throw statError;
    });
    if (exists) throw error;
    return [];
  }
}

export async function readBoardActivity(
  repo: Repository, features: Features, store: Store, projectId: string,
): Promise<Activity> {
  const activity: Activity = new Map();
  const mapped = features.filter(feature => feature.paths.length);
  if (!mapped.length) return activity;
  const sessions = store.listSessions(projectId);
  const runPaths = new Set(sessions.filter(session => session.runId).map(session => session.cwd));
  const worktrees = new Map<string, Promise<string[]>>();
  if (runPaths.size) {
    const { mainPath, managed } = await readManagedWorktrees(repo, runPaths);
    if (managed.length) {
      const mainHead = await gitLine(mainPath, "rev-parse", "--verify", "HEAD");
      for (const { path } of managed) worktrees.set(path, worktreeMatches(path, mainHead, mapped));
    }
  }

  const touched = await Promise.all(sessions.map(async session => {
    const worktree = session.runId ? worktrees.get(session.cwd) : undefined;
    const local: string[] = [];
    const project: string[] = [];
    for (const path of currentLocations(store, session)) {
      const file = worktree && reportFile(session.cwd, path);
      if (file) local.push(file);
      else {
        const file = reportFile(repo.root, path);
        if (file) project.push(file);
      }
    }
    const [projectMatches, localMatches, changes] = await Promise.all([
      toolMatches(repo.root, project, mapped),
      toolMatches(session.cwd, local, mapped),
      worktree ?? [],
    ]);
    return new Set([...projectMatches, ...localMatches, ...changes]);
  }));

  for (const [index, ids] of touched.entries()) {
    const { id: sessionId, title } = sessions[index];
    for (const id of ids) {
      const sources = activity.get(id) ?? [];
      sources.push({ sessionId, title });
      activity.set(id, sources);
    }
  }
  return activity;
}
