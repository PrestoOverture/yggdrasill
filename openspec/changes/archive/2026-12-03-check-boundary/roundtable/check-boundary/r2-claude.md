# Round 2 — Claude

**Correction to my brief.** Codex and Gemini are right: the integration check is a write allow-list (its worktree, its scratch, `/dev/null`), stricter than the worker deny-list I described.

**Agreed by all three.** Automatic checks stay inside Seatbelt. No automatic unconfined run of unreviewed candidate code. A weakened check is never shown as a plain pass. Land stays tied to the tested candidate SHA.

**I adopt.**
- Gemini's `partial` outcome from the JUnit report (passed + skipped counts), instead of my "passed · N skipped" label on a pass. Codex's point too: setup and runner failures are reported apart from test failures and do not use the worker's repair turn.
- Separate setup phase, inside the boundary: Codex's `--frozen-lockfile --ignore-scripts` default (scripts only by explicit project setting); Gemini's APFS clone of the main checkout's `node_modules` when the lockfile is unchanged, as a speed-up. Manifest/lockfile changes flagged on the card.
- Deny outbound network during the test phase (loopback allowed); registry access only during setup.
- Gemini: every exemption (host checks, lifecycle scripts) lives in local project settings (SQLite), never in `board.json`, so a worker cannot exempt itself. Codex: changes to tests and test entry points are flagged on the card.

**I revise (the 22 sandbox tests).** From "visible skip only" to Gemini's two tiers: confined run → `partial` → an explicit **Run full check on host** button on the card, used after the person has looked at the diff; recorded as `boundary: "host"` with its own candidate SHA. That is the same trust the person gives when running `bun test` themselves, and costs one click. Landing a `partial` candidate without the host run stays possible with a deliberate confirmation (like "checks unavailable" today).

**On Codex's macOS guest.** Right direction for zero-click full checks, but heavy and unverified for this suite; I'd keep it as a later option behind the same `boundary` field (`"vm"`), not the first step.

**Order.** (1) `partial` + skip markers + network deny + failures that don't burn repair turns; (2) setup phase; (3) host-check button.
