# A fresh clone with its own package manager

## Goal

A project that was just cloned works with the tools this computer has: another version of pnpm than the one the project names doesn't stop a Task that is finished and tested, and nobody has to commit a workaround. When tests can't run, the person reads why where they look. And with twenty projects in the sidebar the Tasks can still be reached.

What trial w showed (`trial/report-w.md`): pnpm 9.0.0 refused a project that names 10.33.2. The worker got past it with an environment variable and ran 578 tests. The server's own setup had no such variable, so the Task stopped and the person agreed to commit an `.npmrc` they didn't want. pnpm in the worker's checkout also put its store there, because the one in the home folder is closed: "8112 files changed" for a change of four.

## Constraints

- **Group 1, Codex seat:** `apps/server`, `packages/protocol` (additive only, and only if needed: `lastRun.error` is already shown). **Group 2, Gemini:** `apps/web`. Nobody edits the other side.
- Specs to follow: `tasks/checks`, `tasks/worker-confinement`, `board/evidence`, `web/board`, `web/shell`, `web/conversation`.
- The confinement stays as tight as it is: no new writable or readable path outside the worker's own scratch folder, no shared cache that a worker can write and a check reads. A frozen install stays frozen.
- The person's own files, global settings and package managers aren't changed, and nothing is installed globally.
- Small changes over new mechanisms or settings.
- Out of scope: whether the button runs in the person's checkout or a separate one, several lockfiles in one project, Corepack downloads.
- This computer overheats: affected tests only, with `nice`, one run at a time. Claude runs the full suite once before the push.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/checks`: the installed version of a package manager is used
- `tasks/worker-confinement`: package stores outside the checkout
- `board/evidence`: why a run had no results
- `coordinator`: names an input that a default gets wrong
- `web/board`: reason of a failed run, no requests to do what a draft is doing
- `web/shell`: Tasks stay in reach below many projects
- `web/conversation`: a card can be declined with one click

## Success Conditions

1. Tests: in a project whose `packageManager` names another pnpm than the installed one, the dependency setup, the configured test command and a worker's own `pnpm install` run with the installed one, without a download and without a file in the repository. This holds for pnpm 9.0 (strict check) and for versions that would fetch the named one (`manage-package-manager-versions`). If a real pnpm isn't available to a test, a stub that reads the variables shows that they arrive.
2. Test: a worker's package manager puts its store into the worker's scratch folder. After `pnpm install` in a checkout the count of changed files has only the worker's changes. Hold the same for npm, Yarn and Bun if they have that problem.
3. Tests: a run of the tests that ends before any result is stored with its reason in `lastRun.error`: the last telling line or lines of the output, redacted, at most 300 characters, both for the button and for the coordinator's `run_tests`, also when the dependency setup failed. The Board doesn't say "no run yet" after it.
4. Test: the coordinator's instructions say that a default chosen without asking is named with an input it gets wrong, if there is a common one (trial w: a rule of two labels turned `a.b.example.co.uk` into `api.co.uk`).
5. Web tests in both languages:
   - The reason of a failed run stands once in the rail, readable over several lines, not "check run failed" twice.
   - During a draft the Board doesn't offer "Run tests" on a feature, doesn't ask to bind tests, and names no "not run yet" or "not tested".
   - With 25 projects at 1440×813 the Tasks group is visible and every Task can be clicked. The projects scroll by themselves, and the open one is scrolled into view.
   - A question of the coordinator has a quiet button that declines: the answer is sent in the person's words ("Never mind, leave it." / "算了，先不做。").
   - "Building the integration candidate" is in Chinese in the Chinese interface.
6. Live with the account "Work", on a fresh clone of the same library with pnpm 9.0.0: the draft's run of the tests has results, and a Task becomes Ready without a question about pnpm and without a new file for it.
