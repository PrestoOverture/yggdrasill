# Round 2: Gemini

- **Q1: agree.** Use the path-overlap rule with scoped recovery and no force-overwrite button. On a refusal, show the blocking paths and a plain hint beside Merge on all three surfaces.
- **Q2: object to the gate now; revise Stop placement.** Align through the briefing and tool descriptions first, using Gemini's "aligned" criteria. Add the block only if reruns show the coordinator declaring alignment and acting anyway. Stop goes beside the coordinator activity above the composer (the live bar, `buildLiveBarViewModel`). It covers `starting` and coordinator `awaiting_approval`, is bound to the active turn ID and is not replayed. This placement ties Stop to the coordinator and leaves Send free for `#n` messages.
- **Q3: agree.** The chip and the pill are the same control: a dismissible destination chip, `→ #n · <title>`, in the anchor slot above the textarea, with an inline reset warning for Ready or Reviewing Tasks.
  - Its dismiss control is labelled "Send to Coordinator". Dismissing keeps `#n` in the draft and sends an explicit `route: {kind: "coordinator"}`.
  - One shared parser lives in `@ygg/protocol`. Reassign offers Coordinator.
- **Q4: agree.** One quiet count line, "Your instructions · 2", on the `task_ready` card, the TaskPanel Land tab and the Board Ready card, linking to the thread. The conversation row stays unchanged. The count is candidate-bound and phrased as delivery, not compliance.
