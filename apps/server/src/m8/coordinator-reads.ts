import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import type { ShellPermission } from "../agents/connection.js";
import { within } from "../board/files.js";
import { gitFields, withGitProcess } from "../board/git.js";

export const coordinatorReadEnvironment = {
  GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_PAGER: "", RIPGREP_CONFIG_PATH: "",
};

const exec = promisify(execFile);
const token = /^[A-Za-z0-9_./:@~+=,-]+$/;
const relativePath = /^[A-Za-z0-9_./-]+$/;
const revision = /^(?:HEAD|[a-f0-9]{7,64})(?:~[0-9]{1,5})?$/;
const gitFlags: Readonly<Record<string, ReadonlySet<string>>> = {
  diff: new Set(["--cached", "--staged", "--stat", "--shortstat", "--name-only", "--name-status",
    "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=all"]),
  show: new Set(["--stat", "--oneline", "--no-patch", "--name-only", "--name-status",
    "--no-ext-diff", "--no-textconv", "--no-color", "--no-show-signature"]),
  log: new Set(["--oneline", "--stat", "--name-only", "--name-status", "--no-color", "--no-show-signature"]),
};
const rgFlags = new Set(["--files", "--no-config", "--fixed-strings", "--line-number", "--ignore-case", "-F", "-n", "-i", "-l"]);
// These settings can start helpers, read a different tree, or change the usual diff behavior.
const unsafeGitConfig = /^(?:fsmonitor\.|extensions\.partialclone$|remote\..*\.promisor$|submodule\.|mailmap\.|gpg\.|core\.(?:fsmonitor|worktree)$|diff\.(?:external|submodule|.+\.(?:command|textconv))$|log\.showsignature$)/i;

function pathToken(path: string): boolean {
  return relativePath.test(path) && !isAbsolute(path) && !path.startsWith("-") &&
    !path.split("/").some(part => part === ".." || part.toLowerCase() === ".git");
}

async function localPath(root: string, path: string, wantFile: boolean) {
  if (!pathToken(path)) return false;
  const absolute = resolve(root, path);
  if (await realpath(absolute) !== absolute) return false;
  const entry = await lstat(absolute);
  return (entry.isFile() && entry.nlink === 1) || (!wantFile && entry.isDirectory());
}

function gitOperand(command: string, value: string) {
  const [from, to, ...rest] = value.split(/\.{2,3}/);
  if (to !== undefined) return command !== "show" && !rest.length && revision.test(from) && revision.test(to);
  const [ref, path, ...other] = value.split(":");
  return revision.test(ref) && (path === undefined || (command === "show" && !other.length && pathToken(path)));
}

async function quietGit(exe: string, root: string, args: string[], env: NodeJS.ProcessEnv) {
  if (Object.keys(env).some(key => key.startsWith("GIT_") && !Object.hasOwn(coordinatorReadEnvironment, key))) return false;
  const [command, ...operands] = args;
  if (!Object.hasOwn(gitFlags, command)) return false;
  const pathStart = operands.indexOf("--");
  const options = pathStart === -1 ? operands : operands.slice(0, pathStart);
  if (!options.every(arg => gitFlags[command].has(arg) || gitOperand(command, arg) ||
      (command === "log" && /^-[1-9][0-9]{0,2}$/.test(arg)))) return false;
  if (pathStart !== -1 && !(await Promise.all(operands.slice(pathStart + 1).map(path => localPath(root, path, false)))).every(Boolean)) return false;

  const read = (argv: string[], input?: string) => withGitProcess(() => {
    const result = exec(exe, ["--no-pager", ...argv], { cwd: root, env, timeout: 2000, maxBuffer: 4 * 1024 * 1024 });
    result.child.stdin?.on("error", () => {});
    result.child.stdin?.end(input);
    return result;
  });
  const config = gitFields((await read(["config", "--null", "--name-only", "--list"])).stdout);
  if (config.some(name => unsafeGitConfig.test(name))) return false;
  if (command === "diff" && !options.includes("--cached") && !options.includes("--staged")) {
    // Worktree diff can launch Git in each initialized submodule with its own config.
    const entries = gitFields((await read(["ls-files", "--stage", "-z"])).stdout);
    if (!options.includes("--ignore-submodules=all") && entries.some(entry => entry.startsWith("160000 "))) return false;
    if (entries.length && config.some(name => /^filter\..*\.(?:clean|process)$/i.test(name))) {
      // A configured filter (for example Git LFS) is harmless until an indexed path uses it.
      if (entries.some(entry => entry.includes("\ufffd"))) return false;
      const paths = entries.map(entry => entry.slice(entry.indexOf("\t") + 1));
      const attrs = gitFields((await read(["check-attr", "-z", "--stdin", "filter"], paths.join("\0") + "\0")).stdout);
      if (attrs.length !== paths.length * 3 ||
          attrs.some((value, index) => index % 3 === 2 && value !== "unspecified" && value !== "unset")) return false;
    }
  }
  return true;
}

export async function isQuietCoordinatorRead(shell: ShellPermission, root: string, repoCommon: string, env: NodeJS.ProcessEnv) {
  const { command, cwd } = shell;
  if (cwd !== undefined && cwd !== root) return false;
  if (command.length > 4096) return false;
  const words = command.trim().split(/ +/);
  // Match the entire original string too, including its edges. No quotes, shell
  // operators, expansions, assignments, escapes or alternate whitespace.
  if (/[^A-Za-z0-9_./:@~+=, -]/.test(command) ||
      words.length > 64 || words.some(word => !token.test(word) || word.startsWith("~"))) return false;
  const [name, ...args] = words;
  if (name !== "git" && name !== "rg" && name !== "ls" && name !== "cat") return false;
  if (!env.PATH?.split(":").every(isAbsolute)) return false;
  try {
    const executable = Bun.which(name, { PATH: env.PATH, cwd: root });
    if (!executable) return false;
    const exe = await realpath(executable);
    if ([root, repoCommon].some(path => within(path, executable) || within(path, exe))) return false;
    if (name === "git") return await quietGit(exe, root, args, env);
    if ((name === "cat" || name === "ls") && exe !== `/bin/${name}`) return false;
    const positionals = args.filter(arg => !arg.startsWith("-"));
    const flags = args.filter(arg => arg.startsWith("-"));
    if (name === "ls" && flags.some(flag => !/^-[1aAdn]+$/.test(flag))) return false;
    if (name === "cat" && (flags.some(flag => !/^-[bn]+$/.test(flag)) || !positionals.length)) return false;
    if (name === "rg") {
      if (flags.some(flag => !rgFlags.has(flag))) return false;
      if (!flags.includes("--files") && !positionals.shift()) return false;
    }
    return (await Promise.all(positionals.map(path => localPath(root, path, name === "cat")))).every(Boolean);
  } catch {
    return false;
  }
}
