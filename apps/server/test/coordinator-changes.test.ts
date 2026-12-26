import { expect, spyOn } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CoordinatorConfigurationChange } from "@ygg/protocol";
import { carrying, harness, profileId, refusedModel, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const code = "coordinator_configuration_changed";
type Env = Record<string, string>;
type Changes = CoordinatorConfigurationChange[] | undefined;

const profileEnv = (env: Env) => Object.entries(env).map(([key, value]) => ({ key, value, secret: key.endsWith("_KEY") }));
const setEnv = (h: Harness, id: string, env: Env) => h.api("PATCH", `/profiles/${id}`, 200, { env: profileEnv(env) });

/** A coordinator that isn't running, with one message waiting for it, so the conversation reports a change. */
async function waiting(h: Harness, id: string) {
  await h.select(refusedModel, id);
  const sent = await h.send("Waiting");
  await h.status("error");
  await h.select("small", id);
  return sent;
}

/** A refused message, a refused start and the conversation list the same changes, or none of them does. */
async function reports(h: Harness, changes: Changes) {
  for (const [path, body] of [["messages", { text: "Refused" }], ["start", undefined]] as const) {
    const refusal = await h.api("POST", `${h.path}/${path}`, 409, body);
    expect(refusal).toEqual({ code, error: expect.stringContaining("configuration changed"), ...(changes && { changes }) });
  }
  const { coordinator } = await h.conversation();
  expect(coordinator?.errorCode).toBe(code);
  expect(coordinator?.configurationChanges).toEqual(changes);
}
async function unchanged(h: Harness) {
  const { coordinator } = await h.conversation();
  expect(coordinator?.errorCode).toBeUndefined();
  expect(coordinator?.configurationChanges).toBeUndefined();
}

/** Every hash the server keeps for this project, and the key they were made with. */
function hashes(h: Harness) {
  const { provider, providerParts } = h.store.m8.project(h.project.id);
  expect(providerParts).toBeDefined();
  return [h.store.m8.providerKey, provider!, providerParts!.agent, providerParts!.command, ...Object.values(providerParts!.variables)];
}

sandboxTest("a refusal, the conversation and its frames name each kind of change and never a value or its hash", async () => {
  const h = await harness();
  const logs = (["log", "warn", "error"] as const).map(method => spyOn(console, method));
  try {
    const base: Env = {
      FIXTURE_BASE_URL: "https://person:hunter2@first.test", FIXTURE_API_KEY: "key-one-value", HTTPS_PROXY: "http://proxy-one.test", PLAIN: "plain-one",
    };
    const other: Env = {
      FIXTURE_BASE_URL: "https://person:hunter2@second.test", FIXTURE_API_KEY: "key-two-value", HTTPS_PROXY: "http://proxy-two.test", PLAIN: "plain-two",
    };
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: profileEnv(base) }) as { id: string };
    const sent = await waiting(h, id);
    await h.listen();
    const secrets = new Set(hashes(h));
    const start = h.received.length;
    const kinds = { FIXTURE_BASE_URL: "address", FIXTURE_API_KEY: "account", HTTPS_PROXY: "proxy", PLAIN: "setting" } as const;
    const last = () => h.conversations().at(-1)?.coordinator;

    for (const [name, kind] of Object.entries(kinds)) {
      const { [name]: _, ...without } = base;
      await setEnv(h, id, { ...base, [name]: other[name]! });
      await reports(h, [{ kind, name, change: "changed" }]);
      await until("pushed change", () => last()?.configurationChanges?.some(change => "name" in change && change.name === name) || undefined);
      await setEnv(h, id, without);
      await reports(h, [{ kind, name, change: "removed" }]);

      // Confirmed without it, so the same value is new.
      await h.select("small", id);
      await unchanged(h);
      for (const hash of hashes(h)) secrets.add(hash);
      await setEnv(h, id, base);
      await reports(h, [{ kind, name, change: "added" }]);
      await h.select("small", id);
      await unchanged(h);
    }

    // Undoing one of two changes leaves the other.
    await setEnv(h, id, { ...base, FIXTURE_BASE_URL: other.FIXTURE_BASE_URL!, PLAIN: other.PLAIN! });
    await reports(h, [{ kind: "address", name: "FIXTURE_BASE_URL", change: "changed" }, { kind: "setting", name: "PLAIN", change: "changed" }]);
    await setEnv(h, id, { ...base, PLAIN: other.PLAIN! });
    await reports(h, [{ kind: "setting", name: "PLAIN", change: "changed" }]);
    await setEnv(h, id, base);
    await unchanged(h);

    // The command has no name. A restart keeps the confirmed parts.
    const file = join(h.dataDir, "agents.json");
    const agents = await readFile(file, "utf8");
    const definitions = JSON.parse(agents) as { id: string; args: string[] }[];
    await writeFile(file, JSON.stringify(definitions.map(agent =>
      agent.id === "claude" ? { ...agent, args: [...agent.args, "--argument-value"] } : agent)));
    await h.restart();
    await h.listen();
    await reports(h, [{ kind: "command" }]);
    await setEnv(h, id, { ...base, FIXTURE_API_KEY: other.FIXTURE_API_KEY! });
    await reports(h, [{ kind: "command" }, { kind: "account", name: "FIXTURE_API_KEY", change: "changed" }]);
    await writeFile(file, agents);
    await h.restart();
    await reports(h, [{ kind: "account", name: "FIXTURE_API_KEY", change: "changed" }]);

    expect(h.prompts()).toEqual([]);
    for (const hash of hashes(h)) secrets.add(hash);
    // The profile's own settings show its plain values. Everything about the project must not.
    const project = h.received.slice(start).filter(text => !("env" in JSON.parse(text)));
    const output = JSON.stringify([...project, ...logs.flatMap(log => log.mock.calls.map(call => Bun.inspect(call)))]);
    expect(output).toContain("FIXTURE_API_KEY");
    expect(output).not.toMatch(/hunter2|(?:first|second|proxy-one|proxy-two)\.test|key-(?:one|two)-value|plain-(?:one|two)|--argument-value/);
    for (const hash of secrets) expect(output).not.toContain(hash);

    await h.select("small", id);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally {
    for (const log of logs) log.mockRestore();
    await h.close();
  }
});

