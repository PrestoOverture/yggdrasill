import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import type { Feature } from "@ygg/protocol";
import { gitLine, repositoryEnv, withGitProcess } from "./git.js";

type PathFeature = Pick<Feature, "id" | "paths">;

async function gitPathspecMatches(
  root: string,
  locations: readonly string[],
  features: readonly PathFeature[],
  oid?: string,
): Promise<Map<string, Set<string>>> {
  // Git can match pathspecs against an index even when a reported file no longer exists.
  const resolvedOid = oid ?? await gitLine(root, "rev-parse", "--verify", "HEAD");
  const dir = await mkdtemp(join(tmpdir(), "ygg-locations-"));
  try {
    const matches = new Map<string, Set<string>>();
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
      const stdin = new Blob(batch.map(path => `100644 ${resolvedOid}\t${path}\0`));
      await withGitProcess(async () => {
        const index = Bun.spawn(["git", "-C", root, "update-index", "-z", "--index-info"], {
          env, stdin, stdout: "ignore", stderr: "ignore",
        });
        if (await index.exited) throw new Error("Could not index pathspec locations");
      });
      // Keep the temporary index until every queued read for this batch has settled.
      const reads = await Promise.allSettled(features.map(async feature => {
        const files = await withGitProcess(async () => {
          const list = Bun.spawn(["git", "-C", root, "ls-files", "-z", "--", ...feature.paths], {
            env, stdout: "pipe", stderr: "ignore",
          });
          try {
            return await new Response(list.stdout).text();
          } finally {
            if (await list.exited) throw new Error("Could not match feature pathspecs");
          }
        });
        if (files) {
          const matched = matches.get(feature.id) ?? new Set<string>();
          for (const file of files.slice(0, -1).split("\0")) matched.add(file);
          matches.set(feature.id, matched);
        }
      }));
      for (const read of reads) {
        if (read.status === "rejected") throw read.reason;
      }
    }
    return matches;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function matchPaths(root: string, files: readonly string[], paths: string[], oid: string) {
  if (!files.length || !paths.length) return new Set<string>();
  return (await gitPathspecMatches(root, files, [{ id: "paths", paths }], oid)).get("paths") ?? new Set<string>();
}

export async function matchFeaturesByPaths(
  root: string, files: readonly string[], features: readonly PathFeature[], oid?: string,
): Promise<string[]> {
  return [...(await matchFeatureFiles(root, files, features, oid)).keys()];
}

/** Match all reported paths in one batch, including features with Git exclusions. */
export async function matchFeatureFiles(
  root: string,
  files: readonly string[],
  features: readonly PathFeature[],
  oid?: string,
) {
  const normalizedFiles = [...new Set(files.map(file => file.replace(/\/+$/, "")).filter(Boolean))];
  const matched = new Map<string, Set<string>>();
  if (!normalizedFiles.length) return matched;
  const pathspecs: PathFeature[] = [];
  for (const feature of features) {
    if (!feature.paths.length) continue;
    if (feature.paths.some(path => path.startsWith(":") || /[*?[\]\\]/.test(path))) {
      pathspecs.push(feature);
    } else {
      const prefixes = feature.paths.map(path => posix.normalize(path).replace(/\/$/, "")).filter(Boolean);
      const matches = normalizedFiles.filter(file =>
        prefixes.some(prefix => prefix === "." || file === prefix || file.startsWith(prefix + "/")));
      if (matches.length) matched.set(feature.id, new Set(matches));
    }
  }
  if (pathspecs.length) {
    for (const [id, files] of await gitPathspecMatches(root, normalizedFiles, pathspecs, oid)) matched.set(id, files);
  }
  return matched;
}
