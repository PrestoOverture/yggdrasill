# Proposal

## Goal

The person can work on something else and still notices within a glance that a project needs them, and what the Board says about finished and running work is true. In the dogfood run of 2026-12-25 both workers stood still for 15 minutes without a sign outside the page, a second project hid the first one's requests, and two of four readings of the Board were wrong (`../fewer-approvals/dogfood-run-e.md`, issues 2 and 6).

## Constraints

- **Owner:** Codex for the server groups, Gemini for the web groups. In this session Claude workers cover the seats, as the person asked on 2026-12-24: Opus 5.6 for the server, Sonnet 5.6 for the web app.
- **In scope:** `apps/server`, `apps/web`, `packages/protocol` (additive).
- **Out of scope:** messages to a phone or by mail, sounds, and committing the Board without a merge.
- **Follow:** `projects`, `board/work-status`, `board/evidence`, `web/shell`, `web/conversation`, `web/board`, `web/settings`.
- System notifications are off until the person turns them on. Nothing else may open a window or ask for a permission.
- Plain words, no new dialogs, no new counts next to existing ones.
- The server's facts decide what waits; the web app doesn't count on its own.

## Success Conditions

1. The project list gives each project the number of things that wait for the person: open approvals, open questions and Ready Tasks. It updates live for projects that aren't open. A server test covers each kind, settling, and a restart.
2. The browser tab reads `(3) Yggdrasill` for the sum over all projects and plain `Yggdrasill` at zero. The project list marks each project that waits. Tests cover both.
3. Each open approval, question and Ready Task says how long it has waited once that is a minute or more.
4. With notifications turned on in Settings, a new item while the page is hidden brings one notification that names the project and the kind of request, without commands or message text. Off by default; a refused permission is explained. Tests cover it with a stubbed browser API.
5. Ready Tasks appear with their Merge button in the tray above the composer, so nobody scrolls to find them.
6. A half-typed message survives a reload, per project, and is gone once sent.
7. The Board rail lists running and waiting Tasks that name no feature. "No decisions pending" never stands alone while such work runs.
8. A feature whose agreed samples are all bound and pass in a clean run on the current commit counts as finished, also in a clone without Task history. Partial scope stays Planned.
9. A Board without a single linked test reports no "matches no sample" problem; as soon as one test is linked, an unmatched report is a problem again.
10. The Verified filter is absent while the project has no independent proof and no hidden acceptance package.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `projects`: what waits per project
- `board/work-status`: work without a feature, finished features without Task history
- `board/evidence`: when an unmatched report is a problem
- `web/shell`: tab title, project marks
- `web/settings`: notifications
- `web/conversation`: waiting time, Ready Tasks in the tray, kept drafts
- `web/board`: work without a feature, the Verified filter