sandboxTest("a restart with other inherited variables lists the ones that count", async () => {
  const h = await harness({ builtInCommands: true });
  try {
    const address = (host: string) => ({ ANTHROPIC_BASE_URL: `https://${host}.test` });
    await h.restart(address("first"));
    await waiting(h, profileId);
    await h.restart({ ...address("second"), HTTPS_PROXY: "http://proxy.test", CLAUDE_CONFIG_DIR: "/login", CLAUDE_CODE_USE_VERTEX: "1", GITHUB_TOKEN: "session" });
    await reports(h, [
      { kind: "address", name: "ANTHROPIC_BASE_URL", change: "changed" },
      { kind: "account", name: "CLAUDE_CONFIG_DIR", change: "added" },
      { kind: "proxy", name: "HTTPS_PROXY", change: "added" },
      { kind: "setting", name: "CLAUDE_CODE_USE_VERTEX", change: "added" },
    ]);
    await h.restart(address("second"));
    await reports(h, [{ kind: "address", name: "ANTHROPIC_BASE_URL", change: "changed" }]);
    await h.restart(address("first"));
    await unchanged(h);
    expect(h.prompts()).toEqual([]);
  } finally { await h.close(); }
});

sandboxTest("a project confirmed before the parts were kept reports a change without a list, until it is found unchanged or confirmed", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: profileEnv({ PLAIN: "one" }) }) as { id: string };
    await waiting(h, id);
    const forget = () => {
      const { providerParts: _, ...old } = h.store.m8.project(h.project.id);
      h.store.m8.saveProject(old);
    };
    const changed: Changes = [{ kind: "setting", name: "PLAIN", change: "changed" }];

    // Changed while the server was updated.
    forget();
    await setEnv(h, id, { PLAIN: "two" });
    await h.restart();
    await reports(h, undefined);
    // Unchanged at the next start, so the parts are kept from then on.
    await setEnv(h, id, { PLAIN: "one" });
    await h.restart();
    await unchanged(h);
    await setEnv(h, id, { PLAIN: "two" });
    await reports(h, changed);

    // A confirmation keeps them as well.
    await setEnv(h, id, { PLAIN: "one" });
    forget();
    await setEnv(h, id, { PLAIN: "two" });
    await reports(h, undefined);
    await h.select("small", id);
    await setEnv(h, id, { PLAIN: "one" });
    await reports(h, changed);

    // So does a message that finds the configuration unchanged.
    await setEnv(h, id, { PLAIN: "two" });
    forget();
    await h.send("Unchanged");
    expect(h.store.m8.project(h.project.id).providerParts).toBeDefined();
    await h.status("idle");
  } finally { await h.close(); }
});
