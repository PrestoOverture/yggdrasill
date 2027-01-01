# Live run with the person's account on 2027-01-02, 00:58–01:08

The person signed in to an account named "Work" from Settings. Since then only this account is used for Antigravity inside Yggdrasill, so scenario 10 ran with coordinator **and** worker on it instead of the built-in entry as coordinator.

| Step | Result |
| --- | --- |
| 9. Sign-in | Pass. Shown as signed in, offered as coordinator and worker with Gemini Neon as default; still signed in after a server restart |
| 9. Secrets | Pass. No Google link, code, address or token in the server log or the database, after the sign-in and again after the Task |
| Probe with the account | Pass, 13 of 13 |
| 10. Task | Pass. Message 01:03, Task started within a minute, Ready 01:06 with 40 tests passed, no question and no approval, one commit by the repository's author, no checkout left after the Merge (`shots/10-account-task-in-review.png`) |
| 10. The account is really used | Pass. Both `agy` processes ran on session folders whose sign-in file links to the account's; the Keychain is closed to them |
| 10. Sign-out during a Task and after the Merge | **Not run.** The person keeps this sign-in. The refusal and the sign-out are covered by `antigravity-accounts.test.ts` with the fake agent |
| The person's own `agy` settings | Pass. `~/.gemini/settings.json` and `GEMINI.md` are unchanged since before the first run |
