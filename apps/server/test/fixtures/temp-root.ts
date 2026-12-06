import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Server startup and periodic maintenance scan the entire temp root. Give each
// server test suite a disposable root for scratch and shared adapters.
export function isolateServerTemp() {
  let root: string | undefined;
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
