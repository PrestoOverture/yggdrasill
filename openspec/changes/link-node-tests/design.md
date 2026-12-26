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

## Alternatives

- **Our own Node reporter, through an environment variable.** Exact, also for repeated names. But every project must change its command to something that only works inside Yggdrasill, agents write `--test-reporter=junit` out of habit, and the file must be readable in each sandbox. Node fixed the gap itself, so the need shrinks.
- **Adding the reporter through `NODE_OPTIONS`.** Breaks commands that set a reporter without a destination, and hides the normal output of those that set none.
- **Matching by name only.** Two files with the same test name would share a result, which can turn a sample green on another test's evidence.

## Limits

A full name in two files needs Node 24.12 or later, or a `describe` around it.
