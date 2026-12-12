import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isMissing } from "../board/files.js";
import { ApiError } from "../http/errors.js";

function table(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new Error("Expected a configuration table");
}

const tomlString = (value: string) => JSON.stringify(value).replaceAll("\x7f", "\\u007f");
const shellArg = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

// Include the legacy aliases. Codex can apply connectors after apps, for example.
const disabledFeatures = {
  apps: false, connectors: false, plugins: false, hooks: false, codex_hooks: false,
  shell_snapshot: false, shell_snapshot_v2: false, skill_mcp_dependency_install: false,
};

export async function workerCodexLaunch(worktree: string, scratch: string, codexHome: string, env: NodeJS.ProcessEnv) {
  let serverNames: string[];
  let profiles: string[];
  let sessionConfig: Record<string, unknown>;

  try {
    const source = await readFile(join(codexHome, "config.toml"), "utf8").catch(error => {
      if (!isMissing(error)) throw error;
      return "";
    });
    const user = table(Bun.TOML.parse(source));
    serverNames = Object.keys(table(user.mcp_servers ?? {}));
    profiles = Object.keys(table(user.profiles ?? {}));
    sessionConfig = env.CODEX_CONFIG ? table(JSON.parse(env.CODEX_CONFIG)) : {};
    const features = table(sessionConfig.features ?? {});
    const policy = table(sessionConfig.shell_environment_policy ?? {});
    for (const key of Object.keys(sessionConfig)) {
      const [root, field] = key.split(".");
      if (["mcp_servers", "plugins", "profiles", "hooks", "notify", "allow_login_shell"].includes(root) ||
          (root === "features" && Object.hasOwn(disabledFeatures, field)) ||
          (root === "shell_environment_policy" && field === "experimental_use_profile")) delete sessionConfig[key];
    }
    // The adapter passes hooks to app-server at startup and merges the remaining
    // thread options after CLI flags. Enforce the same policy at both layers.
    sessionConfig.features = { ...features, ...disabledFeatures };
    sessionConfig.notify = [];
    sessionConfig.allow_login_shell = false;
    sessionConfig.shell_environment_policy = { ...policy, experimental_use_profile: false };
  } catch {
    // Parser diagnostics may contain credential values from the input.
    throw new ApiError(409, "Could not read Codex worker configuration safely");
  }

  // Codex splits dotted CLI keys literally. Use one inline table to address quoted names
  // and to merge disabled entries into the user layer without copying their definitions.
  const features = Object.keys(disabledFeatures).map(key => key + "=false");
  const overrides = [
    'projects={ ' + tomlString(worktree) + ' = { trust_level = "trusted" } }',
    "notify=[]",
    "allow_login_shell=false",
    "shell_environment_policy.experimental_use_profile=false",
    ...features.map(flag => "features." + flag),
  ];
  if (serverNames.length) {
    overrides.push("mcp_servers={ " + serverNames.map(name => tomlString(name) + " = { enabled = false }").join(", ") + " }");
  }
  if (profiles.length) {
    // Codex 0.177.3 supports features in profiles but rejects profiles.*.notify.
    overrides.push("profiles={ " + profiles.map(name =>
      tomlString(name) + " = { features = { " + features.join(", ") + " } }").join(", ") + " }");
  }

  // codex-acp 2.14.1 uses CODEX_PATH on initial app-server launch and recovery.
  const launcher = join(scratch, "codex-app-server");
  const flags = overrides.map(value => "-c " + shellArg(value)).join(" ");
  await writeFile(launcher, '#!/bin/sh\nexec "$YGG_CODEX_EXECUTABLE" "$@" ' + flags + "\n", { mode: 0o700 });
  // App-server applies the thread's top-level tables after its startup flags.
  // codex-acp merges the ACP MCP servers into CODEX_CONFIG's mcp_servers table.
  sessionConfig.mcp_servers = Object.fromEntries(serverNames.map(name => [name, { enabled: false }]));
  return {
    launcher,
    env: {
      CODEX_PATH: launcher,
      // The pinned npx adapter puts its bundled Codex on PATH.
      YGG_CODEX_EXECUTABLE: env.CODEX_PATH || "codex",
      CODEX_CONFIG: JSON.stringify(sessionConfig),
    },
  };
}
