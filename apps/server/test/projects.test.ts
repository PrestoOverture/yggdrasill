import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectGitRequiredSchema, projectSchema } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { handleBoard } from "../src/http/board.js";
import { postProject } from "../src/http/projects.js";
import { openStore } from "../src/store/index.js";

async function fixture() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-projects-")));
  const home = join(dir, "users", "home");
  const root = join(home, "project with spaces");
  await mkdir(root, { recursive: true });
  const store = openStore(":memory:");
  return {
    root, dir, home, store,
    git: (...args: string[]) => gitLine(root, ...args),
    post: (path: string, initializeGit?: unknown, createFolder?: boolean) => postProject(new Request("http://localhost/api/projects", {
      method: "POST", body: JSON.stringify({ path, initializeGit, createFolder }),
    }), store, home),
    async close() {
      store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("a plain folder stays untouched until consent, then gets one empty main commit and one registration", async () => {
  const { root, dir, store, post, git, close } = await fixture();
  try {
    const file = join(root, "keep.txt");
    const alias = join(dir, "alias");
    await symlink(root, alias);
    await writeFile(file, "original");
    for (const consent of [undefined, false]) {
      const refused = await post(root, consent);
      expect(refused.status).toBe(400);
      expect(projectGitRequiredSchema.parse(await refused.json()).code).toBe("not_git_repository");
    }
    expect((await post(root, "true")).status).toBe(400);
    expect(await readdir(root)).toEqual(["keep.txt"]);
    expect(store.listProjects()).toEqual([]);

    const requests = await Promise.all([post(alias, true), post(root, true)]);
    expect(requests.map(r => r.status).sort()).toEqual([200, 201]);
    const projects = await Promise.all(requests.map(async r => projectSchema.parse(await r.json())));
    expect(projects[0]).toEqual(projects[1]);
    expect(projects[0].path).toBe(root);
    expect(store.listProjectsWaiting()).toEqual([projects[0]]);
    expect(await git("branch", "--show-current")).toBe("main");
    expect(await git("rev-list", "--count", "HEAD")).toBe("1");
    expect(await git("ls-tree", "-r", "HEAD")).toBe("");
    expect(await git("status", "--porcelain")).toBe("?? keep.txt");
    expect(await readFile(file, "utf8")).toBe("original");
  } finally { await close(); }
});

test("first commit keeps the existing branch, staged version and unstaged edits intact", async () => {
  const { root, store, post, git, close } = await fixture();
  try {
    await git("init", "--quiet", "--template=", "--initial-branch=trunk");
    await git("config", "user.name", "Repository Person");
    await git("config", "user.email", "local@example.test");
    const file = join(root, "keep.txt");
    await writeFile(file, "staged");
    await git("add", "keep.txt");
    await writeFile(file, "edited");
    const index = await readFile(join(root, ".git", "index"));
    const hooks = join(root, ".git", "hooks");
    await mkdir(hooks);
    await writeFile(join(hooks, "reference-transaction"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const refused = await post(root);
    expect(refused.status).toBe(400);
    expect(projectGitRequiredSchema.parse(await refused.json()).code).toBe("no_commits");
    expect(store.listProjects()).toEqual([]);
    expect(await git("for-each-ref")).toBe("");
    expect((await post(root, true)).status).toBe(201);
    expect(await readFile(join(root, ".git", "index"))).toEqual(index);
    expect(await git("branch", "--show-current")).toBe("trunk");
    expect(await git("rev-list", "--count", "HEAD")).toBe("1");
    expect(await git("show", "-s", "--format=%an <%ae> %cn <%ce>", "HEAD"))
      .toBe("Repository Person <local@example.test> Repository Person <local@example.test>");
    expect(await git("ls-tree", "-r", "HEAD")).toBe("");
    expect(await git("show", ":keep.txt")).toBe("staged");
    expect(await readFile(file, "utf8")).toBe("edited");
  } finally { await close(); }
});

test("home, ancestors, missing folders and nested paths never offer or perform setup", async () => {
  const { dir, root, home, store, post, git, close } = await fixture();
  try {
    const alias = join(dir, "home-link");
    await symlink(home, alias);
    const child = join(root, "child");
    await mkdir(child);
    const link = join(dir, "child-link");
    await symlink(child, link);
    await git("init", "--quiet", "--template=");
    for (const path of [home, alias, join(dir, "users"), dir, join(root, "child", "no", "deeper"), child, link, join(root, ".git")]) {
      for (const consent of [undefined, true]) {
        const response = await post(path, consent);
        expect(response.status).toBe(400);
        expect(await response.json()).not.toHaveProperty("code");
      }
    }
    expect(await readdir(child)).toEqual([]);
    expect(await readdir(home)).toEqual(["project with spaces"]);
    expect(await readdir(join(dir, "users"))).toEqual(["home"]);
    expect(await readdir(dir)).not.toContain(".git");
    expect(await git("for-each-ref")).toBe("");
    expect(store.listProjects()).toEqual([]);
  } finally { await close(); }
});

test("setup refuses bare repositories, damaged metadata and an unborn checkout inside another repository", async () => {
  const { root, home, store, post, git, close } = await fixture();
  try {
    const bare = join(home, "bare");
    const child = join(root, "nested");
    const broken = join(home, "broken");
    await mkdir(child);
    await mkdir(broken);
    await writeFile(join(broken, ".git"), "not a repository");
    await git("init", "--quiet", "--template=", "--bare", bare);
    await git("init", "--quiet", "--template=");
    await gitLine(child, "init", "--quiet", "--template=");
    for (const path of [bare, join(bare, "objects"), broken, child]) {
      const response = await post(path, true);
      expect(response.status).toBe(400);
      expect(await response.json()).not.toHaveProperty("code");
    }
    expect(await gitLine(child, "for-each-ref")).toBe("");
    expect(await readdir(bare)).not.toContain(".git");
    expect(await readFile(join(broken, ".git"), "utf8")).toBe("not a repository");
    expect(store.listProjects()).toEqual([]);
  } finally { await close(); }
});

test("a previously registered checkout without commits returns the usual missing Board response", async () => {
  const { root, store, git, close } = await fixture();
  try {
    await git("init", "--quiet", "--template=");
    const { project } = store.addProject(root);
    const request = new Request("http://localhost/api/projects/" + project.id + "/board");
    for (const action of ["scene", "sceneM8", "view"] as const) {
      const response = await handleBoard(request, store, project.id, action);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Board not found" });
    }
    expect(await git("for-each-ref")).toBe("");
  } finally { await close(); }
});

test("a folder that doesn't exist yet is created with a repository only after consent, one level", async () => {
  const { home, store, post, close } = await fixture();
  try {
    const path = join(home, "new project");
    for (const consent of [undefined, true]) {
      const refused = await post(path, consent);
      expect(refused.status).toBe(400);
      expect(projectGitRequiredSchema.parse(await refused.json()).code).toBe("folder_missing");
    }
    expect(await readdir(home)).toEqual(["project with spaces"]);

    const deeper = await post(join(home, "nowhere", "new"), undefined, true);
    expect(deeper.status).toBe(400);
    expect((await deeper.json() as { error: string }).error).toContain(join(home, "nowhere"));
    await writeFile(join(home, "file"), "");
    await symlink(join(home, "gone"), join(home, "broken"));
    for (const taken of [join(home, "file"), join(home, "broken"), join(home, "nowhere", "..")]) {
      expect((await post(taken, undefined, true)).status).toBe(400);
    }
    expect((await readdir(home)).sort()).toEqual(["broken", "file", "project with spaces"]);

    const requests = await Promise.all([post(path, undefined, true), post(`${path}/`, undefined, true)]);
    expect(requests.map(response => response.status).sort()).toEqual([200, 201]);
    expect(projectSchema.parse(await requests[0].json()).path).toBe(path);
    expect(await gitLine(path, "rev-list", "--count", "HEAD")).toBe("1");
    expect(await readdir(path)).toEqual([".git"]);
    expect(store.listProjects()).toHaveLength(1);
  } finally { await close(); }
});
