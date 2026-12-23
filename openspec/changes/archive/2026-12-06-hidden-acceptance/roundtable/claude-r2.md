# Claude — round 2

- **Freeze files: inline MCP.** Agree with Gemini; I proposed the same. Codex's "streamed into a volume" is compatible: the server receives inline files, stages them in a private temp dir, copies them into the volume and deletes them. Size and count are capped. The coordinator stays read-only and gets no approval cards.

- **Candidate forgery: revise.** I had accepted it as a known limit. Codex and Gemini are right that black-box packages (service, CLI, HTTP) can be separated cheaply:
  - `run.sh` runs as a trusted user;
  - the candidate process runs as a separate UID;
  - `/acceptance` and `/out` are mode 700 for the harness user.
  In-process unit packages cannot be separated. Allow them, but record `isolation: "separated" | "in-process"` in the evidence and show it in L2. The threat we face is drift, not an adversary. Whether in-process packages may earn solid green goes to the person; my vote is yes, with the label.

- **Land rerun when the target is unchanged: object to Codex.** The candidate is already `merge(target, tip)` (`integration.ts` `buildCandidate`), so with an unchanged target the patch run *was* on the exact merged tree. A rerun costs a container run and proves nothing new. A moved target rebuilds and re-runs both the checks and acceptance. Bind the evidence to candidate SHA + attempt + package version, as Codex says.

- **Public binding: revise.** In round 1 I required a passing public binding, but that blocks the exact case M11 exists for: new modules and E2E-only behaviour. Instead:
  - A mapped acceptance `new` test may earn `passed_verified` for its feature's sample on its own.
  - When the sample also has a public binding, that binding must pass fresh.
  - For a feature with no public sample, an acceptance sample is created for it.
  Gemini raised this as open; I'd make it the default and list it for the person.

- **Network off during tests: agree with Gemini.** Setup uses `bridge` (dependency downloads); before `run.sh`, `docker network disconnect`. A package that genuinely needs the network declares `network: "test"`, and the evidence shows it.

- **Forced-Land signal clearing: revise toward Codex and Gemini.** Two layers:
  - Looking at it (the existing Mark seen) clears the rail's unread emphasis.
  - The amber marker on the feature stays until a later passing acceptance Land for that feature, or a revert of the forced change.
  - History always keeps the override.
  Nothing waits on it, and there is no sign-off button.

- **Verify restoring proof: agree with Codex.** Verify re-runs the frozen package on HEAD for diagnosis only. There is no valid base at HEAD ("HEAD minus the change" is not defined), so only a qualifying Land grants proof. That is simpler than my round-1 conditional rule.

- **Revert run for packaged Tasks: agree with Gemini.** Skip it for packaged Tasks (acceptance is the proof). Keep it for unpackaged Tasks until the switch, then make it reference-only and off by default, with Verify on demand.

- **Task split:** converge on the following, with the isolation probe early because it gates activation:
  1. 17.1 Codex: protocol (additive) + `ContainerEngine` (Docker + fake) + live isolation probe, covering the worker `file-read*`, the Docker socket deny, UID separation and the network-off test phase.
  2. 17.2 Codex: package store, inline freeze/status/revise/cancel tools, 2× base check, watchdog, wake, leak guards.
  3. 17.3 Codex: lifecycle (acceptance before `reviewing` on pass and fail, revision re-gate, Land override and confirmation, moved target / overlap), Board `source: "acceptance"`, mapping, forced-Land attention.
  4. 17.4 Gemini, after 17.1 is merged and in parallel with 17.2/17.3: Ready / Task acceptance block, Land confirmation, L2 provenance, amber feature marker and rail item, settings.
  5. 17.5 Claude: Real Test M11 (Gemini's seven steps), then the switch.

## My final position
1. Inline MCP freeze before `create_task`; the coordinator is woken on frozen, rejected or infra_error.
2. Docker volume and runner as in c2c. Network off for tests. UID separation for black-box packages; in-process is labelled.
3. Acceptance runs before `reviewing`, on pass and on fail. The author chooses rework or revise. No new Task state. No Land rerun when the target is unchanged.
4. Solid green only from a qualifying Land. A private-only acceptance sample is allowed. Verify is diagnostic. Revert becomes reference after the switch.
5. Forced Land: a confirmation bound to the SHA, no solid green, an amber feature marker and a rail item. Seen clears emphasis; a passing Land or a revert clears the marker.

## Still open for the person
- Whether in-process (non-separated) packages may earn solid green (my vote: yes, labelled).
- Whether a private-only acceptance test may make a sample solid green with no public test (my vote: yes).
- Default image and cache per project in Settings (all seats lean yes).
