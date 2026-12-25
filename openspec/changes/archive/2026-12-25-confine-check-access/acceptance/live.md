# Live check, 2026-12-24

On a throwaway clone of `main`, with the person's real home and Docker Desktop 29.10.1 running. The same commands ran under the check launchers from before the change (`53a070e`) and after it (`155a758`). Nothing that was read was printed.

| Reached from a check | Before | After |
|---|---|---|
| `docker ps`, in setup and in the test phase | yes | no |
| `/version` over `~/.docker/run/docker.sock` and `/var/run/docker.sock`, in both phases | yes (200) | no |
| `~/.ssh/known_hosts`, in the test phase | yes | no |
| A file in the server's `acceptance` folder, in the test phase | yes | no |

Docker still worked outside the sandbox afterwards.

## This repository's own check, 2026-12-25

- **Board command in a confined check:** on a clone of `main` at `3bc22db`, setup passed, then 802 tests passed, none failed and 258 were skipped. The outcome is `partial` because of the skipped tests. The worker's comparison on clones had the same 258 skipped before and after the change.
- **Full run on `main` at `3bc22db`, uninterrupted:** 1056 passed, none failed, 4 skipped; typecheck and build passed.
