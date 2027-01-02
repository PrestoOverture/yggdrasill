import { dlopen, FFIType } from "bun:ffi";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, resolve } from "node:path";
import { isMissing, within } from "../board/files.js";
import { hasMinimumFreeSpace } from "../disk-space.js";
import { checkoutLayout } from "./setup-inputs.js";

export const setupCacheDirectory = "setup-cache";
const maxEntries = 3;
const cacheKeyPattern = /^[a-f0-9]{64}$/;

export type SetupCacheOptions = {
  clone?: (source: string, destination: string) => void;
  hasSpace?: (path: string) => Promise<boolean>;
};

let cloneLibrary: ReturnType<typeof openCloneLibrary> | undefined;
function openCloneLibrary() {
  return dlopen("/usr/lib/libSystem.B.dylib", {
    clonefile: { args: [FFIType.cstring, FFIType.cstring, FFIType.i32], returns: FFIType.i32 },
  });
}

export function cloneDependencyTree(source: string, destination: string) {
  if (process.platform !== "darwin") throw new Error("Copy-on-write dependency cloning requires macOS");
  cloneLibrary ??= openCloneLibrary();
  // CLONE_NOFOLLOW. The syscall clones a tree atomically and reports unsupported
  // or cross-volume clones as errors. macOS cp -c can silently copy file data.
  if (cloneLibrary.symbols.clonefile(Buffer.from(source + "\0"), Buffer.from(destination + "\0"), 1) !== 0) {
    throw new Error("Copy-on-write dependency clone failed");
  }
}

const remove = (path: string) => rm(path, { recursive: true, force: true });
const exists = (path: string) => lstat(path).catch(error => {
  if (!isMissing(error)) throw error;
});

// The cache belongs to one server process. Serialize restores and publication
// with eviction, while installs and tests can run concurrently.
const pending = new Map<string, Promise<unknown>>();
async function exclusive<T>(root: string, operation: () => Promise<T>): Promise<T> {
  const task = (pending.get(root) ?? Promise.resolve()).catch(() => {}).then(operation);
  pending.set(root, task);
  try {
    return await task;
  } finally {
    if (pending.get(root) === task) pending.delete(root);
  }
}

function treeStamp(root: string, checkout?: string) {
  const hash = createHash("sha256");
  function walk(path: string) {
    const file = join(root, path);
    const info = lstatSync(file, { bigint: true });
    // ctime and inode detect in-place edits and replacements, even if the
    // original size and mtime are restored. atime changes during normal reads.
    hash.update(JSON.stringify([path, info.ino, info.mode, info.size, info.mtimeNs, info.ctimeNs].map(String)));
    if (info.isDirectory()) {
      for (const name of readdirSync(file).sort()) walk(join(path, name));
    } else if (info.isSymbolicLink()) {
      const target = readlinkSync(file);
      if (checkout && (isAbsolute(target) || !within(checkout, resolve(dirname(file), target)) ||
          !within(checkout, realpathSync(file)))) throw new Error("Dependency link leaves the checkout");
      hash.update(JSON.stringify(target));
    } else if (!info.isFile()) {
      throw new Error("Nonregular dependency output");
    }
  }
  walk("");
  return hash.digest("hex");
}

/** Where the installed trees lie and what they are called: node_modules in the checkout unless named otherwise. */
export type SetupStore = { base: string; name: string };

function validRoot(path: unknown, { base, name }: SetupStore): path is string {
  return typeof path === "string" && !isAbsolute(path) && !path.includes("\0") && path === normalize(path) &&
    basename(path) === name && !path.split("/").slice(0, -1).some(part => ["..", ".git", name].includes(part)) &&
    realpathSync(dirname(join(base, path))) === dirname(join(base, path));
}

function installStamp(tree: string, key: string, roots: string[]) {
  return createHash("sha256").update(JSON.stringify([key, roots, treeStamp(tree)])).digest("hex");
}

type Restore = { mode: "warm" | "cold" | "fallback"; reason: string };

