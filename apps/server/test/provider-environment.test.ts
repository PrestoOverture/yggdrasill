import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentDef } from "@ygg/protocol";
import { configurationChanges, credentialValues, variableKind } from "../src/agents/provider-environment.js";
import { loadAgentRegistry } from "../src/agents/registry.js";
import { createProfiles } from "../src/profiles/store.js";
import { createSessionManager, type SessionManager } from "../src/sessions/manager.js";
import { openStore } from "../src/store/index.js";
import { carrying, harness, refusedModel, sandboxTest, until } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const changed = "coordinator_configuration_changed";
/** Values that a terminal, a tool or a project sets for itself. No agent reaches its provider with them. */
const sessionVariables = (value: string) => ({
  CLAUDE_CODE_MESSAGING_TOKEN: `messaging-${value}`, CLAUDE_CODE_SESSION_ID: `session-${value}`, GITHUB_TOKEN: `github-${value}`,
  NPM_TOKEN: `npm-${value}`, DATABASE_URL: `postgres://person:${value}@db.test/app`, DATABASE_PASSWORD: `database-${value}`,
  REDIS_HOST: `${value}.redis.test`, PREVIEW_API_URL: `https://${value}.preview.test`, OTEL_EXPORTER_OTLP_ENDPOINT: `https://${value}.otel.test`,
});

for (const [agentId, baseUrl] of [["claude", "ANTHROPIC_BASE_URL"], ["codex", "OPENAI_BASE_URL"]] as const) {
  sandboxTest(`${agentId}: a restart with other session tokens delivers a waiting message, and another service address asks first`, async () => {
    const h = await harness({ builtInCommands: true });
    const profileId = `default:${agentId}`;
    try {
      const address = (host: string) => ({ [baseUrl]: `https://${host}.test` });
      await h.restart({ ...sessionVariables("one"), ...address("first") });
      await h.select(refusedModel, profileId);
      const waiting = await h.send("Waiting for the restart");
      await h.status("error");
      await h.select("small", profileId);

      await h.restart({ ...sessionVariables("two"), ...address("first") });
      const restarted = await h.conversation();
      expect(restarted.waitingMessageIds).toEqual([waiting.id]);
      expect(restarted.coordinator?.errorCode).toBeUndefined();
      await h.start();
      await until("delivery", async () => !(await h.conversation()).waitingMessageIds?.length || undefined);
      await h.status("idle");
      expect(carrying(h, waiting.seq)).toHaveLength(1);

      // The variables are gone altogether, and a message starts the session again.
      await h.restart(address("first"));
      const sent = await h.send("Without the session tokens");
      await until("second delivery", () => carrying(h, sent.seq).length || undefined);
      await h.status("idle");

      const prompts = h.prompts().length;
      for (const inherited of [address("second"), {}]) {
        await h.restart(inherited);
        expect(await h.api("POST", `${h.path}/messages`, 409, { text: "Refused" })).toMatchObject({ code: changed });
      }
      expect(h.prompts()).toHaveLength(prompts);
      await h.select("small", profileId);
      const confirmed = await h.send("Confirmed");
      await until("confirmed delivery", () => carrying(h, confirmed.seq).length || undefined);
      await h.status("idle");
      expect(carrying(h, confirmed.seq)).toHaveLength(1);
    } finally { await h.close(); }
  });
}

test("a variable's kind comes from the agent's list, or else from its name", () => {
  const expected = {
    claude: {
      address: ["ANTHROPIC_BASE_URL", "ANTHROPIC_FOUNDRY_RESOURCE", "AWS_ENDPOINT_URL_BEDROCK", "OWN_BASE_URL"],
      account: ["ANTHROPIC_API_KEY", "ANTHROPIC_CUSTOM_HEADERS", "HOME", "CLAUDE_CONFIG_DIR", "AWS_PROFILE", "OWN_API_KEY"],
      proxy: ["HTTPS_PROXY", "no_proxy"],
      setting: ["CLAUDE_CODE_USE_BEDROCK", "VERTEX_REGION_CLAUDE_NEXT", "AWS_REGION", "PLAIN"],
    },
    codex: {
      address: ["OPENAI_BASE_URL", "CODEX_OSS_PORT"], account: ["OPENAI_API_KEY", "CODEX_HOME", "SPIFFE_ENDPOINT_SOCKET"],
      proxy: ["ALL_PROXY"], setting: ["CODEX_CONFIG", "MODEL_PROVIDER"],
    },
    gemini: { address: ["SOME_BASE_URL", "REDIS_HOST"], account: ["GEMINI_API_KEY", "GITHUB_TOKEN"], proxy: ["http_proxy"], setting: ["HOME", "PLAIN"] },
  };
  for (const [agentId, kinds] of Object.entries(expected)) for (const [kind, names] of Object.entries(kinds)) {
    for (const name of names) expect({ agentId, name, kind: variableKind(agentId, name) }).toEqual({ agentId, name, kind } as never);
  }
});

