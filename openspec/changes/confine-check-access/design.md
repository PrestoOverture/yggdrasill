# Design

## Context

`policy()` in `m8/confinement.ts` builds one Seatbelt profile per role. The denies for server data, acceptance storage, home credentials and Docker sockets are inside the `worker` branch, so `integration-check` never gets them. The same launchers run setup, tests, version lookup, lockfile regeneration and the revert control, so one policy change covers them all.

Confirmed on 2026-12-24 with pnpm 9.0.0: `pnpm install --frozen-lockfile --ignore-scripts` runs the repository's `.pnpmfile.cjs`. Setup has network access.

## Goals / Non-Goals

**Goals:** a check has no more read or container access than a Task worker. Workers and checks share one list of denied paths and endpoints.

**Non-Goals:** stopping code that already runs in the check from using the network during setup. Workers have the same network, so blocking it here protects nothing new.

## Decisions

- **Share the worker's denies instead of writing a second list.** A path added for one role then protects both. Writes are already denied to checks by default, so only the read and socket rules move.
- **Keep running `.pnpmfile.cjs`.** `--ignore-pnpmfile` would break projects whose lockfile records a pnpmfile checksum. Once the credentials, private data and container engines are out of reach, a hook can do no more than a worker already can.
- **Deny known container endpoints and keep other local sockets.** Allowing only sockets in scratch would be stricter, but it breaks tests that use a local database, and `tasks/checks` promises local sockets.
- **Find endpoints at launch** from three sources: the default sockets of the common engines, the endpoints saved in the Docker CLI's contexts, and `DOCKER_HOST`. Read the context metadata files directly; don't start the Docker CLI. Unreadable metadata is skipped and doesn't block the launch. `DOCKER_CONFIG` adds a context directory; the homes' own are always read.
- **Deny connections by engine directory, not only by socket name.** Colima profiles and Podman machines pick their own names and can start after launch. The default socket names are also followed at launch, because engines link them elsewhere. Podman 5 keeps its sockets in the temporary directory, so that location is included. Docker Desktop's sockets under `~/Library/Containers` are denied without looking inside, since macOS can prompt the person when a process does.
- **TCP endpoints are denied by port,** because Seatbelt can only match `localhost` or any host. A remote endpoint on port 80 or 443 is left reachable, since denying those ports would cut workers off from the web. For those two ports only `localhost` is denied, whatever host the endpoint names, so a local daemon behind another host name is covered too. A host without a scheme is TCP and a missing port means 2375 and 2376, following the Docker CLI.

## Risks / Trade-offs

- [Projects that install from a private registry using `~/.npmrc` fail in confined setup] → The setup failure is shown as today, and the host check still runs with the person's rights. Public registries are unaffected: npm, pnpm and bun all install when `~/.npmrc` is unreadable.
- [Tests that start containers fail in confined checks] → Intended, since M9 decided that candidate code can't reach a package. The host check is the way to run them.
- [An engine started or a context added after launch isn't covered unless it uses a default path] → Accepted. Checks are short, and the default paths are denied even when they don't exist yet.
