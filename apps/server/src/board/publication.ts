import { access } from "node:fs/promises";
import {
  advanceBoard, candidateLanded, LandRefusal, localChanges, restorePreparedCheckout, type CheckoutUpdate,
} from "../m8/land.js";
import { mutateWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { gitLine } from "./git.js";
import { boardFile, optionalTip } from "./ref.js";

// Publishing changes the person's index and Board file before Git moves the branch.
// The record is saved before the first change and removed once the outcome is known,
// so a restart knows which staged Board changes are the server's own.

const indexLockWaitMs = 3000;
const recoveries = new Map<string, Promise<void>>();

/** Settles when startup recovery has finished with this checkout. Await it without holding the repository lock. */
export const publicationRecovery = (root: string) => recoveries.get(root);

/** Starts recovery for every checkout with an unfinished publication. Never rejects. */
export async function recoverPublications(store: Store) {
  await Promise.all(store.boardPublications.roots().map(root => {
    const recovery = mutateWorktrees(root, async () => { await recoverPublication(store, root); }, true)
      // The record stays, so the next publication tries again and tells the person.
      .catch(error => console.error(`Could not recover the Board publication in ${root}:`, error instanceof Error ? error.message : error))
      .finally(() => recoveries.delete(root));
    recoveries.set(root, recovery);
    return recovery;
  }));
}

/** The caller holds the repository lock and has settled any earlier publication. */
export async function publishBoard(store: Store, root: string, item: CheckoutUpdate, ref: string, expectedRefSha: string) {
  try {
    await advanceBoard(root, item, ref, expectedRefSha, () => store.boardPublications.save(root, item));
  } catch (error) {
    if (await recoverPublication(store, root) === "published") return;
    throw error;
  }
  store.boardPublications.remove(root);
}

/** Finishes or reverses the recorded publication, or keeps the record and throws what the person has to do. */
export async function recoverPublication(store: Store, root: string) {
  const item = store.boardPublications.get(root);
  if (!item) return;
  const outcome = await settle(root, item);
  store.boardPublications.remove(root);
  return outcome;
}

async function settle(root: string, item: CheckoutUpdate): Promise<"published" | "reversed"> {
  await waitForIndex(root, item);
  if (await published(root, item)) return "published";
  try {
    // Nothing is left to reverse if the update never started, or the person has since
    // committed, reset or stashed it. This holds on whatever branch they are now.
    if (!(await localChanges(root, "HEAD", [boardFile])).paths.length) return "reversed";
    await restorePreparedCheckout({ path: root }, item);
    return "reversed";
  } catch (error) {
    // The killed server's Git may have been finishing the branch update until now.
    if (await published(root, item)) return "published";
    throw await reviewNeeded(root, item, error);
  }
}

async function published(root: string, item: CheckoutUpdate) {
  const tip = await optionalTip(root, `refs/heads/${item.targetBranch}`);
  return tip !== "" && candidateLanded({ path: root }, item, tip);
}

// A Git command outlives the server that started it. Judging the checkout before it
// ends would miss the changes it is about to make.
async function waitForIndex(root: string, item: CheckoutUpdate) {
  const lock = await gitLine(root, "rev-parse", "--path-format=absolute", "--git-path", "index.lock");
  const end = Date.now() + indexLockWaitMs;
  while (await access(lock).then(() => true, () => false)) {
    if (Date.now() >= end) {
      throw new LandRefusal({ kind: "other" }, `${unfinished(item)} Another Git command has locked the index. ` +
        `Wait for it to end, or delete ${lock} if no Git command is running. Then publish the Board again.`);
    }
    await Bun.sleep(25);
  }
}

const unfinished = (item: CheckoutUpdate) =>
  `The last Board publication to ${item.targetBranch} did not finish, and ${boardFile} needs review.`;

async function reviewNeeded(root: string, item: CheckoutUpdate, error: unknown) {
  const refusal = error instanceof LandRefusal ? error : undefined;
  const kind = refusal?.details.kind;
  // Merge's own message already names the paths and the next step.
  if (refusal && (kind === "git_operation" || kind === "conflicts" || kind === "hidden_index")) {
    return new LandRefusal(refusal.details, `${unfinished(item)} ${refusal.message}`);
  }
  const details = { paths: [boardFile], more: 0, ...refusal?.details, kind: "recovery_needed" as const };
  if (refusal && kind === "wrong_branch") return new LandRefusal(details, `${unfinished(item)} ${refusal.message}`);
  const moved = await optionalTip(root, `refs/heads/${item.targetBranch}`) !== item.targetSha;
  if (refusal && kind === "other" && !moved) {
    return new LandRefusal(refusal.details, `${unfinished(item)} ${refusal.message}. ` +
      "If no Git command is running, delete any .lock files left in the repository's Git directory. Then publish the Board again.");
  }
  const reason = moved ? "The branch has moved since." : "The file or its staged version has changed since.";
  const next = refusal?.details.hasTracked === false ? "Move the file out of the checkout"
    : `Keep a copy of any changes you want, run "git restore --staged --worktree ${boardFile}"`;
  return new LandRefusal(details, `${unfinished(item)} ${reason} ${next}, then publish the Board again.`);
}