test("a switch or a small number in a variable named like a credential isn't a secret", () => {
  expect(credentialValues({
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1", USE_TOKEN: "true", TOKEN_LIMIT: "32000", EMPTY_TOKEN: "", PATH: "/usr/bin",
    GITHUB_TOKEN: "github-value", DB_PASSWORD: "12345678", API_KEY: "a1b2",
  })).toEqual(["github-value", "12345678", "a1b2"]);
});

test("changes list the agent and the command first, and two variables that swap their values", () => {
  const parts = { agent: "a", command: "c", variables: { PLAIN: "1", HTTPS_PROXY: "2", OPENAI_API_KEY: "3" } };
  expect(configurationChanges("codex", parts, structuredClone(parts))).toEqual([]);
  expect(configurationChanges("codex", parts, { agent: "b", command: "d", variables: { PLAIN: "2", HTTPS_PROXY: "1", OPENAI_BASE_URL: "4" } })).toEqual([
    { kind: "agent" }, { kind: "command" }, { kind: "address", name: "OPENAI_BASE_URL", change: "added" },
    { kind: "account", name: "OPENAI_API_KEY", change: "removed" }, { kind: "proxy", name: "HTTPS_PROXY", change: "changed" },
    { kind: "setting", name: "PLAIN", change: "changed" },
  ]);
});

