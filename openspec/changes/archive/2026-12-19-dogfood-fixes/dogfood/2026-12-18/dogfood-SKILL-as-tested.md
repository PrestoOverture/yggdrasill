---
name: dogfood
description: Use a product the way its intended user would — do real jobs end to end through its real interface and actually use the result — to judge whether it helps, not whether the code or tests pass. Use when asked to dogfood, try out, or judge a product or feature from the user's side (web app, CLI, API, SDK, MCP tool, skill). Not for writing or running tests.
---

Tests and code review show the product does what it was built to do. This finds out whether that helps anyone.

## Pick jobs before you look at the product
- Take jobs from the user if given; else from real requests or work samples; else from the product's own promise (README opening, landing page, `--help`). Label inferred ones. Never derive them from source, tests or the feature list.
- For each, write down what the user starts with, what they will do with the result next, and what counts as done.
- Give at least one a real-world condition the demo leaves out: messy input, a change of mind halfway, the output feeding the next tool. Keep the goal even if the product struggles with it.
- The user is a set of facts that change what they can do — what they know, their permissions, what's in hand, their patience — not a personality.

## Stay on the user's side of the interface
- If this session has read or written the product's code, hand the run to a fresh agent with only the job and the user's starting resources — no source, diffs or hints. Otherwise disclose what you knew.
- Use only what that user would touch. Never use implementation knowledge to fill a gap in the product's guidance; needing it is a finding.
- Really run it. A job you only reasoned through is unverified.

## Don't rescue the product
- Make the attempts this user would make, then stop and mark the job Gave up. Don't push through on knowledge they lack.
- If you did rescue it, record what failed and the work you supplied. That work is a cost of the product, not a success.
- A success message is not the outcome. Take the result into its next use and see whether it holds.

## Report, verdict first
- Verdict: Would use / Fix first / Rethink — plus the one change best supported by what happened.
- Per job: goal and where it came from · outcome (Done / Done with rescue / Gave up / Blocked by environment) · decisive evidence · extra work.
- Name the simplest alternative the user has; compare only where you can show both, otherwise report the actual cost.
- Rank issues by consequence to the user. Keep what you observed apart from guesses about how humans would feel — you don't get bored, impatient or distrustful the way they do.
