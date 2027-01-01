import type { TaskCandidateRef, WorkItem } from "@ygg/protocol";
import { gitLine, repositoryEnv, withGitProcess } from "../board/git.js";
import { optionalTip } from "../board/ref.js";

type Build = {
  task: string; attempt: string; tree: string; targetSha: string; tipSha: string; boardRefSha: string;
  buildsOn?: TaskCandidateRef;
};

const metadata = ({ task, attempt, tree, targetSha, tipSha, boardRefSha, buildsOn }: Build) =>
  JSON.stringify({ task, attempt, tree, targetSha, tipSha, boardRefSha, buildsOn });

export const candidateRecordRef = (sha: string) => `refs/yggdrasill/integrations/${sha}`;
const options = ["--no-replace-objects", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false"];
const internal = ["-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost"];

async function identity(root: string, role: "AUTHOR" | "COMMITTER") {
  // Resolve includes, worktree settings and repository overrides in the registered checkout.
  const ident = await gitLine(root, "-c", "user.useConfigOnly=true", "var", `GIT_${role}_IDENT`).catch(() => "");
  const match = /^(.+) <(.+)> \d+ [+-]\d{4}$/.exec(ident);
  return match && { name: match[1], email: match[2] };
}

export async function commitIdentity(root: string) {
  const [author, committer, signing] = await Promise.all([
    identity(root, "AUTHOR"), identity(root, "COMMITTER"),
    gitLine(root, "config", "--bool", "--get", "commit.gpgsign").catch(() => ""),
  ]);
  const fallback = { name: "Yggdrasill", email: "ygg@localhost" };
  return { author: author ?? fallback, committer: committer ?? fallback, identityFallback: !author || !committer, signingRequested: signing === "true" };
}

/** Only the tested target is a parent of the public commit. The private commit retains both histories. */
export async function reserveCandidate(root: string, build: Build, message: string,
  { author, committer }: Awaited<ReturnType<typeof commitIdentity>>, seconds = Math.floor(Date.now() / 1000)) {
  const { task, tree, targetSha, tipSha } = build;
  for (;;) {
    const candidateSha = await withGitProcess(async () => {
      const child = Bun.spawn(["git", "-C", root, ...options, "commit-tree", tree, "-p", targetSha], {
        env: { ...repositoryEnv(), GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
          GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email,
          GIT_AUTHOR_DATE: `@${seconds}`, GIT_COMMITTER_DATE: `@${seconds}` },
        stdin: new Blob([message, "\n"]), stdout: "pipe", stderr: "ignore",
      });
      const sha = (await new Response(child.stdout).text()).trim();
      if (await child.exited) throw new Error("Could not create the candidate commit");
      return sha;
    });
    seconds++;
    if (candidateSha === tipSha) continue;
    const ref = candidateRecordRef(candidateSha);
    const recordSha = await gitLine(root, ...options, ...internal, "commit-tree", tree, "-p", candidateSha,
      "-p", tipSha, "-m", metadata(build));
    try {
      // The empty expected value makes the reservation atomic across Tasks, processes and restarts.
      await gitLine(root, ...options, "update-ref", "--no-deref", ref, recordSha, "");
    } catch (error) {
      if (await optionalTip(root, ref)) continue;
      throw error;
    }
    await gitLine(root, ...options, "update-ref", "--no-deref", `refs/yggdrasill/candidates/${task}/${candidateSha}`, candidateSha, "");
    return { candidateSha, recordSha };
  }
}

export async function verifiedCandidate(root: string, item: Extract<WorkItem, { state: "landed" }>,
  attempt: string | undefined, recordSha: string | undefined) {
  const { id: task, candidateSha, targetSha, tipSha, boardRefSha } = item;
  if (!recordSha) {
    if (item.commit) return false;
    // Candidates built by earlier versions retained the worker as an ancestor.
    return gitLine(root, "--no-replace-objects", "merge-base", "--is-ancestor", tipSha, candidateSha)
      .then(() => true, () => false);
  }
  if (!attempt || !boardRefSha || await optionalTip(root, candidateRecordRef(candidateSha)) !== recordSha) return false;
  const show = (sha: string, format: string) =>
    gitLine(root, "--no-replace-objects", "show", "--no-show-signature", "-s", `--format=${format}`, sha);
  const [tree, parents] = (await show(candidateSha, "%T%n%P")).split("\n");
  if (parents !== targetSha) return false;
  const expected: Build = { task, attempt, tree, targetSha, tipSha, boardRefSha, buildsOn: item.buildsOn };
  return await show(recordSha, "%T%n%P%n%B") === `${tree}\n${candidateSha} ${tipSha}\n${metadata(expected)}\n`;
}
