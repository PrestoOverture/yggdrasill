import { lstat, mkdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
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

/** Creates one folder level with a repository. A path that exists as anything else stays as it is. */
async function createRepository(root: string) {
  await mkdir(root);
  return prepareRepository(root, true);
}

function shared(root: string, prepare: () => Promise<Repository>) {
  // A double click, including through a symlink, shares one initialization.
  const pending = initializing.get(root) ?? prepare().finally(() => initializing.delete(root));
  initializing.set(root, pending);
  return pending;
}

/** The path a missing folder would get, when only its last level is missing. */
async function missingFolder(path: string) {
  const name = basename(path);
  if (name === "." || name === ".." || await entry(path).catch(() => null) !== undefined) return;
  const parent = await realpath(dirname(path)).catch(() => undefined);
  if (parent && await stat(parent).then(info => info.isDirectory(), () => false)) return join(parent, name);
  throw new ApiError(400, `The folder “${dirname(path)}” doesn't exist. Create it first, or choose another place.`);
}

export async function postProject(request: Request, store: Store, home = homedir()): Promise<Response> {
  const body = addProjectRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !isAbsolute(body.data.path)) {
    return Response.json({ error: "Choose an absolute folder path." }, { status: 400 });
  }
  let repo: Repository;
  try {
    let root = await realpath(body.data.path).catch(() => undefined);
    const create = !root && await missingFolder(body.data.path);
    if (create) {
      await checkLocation(create);
      if (!body.data.createFolder && !initializing.has(create)) offer("folder_missing", "This folder doesn't exist yet.");
      repo = await shared(create, () => createRepository(create));
    } else {
      if (!root || !await stat(root).then(info => info.isDirectory(), () => false)) {
        throw new ApiError(400, "Choose an existing folder.");
      }
      const folder = root;
      if (within(folder, await realpath(home))) throw new ApiError(400, "Choose a folder other than your home folder or its parents.");
      // The first of two clicks can have made the folder and still be making its repository.
      repo = body.data.initializeGit || initializing.has(folder)
        ? await shared(folder, () => prepareRepository(folder, true))
        : await prepareRepository(folder, false);
    }
  } catch (error) {
    if (error instanceof ApiError) return error.toResponse();
    return Response.json({ error: "Cannot open this Git repository. Check the folder and its permissions." }, { status: 400 });
  }
  const { project, created } = store.addProject(repo.root, repo.commonDir);
  return Response.json({ ...project, waiting: store.m8.waiting(project.id) }, { status: created ? 201 : 200 });
}
