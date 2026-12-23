**Dogfood round (2026-12-17/18).** Four fresh testers with no source access built the Conduit backend through Yggdrasill from the README alone:
- run-a: Claude with the `dogfood` skill;
- run-b: Claude without it (control);
- run-c: Codex with the skill;
- run-d: Gemini with the skill.

All four ended with a working API on conduit `main`. The three with the skill gave the verdict "Fix first". Top problems, each seen by several runs:
- Merge refused silently on a dirty checkout (all four);
- a vague request is dispatched without alignment (b, d);
- `#n` mid-sentence routes the message to a Task (a, b, d);
- the coordinator can't see `#n` messages and reverts them in review (b, c, d);
- the Board is wrong after merges (all four);
- coordinator approvals are invisible from the Board (all four).

Ranked list, skill comparison and the skill's gaps are in `docs/dogfood/2026-12-18/summary.md`, with the four reports alongside. Environment notes: from run-c on, the test servers ran with the native folder window off, via a local switch that is not on `main`. The test checkouts and data are deleted; reports and screenshots are kept in `~/projects/dogfood-runs/`. Nothing fixed yet; waiting for the person to choose.

**Milestone 32: dogfood fixes (started 2026-12-18).**
- In progress: 32.1 (Codex) makes a Merge refusal name the files and the fix. 32.2 (Gemini) shows the refusal next to Merge on the Ready card, in the Task panel and on the Board.
- Roundtable (`docs/dogfood-fixes-roundtable/`, consensus after round 2, see `decision.md`):
  - Merge allows local changes that don't overlap the candidate's paths.
  - Align first through the briefing. There is no server gate until a blind vague-request rerun shows one is needed. A Stop control sits beside coordinator activity.
  - `#n` routes only when it leads the message, with a destination chip and Reassign to Coordinator.
  - Person instructions to a Task reach the coordinator at review, and the Ready surfaces show a count.
- 32.1 (`065c72a`, Codex, merged `7169b10`): Merge refusals now say what to fix.
  - They name up to five blocking paths and the remaining count.
  - Covered: untracked files, modified files, renames (both sides), files Git skips, and ignored files the candidate would overwrite.
  - A wrong branch names the current and expected branch.
  - Each message ends with what to do and "then click Merge again". The merge rules are unchanged.
  - Checks: worktree and `main` 913 pass / 4 skip / 0 fail; typecheck and build OK.
- 32.3 (Codex): stopped partway on a Codex usage limit (resets 21:55). The partial work stays in its worktree; it resumes at 22:00, together with 32.4 (Q1 Merge rule, Codex).
- 32.2 (`8371af8` + review fix `53482cf`, Gemini; merged): a refused Merge shows "Merge refused" and the server's reason next to Merge in the conversation Ready row and card, the Task panel Merge tab and the Board rail. The status reads "Ready · Merge refused". `land_refused` cards are no longer folded, and a refusal no longer increments Attempt. In review, Claude removed a fallback that read any `Task.detail` on a Ready Task as a refusal: restart-recovery and host-check notices would have shown as "Merge refused". Only a `land_refused` card for the current candidate counts now. Follow-up for 32.4: an additive `landRefusal` on the WorkItem, so the notice survives when the card isn't in the loaded conversation page. Checks (merged tree, identical to `main`): 916 pass / 4 skip / 0 fail; typecheck and build OK. Screenshots: `docs/ui-acceptance/32-merge-refused/`. The UI acceptance run with a live server is batched at the end of milestone 32.
- 32.4 (`ab20d54`, Codex; merged): Merge follows the overlap rule (roundtable Q1).
  - Unrelated local state no longer blocks Merge: staged, unstaged, untracked and ignored files (`.DS_Store`, `junit.xml`, a README edit) are preserved byte for byte.
  - Local state that overlaps the candidate's paths still refuses, with the paths named. Covered: edits, additions, file/directory collisions, case aliases, ignored files. Unmerged index entries also refuse.
  - Crash recovery checks every affected path against the candidate before reversing. It keeps partial updates, later edits and a moved target for inspection, with a "checkout needs inspection" refusal. Before, a moved target was rebuilt silently.
  - New optional `WorkItem.landRefusal {candidateSha, reason, at}`, set with every `land_refused` card. It clears on a new Merge, a candidate change or landing. A `candidate_changed` refusal records the requested SHA, so the web must compare `landRefusal.candidateSha` with the current candidate.
  - Review: Claude read the overlap and recovery logic against Git's two-tree rules. No changes.
  - Checks (worktree; the merged tree is identical): 925 pass / 4 skip / 0 fail; typecheck and build OK.
