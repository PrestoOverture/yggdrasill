# Proposal

## Goal

Code that nobody has reviewed yet can't use an automatic check to read the hidden acceptance tests, the person's credentials or the server's data, or to control a container engine. A green check only means something if the code under test can't see the answers.

## Constraints

- **Owner:** Codex. For this change a Claude worker (Opus 5.6) covers the seat, as the person asked on 2026-12-24.
- **In scope:** `apps/server`, mainly `src/m8/confinement.ts`, `src/acceptance/docker-sockets.ts` and their tests.
- **Out of scope:** host checks and manual Board runs, which the person starts with their own rights; the coordinator's sandbox; `packages/protocol`; `apps/web`.
- **Follow:** the specs `tasks/checks`, `tasks/worker-confinement` and `tasks/acceptance`, and `design.md`.
- Tests use temporary homes, fake sockets and fake credentials. They never read the person's real ones and never need a real Docker daemon.

## Success Conditions

1. Before the fix, a test shows candidate code in a check reading a fake `~/.ssh` key, reading a file in acceptance storage and connecting to a fake Docker socket. After the fix the same test shows all three denied, in setup and in the test phase.
2. A test shows that a repository's `.pnpmfile.cjs`, which pnpm runs even with lifecycle scripts disabled, gets the same denials during setup and during lockfile regeneration. If pnpm isn't available to the tests, a stand-in script under the setup launcher shows it.
3. Workers and checks can't reach the default sockets of Colima, OrbStack, Rancher Desktop and Podman, an endpoint saved in a Docker CLI context, or a TCP `DOCKER_HOST`. Each kind has a test.
4. Setup still succeeds with a `.npmrc` in the home directory that the check can't read, and the setup cache still gives warm installs.
5. Ordinary local services keep working in the test phase: a loopback server on another port and a Unix socket in scratch.
6. Live: on this repository, a Task's confined check gives the same outcome as before the change. With Docker Desktop running, a candidate test that runs `docker ps` fails to connect.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/checks`: what candidate code can read and connect to during setup and tests
- `tasks/worker-confinement`: container engine access beyond Docker Desktop's sockets
