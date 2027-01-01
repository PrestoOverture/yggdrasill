# Second live run on 2027-01-01, 22:03–22:18

The run is described in `openspec/changes/archive/2027-01-01-second-trial/acceptance/report.md`, steps 12–18. In short, with the built-in entry and Gemini Neon as coordinator and worker:

| Scenario | Result |
| --- | --- |
| 3. Request with an open point | Pass. Question card after 62 s, the Task started 93 s after the answer, **no approval** (21 in the first run) |
| 4. Restart during the Task | Pass. Interrupted with a Continue button; the worker went on without repeating its first steps, no note about lost context, and the coordinator knew all five decisions |
| 5. Ready and Merge | Pass |
| 8. Account: add, sign in, cancel, wrong code | Pass. It can't be chosen before the sign-in and says why; a text that is no code keeps the sign-in going; an invented code is refused by Google through `agy` with a readable text; closing the settings keeps the sign-in |

Open: 9 and 10, which need the person's sign-in, and the comparison of the person's `agy` settings at the end.
