import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Server startup and periodic maintenance scan the entire temp root. Give each
// server test suite and its child commands a disposable root.
export function isolateServerTemp() {
  let root: string | undefined;
  const keys = ["TMPDIR", "TMP", "TEMP"] as const;
  const previous: NodeJS.ProcessEnv = {};
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "yggtest-"));
    for (const key of keys) {
      previous[key] = process.env[key];
      process.env[key] = root;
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
