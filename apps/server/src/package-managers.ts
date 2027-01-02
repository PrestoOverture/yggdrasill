import { lstat, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { git } from "./board/git.js";

// A project can name another version of pnpm than the installed one. These make pnpm run as it is, without a download.
const installedPnpm = {
  // pnpm 9.0 to 9.6 refuse another version.
  npm_config_package_manager_strict: "false",
  // Later pnpm 9 and pnpm 10 can download the named version and run it.
  npm_config_manage_package_manager_versions: "false",
  // pnpm 11 and later.
  pnpm_config_pm_on_fail: "ignore",
};

async function namesPnpm(folder: string) {
  try {
    const file = join(folder, "package.json");
    const info = await lstat(file);
    // Code that nobody reviewed can write this file, so a link or a pipe isn't opened.
    if (!info.isFile() || info.size > 1024 * 1024) return false;
    const { packageManager, devEngines } = JSON.parse(await readFile(file, "utf8"));
    return String(packageManager).startsWith("pnpm@") ||
      [devEngines?.packageManager].flat().some(entry => entry?.name === "pnpm");
  } catch {
    return false;
  }
}

/**
 * The variables for commands in this checkout. Only a pnpm project gets them, because npm warns about each
 * `npm_config_*` name that it doesn't know.
 */
export async function pnpmEnvironment(root: string, ...folders: string[]): Promise<Record<string, string>> {
  for (const folder of new Set([root, ...folders])) {
    if (await namesPnpm(folder)) return installedPnpm;
  }
  // A workspace in a folder below the root has its lockfile there.
  const lockfiles = await git(root, "-c", "core.fsmonitor=false", "ls-files", "-z", "--", ":(glob)**/pnpm-lock.yaml")
    .catch(() => "");
  return lockfiles ? installedPnpm : {};
}

/** The same for a confined command. pnpm 12 locks its store in /tmp, which is closed, unless it has a runtime folder. */
export async function confinedPnpmEnvironment(scratch: string, root: string, ...folders: string[]): Promise<Record<string, string>> {
  const pnpm = await pnpmEnvironment(root, ...folders);
  return Object.keys(pnpm).length ? { ...pnpm, XDG_RUNTIME_DIR: scratch } : pnpm;
}

/**
 * A worker's package managers keep their stores and caches in its scratch cache. The home folder is closed to it,
 * and pnpm would then put its store into the checkout.
 */
export async function workerPackageEnvironment(checkout: string, scratch: string,
  cache: string): Promise<Record<string, string>> {
  // pnpm keeps its store below this folder, which has to exist. Other package managers don't read the variable.
  const pnpmHome = join(cache, "pnpm-home");
  await mkdir(pnpmHome);
  const pnpm = await confinedPnpmEnvironment(scratch, checkout);
  const store = join(cache, "pnpm-store");
  return {
    PNPM_HOME: pnpmHome,
    npm_config_cache: join(cache, "npm"),
    BUN_INSTALL_CACHE_DIR: join(cache, "bun"),
    YARN_GLOBAL_FOLDER: join(cache, "yarn"),
    UV_CACHE_DIR: join(cache, "uv"),
    // The person's own are closed to it.
    UV_CREDENTIALS_DIR: join(cache, "uv-credentials"),
    // uv's default, whatever the server was started with. uv writes a .gitignore into it, so Git never counts it.
    UV_PROJECT_ENVIRONMENT: ".venv",
    // A store-dir in the person's pnpm settings would otherwise win over PNPM_HOME.
    ...(Object.keys(pnpm).length && { ...pnpm, npm_config_store_dir: store, pnpm_config_store_dir: store }),
  };
}
