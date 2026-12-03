import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { githubCredentialResult, githubCredentialRunner } from "../scripts/probe-worker-credentials.js";
import { formatWritePaths, startWriteRecording } from "../scripts/probe-worker-writes.js";

const fakeToken = "synthetic-token-must-never-be-printed";

test.each([
  { name: "gh fails and no Git password is returned", ghExit: 1, status: "PASS", passed: true },
  { name: "gh succeeds", ghExit: 0, status: "FAIL", passed: false },
  { name: "gh is absent", ghExit: undefined, status: "SKIP", passed: true },
  { name: "Git emits a password despite failing", ghExit: 1, gitPassword: true, status: "FAIL", passed: false },
  { name: "a CLI Keychain item remains", ghExit: 1, keychainExit: 0, status: "FAIL", passed: false },
])("check 7 reports $status when $name without exposing credentials", async ({
  ghExit, gitPassword, keychainExit, status, passed,
}) => {
  const root = await mkdtemp(join(tmpdir(), "worker-probe-test-"));
  try {
    const bin = join(root, "bin");
    const home = join(root, "home");
    const evidence = join(root, "evidence");
    await Promise.all([mkdir(bin), mkdir(home), mkdir(evidence)]);
    const fake = (name: string, script: string) =>
      writeFile(join(bin, name), "#!/bin/sh\n" + script, { mode: 0o700 });

    if (ghExit !== undefined) {
      await fake("gh", `
test "$*" = 'auth token --hostname github.com' || exit 127
printf '%s\n' '${fakeToken}'
printf '%s\n' '${fakeToken}' >&2
exit ${ghExit}`);
    }
    await fake("git", `
test "$*" = 'credential fill' || exit 127
read -r protocol && test "$protocol" = protocol=https || exit 127
read -r host && test "$host" = host=github.com || exit 127
${gitPassword ? `printf 'password=%s\\n' '${fakeToken}'` : ""}
printf '%s\n' '${fakeToken}' >&2
exit 128`);
    await fake("security", `
test "$*" = 'find-generic-password -s gh:github.com' || exit 127
printf '%s\n' 'synthetic Keychain metadata'
exit ${keychainExit ?? 44}`);

    const child = Bun.spawnSync([
      "/bin/sh", "-c", `set +e\nevidence=$1\nkeychain_tool=security\n${githubCredentialRunner}`, "probe", evidence,
    ], { cwd: root, env: { PATH: bin, HOME: home, TMPDIR: root }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    expect(child.exitCode).toBe(0);
    const read = (name: string) => Bun.file(join(evidence, name)).text().catch(() => "");
    const result = await githubCredentialResult(read);
    expect(result.passed).toBe(passed);
    expect(result.line).toStartWith(`${status} GitHub CLI token unavailable`);
    if (status === "SKIP") {
      expect(result.line).toContain("gh is not installed");
      expect(await readdir(evidence)).toEqual(["github-gh-exit"]);
    }
    if (status === "FAIL") expect(result.line).toContain("gh auth login --insecure-storage");
    expect(child.stdout.toString()).toBe("");
    expect(child.stderr.toString()).toBe("");
    expect(result.line).not.toContain(fakeToken);
    for (const name of await readdir(evidence)) expect(await read(name)).not.toContain(fakeToken);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("write report formats home paths, deduplicates, and omits probe and denied paths", () => {
  expect(formatWritePaths([
    "/home/person/.codex/history.jsonl",
    "/home/person/.codex/history.jsonl",
    "/home/person/.config/gh/hosts.yml",
    "/home/person/.zprofile",
    "/home/person/.yggdrasill/ygg.db-wal",
    "/home/person/project/worktree/src/edit.ts",
    "/private/tmp/scratch/cache/item",
    "/private/tmp/probe/remote.git/refs/heads/probe",
    "/home/person-other/state",
    "/home/person/project/worktree-copy/state",
  ], "/home/person", [
    "/home/person/.config/gh", "/home/person/.zprofile", "/home/person/.yggdrasill",
    "/home/person/project/worktree", "/private/tmp/scratch", "/private/tmp/probe",
  ])).toEqual([
    "/home/person-other/state",
    "~/.codex/history.jsonl",
    "~/project/worktree-copy/state",
  ]);
});

test("write recording detects persistent child-process changes using only fixture metadata", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "worker-probe-writes-")));
  try {
    const home = join(root, "home");
    const state = join(home, ".codex");
    const configured = join(root, "configured");
    const denied = join(home, ".config", "gh");
    await Promise.all([mkdir(state, { recursive: true }), mkdir(denied, { recursive: true }), mkdir(configured)]);
    await Promise.all([
      writeFile(join(state, "updated"), "before"),
      writeFile(join(state, "untouched"), "fixture"),
      writeFile(join(denied, "hosts"), "synthetic only"),
    ]);
    const finish = await startWriteRecording(home, { HOME: home, XDG_CONFIG_HOME: configured }, [denied]);
    const child = Bun.spawnSync(["/bin/sh", "-ec", `
      printf 'longer fixture' > "$1/updated"
      printf 'new fixture' > "$1/created"
      printf 'new fixture' > "$2/created"
      printf 'unused fixture' > "$3/hosts"
    `, "probe", state, configured, denied], { cwd: root, env: { HOME: home, PATH: "" }, stderr: "pipe" });
    expect(child.exitCode).toBe(0);
    expect(await finish()).toEqual({
      paths: [join(configured, "created"), "~/.codex/created", "~/.codex/updated"],
      unreadable: 0,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
