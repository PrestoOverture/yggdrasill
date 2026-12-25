import { settleCheckoutUpdate } from "../m8/checkout-recovery.js";
import { advanceBoard, type CheckoutUpdate } from "../m8/land.js";
import { mutateWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";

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
    if (await recoverPublication(store, root) === "landed") return;
    throw error;
  }
  store.boardPublications.remove(root);
}

/** Finishes or reverses the recorded publication, or keeps the record and throws what the person has to do. */
export async function recoverPublication(store: Store, root: string) {
  const item = store.boardPublications.get(root);
  if (!item) return;
  const outcome = await settleCheckoutUpdate(root, item);
  store.boardPublications.remove(root);
  return outcome;
}
