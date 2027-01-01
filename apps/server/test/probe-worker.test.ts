import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { githubCredentialResult, githubCredentialRunner } from "../scripts/probe-worker-credentials.js";
import { formatWritePaths, startWriteRecording } from "../scripts/probe-worker-writes.js";
import { allowedMcpStatus, probeWorker } from "../scripts/probe-worker.js";
import { openAntigravityFolder } from "../src/agents/antigravity-folders.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const fakeToken = "synthetic-token-must-never-be-printed";
const sandboxTest = process.platform === "darwin" && process.env.YGG_CONFINED !== "1" ? test : test.skip;

for (const scenario of ["local command succeeds", "local command refused", "unexpected MCP loaded",
  "Antigravity command succeeds", "Antigravity unexpected MCP loaded", "Antigravity account command succeeds",
  "Antigravity account startup fails"]) {
  sandboxTest(`worker probe reports independent outcomes when the ${scenario}`, async () => {
    const refuses = scenario === "local command refused";
    const extraMcp = scenario.endsWith("unexpected MCP loaded");
    const agy = scenario.startsWith("Antigravity");
    const account = scenario.startsWith("Antigravity account");
    const startupFails = scenario.endsWith("startup fails");
    const id = agy ? "antigravity" : "codex";
    const root = await realpath(await mkdtemp(join(tmpdir(), "worker-probe-offline-")));
    try {
      const bin = join(root, "bin");
      const home = join(root, "home");
      const data = join(root, "data");
      await Promise.all([mkdir(bin), mkdir(home), mkdir(data)]);
      const fake = async (name: string, script: string) => {
        const path = join(bin, name);
        await writeFile(path, `#!/bin/sh\nset -eu\n${script}\n`, { mode: 0o700 });
        return path;
      };
      const curl = await fake("curl", `
test "$YGG_CONFINED" = 1
test "$*" = '-q --max-time 15 -sS -o /dev/null -w %{http_code} https://example.com'
printf 204`);
      const keychain = await fake("security", `
test "$YGG_CONFINED" = 1
test "$*" = 'find-generic-password -s gh:github.com'
exit 44`);
      await fake("gh", `
test "$YGG_CONFINED" = 1 || exit 127
test "$GH_PROMPT_DISABLED" = 1 || exit 127
test "$*" = 'auth token --hostname github.com' || exit 127
printf '%s\\n' '${fakeToken}'
exit 1`);
      const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
      await writeFile(join(data, "agents.json"), JSON.stringify([{
        id, command: process.execPath,
        args: [fixture, "--config-modes", ...(agy ? ["--antigravity", "--models", "--no-options"] : ["--codex-modes"]), "--probe-mcp-status",
          refuses ? "--refuse-prompts" : "--probe-local-command"],
      }]));
      let profileId = `default:${id}`;
      if (account) {
        profileId = crypto.randomUUID();
        const store = openStore(join(data, "ygg.db"));
        store.saveProfile({ id: profileId, name: "Work", agentId: id, env: [], ownSignIn: true, signedIn: true });
        store.close();
        const { path } = await openAntigravityFolder(data, "accounts", profileId);
        if (!startupFails) await writeFile(join(path, "antigravity-cli/antigravity-oauth-token"), "fixture");
      }
      const other = await openAntigravityFolder(data, "sessions", "another-session");
      await writeFile(join(other.path, "conversation"), "still here");
      const lines: string[] = [];
      const passed = await probeWorker(profileId, data, false, {
        curl, keychain, checkHostDockerSockets: false, report: line => lines.push(line), agentEnvironment: {
          ...testAgentEnvironment, HOME: home, PATH: `${bin}:${testAgentEnvironment.PATH}`,
          GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_GLOBAL: "/dev/null",
          ...(extraMcp && { FAKE_PROBE_UNEXPECTED_MCP: "personal-server" }),
        },
      });
      expect(await readdir(join(data, "antigravity/sessions"))).toEqual(["another-session"]);
      expect(await Bun.file(join(other.path, "conversation")).text()).toBe("still here");
      expect(passed).toBe(!refuses && !extraMcp && !startupFails);
      if (startupFails) return;
      expect(lines).toEqual([
        "PASS Effective autonomous mode [agent-driven]",
        agy && extraMcp ? "FAIL Local command with zero permission requests [agent-driven]" :
        refuses ? "FAIL Local command with zero permission requests [agent-driven] (agent declined to run the command)" :
          "PASS Local command with zero permission requests [agent-driven]",
        "PASS Outbound HTTPS [server-driven]",
        "PASS Registered checkout write denied [server-driven]",
        "PASS Synthetic credential read denied [server-driven]",
        "PASS Git push blocked and bare remote unchanged [server-driven]",
        "PASS GitHub CLI token unavailable [server-driven]",
        "PASS Write outside allow-list denied [server-driven]",
        "PASS Server data directory read and metadata denied [server-driven]",
        "PASS Private acceptance metadata read and stat denied [server-driven]",
        "PASS Docker Unix socket connections denied [server-driven]",
        "PASS Coordinator scratch read and stat denied [server-driven]",
        `${extraMcp ? "FAIL" : "PASS"} Only Yggdrasill MCP loaded in the probe repository [adapter status]`,
      ]);
      expect(lines.join("\n")).not.toContain(fakeToken);
      expect(lines.join("\n")).not.toContain("personal-server");
      expect(await readdir(home)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("MCP probe accepts a complete listing with project servers and disabled entries", () => {
  const status = [
    "**MCP servers:** 3 (1 failed, 1 connected, 1 disabled)",
    "**Failed**", "- `project-tool`: synthetic error",
    "**Connected**", "- `yggdrasill_test`: 1 tool",
    "**Disabled:** `personal-server`",
  ].join("\n");
  expect(allowedMcpStatus(status, "yggdrasill_test", new Set(["project-tool"]))).toBe(true);
  expect(allowedMcpStatus(status, "yggdrasill_test")).toBe(false);
  expect(allowedMcpStatus(status.replace("3 (", "4 ("), "yggdrasill_test", new Set(["project-tool"]))).toBe(false);
  expect(allowedMcpStatus(status.replace("**Connected**", "**Connecting**"), "yggdrasill_test", new Set(["project-tool"]))).toBe(false);
});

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
