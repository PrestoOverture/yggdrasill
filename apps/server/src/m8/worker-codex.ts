import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function workerCodexLaunch(worktree: string, scratch: string, env: NodeJS.ProcessEnv) {
  // codex-acp 2.13.0 reads CODEX_PATH for app-server launches. CODEX_CONFIG
  // already carries per-thread trust, but cannot supply this startup override.
  const launcher = join(scratch, "codex-app-server");
  await writeFile(launcher, `#!/bin/sh
exec "$YGG_CODEX_EXECUTABLE" "$@" -c "$YGG_CODEX_WORKTREE_TRUST"
`, { mode: 0o700 });
  const path = JSON.stringify(worktree).replaceAll("\x7f", "\\u007f");
  return {
    launcher,
    env: {
      CODEX_PATH: launcher,
      // The pinned npx adapter puts its bundled Codex on PATH.
      YGG_CODEX_EXECUTABLE: env.CODEX_PATH || "codex",
      YGG_CODEX_WORKTREE_TRUST: `projects={ ${path} = { trust_level = "trusted" } }`,
    },
  };
}
