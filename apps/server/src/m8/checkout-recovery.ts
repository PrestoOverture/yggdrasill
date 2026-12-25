import { access } from "node:fs/promises";
import { gitLine } from "../board/git.js";
import { boardFile, boardRef, optionalTip } from "../board/ref.js";
import {
  candidateLanded, LandRefusal, localChanges, restorePreparedCheckout, retry, reviewPaths, updatedPaths, type CheckoutUpdate,
} from "./land.js";

// Merge and Board publication change the person's index and files before Git moves the branch.
// Both save the update before the first change and remove it once the outcome is known, so a
// restart knows which changes in the checkout are the server's own.

const lockWaitMs = 3000;

/**
 * Finishes or reverses a saved update, or throws what the person has to do and leaves the checkout as it is.
 * The caller holds the repository lock. `retrying` when the person has seen a refusal and asked again.
 */
export async function settleCheckoutUpdate(root: string, item: CheckoutUpdate, retrying = false): Promise<"landed" | "reversed"> {
  await waitForGit(root, item);
  if (await landed(root, item)) return "landed";
  const affected = () => item.id ? updatedPaths(root, item) : Promise.resolve([boardFile]);
  try {
    // Nothing is left to reverse if the update never started, or the person has since
    // committed, reset or stashed it. This holds on whatever branch they are now.
    if (!(await localChanges(root, "HEAD", await affected())).paths.length) return "reversed";
    await restorePreparedCheckout(root, item, retrying);
    return "reversed";
  } catch (error) {
    // The killed server's Git may have been finishing the branch update until now.
    if (await landed(root, item)) return "landed";
    throw await reviewNeeded(root, item, affected, error);
  }
}

async function landed(root: string, item: CheckoutUpdate) {
  const tip = await optionalTip(root, `refs/heads/${item.targetBranch}`);
  return tip !== "" && candidateLanded({ path: root }, item, tip);
}

// A Git command outlives the server that started it. Judging the checkout before it
// ends would miss the changes it is about to make.
async function waitForGit(root: string, item: CheckoutUpdate) {
  const names = ["index", "HEAD", `refs/heads/${item.targetBranch}`, ...(item.id ? [] : [boardRef(item.targetBranch)])];
  const locks = await Promise.all(names.map(name =>
    gitLine(root, "rev-parse", "--path-format=absolute", "--git-path", `${name}.lock`)));
  const end = Date.now() + lockWaitMs;
  while (true) {
    const present = await Promise.all(locks.map(lock => access(lock).then(() => true, () => false)));
    const held = locks.filter((_, index) => present[index]);
    if (!held.length) return;
    if (Date.now() >= end) {
      throw new LandRefusal({ kind: "other" }, `${unfinished(item)} Another Git command has locked the checkout. ` +
        `Wait for it to end. If no Git command is running, delete its .lock files: ${held.join(", ")}. Then ${retry(item)}.`);
    }
    await Bun.sleep(25);
  }
}

const unfinished = (item: CheckoutUpdate) => item.id ? "Merge was interrupted. The checkout needs inspection." :
  `The last Board publication to ${item.targetBranch} did not finish, and ${boardFile} needs review.`;

async function reviewNeeded(root: string, item: CheckoutUpdate, affected: () => Promise<string[]>, error: unknown) {
  const refusal = error instanceof LandRefusal ? error : undefined;
  const kind = refusal?.details.kind;
  const explain = (details: LandRefusal["details"], message: string) => new LandRefusal(details, `${unfinished(item)} ${message}`);
  // These messages already name the paths and the next step.
  if (refusal && (kind === "git_operation" || kind === "conflicts" || kind === "hidden_index" || (item.id && kind === "recovery_needed"))) {
    return explain(refusal.details, refusal.message);
  }
  if (refusal && kind === "wrong_branch") {
    return explain({ ...(!item.id && { paths: [boardFile], more: 0 }), ...refusal.details, kind: "recovery_needed" }, refusal.message);
  }
  const moved = await optionalTip(root, `refs/heads/${item.targetBranch}`) !== item.targetSha;
  if (refusal && kind === "other" && !moved) {
    return explain(refusal.details, `${refusal.message}. ` +
      `If no Git command is running, delete any .lock files left in the repository's Git directory. Then ${retry(item)}.`);
  }
  const reason = moved ? "The branch has moved since." : "The file or its staged version has changed since.";
  if (!item.id) {
    const { details, message } = reviewPaths(item, reason, [boardFile], refusal?.details.hasTracked === false ? [] : [boardFile]);
    return explain(details, message);
  }
  if (!moved) return error;
  const left = await localChanges(root, "HEAD", await affected());
  if (!left.paths.length) return error;
  const { details, message } = reviewPaths(item, reason, left.paths, left.tracked);
  return explain(details, message);
}
