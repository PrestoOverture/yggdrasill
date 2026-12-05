import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { release } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { isMissing } from "../board/files.js";

const lockfiles = new Set(["bun.lock", "bun.lockb", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml"]);
const configFiles = new Set([".npmrc", "bunfig.toml", ".bunfig.toml", "pnpm-workspace.yaml", ".pnpmfile.cjs",
  "pnpmfile.cjs", ".yarnrc", ".yarnrc.yml", ".gitattributes"]);
const localDependency = /\b(?:file|link|portal|patch|git\+\w+|git|github|gitlab|bitbucket|ssh):/i;

export function checkoutLayout(root: string) {
  const inputs: string[] = [];
  const modules: string[] = [];
  const hash = createHash("sha256");
  function walk(path = "") {
    for (const entry of readdirSync(join(root, path), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      if (!path && entry.name === ".git") continue;
      const name = join(path, entry.name);
      if (entry.name === "node_modules") {
        if (!entry.isDirectory()) throw new Error("Non-directory dependency output");
        modules.push(name);
        continue;
      }
      if (entry.isDirectory()) {
        hash.update(JSON.stringify([name, "directory"]));
        walk(name);
        continue;
      }
      if (!entry.isFile()) throw new Error("Nonregular checkout input");
      const info = lstatSync(join(root, name), { bigint: true });
      hash.update(JSON.stringify([name, info.ino.toString(), info.ctimeNs.toString()]));
      if (entry.name === "package.json" || lockfiles.has(entry.name) || configFiles.has(entry.name) ||
          /^\.env(?:\.|$)/.test(entry.name)) inputs.push(name);
    }
  }
  walk();
  return { inputs, modules, stamp: hash.digest("hex") };
}

function safeWorkspaceGlobs(value: unknown) {
  return Array.isArray(value) && value.every(glob => typeof glob === "string" &&
    /^[!\w.*?/[\]{},-]+$/.test(glob) && !glob.replace(/^!/, "").startsWith("/") && !glob.split("/").includes(".."));
}

function hasLocalSpec(value: unknown): boolean {
  if (typeof value === "string") return localDependency.test(value) || /^(?:\.{1,2}[/\\]|[/\\]|~\/)/.test(value) ||
    /^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(value);
  return value !== null && typeof value === "object" && Object.values(value).some(hasLocalSpec);
}

function readConfig(file: string) {
  try {
    if (!lstatSync(file).isFile()) throw new Error("Nonregular package manager configuration");
    return readFileSync(file);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export function dependencyKey(root: string, directory: string, cwd: string, layout: ReturnType<typeof checkoutLayout>,
  command: readonly string[], lockfile: string, executable: string, version: string, stableEnv: NodeJS.ProcessEnv) {
  const installDir = relative(root, directory);
  const manager = command[0];
  if (layout.modules.length || !layout.inputs.includes(join(installDir, "package.json")) ||
      !layout.inputs.includes(join(installDir, lockfile)) ||
      layout.inputs.some(path => basename(path) === "package.json" && dirname(path) !== (installDir || ".") &&
        installDir.startsWith(dirname(path) === "." ? "" : dirname(path) + "/"))) {
    return;
  }
  const hash = createHash("sha256");
  const add = (value: unknown) => hash.update(JSON.stringify(value) + "\n");
  const binary = lstatSync(executable, { bigint: true });
  add([1, process.platform, process.arch, release(), cwd, installDir, lockfile, command,
    executable, version, binary.ino.toString(), binary.ctimeNs.toString(),
    Object.entries(stableEnv).sort()]);
  for (const path of layout.inputs) {
    const name = basename(path);
    const bytes = readFileSync(join(root, path));
    if (name === "package.json") {
      const manifest = JSON.parse(bytes.toString("utf8"));
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return;
      const { workspaces, installConfig, pnpm, patchedDependencies, dependencies, devDependencies, optionalDependencies,
        peerDependencies, overrides, resolutions } = manifest;
      if ((workspaces !== undefined && !safeWorkspaceGlobs(workspaces.packages ?? workspaces)) ||
          installConfig || pnpm || patchedDependencies ||
          hasLocalSpec([dependencies, devDependencies, optionalDependencies, peerDependencies, overrides, resolutions])) return;
    } else if (lockfiles.has(name)) {
      if (localDependency.test(bytes.toString("latin1"))) return;
    } else if (name === "pnpm-workspace.yaml" && manager === "pnpm") {
      const config = Bun.YAML.parse(bytes.toString("utf8")) as Record<string, unknown> | null;
      if (!config || Object.keys(config).some(key => key !== "packages") || !safeWorkspaceGlobs(config.packages)) return;
    } else if (name !== ".gitattributes") {
      return;
    }
    add([path, createHash("sha256").update(bytes).digest("hex")]);
  }

  // Local registry credentials affect setup without being exposed in evidence.
  // Custom install configuration can introduce inputs outside the checkout.
  const home = stableEnv.HOME;
  if (!home) return;
  const node = manager === "bun" ? undefined : Bun.which("node", { PATH: stableEnv.PATH, cwd: directory });
  if (node) {
    const runtime = realpathSync(node);
    const info = lstatSync(runtime, { bigint: true });
    add([runtime, info.ino.toString(), info.ctimeNs.toString()]);
  }
  const npmConfigs = [join(home, ".npmrc"), "/etc/npmrc",
    join(dirname(executable), "..", "etc", "npmrc"), ...(node ? [join(dirname(node), "..", "etc", "npmrc")] : [])];
  for (const path of new Set(npmConfigs)) {
    const config = readConfig(path);
    if (!config) continue;
    const allowed = /^(?:(?:@[^:]+:)?registry|\/\/[^=]+:(?:_authToken|_auth|username|_password))\s*=/i;
    if (config.toString("utf8").split(/\r?\n/).some(line => {
      const entry = line.trim();
      return entry && !/^[#;]/.test(entry) && !allowed.test(entry) &&
        !(manager === "bun" && /^prefix\s*=/.test(entry));
    })) return;
    add([path, createHash("sha256").update(config).digest("hex")]);
  }
  if (manager === "bun" && [".bunfig.toml", ".config/.bunfig.toml", ".config/bunfig.toml"].some(name =>
    readConfig(join(home, name)))) return;
  if (manager === "pnpm" && readConfig(join(home, ".config/pnpm/rc"))) return;
  return hash.digest("hex");
}
