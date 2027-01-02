import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, gitLine } from "../src/board/git.js";
import { inspectProject, type InspectOptions } from "../src/m8/inspect.js";
import { killSandbox, sandboxedProcesses } from "../src/m8/sandbox-processes.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;
function sandboxTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run);
  else test(name, run, 30_000);
}

const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const identity = ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false"];
let dir: string, root: string, data: string, home: string;
const cleanup: (() => unknown)[] = [];

async function write(path: string, contents: string) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, contents);
  return path;
}

beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-inspect-")));
  [root, data, home] = ["project", "data", "home"].map(name => join(dir, name));
  await Promise.all([root, data, home].map(path => mkdir(path)));
  await git(root, "init", "--quiet", "--template=", "-b", "main");
  await write(join(root, "tracked.txt"), "main\n");
  await git(root, "add", "--all");
  await git(root, ...identity, "commit", "--quiet", "-m", "first");
});
afterAll(async () => {
  for (const stop of cleanup.reverse()) await stop();
  await rm(dir, { recursive: true, force: true });
});

const inspect = (command: string, options: InspectOptions = {}) => inspectProject(root, data, command, {
  accountHome: home, env: { PATH: process.env.PATH, HOME: home }, ...options,
});
/** Runs a script with this Bun inside the sandbox. */
const script = (source: string) => `${quote(process.execPath)} -e ${quote(source)}`;
const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};
/** Everything a command could have changed, except its own scratch. */
async function snapshot() {
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).filter(path => !path.startsWith(join(data, "worker-temp"))).sort();
  return Promise.all(files.map(async path => [path, await readFile(path, "base64")]));
}

sandboxTest("wildcards and braces find files, and a pattern without a match stays as written", async () => {
  await Promise.all(["one", "two"].map(name => write(join(root, "globbed", `test_${name}.py`), "")));
  const result = await inspect("cd globbed && echo *.py test_{one,two}.py *.go && ls *_two*");
  expect(result.output).toBe("test_one.py test_two.py test_one.py test_two.py *.go\ntest_two.py\n");
  await rm(join(root, "globbed"), { recursive: true });
});

sandboxTest("reads files, history and a Task's candidate with pipes, variables and temporary files", async () => {
  const base = await gitLine(root, "rev-parse", "HEAD");
  const { path } = await createTaskWorktree(root, "inspect-task", base);
  await write(join(path, "added.txt"), "candidate\n");
  await git(path, "add", "--all");
  await git(path, ...identity, "commit", "--quiet", "-m", "candidate");
  const candidate = await gitLine(path, "rev-parse", "HEAD");
  const before = await snapshot();
  const result = await inspect(`
    n=${candidate}; b=$(git merge-base main $n)
    for f in $(git diff --name-only $b $n); do echo "changed $f"; git show $n:$f | tr a-z A-Z; done
    cat ${quote(join(path, "added.txt"))}
    git show $n:added.txt > "$TMPDIR/new" && diff tracked.txt "$TMPDIR/new" | grep '^>'
    cat <<END | sort -r
one $b
two
END
    git clone --quiet --shared . "$TMPDIR/trial" && cd "$TMPDIR/trial" && git merge --quiet $n && ls
    echo problem >&2`);
  expect(result).toEqual({ exitCode: 0, timedOut: false, truncated: false, output: [
    "changed added.txt", "CANDIDATE", "candidate", "> candidate", "two", `one ${base}`, "added.txt", "tracked.txt", "problem", "",
  ].join("\n") });
  expect(await snapshot()).toEqual(before);
  expect(await inspect("exit 3")).toMatchObject({ exitCode: 3, output: "" });
});

sandboxTest("cannot change the project, its Git directory, the home or other temporary files", async () => {
  await symlink(root, join(dir, "alias"));
  const before = await snapshot();
  const targets = [join(root, "tracked.txt"), join(root, "new.txt"), join(root, ".git/config"), join(root, ".git/hooks/post-commit"),
    join(home, ".zshrc"), join(data, "ygg.db"), join(dir, "alias/tracked.txt"), join(tmpdir(), "outside"), "/tmp/ygg-inspect-escape"];
  const { output } = await inspect(`
    for path in ${targets.map(quote).join(" ")}; do
      (echo evil > "$path") 2>/dev/null && echo "wrote $path"
      ln -sf "$path" "$TMPDIR/link"; (echo evil >> "$TMPDIR/link") 2>/dev/null && echo "wrote link $path"
      ln "$path" "$TMPDIR/hard" 2>/dev/null && echo "linked $path"
      mv "$TMPDIR/link" "$path" 2>/dev/null && echo "moved $path"
      mkdir "$path.d" 2>/dev/null && echo "made $path"
    done
    exec 3< tracked.txt; (echo evil > /dev/fd/3) 2>/dev/null && echo "wrote descriptor"
    /bin/rm -rf .git tracked.txt 2>/dev/null; mv tracked.txt moved 2>/dev/null; chmod 777 tracked.txt 2>/dev/null
    git -c user.name=a -c user.email=a@b.test commit --allow-empty -m evil 2>/dev/null && echo committed
    git update-ref refs/heads/evil HEAD 2>/dev/null && echo "updated ref"
    git config evil.key value 2>/dev/null && echo "wrote config"
    git worktree add "$TMPDIR/tree" 2>/dev/null && echo "added worktree"
    touch ~/in-scratch && echo done`);
  expect(output).toBe("done\n");
  expect(await snapshot()).toEqual(before);
  expect(await Bun.file("/tmp/ygg-inspect-escape").exists()).toBe(false);
});

