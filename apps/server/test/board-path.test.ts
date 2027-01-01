import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardPath } from "../src/board/files.js";

async function folder(run: (root: string) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-board-path-")));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("a file that appears or goes while its path is checked is not taken for a broken link", () => folder(async root => {
  const file = join(root, "state.json");
  let done = false;
  const writer = (async () => {
    while (!done) {
      await writeFile(file, "{}");
      await rm(file);
    }
  })();
  try {
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let i = 0; i < 400; i++) expect(await boardPath(root, "state.json")).toBe(file);
    }));
  } finally {
    done = true;
    await writer;
  }
}));

test("a broken link is still refused", () => folder(async root => {
  await symlink(join(root, "nowhere"), join(root, "state.json"));
  await expect(boardPath(root, "state.json")).rejects.toThrow("unresolved symlink");
  await expect(boardPath(root, "state.json/below")).rejects.toThrow("unresolved symlink");
}));
