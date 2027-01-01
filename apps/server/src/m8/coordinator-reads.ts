import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import type { ShellPermission } from "../agents/connection.js";
import { within } from "../board/files.js";
import { gitFields, withGitProcess } from "../board/git.js";
import { checkoutsRoot } from "../orchestration/checkout-place.js";

export const coordinatorReadEnvironment = {
  GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_PAGER: "", RIPGREP_CONFIG_PATH: "",
};

const exec = promisify(execFile);
const unquotedCharacter = /[A-Za-z0-9_./:@+=,-]/;
const relativePath = /^[A-Za-z0-9_./ -]+$/;
const revision = /^(?:HEAD|[a-f0-9]{7,64})(?:~[0-9]{1,5})?$/;
const gitFlags: Readonly<Record<string, ReadonlySet<string>>> = {
  diff: new Set(["--cached", "--staged", "--stat", "--shortstat", "--name-only", "--name-status",
    "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=all"]),
  show: new Set(["--stat", "--oneline", "--no-patch", "--name-only", "--name-status",
    "--no-ext-diff", "--no-textconv", "--no-color", "--no-show-signature"]),
  log: new Set(["--oneline", "--stat", "--name-only", "--name-status", "--no-color", "--no-show-signature"]),
};
const rgFlags = new Set(["--files", "--no-config", "--fixed-strings", "--line-number", "--ignore-case", "--word-regexp",
  "--smart-case", "-F", "-n", "-i", "-l", "-w", "-S"]);
const lineReaders = new Set(["sed", "head", "tail"]);
// These settings can start helpers, read a different tree, or change the usual diff behavior.
const unsafeGitConfig = /^(?:fsmonitor\.|extensions\.partialclone$|remote\..*\.promisor$|submodule\.|mailmap\.|gpg\.|core\.(?:fsmonitor|worktree)$|diff\.(?:external|submodule|.+\.(?:command|textconv))$|log\.showsignature$)/i;

type ShellWord = { value: string; quoted: boolean };

function shellWords(command: string): ShellWord[] | undefined {
  if (command.length > 4096 || /[\x00-\x08\x0b-\x1f\x7f]/.test(command)) return;
  const words: ShellWord[] = [];
  const blank = (char: string) => char === " " || char === "\t";
  for (let i = 0; i < command.length;) {
    if (blank(command[i])) {
      i++;
      continue;
    }
    if (words.length === 64) return;
    let value = "";
    let quoted = false;
    while (i < command.length && !blank(command[i])) {
      const char = command[i++];
      if (char === "'" || char === '"') {
        const end = command.indexOf(char, i);
        if (end === -1) return;
        const literal = command.slice(i, end);
        // An escaped backslash is the only permitted escape inside double quotes.
        if (char === '"' && !/^(?:[^$`\\]|\\\\)*$/.test(literal)) return;
        value += char === '"' ? literal.replaceAll("\\\\", "\\") : literal;
        quoted = true;
        i = end + 1;
      } else {
        if (!unquotedCharacter.test(char) ||
            (char === "=" && !quoted && /^(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(value))) return;
        value += char;
      }
    }
    words.push({ value, quoted });
  }
  return words;
}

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

function rgPaths(words: ShellWord[]): string[] | undefined {
  const operands: string[] = [];
  let files = false;
  for (let i = 0; i < words.length; i++) {
    const { value: arg } = words[i];
    if (!arg.startsWith("-")) {
      operands.push(arg);
    } else if (rgFlags.has(arg)) {
      if (arg === "--files") files = true;
    } else {
      const argument = words[++i];
      if (!argument) return;
      if (arg === "--glob" || arg === "-g") {
        const glob = argument.value.replace(/^!/, "");
        // Globs only filter paths walked from the validated operands. Accept
        // project-relative patterns with no parent segments or glob escapes.
        if (!argument.quoted || !/^[A-Za-z0-9_./*?\[\]{}, -]+$/.test(glob) ||
            isAbsolute(glob) || glob.startsWith("-") ||
            glob.split(/[/{},]/).some(part => part === ".." || part.toLowerCase() === ".git")) return;
      } else if (arg === "--type" || arg === "-t") {
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(argument.value)) return;
      } else if (["-C", "-A", "-B", "--max-count", "-m"].includes(arg)) {
        if (!/^[0-9]+$/.test(argument.value)) return;
      } else {
        return;
      }
    }
  }
  if (!files && operands.shift() === undefined) return;
  return operands;
}

function lineReaderPaths(name: string, args: string[]): string[] | undefined {
  const [flag, value, ...paths] = args;
  if (name === "head" && /^-[0-9]+$/.test(flag)) return args.slice(1);
  if (flag !== "-n" || value === undefined) return;
  const operand = name === "sed" ? /^[0-9]+(?:,[0-9]+)?p$/ : /^[0-9]+$/;
  if (operand.test(value)) return paths;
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
  const words = shellWords(command);
  if (!words?.length) return false;
  const [{ value: name }, ...operands] = words;
  const lineReader = lineReaders.has(name);
  if (!lineReader && name !== "git" && name !== "rg" && name !== "ls" && name !== "cat") return false;
  if (!env.PATH?.split(":").every(isAbsolute)) return false;
  try {
    const executable = Bun.which(name, { PATH: env.PATH, cwd: root });
    if (!executable) return false;
    const exe = await realpath(executable);
    // Nothing from the project or a worker's checkout runs without the person's answer.
    if ([root, repoCommon, await checkoutsRoot()].some(path => within(path, executable) || within(path, exe))) return false;
    if (name === "rg") {
      const paths = rgPaths(operands);
      return paths !== undefined && (await Promise.all(paths.map(path => localPath(root, path, false)))).every(Boolean);
    }
    const args = operands.map(({ value }) => value);
    if (name === "git") return await quietGit(exe, root, args, env);
    if (lineReader) {
      const systemPaths = [`/bin/${name}`, `/usr/bin/${name}`];
      if (!systemPaths.includes(executable) || !systemPaths.includes(exe)) return false;
      const paths = lineReaderPaths(name, args);
      return Boolean(paths?.length && (await Promise.all(paths.map(path => localPath(root, path, true)))).every(Boolean));
    }
    if (exe !== `/bin/${name}`) return false;
    const positionals = args.filter(arg => !arg.startsWith("-"));
    const flags = args.filter(arg => arg.startsWith("-"));
    if (name === "ls" && flags.some(flag => !/^-[1aAdn]+$/.test(flag))) return false;
    if (name === "cat" && (flags.some(flag => !/^-[bn]+$/.test(flag)) || !positionals.length)) return false;
    return (await Promise.all(positionals.map(path => localPath(root, path, name === "cat")))).every(Boolean);
  } catch {
    return false;
  }
}