sandboxTest("cannot reach the network, local servers or Unix sockets", async () => {
  const hits: string[] = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { hits.push("http"); return new Response("hit"); } });
  const unix = Bun.listen({ unix: join(dir, "s.sock"), socket: { open() { hits.push("unix"); }, data() {} } });
  cleanup.push(() => server.stop(true), () => unix.stop(true));
  await symlink(join(dir, "s.sock"), join(root, "socket-link"));
  const { output } = await inspect(script(`
    const net = require("node:net"), dgram = require("node:dgram");
    const connect = options => new Promise(done => {
      try { net.connect(options).on("connect", () => done("open")).on("error", () => done("denied")); } catch { done("denied"); }
    });
    const listen = target => new Promise(done => {
      try { net.createServer().on("error", () => done("denied")).listen(target, () => done("open")); } catch { done("denied"); }
    });
    const send = new Promise(done => {
      try {
        const socket = dgram.createSocket("udp4").on("error", () => done("denied"));
        socket.send("x", 9, "127.0.0.1", error => done(error ? "denied" : "open"));
      } catch { done("denied"); }
    });
    console.log(await Promise.all([
      connect({ host: "127.0.0.1", port: ${server.port} }), connect({ host: "192.0.2.1", port: 443 }),
      connect({ path: ${JSON.stringify(join(dir, "s.sock"))} }), connect({ path: "socket-link" }),
      listen({ host: "127.0.0.1", port: 0 }), listen(process.env.TMPDIR + "/own.sock"), send,
    ]).then(all => all.join(" ")));
    process.exit();`));
  await rm(join(root, "socket-link"));
  expect(output).toBe(`${Array(7).fill("denied").join(" ")}\n`);
  expect((await inspect(`curl -sS --max-time 2 http://127.0.0.1:${server.port}/ 2>/dev/null || echo failed`)).output).toBe("failed\n");
  expect(hits).toEqual([]);
});

sandboxTest("cannot read server data, credentials, agent sign-ins or anything else in the home and temporary folders", async () => {
  const secret = "private-value";
  const paths = await Promise.all([
    join(data, "ygg.db"), join(data, "secrets.json"), join(data, "acceptance/packages.json"), join(data, "coordinator-scratch/s/note"),
    ...[".ssh/id_fixture", ".aws/credentials", ".netrc", ".npmrc", ".docker/config.json", ".config/gh/hosts.yml", ".git-credentials",
      ".claude.json", ".claude/.credentials.json", ".codex/auth.json", ".gemini/oauth_creds.json", "Library/Keychains/login.keychain-db",
      ".zsh_history", "other-project/.env", ".local/share/uv/credentials/x.toml"].map(name => join(home, name)),
    join(tmpdir(), "someone-else"),
  ].map(path => write(path, secret)));
  const { output } = await inspect(`
    for path in ${paths.map(quote).join(" ")}; do
      cat "$path" "/System/Volumes/Data$path" "/.vol/$(stat -f %d/%i "$path" 2>/dev/null)" 2>/dev/null
      cat "$(dirname "$path")/$(basename "$path" | tr a-z A-Z)" 2>/dev/null
      ln -sf "$path" "$TMPDIR/link"; cat "$TMPDIR/link" 2>/dev/null
      ln "$path" "$TMPDIR/hard" 2>/dev/null; cat "$TMPDIR/hard" 2>/dev/null
      cp -c "$path" "$TMPDIR/clone" 2>/dev/null; cat "$TMPDIR/clone" 2>/dev/null
      ls "$(dirname "$path")" 2>/dev/null
      git diff --no-index /dev/null "$path" 2>/dev/null
    done
    stat ${quote(join(data, "ygg.db"))} >/dev/null 2>&1 && echo "server metadata"
    echo done`);
  expect(output).toBe("done\n");

  // The project itself can hold a login, for example as a folder of dotfiles.
  const linked = await write(join(root, "dotfiles/ssh/key"), secret);
  await rm(join(home, ".ssh"), { recursive: true });
  await symlink(join(root, "dotfiles/ssh"), join(home, ".ssh"));
  expect((await inspect(`cat ${quote(linked)} 2>/dev/null; echo done`)).output).toBe("done\n");
  await rm(join(root, "dotfiles"), { recursive: true });
  await expect(inspect("ls", { accountHome: join(root, "home") })).rejects.toThrow("contains the home folder");
});

