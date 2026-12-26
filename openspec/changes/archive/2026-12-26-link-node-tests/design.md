# Design

## What is wrong

Node's JUnit reporter differs from the others in three ways:

- Before 24.12, and in all of 22, it writes no `file`. The reporter has the file in its events but drops it. Newer versions write an absolute path.
- A test outside any `describe` is a `testcase` directly under `testsuites`. Our parser only reads cases inside a `testsuite`, so these vanish, also from the counts, and also with newer Node.
- Every case has `classname="test"`, which is no suite name. Every failure is a `<failure>`; the kind is only in its text (`cause: AssertionError`, `code: 'ERR_ASSERTION'`), and its `type` is Node's own (`testCodeFailure`, `hookFailed`, `testTimeoutFailure`, ...).

A test with subtests is written as a `testsuite`, not as a case. Its subtests are the cases, named `parent > child`. That stays so.

## Decision: find the file in the sources

When a Node case names no file, look for the test files under the test's working directory that declare its full name. If none does, look for the enclosing suite or test, from the inside out. The first level that is declared anywhere decides: exactly one file identifies the case, two or more leave it unidentified. A case that Node adds for a file that fails to load has the file's path as its name; that is its file.

The sources are those of the checkout under test, tracked files plus untracked files that aren't ignored, in JavaScript or TypeScript.

A declared name goes before a path: a test titled `index.js` belongs to the file that declares it, not to `index.js`. Names are read as Node builds them, including `suite`, options before the callback, tests inside a test and `t.test`. This lookup is separate from the one behind the stored body hashes; those only use it for names they didn't find before, so subtests can be linked too.

The unmatched problem names up to three repeated names with their files. It is written when the run is recorded. When a sample is linked after a run, the Board shows the general text until the next run, because the run record has no place for results without a file.

## Alternatives

- **Our own Node reporter, through an environment variable.** Exact, also for repeated names. But every project must change its command to something that only works inside Yggdrasill, agents write `--test-reporter=junit` out of habit, and the file must be readable in each sandbox. Node fixed the gap itself, so the need shrinks.
- **Adding the reporter through `NODE_OPTIONS`.** Breaks commands that set a reporter without a destination, and hides the normal output of those that set none.
- **Matching by name only.** Two files with the same test name would share a result, which can turn a sample green on another test's evidence.

## Limits

- A title that isn't written as text (built in a loop or from a variable) is found through its enclosing `describe`. If another file declares the same full name as text, the result goes to that file.
- Node drops the failure of a test that has subtests, and of `after` hooks. The exit code still shows it.
- A full name in two files needs Node 24.12 or later, or a `describe` around it.
