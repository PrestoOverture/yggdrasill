# Tasks

## 1. Codex: server

- [ ] 1.1 Reproduce the gaps with tests that fail on the current code: credentials, acceptance storage and a fake Docker socket, in setup and in the test phase
- [ ] 1.2 Give checks the worker's read denies for server data, acceptance storage and home credentials; the tests from 1.1 pass, and setup with an unreadable `.npmrc` and warm installs still pass
- [ ] 1.3 Deny container engine endpoints (default sockets, Docker contexts, `DOCKER_HOST` over Unix and TCP) to workers and checks from one shared source; one test per kind, plus loopback and scratch sockets still working
- [ ] 1.4 Cover package manager hooks in setup and lockfile regeneration; the hook test passes
- [ ] 1.5 Run the full checks; all green

## 2. Claude: review and acceptance

- [ ] 2.1 Review the diff and rerun the checks in the worktree and on `main`
- [ ] 2.2 Live check on a clone of `main` with real Docker (Success Condition 6); record it in `acceptance/`
