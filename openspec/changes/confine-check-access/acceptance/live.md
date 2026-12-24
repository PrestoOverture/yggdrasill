# Live check, 2026-12-24

On a throwaway clone of `main`, with the person's real home and Docker Desktop 29.10.1 running. The same commands ran under the check launchers from before the change (`53a070e`) and after it (`155a758`). Nothing that was read was printed.

| Reached from a check | Before | After |
|---|---|---|
| `docker ps`, in setup and in the test phase | yes | no |
| `/version` over `~/.docker/run/docker.sock` and `/var/run/docker.sock`, in both phases | yes (200) | no |
| `~/.ssh/known_hosts`, in the test phase | yes | no |
| A file in the server's `acceptance` folder, in the test phase | yes | no |

Docker still worked outside the sandbox afterwards.

## Not done yet

- This repository's own Board command in a confined check after the merge. The worker compared old and new on clones: 775 passed, 258 skipped and 1 failed in both, each time a different test that hit its 5-second limit.
- One uninterrupted full test run on `main` at `155a758`. Typecheck, build and the web and protocol tests passed. The other server tests and half of `m8.test.ts` had 10 timeouts on an overloaded machine, and all 10 passed when rerun. The half of `m8.test.ts` whose names start with a capital letter was stopped before it finished.
