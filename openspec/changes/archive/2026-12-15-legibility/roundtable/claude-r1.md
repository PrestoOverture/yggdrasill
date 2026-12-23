# Claude — round 1 (blind)

## 1. Conversation: one live row per Task, events behind it

- The main panel stays a chat: person messages, coordinator replies, and **one Task row per Task**, inserted where the Task was created and **updated in place** for its whole life. No new card per event (`task_worker_finished`, `task_rebuilding`, `task_failed`, `task_landed` …). Today one Task produces 3–6 cards; that is the "pile".
- A Task row is one line (two at most): status dot/icon · name · short status phrase · elapsed / last activity · one primary action if any (Merge, Answer, Open). Example: `● Article API — working · editing 4 files · 3 min`; `⚠ Article API — needs you: allow "bun add zod"?  [Allow] [Deny]`; `✓ Article API — ready · checks passed · +575 −0  [Merge]`; `✕ Article API — failed: merge conflict in bun.lock  [Open]`.
- Click the row → it expands inline into a compact timeline (events with times) and links into the Task panel (Thread, Diff, Checks). The long texts (worker instructions, command lines, check output) live only there.
- Decisions (approval, question) are the one exception that may stand out: shown **inside the Task row** (or as a coordinator row for coordinator approvals) with a strong "needs you" style, a one-sentence person-facing summary of what is asked, and the buttons. The raw command is behind "Show command". Resolved decisions collapse to a single line in the row's timeline.
- Coordinator text stays as messages; a pinned strip at the top (or the existing sidebar group) shows counts: `2 working · 1 needs you · 1 ready`.

## 2. Task names

- Use the existing `title`, already required on `WorkItem`. Make `create_task` require a **short title (≤ 40 chars, imperative noun phrase, Board language)**, with the long brief separate; the server truncates for display, never rejects existing ones. `#n` stays only as a small secondary ID (tooltip, Task panel header, references), never as the main label.

## 3. Live state

- Visible states (person vocabulary): **Working** (pulsing dot), **Needs you** (amber, static, highest), **Stalled** (no activity 3 min: grey-amber "quiet for 4 min"), **Ready** (green check, Merge), **Merged** (muted), **Failed** (red), **Stopped** (cancelled / interrupted / discarded, grey), **Queued / waiting for #x** (hollow).
- Motion only for Working (slow pulse, off under `prefers-reduced-motion`, plus text). "Last activity 12 s ago" updated live from existing activity timestamps.
- Missing server fact: a short **current activity** phrase (e.g. latest tool call kind + file count). Activity timestamps exist; a coarse "editing N files / running tests / waiting on agent" summary should come from the server (it sees ACP tool calls), not be derived in the web.

## 4. Person-facing text

- The server writes two texts where they differ: `detail` (for the worker / coordinator, unchanged) and a new optional **`summary`** (one sentence, person-facing, localized by code, e.g. `merge_conflict {files}`). Prefer **codes + params** in the protocol and templates in the web (EN/ZH), with `detail` behind a click. Approval cards get a server-side summary of the command (`runs 3 git commands (read-only)`), raw line behind "Show command".
- Separately (bug): a `bun.lock`-only conflict should not fail a Task; lockfile conflicts should be resolved by taking the target's lockfile and re-running install in the integration worktree. Out of scope of this roundtable, but noted.

## 5. Board: five plain states on the node, evidence filters stay as detail

- Add one **work status per feature**, compiled server-side, shown on every node as a small badge + left edge colour, and as the **primary legend row**:
  1. **Working now** — a Task in `working`/`waiting` touches or declares this feature → pulsing edge (reduced-motion: static stripe).
  2. **Planned** — queued / dependency-waiting Task declares it (today's Upcoming) → dashed outline.
  3. **Done, unproven** — code exists, no passing evidence (today Untested / Unfalsified-without-run) → neutral.
  4. **Done, problems** — Failed or Stale → red / amber.
  5. **Done, proven** — Verified (and Unfalsified where M9 says solid) → green check.
  - Plus "Not started" for features with no code / no Task yet (Unmapped is a different thing: code not on the Board; keep it in the detail filters).
- Precedence on a node: Needs you glyph > Working > Problems > Planned > Proven > Unproven > Not started.
- The existing evidence filters (Failed, Stale, Untested, Verified, Unfalsified, Changed, Active, Unmapped) move to a secondary "Evidence" row or menu; the default row is the five plain states with counts.
- Server: compile `workStatus` per feature in the M8 section (needs Task ↔ feature links: declared `featureIds` + observed). The weakest link today is Tasks without `featureIds`; the coordinator should be required to supply them when the Board has features (validate; warn if empty).

## 6. "Inline HTML"

- A design direction, not a technique: compact visual components (status rows, mini progress, chips) in our React code. Do **not** render agent-produced HTML in the app (XSS / exfiltration from the paired local origin). If ever wanted, only in a sandboxed iframe without same-origin and without network; not v1.

## 7. Order

- A. Protocol (Codex): additive `summaryCode/summaryParams` on cards and decisions, `currentActivity` on Task summaries, `workStatus` per feature in the M8 Board section, short-title rule on `create_task`.
- B. Server (Codex): fill them; coordinator tool description for short titles and `featureIds`; lockfile conflict handling (separate task).
- C. Web (Gemini, large → orchestrator-neon): Task rows updating in place (cards folded into them), expandable timeline, status vocabulary + pulse, decisions inline; Board primary legend and node badges; evidence filters secondary.
- D. Real Test: rerun the RealWorld warm-up; the person answers the five Board questions and "what is happening now" from screenshots without help.
