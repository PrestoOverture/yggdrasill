# Python projects with a lockfile

## Goal

The tests of a Python project that has dependencies run in checks, in the coordinator's `run_tests` and for workers, without the person installing or configuring anything, when the project has a `uv.lock`. Today only Python projects without dependencies work, because the sandbox has no packages for the others: a draft of Flask tried four commands and ended without one result.

A trial by hand on a fresh clone of Flask with uv 0.9.10 worked in two steps, and 494 tests passed in 1.5 seconds afterwards:

1. With network, no project code: `uv sync --frozen --no-install-project --no-install-workspace --no-install-local --no-build` (37 s with an empty cache), and the build requirements of the project, wheels only, into the same cache.
2. Without network: `uv sync --frozen --offline` builds and installs the project itself.

## Constraints

- **Owner:** Codex seat; `apps/server`, `packages/protocol` (additive only). No web change is planned.
- Specs to follow: `tasks/checks`, `tasks/worker-confinement`, `board/evidence`.
- **Security comes first.** Code of an unreviewed candidate, of its build backend or of a source distribution never runs while the network is open. Names and versions of packages come from the committed lockfile; build requirements may come from the committed `pyproject.toml`, wheels only. Nothing that a candidate or a worker can write is reused by a later check, except a store that was filled before any project code ran, as for Go modules.
- The person's own virtual environment, uv settings, caches and global Python packages are neither used for results nor changed. A `.venv` of the person's checkout is never used: an editable install there would test other code.
- Reuse the structure for Go (`goModules`, its store and key) where it fits, no second mechanism.
- Out of scope: Poetry, PDM, Pipenv, `requirements.txt`, Conda, system libraries. A note in `openspec/ideas.md` is enough.
- This computer overheats: affected tests only, with `nice`, one run at a time. Real installs small (a tiny local project, one or two packages); one run with Flask at the end.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/checks`: dependency setup for `uv.lock`
- `tasks/worker-confinement`: uv in a worker
- `board/evidence`: the recipe for the test command

## Success Conditions

1. Tests: a candidate with a committed `uv.lock` in the check directory gets its packages before the tests in the two steps above, and the project itself is importable in the tests, as with `uv sync`. The dependency groups are the project's default ones and those the test command names. A failed step is a setup failure with its output, as for the other package managers.
2. Tests: no project code and no build of a source distribution runs while the network is open. A package that exists only as a source distribution ends the setup with a reason that names it.
3. Test: in the test phase both `pytest …` and `uv run pytest …` use the environment of this check, without network and without a sync that changes it.
4. Tests: a second check with the same lockfile doesn't download again (store reused as for Go, keyed by lockfile, platform, Python and uv version), also when the candidate changed its code. A store that a candidate or worker could have written isn't reused.
5. Test: a worker can run `uv sync` and the tests in its checkout; its cache stays in its scratch folder, and `.venv` isn't counted as a change or taken into the candidate, also when `.gitignore` doesn't name it.
6. Tests: for such a project the recipe of the coordinator names pytest with its JUnit report, and its instructions say that packages are installed for it. Without uv on this computer, or for a Python project with dependencies and without a `uv.lock`, the reason in the result says in one sentence what is missing.
7. Live with the account "Work" on a fresh clone of Flask: the draft's first run has the results of its tests, and a small Task becomes Ready without a question about the environment.
