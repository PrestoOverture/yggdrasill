import { isAbsolute, resolve } from "node:path";
import type { ShellPermission } from "../agents/connection.js";
import { within } from "../board/files.js";

// Advisory only. Match the command being requested, never words in the agent's title or explanation.
// Allow a simple scratch setup before an explicit "cd <checkout> && git …", as in review scripts.
const setup = /^(?:(?:(?!GIT_)[A-Za-z_]\w*=|mkdir -p )(?:[\w./{}$-]+|"[\w./{}$-]+")[ \t]*(?:;|&&|\n)\s*)*/;
const gitWrite = /^git[ \t]+(?:worktree[ \t]+(?:add|remove|move|prune|lock|unlock|repair)|checkout|switch|restore|reset|add|commit|merge|rebase|cherry-pick)(?=\s|$)/;

export function touchesCheckout(
  root: string, commonDir: string, cwd: string | undefined, home: string | undefined,
  kind: string | undefined, locations: string[], shell?: ShellPermission,
): boolean {
  if (kind === "edit" || kind === "delete" || kind === "move") {
    return locations.some(path => {
      if (!isAbsolute(path) && !cwd) return false;
      const target = resolve(cwd ?? root, path);
      return (within(root, target) || within(commonDir, target)) &&
        !within(resolve(commonDir, "yggdrasill/worktrees"), target);
    });
  }
  if (!shell) return false;
  const command = shell.command.trimStart().replace(setup, "");
  const paths = [root, `"${root}"`, `'${root}'`];
  if (home && root.startsWith(home + "/")) paths.push("~" + root.slice(home.length));
  for (const path of paths) {
    const cd = `cd ${path} && `;
    const git = `git -C ${path} `;
    if (command.startsWith(cd)) return gitWrite.test(command.slice(cd.length));
    if (command.startsWith(git)) return gitWrite.test("git " + command.slice(git.length));
  }
  return (shell.cwd ?? cwd) === root && gitWrite.test(command);
}
