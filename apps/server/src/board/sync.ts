import type { CommitBoardRequest, Project, ResolveBoardRequest } from "@ygg/protocol";
import { mutateWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { boardTarget, publicationCommit, saveBoard } from "./commit.js";
import { committedBoard } from "./files.js";
import { BoardError, gitLine } from "./git.js";
import { publicationRecovery, publishBoard, recoverPublication } from "./publication.js";
import { boardSync, checkoutBranch, currentBoardRef } from "./ref.js";

export async function syncBoard(store: Store, project: Project, input: CommitBoardRequest | ResolveBoardRequest) {
  await publicationRecovery(project.path);
  return mutateWorktrees(project.path, async ({ root }) => {
    // What startup could not settle blocks the next publication, until the person has cleared the way.
    if (!("choice" in input)) await recoverPublication(store, root);
    const name = await checkoutBranch(root);
    if (name !== input.branch) throw new BoardError(409, "The checkout changed branches. Refresh the Board");
    const write = await boardTarget(root, name);
    const { branch, head, sha, position } = write;
    if (!head || !sha || sha !== input.expectedRefSha || head !== input.expectedHead ||
        (await committedBoard(root, sha))?.rev !== input.expectedRev) {
      throw new BoardError(409, "The branch or Board changed. Refresh before trying again");
    }
    if ("choice" in input) {
      if (position.state !== "diverged") throw new BoardError(409, "The Board has not diverged");
      if (input.choice === "use_branch") await committedBoard(root, head); // Validate before adopting it.
      await saveBoard(write, input.choice);
    } else {
      if (position.state !== "pending") throw new BoardError(409, "Only pending Board edits can be published");
      await publishBoard(store, root, { targetBranch: branch, targetSha: head, candidateSha: await publicationCommit(write) }, write.ref, sha);
    }
    const current = await currentBoardRef(root);
    const rev = current.sha ? (await committedBoard(root, current.sha))?.rev ?? 0 : 0;
    return boardSync(root, await gitLine(root, "rev-parse", "--verify", "HEAD"), rev, current);
  }, true);
}
