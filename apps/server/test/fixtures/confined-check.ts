// Runs the server's own check or lockfile regeneration in a process whose account home belongs to the test.
import { randomUUID } from "node:crypto";
import { cpSync } from "node:fs";
import type { Project, WorkItem } from "@ygg/protocol";
import { buildCandidate, checkConfinedCommit, removeIntegration } from "../../src/m8/integration.js";
import { createIntegrationWorktree } from "../../src/orchestration/worktrees.js";

export type ConfinedCheck = { project: Project; data: string } &
  ({ sha: string; command: string } | { item: Pick<WorkItem, "id" | "number" | "title" | "baseSha" | "tipSha" | "targetBranch"> });

if (import.meta.main) {
  const run: ConfinedCheck = JSON.parse(Bun.argv[2]);
  const { project, data } = run;
  const attempt = randomUUID();
  const signal = new AbortController().signal;
  try {
    if ("item" in run) {
      const { evidence } = await buildCandidate(project, run.item as WorkItem, attempt, data, signal);
      console.log(JSON.stringify(evidence));
    } else {
      const { path } = await createIntegrationWorktree(project.path, attempt, run.sha);
      console.log(JSON.stringify(await checkConfinedCommit(project, path, run.sha,
        { command: run.command, cwd: ".", timeoutSec: 20, junitPath: undefined, bindings: [] },
        data, attempt, signal, () => new Date().toISOString(), undefined, text => text, {
          clone: (source, destination) => cpSync(source, destination, { recursive: true, verbatimSymlinks: true }),
          hasSpace: async () => true,
        })));
    }
  } finally {
    await removeIntegration(project, attempt);
  }
}