- 32.3 (`fa141a6`, Codex; paused on quota and resumed at 22:00; merged): server and protocol side of roundtable Q2–Q4.
  - **Align first.** The briefing and the tool descriptions carry the rule and define "aligned". A wake or restart does not count as consent. There is no server gate.
  - **Stop.** `POST /api/projects/:projectId/conversation/stop {turnId}` returns `{turnId, workingTaskNumbers, runningAcceptanceChecks}`; a stale or idle turn gets 409. `ProjectCoordinator.activeTurnId` tells the UI when Stop is available. Stop cancels the turn, resolves its pending approvals and marks its stream interrupted. It closes the coordinator session, so late tool calls can't act; the next message starts a new session from the restart briefing, which includes recent turns. Tasks, Board commits and checks are kept.
  - **`#n` routing.** Only a leading `#n` routes, through the shared parser `parseTaskAddress`. `route: "coordinator"` overrides it. An unknown Task returns 404. An unavailable Task returns 409 `task_unavailable`. Reassign accepts `target: "coordinator"`, and the routed card gets `source` and `reassignedTo`.
  - **Person instructions.** They go into `get_task`, review wakes and restart briefings as authoritative amendments, capped at the latest 12. `personInstructionCount` is set on the candidate, the WorkItem, `task_ready` and Board Ready.
  - **Checks.** Merged with main (32.4) in the worktree: 934 pass / 4 skip / 0 fail; typecheck and build OK.
  - Until 32.5 lands, the web still predicts `#n` anywhere.
- 32.5 (`3c2bee3`, Gemini; merged): web side of Q2–Q4.
  - **Stop.** It sits in the live bar beside the coordinator's activity and appears while a turn is active. One click, no dialog. Afterwards a line says "Stopped. Tasks #… keep running."
  - **`#n` routing.** The web uses the shared `parseTaskAddress`. A leading `#n` shows a chip, "→ #n · title", that warns when sending would reset a Ready result. Its "Send to Coordinator" control sends the same text to the coordinator instead. A 409 `task_unavailable` keeps the draft and offers that option; a 404 says the Task doesn't exist.
  - **Reassign.** Coordinator is listed first.
  - **Your instructions.** "Your instructions · N" appears on the Ready card, the Merge tab and the Board Ready card.
  - **Merge refusal.** The notice reads `landRefusal` when it matches the current candidate.
  - **Checks.** Merged with main in the worktree: 943 pass / 4 skip / 0 fail; typecheck and build OK.
  - **Screenshots.** In `docs/ui-acceptance/32-composer-stop/`. Claude checked the Stop and chip screenshots.

**UI acceptance 32 (Gemini, demo stub + live server on port 4495 with a real Claude coordinator and workers): 17 PASS, 2 FAIL.**
- **Passed:**
  - Merge with `.DS_Store`, `junit.xml` and a README edit present: merged, and the files were kept byte for byte.
  - Merge with an overlapping edit: refused, and the reason, which names `package.json`, is shown on all surfaces and survives a reload.
  - Stop: one click; the running Task kept going, and the coordinator still knew the project afterwards.
  - Leading `#n` and its chip; a mid-sentence `#n` goes to the coordinator.
  - A `#1` redirect was kept in review, with "你的指令 · 1" shown.
  - Vague request: the coordinator proposed a plan and asked before doing anything.
- **D9 FAIL:**
  - The refusal reason is English in the ZH UI.
  - The Board rail's chrome follows the language in `board.json`, not the UI language.
- **L2 FAIL:** after "go", the coordinator froze acceptance and ran a baseline check that showed nothing in the UI (0 Tasks). It then asked for an unexplained `docker info` approval. After the test's Stop it had lost the package ID, because the briefing doesn't list acceptance packages.
- **Also found:**
  - A Merge click on a Ready Task whose base fell behind (Board commits) silently flips it to Working while it rebuilds.
  - The empty Board screen is in English.
  - `<br>` in Markdown tables shows as text, and `&lt;` is double-escaped.
  - A ZH spacing slip.
