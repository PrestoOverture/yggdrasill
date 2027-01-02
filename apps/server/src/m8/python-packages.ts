/**
 * The locked packages of a uv project, for the setup phase of a check. With network, uv only downloads and unpacks
 * wheels. Without network, it then builds and installs the project's own code.
 */
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, symlinkSync, unlinkSync,
} from "node:fs";
import { lstat, mkdir } from "node:fs/promises";
import { release } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { boardPath, within } from "../board/files.js";
import { git, gitFields } from "../board/git.js";
import { ApiError } from "../http/errors.js";

const storeName = "uv-cache";
/** `--no-install-local` came with uv 0.8.14 and `UV_CREDENTIALS_DIR` with 0.8.15. */
const minimumUv = "0.8.15";

type Table = Record<string, any>;
type Command = [string, ...string[]];
export type Probe = (command: Command, env: Record<string, string>, cwd: string) =>
  Promise<{ exitCode: number | null; output: string }>;

/** The regular files among these paths of the commit, relative to the root. */
async function committed(root: string, sha: string, files: string[]) {
  const entries = gitFields(await git(root, "--literal-pathspecs", "ls-tree", "-z", "--full-tree", sha, "--", ...files));
  return new Set(entries.filter(entry => /^100(?:644|755) blob /.test(entry))
    .map(entry => entry.slice(entry.indexOf("\t") + 1)));
}

/** A file of the checkout, which nobody reviewed: no link out of it, and no pipe. */
async function readInput(root: string, path: string) {
  const file = await boardPath(root, relative(root, path));
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 20 * 1024 * 1024) {
    throw new ApiError(409, `${relative(root, path)} is not a regular file of the checkout`);
  }
  return readFileSync(file, "utf8");
}

async function readToml(root: string, path: string): Promise<Table> {
  const text = await readInput(root, path);
  try {
    return Bun.TOML.parse(text) as Table;
  } catch {
    throw new ApiError(409, `Could not read ${relative(root, path)} as TOML`);
  }
}

/**
 * The PATH without folders of the checkout, without relative folders, which lead into it, and without virtual
 * environments, which are the person's own.
 */
function outsidePath(root: string, path = "") {
  return path.split(delimiter).filter(entry => isAbsolute(entry) && !within(root, entry) &&
    !existsSync(join(entry, "..", "pyvenv.cfg"))).join(delimiter);
}

