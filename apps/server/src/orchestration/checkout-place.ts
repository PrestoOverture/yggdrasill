import { createHash } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { userInfo } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";

/** Earlier versions kept every checkout here. Tasks that started there stay until they end. */
export const legacyCheckouts = (commonDir: string) => join(commonDir, "yggdrasill", "worktrees");

/** Matches a path below any repository's earlier folder, for code that has no project to name one. */
export const anyLegacyCheckout = "/yggdrasill/worktrees/";

/**
 * The folder for the new checkouts of all projects. It is outside every project and .git folder, so that tools
 * treat a checkout like an ordinary clone. The default path has no hidden folder or space, which some tools refuse,
 * and the system doesn't empty it as it does caches. `YGG_WORKTREE_DIR` moves it, for example to another volume.
 */
export async function checkoutsRoot(): Promise<string> {
  const configured = process.env.YGG_WORKTREE_DIR ||
    join(userInfo().homedir, ...(process.platform === "darwin" ? ["Library"] : []), "yggdrasill", "worktrees");
  if (!isAbsolute(configured)) throw new Error("YGG_WORKTREE_DIR must be an absolute path");
  // Made before any sandbox starts, so that nothing confined can put a link where it goes.
  await mkdir(configured, { recursive: true, mode: 0o700 });
  return realpath(configured);
}

/** One folder per repository, short and readable. A checkout is recognised without it, so a project can be renamed. */
export function projectFolder(commonDir: string): string {
  const repository = basename(commonDir) === ".git" ? dirname(commonDir) : commonDir;
  const name = basename(repository).replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  const digest = createHash("sha256").update(commonDir).digest("hex").slice(0, 8);
  return name ? `${name}-${digest}` : digest;
}

/** Whether a path that Git lists is where this server, or an earlier version, puts checkouts. */
export function isCheckoutPlace(root: string, commonDir: string, path: string): boolean {
  const parent = dirname(path);
  return parent === legacyCheckouts(commonDir) || dirname(parent) === root;
}
