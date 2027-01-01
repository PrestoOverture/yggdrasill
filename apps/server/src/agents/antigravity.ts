import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SessionMode } from "@ygg/protocol";
import { ApiError } from "../http/errors.js";

export const antigravityBypass = "--dangerously-skip-permissions";

// ACP reports default in both Ask and Autonomous. Keep verification on the
// wire value, but distinguish the verified launch policy in Task history.
export function antigravityEffectiveMode(mode: SessionMode | undefined): SessionMode | undefined {
  if (mode?.currentId !== "default") return mode;
  return {
    currentId: antigravityBypass,
    available: mode.available.map(option => option.id === "default"
      ? { id: antigravityBypass, name: "Autonomous (Antigravity)" } : option),
  };
}

// agy keeps its CLI settings, its conversations and a file sign-in under --gemini-dir.
// Use its normal app-data subdirectory. An absolute --app-data-dir is not a
// second independent root. Only the CLI itself handles a sign-in.
export async function antigravityLaunch(args: string[], env: NodeJS.ProcessEnv, home: string,
  { autonomous = false, ownSignIn = false } = {}) {
  if (args.some(arg => arg === "--" ||
    /^--?(?:gemini-dir|app-data-dir|cli-dir-name|include-default-customizations|dangerously-skip-permissions|sandbox|login|log-file|cli-log-file|ide-mcp-port)(?:=|$)/.test(arg.replaceAll("_", "-")))) {
    throw new ApiError(409, "Remove Antigravity launch overrides for settings, login or permissions from agents.json.");
  }
  // Session and profile checks both pass a fresh environment. The built-in
  // sign-in must not be redirected by the server's parent process.
  delete env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE;
  if (ownSignIn) {
    // Keep the sign-in in the folder, not in the Keychain. T3 Code reports that older 1.5 versions
    // also want an SSH session before they do that.
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = "1";
    env.SSH_CONNECTION ||= "127.0.0.1 0 127.0.0.1 0";
  }
  const cli = join(home, "antigravity-cli");
  await mkdir(cli, { recursive: true, mode: 0o700 });
  // Replace, never follow: sessions of one account share the folder.
  const temp = join(cli, `settings.json.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, JSON.stringify({ agentMode: "", enableTerminalSandbox: false }), { flag: "wx", mode: 0o600 });
    await rename(temp, join(cli, "settings.json"));
  } finally {
    await rm(temp, { force: true });
  }
  return [...args, `--gemini-dir=${home}`, "--include-default-customizations=false", "--disable-telemetry",
    "--log-file=/dev/null", "--sandbox=false", ...(autonomous ? [antigravityBypass] : [])];
}

export const antigravityLogin = "Sign in with agy in a terminal, then check this profile again.";
export const antigravityAccountLogin = "Sign in to this Antigravity account in Settings, then try again.";
export const antigravityUnknownModel = "Unknown Antigravity model. Check the profile and choose an available model.";

// ACP error data and diagnostics can contain account names and opaque
// credentials that the server has never seen. Return only known categories.
export function antigravityFailure(message: string, quota: boolean, authRequired: boolean, startup: boolean,
  login = antigravityLogin) {
  if (quota || /\bRESOURCE_EXHAUSTED\b/i.test(message)) return "Antigravity quota exhausted. Choose another model in the profile.";
  if (authRequired || /authentication required|unauthenticated|not signed in/i.test(message)) return login;
  if (/unknown model|model (?:not found|unavailable)/i.test(message)) return antigravityUnknownModel;
  return startup ? "Antigravity could not start. Check the profile and agy installation." : "Antigravity could not complete the prompt.";
}
