import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { Project } from "@ygg/protocol";
import { loadBoard } from "./files.js";
import { gitLine } from "./git.js";
import { checkoutBranch, optionalTip } from "./ref.js";

export const BRANCH_LOOK_MS = 2000;

/** Commits the app is putting on a checked-out branch, with the tip each replaces. The app announces them itself. */
const ownMoves = new Map<string, Map<string, string>>();

/** Runs a step that moves the branch of this checkout from one commit to another. */
export async function movingBranch<T>(root: string, from: string, to: string, move: () => Promise<T>): Promise<T> {
  const moves = ownMoves.get(root) ?? new Map<string, string>();
  ownMoves.set(root, moves);
  moves.set(to, from);
  try {
    return await move();
  } catch (error) {
    moves.delete(to);
    throw error;
  }
}

function isOwnMove(root: string, tip: string) {
  const moves = ownMoves.get(root);
  if (!moves) return false;
  const own = moves.has(tip);
  // Only a move that starts from this tip can still come. An older one must not hide a later reset to its commit.
  for (const [to, from] of moves) if (from !== tip) moves.delete(to);
  if (!moves.size) ownMoves.delete(root);
  return own;
}

/** The state of files that Git replaces when it moves a branch. No process. */
async function stamp(paths: string[]) {
  return (await Promise.all(paths.map(path =>
    stat(path).then(({ ino, size, mtimeMs }) => `${ino}:${size}:${mtimeMs}`, () => "")))).join(" ");
}

type Folder = { gitDir: string; commonDir: string };
/** `tip` is absent when Git could not read it. */
type Seen = { head: string; refs: string; branch: string; tip?: string };

/**
 * Notices when a checked-out branch or its tip changed outside the app, while a client is connected. It compares a few
 * file times and asks Git only after one of them changed.
 */
export function watchBranches({ projects, connected, publish, intervalMs = BRANCH_LOOK_MS }: {
  projects: () => Project[]; connected: () => boolean; publish: (projectId: string, rev: number) => void;
  /** Zero leaves every look to the caller. */
  intervalMs?: number;
}) {
  const folders = new Map<string, Folder | { failed: string }>();
  const seen = new Map<string, Seen>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let looking: Promise<void> | undefined;
  let stopped = false;

  /** Git's own answer, so that a linked worktree works. Asked again only if the folder failed and changed since. */
  async function gitFolder(root: string): Promise<Folder | undefined> {
    const known = folders.get(root);
    if (known && "gitDir" in known) return known;
    const failed = await stamp([join(root, ".git")]);
    if (!failed || known?.failed === failed) return;
    const answer = await gitLine(root, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir").catch(() => "");
    const [gitDir, commonDir] = answer.split("\n");
    folders.set(root, commonDir ? { gitDir, commonDir } : { failed });
    return commonDir ? { gitDir, commonDir } : undefined;
  }

  async function lookAt({ id, path: root }: Project) {
    const folder = await gitFolder(root);
    if (!folder) return;
    const { gitDir, commonDir } = folder;
    const head = await stamp([join(gitDir, "HEAD"), join(gitDir, "reftable/tables.list")]);
    if (head.startsWith(" ")) return; // The folder is gone.
    const refs = (branch: string) => stamp([
      ...(branch ? [join(commonDir, "refs/heads", branch)] : []), join(commonDir, "packed-refs"), join(commonDir, "reftable/tables.list"),
    ]);
    const before = seen.get(id);
    if (before && before.head === head && before.refs === await refs(before.branch)) return;
    let branch = before?.branch ?? "";
    let tip: string | undefined;
    let files: string;
    try {
      branch = await checkoutBranch(root);
      // Taken before the tip, so a commit during this look shows up in the next one.
      files = await refs(branch);
      tip = await optionalTip(root, "HEAD");
    } catch {
      files = await refs(branch);
    }
    seen.set(id, { head, refs: files, branch, tip });
    if (tip === undefined) return;
    const own = isOwnMove(root, tip);
    if (before?.tip === undefined || (before.branch === branch && (before.tip === tip || own))) return;
    publish(id, await loadBoard(root).then(board => board.rev, () => 0));
  }

  async function lookAtAll() {
    await Promise.all(projects().map(project => lookAt(project).catch(() => {})));
  }

  function look(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (!connected()) {
      // A page that connects loads the scene anyway, so the next look starts over.
      clearInterval(timer);
      timer = undefined;
      seen.clear();
      return Promise.resolve();
    }
    return looking ??= lookAtAll().finally(() => { looking = undefined; });
  }

  return {
    look,
    /** The first client connected. */
    async connect() {
      if (stopped) return;
      if (intervalMs > 0) timer ??= setInterval(() => { void look(); }, intervalMs);
      timer?.unref();
      await looking;
      seen.clear();
      await look();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await looking;
    },
  };
}
