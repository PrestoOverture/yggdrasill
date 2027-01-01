import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { isMissing } from "../board/files.js";

export async function canonicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error) || dirname(path) === path) throw error;
    return join(await canonicalPath(dirname(path)), basename(path));
  }
}

const claudeState = ["projects", "session-env", "todos", "shell-snapshots", "statsig"];
const codexState = ["sessions", "tmp", "cache", "log", "thread-writer-locks"];
// Codex 0.172 opens its installation identifier for read/write at startup,
// even when it already exists.
const codexFiles = ["session_index.jsonl", "session_index.jsonl.lock", "models_cache.json", "installation_id"];
const claudeConfig = [
  "settings.json", "settings.local.json", "CLAUDE.md", "hooks", "agents", "commands", "skills",
  "plugins", ".claude.json", ".credentials.json", ".mcp.json", "mcp.json", "mcp-servers.json",
];
const codexConfig = ["config.toml", "AGENTS.md", "rules", "auth.json"];

export function regexQuote(path: string) {
  return path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function workerState(agentId: string | undefined, cwd: string, accountHome: string,
  env: NodeJS.ProcessEnv, fixtureHome?: string, otherFolders: string[] = []) {
  const home = await canonicalPath(resolve(cwd, env.HOME || accountHome));
  const homes = [...new Set([home, accountHome, ...(fixtureHome ? [fixtureHome] : [])])];
  const claude = await canonicalPath(resolve(cwd, env.CLAUDE_CONFIG_DIR || join(home, ".claude")));
  const codex = await canonicalPath(resolve(cwd, env.CODEX_HOME || join(home, ".codex")));
  const subpaths = [join(home, ".npm/_cacache"), join(home, ".npm/_logs"), join(home, "Library/Caches/bun")];
  const literals: string[] = [];
  const patterns = ["^/dev/ttys[0-9]+$"];
  if (agentId === "claude") {
    subpaths.push(...claudeState.map(name => join(claude, name)), join(home, "Library/Caches/claude-cli-nodejs"));
    literals.push(`${claude}.lock`, join(claude, ".oauth_refresh.lock"), join(claude, ".storage-write.lock"));
    patterns.push(`^${regexQuote(claude)}/[.](oauth_refresh|storage-write)[.]lock[.]owner([.]tmp[.][0-9a-f]+)?$`);
  }
  if (agentId === "codex") {
    subpaths.push(...codexState.map(name => join(codex, name)));
    literals.push(...codexFiles.map(name => join(codex, name)));
    patterns.push(`^${regexQuote(codex)}/([^/]+[.]sqlite[^/]*$|logs[^/]*(/|$))`);
  }

  const claudeRoots = new Set([claude, ...homes.map(path => join(path, ".claude"))]);
  const codexRoots = new Set([codex, ...homes.map(path => join(path, ".codex"))]);
  const claudeUserSettings: string[] = [];
  if (agentId === "claude") {
    // The adapter's own settings manager reads user settings independently of SDK settingSources.
    for (const root of claudeRoots) {
      claudeUserSettings.push(...["settings.json", "settings.local.json", "CLAUDE.md", "rules"].map(name => join(root, name)));
    }
    // Native project configuration can be discovered above cwd. Use the worktree's copy.
    for (const start of [dirname(cwd), ...otherFolders]) {
      for (let parent = start; ; parent = dirname(parent)) {
        claudeUserSettings.push(...[".mcp.json", "CLAUDE.md", ".claude/CLAUDE.md", ".claude/rules"].map(name => join(parent, name)));
        if (parent === dirname(parent)) break;
      }
    }
  }
  const protectedEntries = [
    ...homes.flatMap(path => [join(path, ".claude.json"), join(path, ".mcp.json")]),
    ...[...claudeRoots].flatMap(path => claudeConfig.map(name => join(path, name))),
    ...[...codexRoots].flatMap(path => codexConfig.map(name => join(path, name))),
  ];
  const protectedPattern = ([root, names]: readonly [string, string[]]) => {
    // Protect new files too on case-insensitive volumes, where a case variant
    // would become the effective config if there is no file there yet.
    const namesPattern = names.map(name => regexQuote(name).replace(/[a-z]/gi, char =>
      `[${char.toLowerCase()}${char.toUpperCase()}]`)).join("|");
    return `^${regexQuote(root)}/(.*/)?(${namesPattern})(/|$)`;
  };
  const protectedPatterns = ([
    [claude, claudeConfig], [codex, codexConfig],
  ] as const).map(protectedPattern);
  // Do not let a state entry that is itself a symlink broaden the write exceptions.
  const samePath = async (paths: string[]) => (await Promise.all(paths.map(async path =>
    path === await canonicalPath(path) ? path : undefined))).filter(path => path !== undefined);
  return {
    home,
    codexHome: codex,
    claudeUserSettings,
    subpaths: await samePath(subpaths),
    literals: [...await samePath(literals), "/dev/null", "/dev/tty", "/dev/ptmx"],
    patterns, protectedEntries, protectedPatterns,
  };
}
