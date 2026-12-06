import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { isMissing, within } from "../board/files.js";
import { ApiError } from "../http/errors.js";

const pinnedPackage = /^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)@(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?)$/;
const installing = new Map<string, Promise<string>>();

async function adapterRoot(protectedPaths: string[]) {
  const { homedir, uid } = userInfo();
  const configured = process.env.YGG_WORKER_ADAPTER_DIR ?? join(homedir, "Library/Caches/yggdrasill/worker-adapters");
  if (!isAbsolute(configured)) throw new ApiError(409, "The worker adapter root must be an absolute path");
  const root = resolve(configured);
  if (protectedPaths.some(path => within(path, root) || within(root, path))) {
    throw new ApiError(409, "The worker adapter root must be outside the repository and server data");
  }
  const invalid = () => new ApiError(409, "The worker adapter root must use a canonical directory path owned by the server uid, without symlinks or group/other write access to the root");
  const missing: string[] = [];
  let existing = root;
  try {
    // Find and validate the existing ancestor before creating any directories.
    for (;;) {
      const info = await lstat(existing).catch(error => {
        if (!isMissing(error)) throw error;
      });
      if (info) {
        if (!info.isDirectory() || await realpath(existing) !== existing) throw invalid();
        break;
      }
      missing.unshift(existing);
      existing = dirname(existing);
    }
    for (const path of missing) {
      await mkdir(path, { mode: 0o700 }).catch(error => {
        if (error.code !== "EEXIST") throw error;
      });
      const info = await lstat(path);
      if (!info.isDirectory() || info.uid !== uid || await realpath(path) !== path) throw invalid();
    }
    const info = await lstat(root);
    if (!info.isDirectory() || info.uid !== uid || (info.mode & 0o022)) throw invalid();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalid();
  }
  return root;
}

async function installedBin(directory: string, name: string, version: string) {
  if (await realpath(directory) !== directory) throw new Error("Invalid adapter install directory");
  const packageDir = join(directory, "node_modules", name);
  const manifestPath = await realpath(join(packageDir, "package.json"));
  if (!within(directory, manifestPath)) throw new Error("Invalid adapter package manifest");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.name !== name || manifest.version !== version) throw new Error("Unexpected adapter package");
  const bins: Record<string, unknown> = typeof manifest.bin === "object" && manifest.bin ? manifest.bin : {};
  // Match npm exec: a single executable (possibly with aliases), or the bin named after the package.
  const bin = typeof manifest.bin === "string" ? manifest.bin :
    new Set(Object.values(bins)).size === 1 ? Object.values(bins)[0] : bins[basename(name)];
  if (typeof bin !== "string" || !bin) throw new Error("Adapter package has no unambiguous executable");
  const executable = await realpath(join(packageDir, bin));
  if (!within(directory, executable) || !(await stat(executable)).isFile()) throw new Error("Invalid adapter executable");
  await access(executable, constants.X_OK);
  return executable;
}

async function install(parent: string, directory: string, command: string, spec: string, name: string, version: string) {
  try {
    return await installedBin(directory, name, version);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const npm = Bun.which("npm", { PATH: [dirname(command), process.env.PATH ?? ""].filter(Boolean).join(delimiter) });
  if (!npm) throw new ApiError(409, "npm is required to install this Task worker adapter");
  const staging = await mkdtemp(join(parent, ".install-"));
  try {
    await writeFile(join(staging, "package.json"), JSON.stringify({ private: true }));
    // Install from a server-owned cwd with server configuration. Profile environment values
    // and the worktree's npm configuration are only for the confined adapter process.
    const installer = Bun.spawn([npm, "install", "--prefix", staging, "--ignore-scripts", "--omit=dev", "--include=optional",
      "--no-package-lock", "--no-audit", "--no-fund", "--no-global", "--no-workspaces", "--", spec], {
      cwd: staging, stdin: "ignore", stdout: "ignore", stderr: "ignore", signal: AbortSignal.timeout(5 * 60_000),
    });
    if (await installer.exited !== 0) throw new ApiError(502, `Could not install the Task worker adapter ${spec}`);
    await installedBin(staging, name, version);
    try {
      await rename(staging, directory);
    } catch (error) {
      // Another server using the shared cache may have published its own complete install.
      if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
    return await installedBin(directory, name, version);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function workerAdapter(command: string, args: string[], protectedPaths: string[]) {
  if (basename(command) !== "npx") return;
  let index = args[0] === "-y" || args[0] === "--yes" ? 1 : 0;
  if (args[index] === "--") index++;
  const spec = args[index];
  const match = spec && pinnedPackage.exec(spec);
  if (!match) throw new ApiError(409, "Task worker npx commands require an exact package version (npx -y package@version)");
  const [, name, version] = match;
  const root = await adapterRoot(protectedPaths);
  const key = createHash("sha256").update(JSON.stringify([spec, process.platform, process.arch])).digest("hex");
  const directory = join(root, key);
  let pending = installing.get(directory);
  if (!pending) {
    pending = install(root, directory, command, spec, name, version).finally(() => installing.delete(directory));
    installing.set(directory, pending);
  }
  return { root, directory, command: await pending, args: args.slice(index + 1) };
}
