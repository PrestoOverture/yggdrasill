import { lstat, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { addProjectRequestSchema, type ProjectGitRequired } from "@ygg/protocol";
import { isMissing, within } from "../board/files.js";
import { gitLine, openRepository, type Repository } from "../board/git.js";
import { checkoutBranch, optionalTip } from "../board/ref.js";
import { commitIdentity } from "../m8/candidate-record.js";
import type { Store } from "../store/index.js";
import { ApiError } from "./errors.js";

const initializing = new Map<string, Promise<Repository>>();

async function entry(path: string) {
  return lstat(path).catch(error => {
    if (!isMissing(error)) throw error;
  });
}

async function checkLocation(root: string) {
  // Check ancestors even across filesystem boundaries. Git discovery can skip
  // damaged metadata, and a failed Git command alone cannot prove absence.
  for (let folder = root; ; folder = dirname(folder)) {
    if (folder !== root && await entry(join(folder, ".git"))) {
      throw new ApiError(400, "This folder is inside a Git repository. Choose the repository root.");
    }
    // Bare repositories and Git's own directories have no .git entry.
    if (await entry(join(folder, "HEAD")) && await entry(join(folder, "refs")) &&
        (await entry(join(folder, "objects")) || await entry(join(folder, "commondir")))) {
      throw new ApiError(400, "Choose a Git checkout root.");
    }
    if (folder === dirname(folder)) break;
  }
}

function offer(code: ProjectGitRequired["code"], message: string): never {
  throw new ApiError(400, message, undefined, code);
}

async function prepareRepository(root: string, consent: boolean): Promise<Repository> {
  const metadata = await entry(join(root, ".git"));
  if (!metadata) {
    await checkLocation(root);
    if (!consent) offer("not_git_repository", "This folder has no Git repository.");
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  }
  const repo = await openRepository(root);
  if (await optionalTip(root, "HEAD")) return repo;
  if (metadata) {
    await checkLocation(root);
    if (metadata.isSymbolicLink()) throw new ApiError(400, "Cannot initialize a linked .git directory.");
  }
  const branch = await checkoutBranch(root);
  if (!branch) throw new ApiError(400, "Choose a Git checkout on a branch.");
  if (!consent) offer("no_commits", "This branch has no commits.");

  // Build a root commit without reading or updating the person's index.
  // Disable hooks (including reference-transaction) and require an unborn ref.
  const { author, committer } = await commitIdentity(root);
  const git = (...args: string[]) => gitLine(root, "-c", "core.hooksPath=/dev/null",
    "-c", `author.name=${author.name}`, "-c", `author.email=${author.email}`,
    "-c", `committer.name=${committer.name}`, "-c", `committer.email=${committer.email}`, ...args);
  const tree = await git("hash-object", "-w", "-t", "tree", "--no-filters", "/dev/null");
  const commit = await git("commit-tree", tree, "--no-gpg-sign", "-m", "Initial empty commit");
  await git("update-ref", "--no-deref", "refs/heads/" + branch, commit, "0".repeat(commit.length));
  return repo;
}

export async function postProject(request: Request, store: Store, home = homedir()): Promise<Response> {
  const body = addProjectRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !isAbsolute(body.data.path)) {
    return Response.json({ error: "Choose an absolute folder path." }, { status: 400 });
  }
  const root = await realpath(body.data.path).catch(() => undefined);
  if (!root || !await stat(root).then(info => info.isDirectory(), () => false)) {
    return Response.json({ error: "Choose an existing folder." }, { status: 400 });
  }
  let repo: Repository;
  try {
    if (within(root, await realpath(home))) throw new ApiError(400, "Choose a folder other than your home folder or its parents.");
    if (body.data.initializeGit) {
      // A double click, including through a symlink, shares one initialization.
      const pending = initializing.get(root) ?? prepareRepository(root, true).finally(() => initializing.delete(root));
      initializing.set(root, pending);
      repo = await pending;
    } else {
      repo = await prepareRepository(root, false);
    }
  } catch (error) {
    if (error instanceof ApiError) return error.toResponse();
    return Response.json({ error: "Cannot open this Git repository. Check the folder and its permissions." }, { status: 400 });
  }
  const { project, created } = store.addProject(repo.root, repo.commonDir);
  return Response.json({ ...project, waiting: store.m8.waiting(project.id) }, { status: created ? 201 : 200 });
}