describe("provider configuration", () => {
  let previousPath: string | undefined;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ygg-provider-"));
    // Commands are only looked up here, never started.
    for (const command of ["npx", "gemini"]) await writeFile(join(dir, command), "#!/bin/sh\nexit 99\n", { mode: 0o700 });
    previousPath = process.env.PATH;
    process.env.PATH = dir;
  });
  afterAll(async () => {
    process.env.PATH = previousPath;
    await rm(dir, { recursive: true, force: true });
  });

  type Setup = { agents?: (Partial<AgentDef> & { id: string })[]; env?: Record<string, string> };
  async function start<T>(agentId: string, dataDir: string, inherited: NodeJS.ProcessEnv, { agents = [], env = {} }: Setup,
    read: (sessions: SessionManager, profileId: string) => T) {
    await writeFile(join(dataDir, "agents.json"), JSON.stringify(agents));
    const store = openStore(":memory:");
    try {
      const registry = loadAgentRegistry(dataDir);
      expect(registry.get(agentId)?.resolvedCommand).toStartWith(dir);
      const profiles = createProfiles(store, registry, dataDir);
      const sessions = createSessionManager({ store, registry, profiles, dataDir, agentEnvironment: { PATH: dir, HOME: "/home/one", ...inherited } });
      const profile = profiles.create({ agentId, name: "Compared", env: Object.entries(env).map(([key, value]) => ({ key, value, secret: false })) });
      return read(sessions, profile.id);
    } finally { store.close(); }
  }
  /** Whether a restart finds another configuration than the one before it. */
  async function comparison(agentId: string) {
    const dataDir = await mkdtemp(join(dir, "data-"));
    const fingerprint = (inherited: NodeJS.ProcessEnv, setup: Setup = {}) =>
      start(agentId, dataDir, inherited, setup, (sessions, profileId) => sessions.providerFingerprint(profileId, "key"));
    return async (before: NodeJS.ProcessEnv, after: NodeJS.ProcessEnv, first?: Setup, second = first) =>
      await fingerprint(before, first) !== await fingerprint(after, second);
  }

  const shared = [
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy", "HOME",
    "AWS_BEARER_TOKEN_BEDROCK", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE", "AWS_REGION",
    "AWS_DEFAULT_REGION", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_ENDPOINT_URL_BEDROCK_RUNTIME",
    "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT",
  ];
  const provider = {
    claude: [
      ...shared, "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_CUSTOM_HEADERS",
      "ANTHROPIC_ORGANIZATION_ID", "ANTHROPIC_WORKSPACE_ID", "ANTHROPIC_PROFILE", "CLAUDE_CONFIG_DIR", "ANTHROPIC_CONFIG_DIR",
      "CLAUDE_CODE_EXECUTABLE", "CLAUDE_CODE_CLIENT_CERT",
      "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_MANTLE", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
      "CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
      "ANTHROPIC_BEDROCK_BASE_URL", "ANTHROPIC_AWS_API_KEY", "ANTHROPIC_AWS_WORKSPACE_ID",
      "ANTHROPIC_VERTEX_BASE_URL", "ANTHROPIC_VERTEX_PROJECT_ID", "CLOUD_ML_REGION", "VERTEX_REGION_CLAUDE_5_6_OPUS", "VERTEX_REGION_CLAUDE_NEXT",
      "ANTHROPIC_GOOGLE_CLOUD_PROJECT", "ANTHROPIC_GOOGLE_CLOUD_LOCATION",
      "ANTHROPIC_FOUNDRY_API_KEY", "ANTHROPIC_FOUNDRY_RESOURCE", "AZURE_CLIENT_SECRET", "AZURE_TENANT_ID",
    ],
    codex: [
      ...shared, "OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN", "CODEX_HOME", "OPENAI_BASE_URL", "OPENAI_ORGANIZATION", "OPENAI_PROJECT",
      "OPENAI_FEDERATION_RULE_ID", "OPENAI_IDENTITY_TOKEN_FILE", "GOOGLE_CLOUD_LOCATION",
      "CODEX_PATH", "CODEX_CONFIG", "MODEL_PROVIDER", "DEFAULT_AUTH_REQUEST",
    ],
  };

  for (const agentId of ["claude", "codex"] as const) {
    test(`${agentId}: only inherited provider variables count, whether changed, added or removed`, async () => {
      const differs = await comparison(agentId);
      const missed: string[] = [];
      for (const name of provider[agentId]) {
        const [one, two] = [{ [name]: "/value/one" }, { [name]: "/value/two" }];
        if (!await differs(one, two)) missed.push(`${name} changed`);
        if (name === "HOME") continue; // Every start has one.
        if (!await differs({}, one)) missed.push(`${name} added`);
        if (!await differs(one, {})) missed.push(`${name} removed`);
      }
      expect(missed).toEqual([]);

      const [one, two] = [sessionVariables("one"), sessionVariables("two")];
      expect(await differs(one, two)).toBeFalse();
      expect(await differs({}, one)).toBeFalse();
      expect(await differs(one, {})).toBeFalse();
    });

    test(`${agentId}: everything the profile and agents.json set counts, also with the built-in command`, async () => {
      const differs = await comparison(agentId);
      expect(await differs({}, {}, { env: { PLAIN: "one" } })).toBeFalse();
      expect(await differs({}, {}, { env: { PLAIN: "one" } }, { env: { PLAIN: "two" } })).toBeTrue();
      expect(await differs({}, {}, { agents: [{ id: agentId, env: { PLAIN: "one" } }] }, { agents: [{ id: agentId, env: { PLAIN: "two" } }] })).toBeTrue();
      // The profile replaces the inherited value, so only its own counts.
      const env = { GITHUB_TOKEN: "profile" };
      expect(await differs(sessionVariables("one"), sessionVariables("two"), { env })).toBeFalse();
      expect(await differs(sessionVariables("one"), sessionVariables("one"), { env }, { env: { GITHUB_TOKEN: "other" } })).toBeTrue();

      const command = (args: string[], name = "npx") => ({ agents: [{ id: agentId, command: name, args }] });
      expect(await differs({}, {}, command(["one"]), command(["two"]))).toBeTrue();
      expect(await differs({}, {}, command(["one"]), command(["one"], "gemini"))).toBeTrue();
    });

    test(`${agentId}: a command or arguments from agents.json bring the broad check back`, async () => {
      const differs = await comparison(agentId);
      const { command, args } = loadAgentRegistry(join(dir, "none")).get(agentId)!;
      const agents = [{ id: agentId, name: "Renamed", env: { PLAIN: "one" }, command, args }];
      expect(await differs(sessionVariables("one"), sessionVariables("two"), { agents })).toBeFalse();
      for (const override of [{ args: [...args, "--extra"] }, { command: "gemini" }]) {
        const setup = { agents: [{ id: agentId, ...override }] };
        for (const [name, value] of Object.entries(sessionVariables("two"))) {
          if (name === "CLAUDE_CODE_SESSION_ID" || name === "DATABASE_URL") continue; // Never looked like a credential or an endpoint.
          expect({ name, differs: await differs({ [name]: "one" }, { [name]: value }, setup) }).toEqual({ name, differs: true });
        }
      }
    });
  }

  test("an inherited credential or endpoint that doesn't count stays hidden in a failure reason", async () => {
    const { DATABASE_URL: _, CLAUDE_CODE_SESSION_ID: __, ...hidden } = sessionVariables("one");
    const reason = await start("claude", await mkdtemp(join(dir, "data-")), hidden, {}, (sessions, profileId) => {
      sessions.providerFingerprint(profileId, "key");
      return sessions.failureReason(profileId, Object.values(hidden).join(" "));
    });
    expect(reason).toBe(Object.values(hidden).map(() => "••••").join(" "));
  });

  test("an agent without a list reacts to any likely credential or endpoint", async () => {
    const differs = await comparison("gemini");
    for (const name of ["CLAUDE_CODE_MESSAGING_TOKEN", "GITHUB_TOKEN", "GEMINI_API_KEY", "SOME_BASE_URL", "REDIS_HOST"]) {
      expect({ name, differs: await differs({ [name]: "one" }, { [name]: "two" }) }).toEqual({ name, differs: true });
      expect({ name, differs: await differs({}, { [name]: "one" }) }).toEqual({ name, differs: true });
    }
    expect(await differs({ PLAIN: "one" }, { PLAIN: "two" })).toBeFalse();
  });
});
