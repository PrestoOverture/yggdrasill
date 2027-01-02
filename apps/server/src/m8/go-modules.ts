/** The dependencies of a Go module, for the setup phase of a confined check. */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { git, gitFields } from "../board/git.js";

const storeName = "go-mod";

/**
 * Applies to a folder with a committed go.mod and go.sum. Vendored modules need no download. The modules go to scratch
 * storage, so neither the person's module cache nor what is in it matters.
 */
export async function goModules(root: string, directory: string, sha: string, scratch: string, stableEnv: NodeJS.ProcessEnv) {
  const fromRoot = (name: string) => join(relative(root, directory), name);
  const names = ["go.mod", "go.sum", "vendor/modules.txt"].map(fromRoot);
  // A go.work above adds modules that go.mod and go.sum here don't pin.
  const workspaces = [directory];
  while (workspaces[0] !== root && dirname(workspaces[0]) !== workspaces[0]) workspaces.unshift(dirname(workspaces[0]));
  const entries = gitFields(await git(root, "--literal-pathspecs", "ls-tree", "-z", "--full-tree", sha, "--", ...names,
    ...workspaces.map(folder => join(relative(root, folder), "go.work"))));
  const committed = new Set(entries.filter(entry => /^100(?:644|755) blob /.test(entry))
    .map(entry => entry.slice(entry.indexOf("\t") + 1)));
  const [mod, sum, vendor] = names.map(name => committed.has(name));
  if (!mod || !sum || vendor) return;
  const executable = Bun.which("go", { PATH: stableEnv.PATH, cwd: directory });
  if (!executable) return;

  const cache = join(scratch, storeName);
  const env = {
    GOPATH: join(scratch, "go"), GOMODCACHE: cache,
    // Without it the module cache is read-only and the scratch can't be removed. It also replaces the person's flags.
    GOFLAGS: "-modcacherw",
  };
  return {
    command: ["go", "mod", "download"] as const,
    // No credentials: neither netrc nor a Git helper, and nothing asks.
    setupEnv: {
      ...env, GOAUTH: "off", GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "",
    },
    testEnv: { ...env, GOPROXY: "off" },
    store: { base: scratch, name: storeName },
    /** What the downloaded modules depend on. None where something that isn't covered takes part. */
    key(): string | undefined {
      if (entries.some(entry => entry.endsWith("go.work"))) return;
      const binary = realpathSync(executable);
      const info = lstatSync(binary, { bigint: true });
      const hash = createHash("sha256");
      hash.update(JSON.stringify(["go", 1, process.platform, process.arch, relative(root, directory), binary,
        info.ino.toString(), info.ctimeNs.toString(), Object.entries(stableEnv).sort()]));
      for (const name of ["go.mod", "go.sum"]) {
        hash.update(createHash("sha256").update(readFileSync(join(directory, name))).digest());
      }
      return hash.digest("hex");
    },
  };
}