- **L1 is not a clean test of align-first.** The tester's SPEC.md said stack and persistence should be discussed first, so the coordinator was prompted to ask. Re-test with a spec that doesn't hint, e.g. the Conduit spec, in the next round.
- **Rework:**
  - 33.1 (Codex): a structured `landRefusal` (kind, paths, branches); acceptance packages in the coordinator briefing; project-level acceptance check activity exposed to the web.
  - 33.2 (Gemini): Board chrome follows the UI language; a rebuild notice where Merge was; Markdown fixes; ZH copy.
  - Then 33.3 (Gemini): a localized refusal reason and a visible acceptance check, built on 33.1.
- 33.1 (`0e89e88`, Codex; merged): three server additions, each with an English fallback.
  - **Merge refusals carry structured details.** `landRefusal` and the `land_refused` card gain `kind` (`local_changes`, `ignored_overlap`, `wrong_branch`, `git_operation`, `hidden_index`, `conflicts`, `recovery_needed`, `candidate_changed`, `other`). They can also carry `paths` (at most 50, plus a `more` count), `hasTracked`, `currentBranch` and `expectedBranch`. The English `reason` stays as the fallback.
  - **The coordinator briefing lists acceptance packages.** It shows non-retired packages (newest 24) with version, state, active version and linked Tasks, so after Stop or a restart the coordinator still knows them.
  - **Running acceptance checks not tied to a Task are visible.** `ProjectConversation.acceptanceChecks [{packageId, phase: baseline | revision, since}]` is sent over REST and WS.
  - **Checks:** merged with main in the worktree: 946 pass / 4 skip / 0 fail; typecheck and build OK.
- 33.2 (`0d807b9`, Gemini; merged):
  - **Board chrome follows the UI language.** This covers the rail, HUD, every level, the graph and the empty Board screen. Agent-written Board content stays as written.
  - **Rebuild notice.** When a Merge click leads to a rebuild because main moved, a plain notice ("main moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.") appears on the row, the Ready card, the Merge tab and the Board rail.
  - **Markdown.** A bare `<br>` inside a table cell renders as a line break. Entities are decoded once: `&lt;id&gt;` shows as `<id>`. The renderer creates React elements and never injects HTML.
  - **ZH spacing** after `#n` is fixed.
  - **Checks.** After merging main in the worktree: 950 pass / 4 skip / 0 fail; typecheck and build OK.
- 33.3 (`56dcc62`, Gemini; merged): web side of 33.1.
  - A Merge refusal is written per kind, in EN and ZH, on every surface. It names up to five paths, then "等另外 N 个", and says what to do. When the reason has no kind (or the kind is `other`), the server's English reason is shown.
  - The live bar shows project-level acceptance checks in one quiet line with the elapsed time, e.g. "正在 main 上跑隐藏验收测试 · 3 分 2 秒". The line shows even when the coordinator turn has ended, and the Stop summary counts these checks.
  - Checks: after merging main in the worktree, 954 pass / 4 skip / 0 fail; typecheck and build OK.

**UI acceptance 33: stopped on Gemini's quota (resets in about 38 h, around 2026-12-20 15:45).**
- Part D, the demo stub, has screenshots for D1–D6 in the worktree `t3/ui-acceptance-33`, but no report. Claude looked at D1 and D2 in ZH:
  - the refusal reason is Chinese on the Board rail;
  - the rail chrome is Chinese at L0 and L1.
- Part L, the live server, was not run. Claude stopped the server the run had started (port 4497) and deleted its throwaway repo and data dir.
- The clean align-first test (L1 and L2) is still open.

