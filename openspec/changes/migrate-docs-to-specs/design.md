# Design

## Context

The old docs mix three things: behaviour, implementation detail and the history of decisions. OpenSpec has a place for behaviour (`specs/`) and for history (`changes/archive/`). Implementation detail is the code's job.

## Goals / Non-Goals

**Goals:**
- One current source for behaviour that an agent can read one area at a time.
- A history that can be browsed by date.

**Non-Goals:**
- Changing behaviour, or fixing what the migration turns up.
- Rewriting the history. Old log text and records are moved as they are.

## Decisions

### What goes where

| Old content | New place |
|---|---|
| Behaviour a person, agent or client can observe; security limits; error outcomes | A requirement with scenarios |
| Type definitions, wire fields, routes | Dropped. `packages/protocol` and the route table are the source. Keep a requirement only for a rule the types can't express |
| File layout, class names, SQL, algorithms | Dropped, unless the result is observable, such as "positions never move" |
| Why something was decided, alternatives, dissent | The archive entry of that milestone |
| Results of old test runs | The archive entry of that milestone |

The full text of both old docs is kept in this change's `sources/` folder, so nothing dropped is lost.

### How requirements are written

- One behaviour per requirement, 500 characters or fewer, using SHALL or MUST, with at least one WHEN / THEN scenario. No milestone numbers, dates or class names.
- The code decides. Before writing a requirement, find the test or source that shows it. When the old doc and the code disagree:
  - the newer decision matches the code: write what the code does, and list the mismatch in the coverage table;
  - the code looks wrong: leave the requirement out, and list it as a finding for Claude.
- Later sections of `docs/architecture.md` replace earlier ones. For example, the section on agent settings replaces choosing a coordinator when a project opens.
- A rule belongs to one spec. The server spec holds the rule; the web spec holds what the person sees and clicks.

### Coverage tables

Each group writes `coverage/<group>.md` with three parts:
1. **Sections:** old section → spec, or the reason it was dropped.
2. **Evidence:** requirement → test name or source file.
3. **Findings:** mismatches and suspected bugs.

### Old sections by group

| Group | `docs/architecture.md` | `docs/board-format.md` |
|---|---|---|
| 2. Foundation and agents | Lines 1–214, 345–360 (project identity), 476–600 (projects and shared wire rules), 935–954 | — |
| 3. Tasks | Lines 303–332 (presets), 343–905 except the Board parts | — |
| 4. Board | Lines 213–302, Board tools in 303–332, Board parts of 599–905, 904–997 | All |
| 5. Web | Lines 333–342, and the parts of 343–997 about what the person sees | The parts the web renders or handles |

A section can appear in more than one group's table; every section appears in at least one.

### History

The old log becomes one archive entry per milestone or closed batch: `openspec/changes/archive/YYYY-MM-DD-<name>/`, dated by when the work finished.
- `proposal.md`: Goal and result, half a page.
- `tasks.md`: what was done, ticked, with commits.
- `log.md`: that part of `docs/archive/progress.md`, moved word for word.
- `roundtable/`, `acceptance/`: the existing record folders and screenshots, moved with `git mv`.

`openspec/changes/archive/` is OpenSpec's own record of past work, so no custom history artifact is needed. From now on `openspec archive` adds the entries.

**Alternative considered:** a custom running log file. Rejected: it is `progress.md` again, kept by hand, and it repeats what the archive already holds.

### Planned work and ideas

OpenSpec has no roadmap. Work that is decided becomes a change with only a `proposal.md`, and shows in `openspec list`. Ideas that are not decided go in one short file, `openspec/ideas.md`, along with the long-term Board vision that is still open.

## Risks / Trade-offs

- A wrong requirement becomes the official one → evidence per requirement, and Claude's spot checks.
- Something useful is dropped → coverage tables, and the full old text in `sources/`.
- Specs grow as long as the old docs → no wire fields or implementation detail; Claude sends back a spec that repeats the code.
- Three groups writing at once overlap → each spec has one owner group, and groups only write their own files.
