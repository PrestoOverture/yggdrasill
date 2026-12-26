# Design

Follows `archive/2026-12-26-link-node-tests/design.md`, which leaves a name in two files unidentified.

## Decisions

- **Equal outcomes identify the results.** If the full name is declared N times in several files, the report has exactly N results with it, and all have the same status and failure kind, each declaration gets one. Which is which doesn't matter then. The duration is dropped, and so is a message that isn't the same in all. This applies to the full name only, not when an enclosing suite decided.
- **The run keeps results without a file.** A recorded run gets an optional list: name, candidate files (empty when no source declares the name), status, failure kind and message. They are not test results: nothing binds to them, and proof and falsification never use them. The result count includes them.
- **One new kind of report problem** for results that can't be tied to a file. It reuses the existing check health line, its request to the coordinator and the Problems filter, so the web app only needs a title. The Board decides it when it is read, like `unmatched`: it appears when such a result failed, or when a linked sample's name and file are among its candidates. `unmatched` goes first when both apply; its text keeps naming the repeated names.
- **One new reason for Untested:** the test ran, but its result can't be tied to this file.
- **Texts are written where the Board's language is known**, from the stored list, not stored in the run.

## Limit

A file that runs one written title several times in a loop, while another file that declares it wasn't run, can give equal counts by chance. We accept that.

Results without a file from other runners, such as pytest, are kept and named the same way. How their reports are read doesn't change.
