import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectFolder } from "../../src/orchestration/checkout-place.js";

/** Where the server puts a checkout of the repository at this root. */
export const checkoutPath = (root: string, id: string) =>
  join(process.env.YGG_WORKTREE_DIR!, projectFolder(join(realpathSync(root), ".git")), id);

/** Checkouts lie outside the test's project, so without this they would go to the person's own folder. */
export function isolateCheckouts() {
  let folder: string | undefined;
  let previous: string | undefined;
  beforeAll(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), "yggco-")));
    previous = process.env.YGG_WORKTREE_DIR;
    process.env.YGG_WORKTREE_DIR = folder;
  });
  afterAll(() => {
    if (!folder) return;
    if (previous === undefined) delete process.env.YGG_WORKTREE_DIR;
    else process.env.YGG_WORKTREE_DIR = previous;
    rmSync(folder, { recursive: true, force: true });
  });
}

// Server startup and periodic maintenance scan the entire temp root. Give each
// server test suite a disposable root for scratch and shared adapters.
export function isolateServerTemp() {
  let root: string | undefined;
  isolateCheckouts();
  const keys = ["TMPDIR", "TMP", "TEMP", "YGG_WORKER_ADAPTER_DIR"] as const;
  const previous: NodeJS.ProcessEnv = {};
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "yggtest-"));
    for (const key of keys) {
      previous[key] = process.env[key];
      process.env[key] = key === "YGG_WORKER_ADAPTER_DIR" ? join(realpathSync(root), "worker-adapters") : root;
    }
  });
  afterAll(() => {
    if (!root) return;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    rmSync(root, { recursive: true, force: true });
  });
}