**UI acceptance 33 (a Claude worker, Opus 5.5, in Gemini's place; demo stub + live server on port 4497 with Docker off): 8 PASS, 4 FAIL, 1 not testable.**

**Passed:**
- **Clean align-first test (L1).** The vague request "照着 SPEC.md 把后端做出来" got a plan with recommendations and a question in about 26 s, with 0 Tasks, no Board and no acceptance package. The spec gave no hint to discuss anything first.
- **ZH Merge refusal (L4).** The reason names only the overlapping `README.md`, not `.DS_Store`.
- **Merge after undoing the edit (L5).** `.DS_Store` was kept byte for byte.
- **Stop (L3).** The coordinator knew the acceptance package's state without asking for an ID.

**Failed:**
- **L2.** The hidden acceptance package went to `infra_error` because Docker was off, so no acceptance line ever showed. The coordinator ran an unexplained `docker info`, then asked in prose whether to start Docker or skip. Nothing ran for 3.5 min, and the first Task appeared only after a second answer.
- **D4.** Every timer is frozen in the demo, so the acceptance line's time doesn't move.
- **D3.** The Task thread shows an English rebuild event in ZH, and the card header still reads "可以合并" during the rebuild.
- **D2.** The tool-call card in the Board rail shows English `completed` / `Output`.
- **D5** was not testable: no seeded table or `<id>` message.

**Other findings:**
- A review came in English in a Chinese conversation.
- Autonomous worker permission doesn't stick without "保存设置", though the dialog says it takes effect at once.
- After Stop, the coordinator asked again for a choice the person had already made.
- After a merge, the last card is still the refusal.
- Coordinator approval cards don't say why.
- The run left Claude CLI transcripts in `~/.claude/projects/-Users-kwang-projects-ygg-accept-33-repo*`.

**Next:** 34.1 (Codex) covers:
- acceptance readiness (Docker) in the briefing, offered as a choice inside the alignment proposal;
- a visible card when acceptance can't run;
- blocking decisions through `ask_question`;
- Stop context keeping the last proposal, the person's reply and who created each Task;
- the person's language in reviews.

The frontend items wait for the person's choice of seat while Gemini is out.
- 34.1 (`ce82d69`, Codex; merged):
  - **Acceptance readiness.** The server probes whether Docker is reachable and an image is set. The result is local, cached for 5 s, and only advisory. It appears in the briefing, in a new coordinator tool `acceptance_readiness` and in the `acceptance_freeze` result.
  - **Briefing rules.** When the plan includes hidden acceptance and it can't run here, the align-first rule makes the coordinator offer "start Docker / skip" inside the proposal. Decisions that block work go through `ask_question`. Person-visible text, including reviews, follows the person's language.
  - **`acceptance_blocked` card.** A new card `{packageId, version, state: infra_error | rejected, detail}` is posted once per version, and it wakes the coordinator. Codex added minimal web rendering for it; 34.2's seat styles it later.
  - **Stop context.** The briefing after Stop carries the last proposal and the person's reply verbatim (within bounds), plus which request and turn created each Task.
  - **Checks.** After merging main in the worktree: 959 pass / 4 skip / 0 fail. Typecheck and build OK.
- 34.2 (`9b84cba`, a Claude worker in the Gemini seat; Gemini reviews it on return; merged):
  - **Localized rebuild text.** The rebuild event and the Ready header ("正在重建") during a rebuild are now localized.
  - **Localized Task thread timeline.** Tool status, Output, Thought, Plan and the other timeline labels are localized, which also covers the Board rail's Task view.
  - **Worker permission saves on choice.** Choosing a worker permission saves it at once and shows "已保存 · 已生效". The old value comes back if the save fails.
  - **Merged Tasks.** A refusal followed by a merge is muted and tagged "后来已合并". A merged Task's Merge tab reads "已合并到 main · sha".
  - **Demo stub.** The demo clock ticks. The stub seeds a table with `<br>` and a review that contains `&lt;id&gt;`.
  - **Checks.** After merging main (34.1) in the worktree: 971 pass, 4 skip, 0 fail. Typecheck and build pass.

**UI acceptance 34 (Claude worker in Gemini's place, demo + live port 4497, Docker off): 7 PASS, 3 FAIL.**
- **Align-first passes end to end on a spec with no hints.**
  - L1: the plan with recommendations came in about 20 s, with 0 Tasks and no Board. It already asked "start Docker or skip hidden tests".
  - L2: the first Task came 20 s after "开始吧". There was no second Docker question and something was always visible.
  - L4: the review is in Chinese.
  - D1–D3 pass: the rebuild state is localized, the clock ticks, and the table and `<id>` fixes hold.
- **Fails (all minor):**
  - D4: the demo resets on reload. This is demo-only; on the live server the setting survives a reload.
  - D5: no demo Task is refused and then merged. Only unit tests cover the settled refusal, not a browser run.
  - L3: after Stop the coordinator restated the plan correctly but did not say it had created #1 itself.
- **Other findings:**
  - Some English remains in the ZH UI: one coordinator message about a missing Board, "Automatic falsification is disabled" on the Ready card, and a thread line `Effective agent mode is "bypassPermissions"`.
  - The coordinator's approval cards don't say what each command is for. Two of them ran `git worktree add` in the person's repo.
  - The coordinator built a Board without a check command, so platform checks were unavailable. This is dogfood problem 5.
- **Leftovers:** Claude CLI transcripts under `~/.claude/projects/-Users-kwang-projects-ygg-accept-34-repo*`.

**Pushed `b215e45..58e514c` (person's OK after acceptance 34).**

