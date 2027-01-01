import type { BoardSync } from "@ygg/protocol";
import { BoardError, gitLine, isCommitId } from "./git.js";

export const boardFile = ".yggdrasill/board.json";
export const boardRef = (branch: string) => `refs/yggdrasill/board/${branch}`;

export async function checkoutBranch(root: string) {
  const name = await gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(error => {
    if (error.code === 1) return "";
    throw error;
  });
  return name.startsWith("refs/heads/") ? name.slice("refs/heads/".length) : "";
}

export async function optionalTip(root: string, ref: string) {
  return gitLine(root, "rev-parse", "--verify", "--quiet", ref).catch(error => {
    if (error.code === 1) return "";
    throw error;
  });
}

export async function boardHead(root: string) {
  const head = await optionalTip(root, "HEAD");
  if (!head) throw new BoardError(404, "Board not found");
  return head;
}

export async function currentBoardRef(root: string) {
  const branch = await checkoutBranch(root);
  return { branch, sha: branch ? await optionalTip(root, boardRef(branch)) : "" };
}

export async function boardBlob(root: string, commit: string) {
  if (!commit) return "";
  const entry = await gitLine(root, "ls-tree", commit, "--", boardFile);
  if (!entry) return "";
  const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
  if (!blob) throw new BoardError(409, "The committed Board must be a regular file");
  return blob;
}

// Older publications and merges named their exact snapshot in a trailer.
// Explicit publication now verifies the local ref in the branch transaction.
export async function boardPosition(root: string, head: string, sha: string) {
  const [change, branchBlob, refBlob, metadata] = await Promise.all([
    head ? gitLine(root, "log", "--first-parent", "-1", "--format=%H%x00%(trailers:key=Ygg-Board-Snapshot,valueonly,unfold)",
      head, "--", boardFile) : "",
    boardBlob(root, head), boardBlob(root, sha),
    sha ? gitLine(root, "show", "--no-show-signature", "-s", "--format=%B", sha) : "",
  ]);
  const [base, published] = change.split("\0");
  if (!sha || branchBlob === refBlob) return { state: "in_sync" as const, base, pending: 0, branchBlob, refBlob };
  const match = /^Ygg-Board-Base: (none|[a-f0-9]+)\nYgg-Board-Pending: (\d+)$/m.exec(metadata);
  if (!match) throw new BoardError(409, "Cannot identify the local Board's base");
  const previous = match[1] === "none" ? "" : match[1];
  const pending = Number(match[2]);
  // A deletion ends sharing. Keep the local ref and offer explicit publication again.
  if (!branchBlob) return { state: "pending" as const, base, pending: Math.max(1, pending), branchBlob, refBlob };
  if (base === previous) return { state: "pending" as const, base, pending, branchBlob, refBlob };
  const snapshot = published?.trim();
  if (snapshot && isCommitId(snapshot) && pending > 1) {
    const edits = await gitLine(root, "rev-list", "--first-parent", "--max-count=" + pending, sha);
    const index = edits.split("\n").indexOf(snapshot);
    if (index > 0 && await boardBlob(root, snapshot) === branchBlob) {
      return { state: "pending" as const, base, pending: index, branchBlob, refBlob };
    }
  }
  return { state: "diverged" as const, base, previous, pending, branchBlob, refBlob };
}

export async function boardSync(root: string, head: string, refRev: number,
  ref?: Awaited<ReturnType<typeof currentBoardRef>>): Promise<BoardSync> {
  const { branch, sha } = ref ?? await currentBoardRef(root);
  if (!sha) return { state: "in_sync", branch, branchHasBoard: !!await boardBlob(root, head) };
  const { state, pending, branchBlob } = await boardPosition(root, head, sha);
  const sync = { state, branch, branchHasBoard: !!branchBlob, refSha: sha, refRev };
  if (state === "in_sync") return sync;
  if (state === "pending") return { ...sync, pendingRevs: pending };
  const raw = branchBlob && await gitLine(root, "cat-file", "blob", branchBlob);
  try {
    const rev = raw ? JSON.parse(raw).rev : 0;
    if (Number.isSafeInteger(rev) && rev >= 0) return { ...sync, branchRev: rev };
  } catch { /* A malformed hand edit must still be visible as divergence. */ }
  return sync;
}