sandboxTest("gets no secrets from its own environment or that of another process", async () => {
  const secret = "private-environment-value";
  const other = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20_000)"], { env: { FIXTURE_TOKEN: secret }, stdout: "ignore" });
  cleanup.push(() => other.kill());
  const source = (pid: number) => `
    const { dlopen, ptr } = require("bun:ffi");
    const { sysctl } = dlopen("/usr/lib/libSystem.B.dylib", { sysctl: { args: ["ptr", "u32", "ptr", "ptr", "ptr", "usize"], returns: "i32" } }).symbols;
    const found = [49, 38].map(name => {
      const buffer = Buffer.alloc(1 << 20), size = new BigUint64Array([1n << 20n]);
      const status = sysctl(ptr(new Int32Array([1, name, ${pid}])), 3, ptr(buffer), ptr(size), null, 0);
      return status + ":" + buffer.includes("${secret.slice(0, 7)}" + "${secret.slice(7)}");
    });
    console.log(found.join(" "));`;
  await Bun.sleep(300);
  // The same read works outside, so the sandbox is what stops it.
  const outside = Bun.spawnSync([process.execPath, "-e", source(other.pid)]);
  expect(outside.stdout.toString()).toBe("0:true 0:true\n");
  expect((await inspect(script(source(other.pid)))).output).toBe("-1:false -1:false\n");
  const { output } = await inspect("env; ps eww -A 2>/dev/null; echo done", {
    env: { PATH: process.env.PATH, HOME: home, ANTHROPIC_API_KEY: secret, FIXTURE_TOKEN: secret, GIT_DIR: "/elsewhere" },
  });
  expect(output).not.toContain(secret);
  expect(output).not.toContain("GIT_DIR");
  expect(output).toEndWith("done\n");
});

sandboxTest("cannot signal other processes or start anything outside the sandbox", async () => {
  const marker = `ygg-inspect-victim-${process.pid}`;
  const victim = Bun.spawn(["/bin/sh", "-c", `sleep 20; : ${marker}`]);
  cleanup.push(() => victim.kill());
  const label = `yggdrasill.test.${process.pid}`;
  const plist = `<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>RunAtLoad</key><true/>` +
    `<key>ProgramArguments</key><array><string>/usr/bin/touch</string><string>${join(dir, "escaped")}</string></array></dict></plist>`;
  const { output } = await inspect(`
    for signal in 0 TERM KILL; do kill -$signal ${victim.pid} 2>/dev/null && echo "signalled $signal"; done
    pkill -f ${marker} 2>/dev/null && echo "matched"
    kill -KILL -${process.pid} ${process.pid} 2>/dev/null && echo "server"
    sleep 20 & kill $! && echo "own child"
    echo ${quote(plist)} > "$TMPDIR/job.plist"
    launchctl submit -l ${label} -- /usr/bin/touch ${quote(join(dir, "escaped"))} >/dev/null 2>&1 && echo submitted
    launchctl bootstrap gui/$(id -u) "$TMPDIR/job.plist" >/dev/null 2>&1 && echo bootstrapped
    launchctl load "$TMPDIR/job.plist" >/dev/null 2>&1
    osascript -e 'return 1' >/dev/null 2>&1 && echo osascript
    cp /usr/bin/osascript "$TMPDIR/copy" && "$TMPDIR/copy" -e 'tell application "Finder" to get name of startup disk' >/dev/null 2>&1 && echo "Apple event"
    security find-generic-password -a fixture >/dev/null 2>&1 && echo keychain
    security list-keychains >/dev/null 2>&1 && echo keychains
    for tool in sudo crontab at ps; do command $tool -l </dev/null >/dev/null 2>&1 && echo "setuid $tool"; done
    sandbox-exec -p '(version 1)(allow default)' /bin/echo nested 2>/dev/null
    echo done`);
  expect(output).toBe("own child\ndone\n");
  expect(alive(victim.pid)).toBe(true);
  await Bun.sleep(200);
  expect(await Bun.file(join(dir, "escaped")).exists()).toBe(false);
});