export function setupCache(dataDir: string, project: { id: string; path: string }, checkout: string,
  { clone = cloneDependencyTree, hasSpace = hasMinimumFreeSpace }: SetupCacheOptions = {}) {
  const root = join(dataDir, setupCacheDirectory);
  const projectDir = join(root, createHash("sha256").update(JSON.stringify([project.id, project.path])).digest("hex"));

  async function checkSpace() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (realpathSync(root) !== root) throw new Error("Setup cache root is a symlink");
    if (await hasSpace(root) && await hasSpace(checkout)) return true;
    await Promise.all((await readdir(root)).map(name => remove(join(root, name))));
    return false;
  }

  async function entries() {
    return Promise.all((await readdir(projectDir)).filter(name => cacheKeyPattern.test(name)).map(async name => ({
      name, used: (await lstat(join(projectDir, name), { bigint: true })).mtimeNs,
    })));
  }

  return {
    restore: (key: string | undefined, fallbackReason: string, store: SetupStore = { base: checkout, name: "node_modules" }) =>
    exclusive<Restore>(root, async () => {
      try {
        if (!await checkSpace()) return { mode: "fallback", reason: "Low disk space" };
        if (!key) return { mode: "fallback", reason: fallbackReason };
        if (!await exists(projectDir)) return { mode: "cold", reason: "No matching install" };
        if (realpathSync(projectDir) !== projectDir) throw new Error("Setup cache project directory is a symlink");
        const entry = join(projectDir, key);
        const info = await exists(entry);
        if (!info) return { mode: "cold", reason: "No matching install" };
        const tree = join(entry, "tree");
        let roots: string[];
        try {
          const manifestPath = join(entry, "manifest.json");
          if (!info.isDirectory() || !(await lstat(manifestPath)).isFile() || !(await lstat(tree)).isDirectory()) throw new Error();
          const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
          if (manifest.key !== key || !Array.isArray(manifest.roots) || !manifest.roots.length ||
              new Set(manifest.roots).size !== manifest.roots.length ||
              !manifest.roots.every((path: unknown) => validRoot(path, store)) ||
              installStamp(tree, key, manifest.roots) !== manifest.stamp) throw new Error();
          roots = manifest.roots;
        } catch {
          await remove(entry);
          return { mode: "fallback", reason: "Cached install is corrupt" };
        }
        const staging = await mkdtemp(join(store.base, ".ygg-setup-"));
        const restored: { destination: string; staged: string }[] = [];
        try {
          for (const [index, path] of roots.entries()) {
            const destination = join(store.base, path);
            if (await exists(destination)) throw new Error("Dependency destination already exists");
            clone(join(tree, String(index)), join(staging, String(index)));
          }
          for (const [index, path] of roots.entries()) {
            const staged = join(staging, String(index));
            const destination = join(store.base, path);
            await rename(staged, destination);
            restored.push({ destination, staged });
          }
          const now = new Date();
          await utimes(entry, now, now);
          return { mode: "warm", reason: "Cloned a matching confined install" };
        } catch {
          await Promise.all(restored.map(({ destination, staged }) => rename(destination, staged)));
          return { mode: "fallback", reason: "Could not clone the cached install" };
        } finally {
          await remove(staging).catch(() => {});
        }
      } catch {
        return { mode: "fallback", reason: "Could not access the setup cache" };
      }
    }),

    /** `before` is the checkout before the install. With a `store` the install went there and left the checkout alone. */
    save: (key: string, before: ReturnType<typeof checkoutLayout>, store?: SetupStore) => exclusive(root, async () => {
      let staging: string | undefined;
      try {
        if (!await checkSpace()) return "Low disk space";
        const after = checkoutLayout(checkout);
        const base = store?.base ?? checkout;
        const installed = store ? await exists(join(base, store.name)) ? [store.name] : [] : after.modules;
        if (after.stamp !== before.stamp || !installed.length) return "Install output is outside the supported layout";
        await mkdir(projectDir, { recursive: true, mode: 0o700 });
        if (realpathSync(projectDir) !== projectDir) throw new Error("Setup cache project directory is a symlink");
        const entry = join(projectDir, key);
        if (await exists(entry)) return;
        for (const name of await readdir(projectDir)) {
          if (name.startsWith(".staging-")) await remove(join(projectDir, name));
        }
        staging = await mkdtemp(join(projectDir, ".staging-"));
        const tree = join(staging, "tree");
        await mkdir(tree);
        for (const [index, path] of installed.entries()) {
          const source = join(base, path);
          // pnpm can bind the install to its scratch store in this metadata.
          if (await exists(join(source, ".modules.yaml"))) return "Install metadata refers to the check's pnpm store";
          treeStamp(source, base);
          clone(source, join(tree, String(index)));
        }
        await writeFile(join(staging, "manifest.json"),
          JSON.stringify({ key, roots: installed, stamp: installStamp(tree, key, installed) }), { mode: 0o600 });
        const previous = (await entries()).sort((a, b) => a.used < b.used ? -1 : a.used > b.used ? 1 : 0);
        for (const { name } of previous.slice(0, Math.max(0, previous.length - maxEntries + 1))) {
          await remove(join(projectDir, name));
        }
        await rename(staging, entry);
      } catch {
        return "Could not save a copy-on-write install";
      } finally {
        if (staging) await remove(staging).catch(() => {});
      }
    }),
  };
}
