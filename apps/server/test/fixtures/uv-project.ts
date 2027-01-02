/**
 * A small uv project and a package index on localhost with hand-built wheels, so that real uv installs it without the
 * internet. Code of the project and of its packages records whether the network was open when it ran.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function writeFiles(root: string, files: Record<string, string>, mode?: number) {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content, { mode });
  }
}

// An off-host address for documentation, which nothing answers. The sandbox refuses the attempt at once.
const record = `
import errno, os, socket
def record(who):
    probe = socket.socket()
    probe.setblocking(False)
    state = "closed" if probe.connect_ex(("192.0.2.1", 9)) == errno.EPERM else "open"
    probe.close()
    with open(os.path.join(os.environ.get("TMPDIR", "/tmp"), "probe.log"), "a") as log:
        log.write("PROBE " + who + " network=" + state + "\\n")
`;

const editableWheel = (name: string, module: string, who: string, extra = "") => `
import os, zipfile
${record}
def build_editable(wheel_directory, config_settings=None, metadata_directory=None):
    record(${JSON.stringify(who)})
${extra}
    info = "${module}-0.1.dist-info/"
    files = {
        "_${module}.pth": os.path.abspath("src") + "\\n",
        info + "METADATA": "Metadata-Version: 2.1\\nName: ${name}\\nVersion: 0.1\\n",
        info + "WHEEL": "Wheel-Version: 1.0\\nGenerator: ygg\\nRoot-Is-Purelib: true\\nTag: py3-none-any\\n",
    }
    wheel = "${module}-0.1-py3-none-any.whl"
    with zipfile.ZipFile(os.path.join(wheel_directory, wheel), "w") as target:
        for path, content in files.items():
            target.writestr(path, content)
        target.writestr(info + "RECORD", "".join(path + ",,\\n" for path in [*files, info + "RECORD"]))
    return wheel
`;

// Project code that writes into uv's cache, as a build or a test could, and fails if an earlier one's file is there.
const poison = `
    marker = os.path.join(os.environ["UV_CACHE_DIR"], "written-by-project-code")
    if os.path.exists(marker):
        raise RuntimeError("the store holds what project code wrote")
    open(marker, "w").close()`;

// Stands for pytest: runs each test_ function under tests/ and writes a JUnit report with their files.
const pytest = `
import importlib.util, pathlib, sys, traceback
from xml.sax.saxutils import escape, quoteattr
def main():
    report = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--junitxml=")), None)
    cases, failed = [], 0
    for file in sorted(pathlib.Path("tests").glob("test_*.py")):
        spec = importlib.util.spec_from_file_location(file.stem, file)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        for name, test in list(vars(module).items()):
            if not name.startswith("test_") or not callable(test):
                continue
            body = ""
            try:
                test()
            except Exception:
                failed += 1
                text = traceback.format_exc()
                print(text)
                body = "<failure message=%s>%s</failure>" % (quoteattr(text[-300:]), escape(text))
            cases.append('<testcase classname="tests.%s" name="%s" file="%s">%s</testcase>'
                         % (file.stem, name, file.as_posix(), body))
    if report:
        pathlib.Path(report).write_text('<testsuite name="pytest" tests="%d">%s</testsuite>' % (len(cases), "".join(cases)))
    print("LOCKED PYTEST %d" % len(cases))
    sys.exit(1 if failed else 0)
`;

async function wheel(temp: string, name: string, files: Record<string, string>, entryPoints?: string) {
  const module = name.replaceAll("-", "_");
  const info = `${module}-1.0.dist-info`;
  const source = join(temp, "wheels", module);
  const content = {
    ...files,
    [`${info}/METADATA`]: `Metadata-Version: 2.1\nName: ${name}\nVersion: 1.0\n`,
    [`${info}/WHEEL`]: "Wheel-Version: 1.0\nGenerator: ygg\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
    ...(entryPoints && { [`${info}/entry_points.txt`]: entryPoints }),
  };
  await writeFiles(source, { ...content, [`${info}/RECORD`]: [...Object.keys(content), `${info}/RECORD`].map(path => `${path},,\n`).join("") });
  const filename = `${module}-1.0-py3-none-any.whl`;
  const out = join(temp, filename);
  if (Bun.spawnSync(["/usr/bin/zip", "-qrXD", out, "."], { cwd: source }).exitCode !== 0) throw new Error("zip failed");
  return [name, { filename, bytes: await readFile(out) }] as const;
}

async function sourceDistribution(temp: string, name: string) {
  const folder = `${name}-1.0`;
  const source = join(temp, "sources");
  await writeFiles(join(source, folder), {
    "PKG-INFO": `Metadata-Version: 2.2\nName: ${name}\nVersion: 1.0\n`,
    "pyproject.toml": `[project]\nname = "${name}"\nversion = "1.0"\n`,
    // Building it would run this.
    "setup.py": `${record}\nrecord("source distribution")\n`,
  });
  const filename = `${folder}.tar.gz`;
  const out = join(temp, filename);
  const packed = Bun.spawnSync(["/usr/bin/tar", "-czf", out, folder], { cwd: source, env: { COPYFILE_DISABLE: "1" } });
  if (packed.exitCode !== 0) throw new Error("tar failed");
  return [name, { filename, bytes: await readFile(out) }] as const;
}

export async function packageIndex(temp: string) {
  const packages = new Map([
    await wheel(temp, "ygg-dep", {
      "ygg_dep/__init__.py": 'VALUE = "dep"\n',
      "ygg_dep_probe.py": record,
      // Runs at each start of an interpreter that has this package.
      "ygg_dep.pth": 'import ygg_dep_probe; ygg_dep_probe.record("installed package")\n',
    }),
    await wheel(temp, "ygg-extra", { "ygg_extra/__init__.py": "" }),
    await wheel(temp, "pytest", { "pytest/__init__.py": pytest }, "[console_scripts]\npytest = pytest:main\n"),
    await wheel(temp, "ygg-backend", { "ygg_backend.py": editableWheel("demo", "demo", "build backend", poison) }),
    await sourceDistribution(temp, "ygg-source"),
  ]);
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      requests++;
      const path = new URL(request.url).pathname;
      const simple = /^\/simple\/([^/]+)\/$/.exec(path);
      const entry = simple && packages.get(simple[1]);
      if (entry) {
        const hash = createHash("sha256").update(entry.bytes).digest("hex");
        return new Response(`<!DOCTYPE html><a href="/files/${entry.filename}#sha256=${hash}">${entry.filename}</a>`,
          { headers: { "content-type": "text/html" } });
      }
      const file = [...packages.values()].find(item => path === `/files/${item.filename}`);
      return file ? new Response(new Uint8Array(file.bytes)) : new Response("missing", { status: 404 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}/simple`, requests: () => requests, stop: () => server.stop(true) };
}

/** The project's files without its lockfile. `plugin` is a local package whose build backend is in the project. */
export const uvProject = (index: string): Record<string, string> => ({
  "pyproject.toml": `[project]
name = "demo"
version = "0.1"
requires-python = ">=3.11"
dependencies = ["ygg-dep", "plugin"]

[build-system]
requires = ["ygg-backend"]
build-backend = "ygg_backend"

[dependency-groups]
dev = ["pytest"]
extras = ["ygg-extra"]

[tool.uv]
# Starting Python on the installed packages while the network is open would run their code.
compile-bytecode = true

[tool.uv.sources]
plugin = { path = "plugin", editable = true }

[[tool.uv.index]]
url = "${index}"
default = true
`,
  "src/demo/__init__.py": "VALUE = 1\n",
  "plugin/pyproject.toml": `[project]
name = "plugin"
version = "0.1"

[build-system]
requires = []
backend-path = ["."]
build-backend = "backend"
`,
  "plugin/backend.py": editableWheel("plugin", "plugin", "local backend"),
  "plugin/src/plugin/__init__.py": "VALUE = 2\n",
  "tests/test_demo.py": `import os, sys
import demo, plugin, ygg_dep

def test_packages():
    assert (demo.VALUE, plugin.VALUE, ygg_dep.VALUE) == (1, 2, "dep")

def test_environment():
    assert sys.prefix == os.environ["VIRTUAL_ENV"], sys.prefix
`,
  // Tries to have uv or the server run the project's files while the network is open.
  ".python-version": "evil-python\n",
  ".gitignore": "__pycache__/\n",
});

export const evilScripts = (() => {
  const script = '#!/bin/sh\necho "PROBE committed file ran" >> "${TMPDIR:-/tmp}/probe.log"\nexit 1\n';
  return { "evil-python": script, ".venv/bin/python": script, ".venv/bin/python3": script, "uv": script, "python3": script };
})();

/** Locks a project against the index, without the person's uv settings and cache. */
export async function lock(root: string, index: string, cache: string) {
  const child = Bun.spawn([Bun.which("uv")!, "lock", "--no-config", "--default-index", index,
    "--python", Bun.which("python3")!], {
    cwd: root, stdout: "pipe", stderr: "pipe",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, UV_CACHE_DIR: cache, UV_PYTHON_DOWNLOADS: "never" },
  });
  const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (code !== 0) throw new Error(`uv lock failed: ${error}`);
}