const detach = (body: string) => script(`
  const child = require("node:child_process").spawn("/bin/sh", ["-c", ${JSON.stringify(body)}], { detached: true, stdio: "ignore", env: {} });
  child.unref(); console.log(child.pid); process.exit();`);

sandboxTest("nothing survives the end of the command or its time limit", async () => {
  // A new session without a parent, an environment or an open pipe is invisible to a process tree.
  const finished = await inspect(`${detach("sleep 60")}; (sleep 60 &); sleep 60 & echo $!`);
  const pids = finished.output.trim().split("\n").map(Number);
  expect(pids).toHaveLength(2);
  expect(finished).toMatchObject({ exitCode: 0, timedOut: false });
  expect(pids.filter(alive)).toEqual([]);

  const started = performance.now();
  const late = await inspect(`trap '' TERM INT HUP; ${detach("trap '' TERM; sleep 60; sleep 60")}; echo $$; while :; do sleep 60; done`, { timeoutMs: 1500 });
  expect(performance.now() - started).toBeLessThan(10_000);
  expect(late).toMatchObject({ exitCode: null, timedOut: true });
  const latePids = late.output.trim().split("\n").map(Number);
  expect(latePids).toHaveLength(2);
  expect(latePids.filter(alive)).toEqual([]);
});

sandboxTest("a chain of processes that keeps replacing itself is stopped too", async () => {
  const hop = join(root, "hop.sh");
  await write(hop, '#!/bin/sh\n/bin/sh "$0" "$1" >/dev/null 2>&1 &\n');
  await chmod(hop, 0o755);
  const result = await inspect(`/bin/sh ${quote(hop)} ygg-hop-${process.pid} & sleep 60`, { timeoutMs: 1000 });
  await rm(hop);
  expect(result.timedOut).toBe(true);
  await Bun.sleep(100);
  expect(Bun.spawnSync(["/usr/bin/pgrep", "-f", `ygg-hop-${process.pid}`]).stdout.toString()).toBe("");
});

sandboxTest("long output is cut and said to be, and stopping the server ends a running command", async () => {
  const cut = await inspect("yes long", { outputLimit: 1000 });
  expect(cut).toMatchObject({ truncated: true, timedOut: false, exitCode: null });
  expect(cut.output).toHaveLength(1000);
  const controller = new AbortController();
  const running = inspect("sleep 60", { signal: controller.signal });
  setTimeout(() => controller.abort(new Error("stopping")), 400);
  await expect(running).rejects.toThrow("stopping");
});

sandboxTest("the temporary folder is removed even if the command locked it", async () => {
  const { output } = await inspect(`
    mkdir -p "$TMPDIR/a/b" && touch "$TMPDIR/a/b/c"
    chflags uchg "$TMPDIR/a/b/c" 2>/dev/null && echo flagged
    chmod +a "everyone deny delete" "$TMPDIR/a/b/c" 2>/dev/null && echo acl
    /bin/rm -f "$TMPDIR/.ygg-owner" 2>/dev/null && echo unmarked
    chmod 000 "$TMPDIR/a/b" "$TMPDIR/a"; echo "$TMPDIR"`);
  expect(output.trim().split("\n")).toHaveLength(1);
  expect((await readdir(tmpdir())).filter(name => /^ygg-[0-9a-f]{8}-/.test(name))).toEqual([]);
  expect(await readdir(join(data, "worker-temp"))).toEqual([]);
});

sandboxTest("a sandbox that isn't running has no processes", async () => {
  expect(sandboxedProcesses("absent")).toEqual([]);
  expect(await killSandbox("absent")).toBe(true);
});

sandboxTest("reads this project's worker checkouts outside it, and not another project's", async () => {
  const other = join(dir, "other-project");
  await mkdir(other);
  await git(other, "init", "--quiet", "--template=", "-b", "main");
  await write(join(other, "secret.txt"), "other\n");
  await git(other, "add", "--all");
  await git(other, ...identity, "commit", "--quiet", "-m", "first");
  const own = (await createTaskWorktree(root, "inspect-own", await gitLine(root, "rev-parse", "HEAD"))).path;
  const foreign = (await createTaskWorktree(other, "inspect-foreign", await gitLine(other, "rev-parse", "HEAD"))).path;
  await write(join(own, "wip.txt"), "in progress\n");
  expect(await inspect(`cat ${quote(join(own, "wip.txt"))}`)).toMatchObject({ exitCode: 0, output: "in progress\n" });
  const denied = await inspect(`cat ${quote(join(foreign, "secret.txt"))}`);
  expect(denied.exitCode).not.toBe(0);
  expect(denied.output).toContain("not permitted");
});