const valueFlags = new Set([
  "--group", "--only-group", "--no-group", "--extra", "--no-extra", "--package", "--python", "-p", "--with",
  "--with-editable", "--with-requirements", "--env-file", "--directory", "--project", "--cache-dir", "--index",
  "--default-index", "--refresh-package", "--color", "--python-preference", "--config-file",
]);
const groupName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The flags of `uv sync` for the groups and extras that the test command names beyond the default ones. */
export function syncSelection(command: string): string[] {
  const groups = new Set<string>();
  const extras = new Set<string>();
  const all = new Set<string>();
  for (const segment of command.split(/[\n;&|()]+/)) {
    const words = (segment.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map(word => word.replace(/["']/g, ""));
    let index = words.findIndex(word => word === "uv" || word.endsWith("/uv"));
    if (index < 0) continue;
    do index++; while (words[index]?.startsWith("-"));
    const subcommand = words[index];
    if (subcommand !== "run" && subcommand !== "sync") continue;
    for (index++; index < words.length && words[index] !== "--"; index++) {
      const word = words[index];
      // What follows the program that `uv run` starts belongs to that program.
      if (!word.startsWith("-")) {
        if (subcommand === "run") break;
        continue;
      }
      const equals = word.indexOf("=");
      const flag = equals < 0 ? word : word.slice(0, equals);
      if (flag === "--all-groups" || flag === "--all-extras" || flag === "--all-packages") all.add(flag);
      if (!valueFlags.has(flag)) continue;
      const value = equals < 0 ? words[++index] : word.slice(equals + 1);
      // `uv sync --package` would leave the others out.
      if (flag === "--package") all.add("--all-packages");
      if (!value || !groupName.test(value)) continue;
      if (flag === "--group" || flag === "--only-group") groups.add(value);
      if (flag === "--extra") extras.add(value);
    }
  }
  const named = (flag: string, every: string, values: Set<string>) =>
    all.has(every) ? [] : [...values].sort().flatMap(value => [flag, value]);
  return [...[...all].sort(), ...named("--group", "--all-groups", groups), ...named("--extra", "--all-extras", extras)];
}

// A name with extras, versions and a marker. No option, no path and no URL, which could name a source to build.
const plainRequirement = /^[A-Za-z0-9][A-Za-z0-9._ \t\-[\],<>=!~*+()]*(?:;[^@\r\n]*)?$/;

/**
 * What the builds of the project and of its local packages need, one list for each build. The backend's own code would
 * have to run to ask it for more, so what the common backends are known to ask for is added.
 */
async function buildRequirements(root: string, directory: string, packages: Table[]) {
  const sets = new Map<string, string[]>();
  for (const { source } of packages) {
    const local = source?.editable ?? source?.directory;
    if (typeof local !== "string") continue;
    const folder = resolve(directory, local);
    // A package outside the checkout isn't committed with it.
    if (!within(root, folder)) continue;
    const manifest = join(folder, "pyproject.toml");
    const build = existsSync(manifest) ? (await readToml(root, manifest))["build-system"] : undefined;
    const backend = String(build?.["build-backend"] ?? "setuptools");
    const requires: unknown = build ? build.requires ?? [] : ["setuptools>=40.8.0"];
    if (!Array.isArray(requires)) continue;
    for (const requirement of requires) {
      if (typeof requirement !== "string" || !plainRequirement.test(requirement.trim())) {
        throw new ApiError(409, `The build requirement ${JSON.stringify(requirement).slice(0, 200)} is not a package name with a version. ` +
          "Only such packages are downloaded while the network is open");
      }
    }
    const set = [...requires.map(requirement => String(requirement).trim()),
      ...(/^(?:hatchling|pdm\.backend)/.test(backend) ? ["editables~=0.3"] : []),
      ...(backend.startsWith("setuptools") ? ["wheel"] : [])].sort();
    if (set.length) sets.set(JSON.stringify(set), set);
  }
  return [...sets.values()];
}

/** The build requirements come from the index that the lockfile names, if that is not PyPI. */
function indexArguments(directory: string, packages: Table[]) {
  const registries = [...new Set(packages.flatMap(({ source }) =>
    typeof source?.registry === "string" ? [source.registry as string] : []))];
  if (!registries.length || registries.some(url => /^https:\/\/pypi\.org\/simple\/?$/.test(url))) return [];
  const [first, ...others] = registries.filter(url => /^https?:\/\//.test(url));
  const folders = registries.filter(url => !/^https?:\/\//.test(url))
    .map(path => path.startsWith("file:") ? path : resolve(directory, path));
  return [
    ...(first ? ["--default-index", first, ...others.flatMap(url => ["--index", url])] : ["--no-index"]),
    ...folders.flatMap(path => ["--find-links", path]),
  ];
}

/**
 * The version that the project asks for. Only a version: a path in `.python-version` would have uv run that file, so
 * uv also gets it in an empty folder, where no name can stand for a file of the project.
 */
async function pythonRequest(root: string, directory: string, sha: string, lock: Table) {
  for (let folder = directory; within(root, folder); folder = dirname(folder)) {
    const path = join(folder, ".python-version");
    if ((await committed(root, sha, [relative(root, path)])).size) {
      const line = (await readInput(root, path)).split("\n").map(text => text.trim())
        .find(text => text && !text.startsWith("#"));
      if (line && /^(?:cpython|python|pypy|graalpy)?[@-]?\d+(?:\.\d+){0,2}t?(?:-[a-z0-9_]+)*$/.test(line)) return line;
      break;
    }
    if (folder === root) break;
  }
  const requires = lock["requires-python"];
  return typeof requires === "string" && /^[\d\s.*<>=!~,]{1,100}$/.test(requires) ? requires : ">=3";
}

function identity(path: string) {
  const file = realpathSync(path);
  const info = lstatSync(file, { bigint: true });
  return [file, info.ino.toString(), info.ctimeNs.toString()];
}

const older = (version: string, than: string) => {
  const [a, b] = [version, than].map(text => text.split(".").map(Number));
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0;
};

/** uv links its cache with absolute paths, which neither the setup cache nor a copy in another scratch can take. */
function relativeLinks(root: string, folder = root) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) relativeLinks(root, path);
    else if (entry.isSymbolicLink()) {
      const target = readlinkSync(path);
      if (!isAbsolute(target) || !within(root, target)) continue;
      unlinkSync(path);
      symlinkSync(relative(dirname(path), target), path);
    }
  }
}

/** A package that has no wheel for this computer ends the setup with uv's refusal to build it. */
export function sourceOnlyReason(output: string) {
  const found = /Distribution `([^`\s=]+)(?:==([^`\s]+))? @ [^`]*` can't be installed because it is marked as `--no-build`/
    .exec(output);
  if (found) {
    return `The locked package ${[found[1], found[2]].filter(Boolean).join(" ")} has no wheel for this computer, ` +
      "and a source distribution is never built while the network is open";
  }
}

/**
 * Applies to a folder with a committed uv.lock and pyproject.toml, when uv is installed. Packages, environment and
 * settings all lie in scratch storage, so nothing of the person's is used for them or changed.
 */
export async function uvPackages({ root, directory, sha, scratch, stableEnv, command, probe }: {
  root: string; directory: string; sha: string; scratch: string; stableEnv: NodeJS.ProcessEnv; command: string; probe: Probe;
}) {
  const inputs = ["uv.lock", "pyproject.toml"].map(name => join(relative(root, directory), name));
  if ((await committed(root, sha, inputs)).size !== inputs.length) return;
  const path = outsidePath(root, stableEnv.PATH);
  const uv = Bun.which("uv", { PATH: path });
  if (!uv || within(root, realpathSync(uv))) return;

  const empty = join(scratch, "uv-empty");
  await mkdir(empty);
  const store = join(scratch, storeName);
  const environment = join(scratch, "uv-env");
  // The person's uv settings, stored credentials and keyring are not read, and no Python is downloaded.
  const settings = {
    UV_NO_CONFIG: "1", UV_CREDENTIALS_DIR: join(scratch, "uv-credentials"), UV_KEYRING_PROVIDER: "disabled",
    UV_PYTHON_DOWNLOADS: "never",
  };
  async function ask(args: Command) {
    const result = await probe(args, { ...settings, PATH: path, UV_CACHE_DIR: join(scratch, "uv-probe") }, empty);
    return result.exitCode === 0 ? result.output : undefined;
  }

  const version = /^uv (\d+\.\d+\.\d+)/m.exec(await ask([uv, "--version"]) ?? "")?.[1];
  if (!version) throw new ApiError(409, "Could not determine the uv version");
  if (older(version, minimumUv)) {
    throw new ApiError(409, `uv ${version} is too old to install the packages of uv.lock. Version ${minimumUv} or later is needed`);
  }

  const lockPath = join(directory, "uv.lock");
  const lock = await readToml(root, lockPath);
  const packages: Table[] = Array.isArray(lock.package) ? lock.package : [];
  const manifest = await readToml(root, join(directory, "pyproject.toml"));
  const request = await pythonRequest(root, directory, sha, lock);
  const python = (await ask([uv, "python", "find", "--no-project", "--system", request]))
    ?.split("\n").filter(line => isAbsolute(line)).at(-1);
  if (!python || within(root, python) || within(scratch, python)) {
    throw new ApiError(409, `No installed Python matches ${JSON.stringify(request)}, which this project asks for, and none is downloaded`);
  }
  // Without site, so that no installed package runs. It tells one Python from the next at the same place.
  const pythonVersion = await ask([python, "-I", "-S", "-c", "import sys; print(sys.version)"]);
  if (!pythonVersion) throw new ApiError(409, "Could not run the installed Python");

  const selection = syncSelection(command);
  const requirements = await buildRequirements(root, directory, packages);
  const index = indexArguments(directory, packages);
  const setupEnv = {
    ...settings, PATH: path, UV_CACHE_DIR: store, UV_PROJECT_ENVIRONMENT: environment,
    UV_LINK_MODE: "clone", UV_COMPILE_BYTECODE: "0",
    GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "",
  };
  const sync = (...flags: string[]): Command => [uv, "sync", "--frozen", ...flags, "--python", python, ...selection];
  const key = createHash("sha256").update(JSON.stringify(["uv", 1, process.platform, process.arch, release(),
    relative(root, directory), identity(uv), version, identity(python), pythonVersion, Object.entries(stableEnv).sort(),
    selection, manifest.tool?.uv?.["default-groups"], requirements]))
    .update(readFileSync(lockPath)).digest("hex");

  return {
    command: "uv sync --frozen",
    env: setupEnv,
    /** With network: wheels alone, and no code of the project or of a package runs. */
    fetch: [
      // Before the locked packages, and each into a folder of its own, which nothing ever runs.
      ...requirements.map((set, number) => ({
        cwd: empty,
        command: [uv, "pip", "install", "--python", python, "--target", join(scratch, "uv-build", String(number)),
          "--only-binary", ":all:", ...index, "--", ...set] as Command,
      })),
      { cwd: directory, command: sync("--no-install-project", "--no-install-workspace", "--no-install-local", "--no-build") },
    ],
    /** Without network: the project's own code is built and installed. */
    finish: [{ cwd: directory, command: sync("--offline", ...index) }],
    testEnv: {
      ...settings, PATH: [join(environment, "bin"), path].join(delimiter), VIRTUAL_ENV: environment,
      UV_PROJECT_ENVIRONMENT: environment, UV_CACHE_DIR: store, UV_OFFLINE: "1", UV_NO_SYNC: "1",
    },
    store: { base: scratch, name: storeName },
    /** Makes the downloaded store ready to be kept. Call it before any code of the project runs. */
    seal: () => relativeLinks(store),
    key: () => key,
  };
}

export const pythonLacks = {
  uv: "uv is not installed on this computer, so the packages in uv.lock were not installed.",
  lockfile: "This Python project has no uv.lock, the only Python lockfile that gets installed here, so its packages were not installed.",
};
export const missingPythonPackage =
  /ModuleNotFoundError|No module named |\b(?:uv|pytest|python3?): (?:command )?not found|command not found: (?:uv|pytest|python)/;

/** What keeps a Python project with dependencies from getting its packages here. Nothing for other folders. */
export async function pythonLack(root: string, directory: string, sha: string, stableEnv: NodeJS.ProcessEnv) {
  const names = ["pyproject.toml", "uv.lock", "requirements.txt", "Pipfile"];
  const fromRoot = (name: string) => join(relative(root, directory), name);
  const found = await committed(root, sha, names.map(fromRoot));
  const [pyproject, uvLock, requirements, pipfile] = names.map(name => found.has(fromRoot(name)));
  if (pyproject && uvLock) {
    return Bun.which("uv", { PATH: outsidePath(root, stableEnv.PATH) }) ? undefined : pythonLacks.uv;
  }
  if (requirements || pipfile) return pythonLacks.lockfile;
  if (!pyproject) return;
  const manifest = await readToml(root, join(directory, "pyproject.toml")).catch((): Table => ({}));
  const some = (value: unknown) => !!value && Object.keys(value).length > 0;
  if (some(manifest.project?.dependencies) || some(manifest.project?.["optional-dependencies"]) ||
      some(manifest["dependency-groups"]) || some(manifest.tool?.poetry?.dependencies)) return pythonLacks.lockfile;
}

const testGroups = ["test", "tests", "testing", "dev", "ci"];

/** How the recipe starts pytest: through uv with its group or extra, if a plain sync would leave it out. */
export function pytestPrefix(pyproject: string) {
  let manifest: Table;
  try {
    manifest = Bun.TOML.parse(pyproject) as Table;
  } catch {
    return "";
  }
  const groups: Table = manifest["dependency-groups"] ?? {};
  const declared = (list: unknown, seen = new Set<string>()): boolean => Array.isArray(list) && list.some(entry => {
    if (typeof entry === "string") return /^pytest/i.test(entry.trim());
    const included = entry?.["include-group"];
    if (typeof included !== "string" || seen.has(included)) return false;
    seen.add(included);
    return declared(groups[included], seen);
  });
  const defaults: unknown = manifest.tool?.uv?.["default-groups"] ?? ["dev"];
  if (declared(manifest.project?.dependencies) || declared(manifest.tool?.uv?.["dev-dependencies"]) ||
      (defaults === "all" ? Object.keys(groups) : Array.isArray(defaults) ? defaults : []).some(name => declared(groups[name]))) return "";
  // Only these names go into a prompt. What else the project calls a group is its own text.
  const group = testGroups.find(name => declared(groups[name]));
  if (group) return `uv run --group ${group} `;
  const extra = testGroups.find(name => declared(manifest.project?.["optional-dependencies"]?.[name]));
  return extra ? `uv run --extra ${extra} ` : "";
}

/** What the coordinator is told about a project whose packages the server installs. */
export async function pythonGuidance(root: string) {
  const [uvLock, pyproject, ...javascript] = await Promise.all(
    ["uv.lock", "pyproject.toml", "bun.lock", "bun.lockb", "package-lock.json", "pnpm-lock.yaml"].map(name =>
      lstat(join(root, name)).then(info => info.isFile(), () => false)));
  // With a lockfile of a JavaScript package manager, that one is installed.
  if (!uvLock || !pyproject || javascript.some(Boolean) || !Bun.which("uv")) return;
  return "This project has a uv.lock. Every check and run_tests installs the packages of uv.lock first, with the " +
    "default dependency groups and those the test command names, and runs the command with that environment first in " +
    "its path. So put no install or uv sync into the test command, and don't ask the person to install packages.";
}
