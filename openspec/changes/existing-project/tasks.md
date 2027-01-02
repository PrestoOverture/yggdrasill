# Tasks

## 1. Server: groups of tests and what a feature promises (Codex's seat; Sonnet 5.6 while Codex is out)

- [x] 1.1 `covers` in the protocol, matching, counts, precedence; pytest classes and expanded names; Success Condition 1
- [x] 1.2 Unbound tests as groups with counts; a write returns what each group caught; Success Condition 2
- [x] 1.3 Skips beside the state of a feature, a branch and the overview; Success Condition 3
- [x] 1.4 Affected server and protocol suites and the typecheck; all green

## 2. Server: skipped tests and Merge

- [x] 2.1 Skipped tests by name; comparison with the target, one confined run when needed
- [x] 2.2 One rule for a clean check, used everywhere; the coordinator's review gets new skips; Success Condition 4
- [x] 2.3 Python tests in "existing tests modified"; Success Condition 6
- [x] 2.4 Affected server and protocol suites and the typecheck; all green

## 3. Server: drafting through the conversation (after `heard-at-once`)

Two commits, because the web still calls the old route: first everything additive in `packages/protocol` (the intent on a message, 3.4), then the server with the removal. The old request and response schemas in `packages/protocol` go with the web in group 4.

- [x] 3.1 Intent on a message for drafting and for binding; instructions added by the server, rewritten for groups
- [x] 3.2 The draft route, schemas and session kind go; Success Condition 5
- [x] 3.3 The coordinator names the Board when it speaks of "Run tests"
- [x] 3.4 The detail of a sample that covers a group names its tests, a bounded list with failed and skipped ones first and a count of what is left out (additive in the sample's own scene)
- [x] 3.5 Affected server and protocol suites and the typecheck; all green

## 4. Gemini: web

- [x] 4.1 (also removes the old draft request and its schemas from the client and `packages/protocol`, and shows the names of 3.4) "Draft the Board" and "Ask the coordinator to bind" send one line; progress and Stop on the Board; no draft banner
- [x] 4.2 A sample that stands for many tests; counts beside every state
- [x] 4.3 Skipped tests by name in the Checks tab and at Merge; automatic falsification that is off isn't shown
- [x] 4.4 Demo states and web tests in both languages; web checks green

## 5. Claude: review and acceptance

- [ ] 5.1 Review, rerun the checks, merge, rerun on `main`
- [ ] 5.2 Live trial (Success Condition 8)
