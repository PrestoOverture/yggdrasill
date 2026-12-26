# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. No coding agent is needed. Node 24.6 (`/usr/local/bin/node`), whose reports have no file names.

**Project `shop`:** a small git repository, plain JavaScript, no dependencies.

- `src/cart.js`: `total(items)` and `discount(total)`, one small off-by-one away from failing.
- `test/cart.test.js`: a test outside any `describe` ("adds the prices"), one in `describe("discount")` ("applies from 100"), and a subtest (`t.test`) "ignores zero" in "rounds".
- `test/a.test.js` and `test/b.test.js`: each has a top-level test "starts empty".
- `.yggdrasill/board.json`, committed: the test command `node --test --test-reporter=junit --test-reporter-destination="$YGG_JUNIT_PATH"`; a feature "Cart" with three samples, linked to "adds the prices", "discount > applies from 100" and "rounds > ignores zero"; a feature "Empty state" with one sample, linked to "starts empty" in `test/a.test.js`.

| # | Steps | Expected |
|---|---|---|
| 1 | Open the Board. Click Run tests. | The run finishes with 3 results: a run records only results with a file, and the two "starts empty" tests have none. The three Cart samples pass. No report problem is shown. |
| 2 | Open the Cart feature and each of its samples. | Each shows its own test as passed, with its file and source. |
| 3 | Open the "Empty state" sample. | It isn't green: no result matches it. |
| 4 | Break `discount` in `src/cart.js` so that only its assertion fails. Click Run tests. | Only the "applies from 100" sample turns red, and it shows the assertion's message. The other two have passed in this run, and ask for a re-check because the change isn't committed. With the change committed they stay passed. |
| 5 | Repair the code. Make `total` throw a `TypeError`. Click Run tests. | "adds the prices" is red with the TypeError's message. |
| 6 | Repair the code. Remove the three Cart links from the Board file, so that only "Empty state" is linked. Click Run tests. | A report problem says that no result matched and that "starts empty" is in `test/a.test.js` and `test/b.test.js`, and what to do. The text is readable and isn't cut off without a way to read it all. |
| 7 | Rename the test in `test/b.test.js`. Click Run tests. | The "Empty state" sample turns green and the problem is gone. |
| 8 | Switch the language to 中文 and look at steps 6 and 7 again. | No broken layout; the problem's heading is Chinese. |
