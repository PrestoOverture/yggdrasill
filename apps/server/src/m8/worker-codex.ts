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

export async function workerCodexLaunch(worktree: string, scratch: string, codexHome: string, env: NodeJS.ProcessEnv) {
  let serverNames: string[];
  let profiles: string[];
  let sessionConfig: Record<string, unknown>;
  let features: Record<string, unknown>;
  try {
    const source = await readFile(join(codexHome, "config.toml"), "utf8").catch(error => {
      if (!isMissing(error)) throw error;
      return "";
    });
    const user = table(Bun.TOML.parse(source));
    serverNames = Object.keys(table(user.mcp_servers ?? {}));
    profiles = Object.keys(table(user.profiles ?? {}));
    sessionConfig = env.CODEX_CONFIG ? table(JSON.parse(env.CODEX_CONFIG)) : {};
    features = table(sessionConfig.features ?? {});
    for (const key of Object.keys(sessionConfig)) {
      if (/^(mcp_servers|plugins|profiles)(\.|$)|^features\.(apps|plugins)(\.|$)/.test(key)) delete sessionConfig[key];
    }
  } catch {
    // Parser diagnostics may contain credential values from the input.
    throw new ApiError(409, "Could not read Codex worker configuration safely");
  }

  // Codex splits dotted CLI keys literally. Use one inline table to address quoted names
  // and to merge disabled entries into the user layer without copying their definitions.
  const overrides = [
    'projects={ ' + tomlString(worktree) + ' = { trust_level = "trusted" } }',
    "features.apps=false",
    "features.plugins=false",
  ];
  if (serverNames.length) {
    overrides.push("mcp_servers={ " + serverNames.map(name => tomlString(name) + " = { enabled = false }").join(", ") + " }");
  }
  if (profiles.length) {
    // A legacy profile's feature choices take precedence over top-level features.
    overrides.push("profiles={ " + profiles.map(name =>
      tomlString(name) + " = { features = { apps = false, plugins = false } }").join(", ") + " }");
  }

  // codex-acp 2.13.0 uses CODEX_PATH on initial app-server launch and recovery.
  const launcher = join(scratch, "codex-app-server");
  const flags = overrides.map(value => "-c " + shellArg(value)).join(" ");
  await writeFile(launcher, '#!/bin/sh\nexec "$YGG_CODEX_EXECUTABLE" "$@" ' + flags + "\n", { mode: 0o700 });
  // App-server applies the thread's top-level tables after its startup flags.
  // codex-acp merges the ACP MCP servers into CODEX_CONFIG's mcp_servers table.
  sessionConfig.mcp_servers = Object.fromEntries(serverNames.map(name => [name, { enabled: false }]));
  sessionConfig.features = { ...features, apps: false, plugins: false };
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
