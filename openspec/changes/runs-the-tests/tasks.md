# Tasks

## 1. Codex: a run for an answer

- [ ] 1.1 The tool: confined run on a disposable checkout, bounded result, Stop and cleanup; Success Conditions 1 and 2
- [ ] 1.2 A complete run of the configured command counts on the Board; Success Condition 3
- [ ] 1.3 Guidance: asked about the tests, run them and answer with the numbers; never ask the person to install a reporter; a command without a report is better than none
- [ ] 1.4 Affected server and protocol suites and the typecheck; all green

## 2. Codex: Go

- [ ] 2.1 `go test -json` read as a report, results tied to files, the recipe; Success Condition 4
- [ ] 2.2 `go mod download` in the setup phase, reuse where the cache rules allow it; Success Condition 5
- [ ] 2.3 Affected server and protocol suites and the typecheck; all green

## 3. Gemini: web

- [ ] 3.1 The activity line says that the tests run while they do; the Board doesn't repeat the coordinator's activity in its rail when the bar above the composer shows it
- [x] 3.2 The Board's numbers add up: tests of the run = linked + not linked, and merged features aren't mistaken for merged Tasks; one count of what waits for the person everywhere; Success Condition 6
- [x] 3.3 Web tests in both languages; web checks green

## 4. Claude: review and acceptance

- [ ] 4.1 Review, rerun the checks, merge, rerun on `main`
- [ ] 4.2 Live trial (Success Condition 7)
