# Round 2: Gemini

**Q1. Revise.** I adopt Codex's "keep both versions" on divergence and the acceptance bindings pinned at freeze.
- **Pending edits:** a quiet HUD badge, "Board edits pending merge", with a one-click "Commit to <branch>".
- **Divergence:** the badge turns amber: "Board diverged from <branch> · Compare". The rail then shows a diff summary with three choices:
  - Keep Board edits
  - Use the <branch> version
  - Ask the coordinator to reconcile
- **Binding changed after freeze:** the Ready card and the L2 sample note "Checked with frozen binding (rev N)".

**Q2. Revise.** I agree with Claude's synthesis.
- **Merged N** stays in features: all five HUD pills filter feature nodes, so a count of Tasks would not match what clicking it highlights. "N Tasks merged" is a separate line in the L0 rail that opens the list of merged Tasks.
- **When nothing waits for the person:** L0 shows "No decisions pending" plus one clickable factual line, e.g. "1 failed Task · 2 planned · 3 untested".
- Failed and stalled Tasks count under Problems.
- Verified is counted in features, and a 0 gets a reason.
- A feature with 0 samples turns red on a failing test under paths only it owns.
- "unfalsified" is dropped from the UI.

**Q3. Agree.** The coordinator owns the setup and uses the server's suggested recipes; the server never fills them in. The server validates the report: missing, empty, invalid XML or 0 matched. A coalesced post-merge upkeep wake runs, and host commands never run automatically.

What the person sees:
- **"Checks not set up"** with "Ask coordinator to configure", also on Ready cards.
- **Report problems** in one plain line with "Ask coordinator to fix".
- **Runner errors** counted under Problems, with Run tests and Ask coordinator.
- **Unbound tests** listed in L1 as "Unbound test" with "Ask coordinator to bind".
