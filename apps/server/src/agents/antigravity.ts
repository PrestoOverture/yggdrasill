import { mkdir, writeFile } from "node:fs/promises";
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

// agy keeps both its CLI settings and its conversations under --gemini-dir.
// Use its normal app-data subdirectory. An absolute --app-data-dir is not a
// second independent root. Only the CLI itself handles the existing sign-in.
export async function antigravityLaunch(args: string[], env: NodeJS.ProcessEnv, scratch: string,
  autonomous = false, mcpName?: string) {
  if (args.some(arg => arg === "--" ||
    /^--?(?:gemini-dir|app-data-dir|cli-dir-name|include-default-customizations|dangerously-skip-permissions|sandbox|login|log-file|cli-log-file|ide-mcp-port)(?:=|$)/.test(arg.replaceAll("_", "-")))) {
    throw new ApiError(409, "Remove Antigravity launch overrides for settings, login or permissions from agents.json.");
  }
  // Session and profile checks both pass a fresh environment. The built-in
  // sign-in must not be redirected by the server's parent process.
  delete env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE;
  const home = join(scratch, "gemini");
  const cli = join(home, "antigravity-cli");
  await mkdir(home, { mode: 0o700 });
  await mkdir(cli, { mode: 0o700 });
  // Only this session's randomly named, server-scoped tools may skip review in Ask.
  await writeFile(join(cli, "settings.json"), JSON.stringify({
    agentMode: "", enableTerminalSandbox: false,
    ...(mcpName && { permissions: { allow: [`mcp(${mcpName}/*)`] } }),
  }), { flag: "wx", mode: 0o600 });
  return {
    args: [...args, `--gemini-dir=${home}`, "--include-default-customizations=false", "--disable-telemetry",
      "--log-file=/dev/null", "--sandbox=false", ...(autonomous ? [antigravityBypass] : [])],
    // session/load cannot see conversations from a previous scratch directory.
    transient: true,
  };
}

export const antigravityLogin = "Sign in with agy in a terminal, then check this profile again.";
export const antigravityUnknownModel = "Unknown Antigravity model. Check the profile and choose an available model.";

// ACP error data and diagnostics can contain account names and opaque
// credentials that the server has never seen. Return only known categories.
export function antigravityFailure(message: string, quota: boolean, authRequired: boolean, startup: boolean) {
  if (quota || /\bRESOURCE_EXHAUSTED\b/i.test(message)) return "Antigravity quota exhausted. Choose another model in the profile.";
  if (authRequired || /authentication required|unauthenticated|not signed in/i.test(message)) return antigravityLogin;
  if (/unknown model|model (?:not found|unavailable)/i.test(message)) return antigravityUnknownModel;
  return startup ? "Antigravity could not start. Check the profile and agy installation." : "Antigravity could not complete the prompt.";
}
