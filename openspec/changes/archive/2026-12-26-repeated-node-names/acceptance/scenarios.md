# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. No coding agent. Node 24.6 (`/usr/local/bin/node`), whose reports have no file names. Commit every edit of the project before Run tests, so that no sample asks for a re-check.

**Project `shop`:** a small git repository, plain JavaScript, no dependencies.

- `test/cart.test.js`: "adds the prices", outside any `describe`.
- `test/a.test.js` and `test/b.test.js`: each has a top-level test "starts empty".
- `.yggdrasill/board.json`, committed: the test command `node --test --test-reporter=junit --test-reporter-destination="$YGG_JUNIT_PATH"`; a feature "Cart" with a sample linked to "adds the prices"; a feature "Lists" with one sample linked to "starts empty" in `a.test.js` and one in `b.test.js`.

| # | Steps | Expected |
|---|---|---|
| 1 | Open the Board. Click Run tests. | 3 results. All three samples pass. No problem is shown. |
| 2 | Break the assertion in `b.test.js`. Click Run tests. Open both samples of "Lists". | 3 results, run failed. Neither sample is green or red; each says that the result can't be tied to its file. "Cart" stays green. A problem names "starts empty" and both files, and says what to do. |
| 3 | Look at the Problems filter and the "Needs your attention" rail. | Both show the problem, and the rail shows its text in full. The number on the filter counts features only (`web/board`), so it can stay 0. |
| 4 | Break the assertion in `a.test.js` too, with a different expected value. Click Run tests. | Both samples are red. No made-up message: none is shown, or only one that fits both. |
| 5 | Repair both. Remove both links of "Lists" from the Board file. Click Run tests. | 3 results, no problem. |
| 6 | Break `b.test.js` again. Click Run tests. | The problem appears, although no sample is linked to the test. |
| 7 | Repair it. Add a third file that declares "starts empty" but skips it (`{ skip: true }`), and link the two samples again. Click Run tests. | The run passed, and the header doesn't say it failed. The two samples say that the result can't be tied to a file. |
| 8 | Rename the test in each file and link the samples to the new names. Click Run tests. | All green, no problem. |
| 9 | Set the Board's language to Chinese (`language` in the Board file) and open the app in Chinese (`?lang=zh`). Repeat step 2. | Title, text and reason are Chinese, except test names, file names and commands. The layout holds. |
