import type { CommitBoardRequest, Project, ResolveBoardRequest } from "@ygg/protocol";
import { advanceBoard } from "../m8/land.js";
import { mutateWorktrees } from "../orchestration/worktrees.js";
import { boardTarget, publicationCommit, saveBoard } from "./commit.js";
import { committedBoard } from "./files.js";
import { BoardError, gitLine } from "./git.js";
import { boardSync, checkoutBranch, currentBoardRef } from "./ref.js";

export function syncBoard(project: Project, input: CommitBoardRequest | ResolveBoardRequest) {
  return mutateWorktrees(project.path, async ({ root }) => {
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
      const commit = await publicationCommit(write);
      await advanceBoard(root, branch, head, commit, write.ref, sha);
    }
    const current = await currentBoardRef(root);
    const rev = current.sha ? (await committedBoard(root, current.sha))?.rev ?? 0 : 0;
    return boardSync(root, await gitLine(root, "rev-parse", "--verify", "HEAD"), rev, current);
  }, true);
}
