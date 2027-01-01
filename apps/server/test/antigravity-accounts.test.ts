import { expect, spyOn, test } from "bun:test";
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProfileSignIn, PublicProfile } from "@ygg/protocol";
import * as folders from "../src/agents/antigravity-folders.js";
import { linkAntigravitySignIn, openAntigravityFolder } from "../src/agents/antigravity-folders.js";
import { loadAgentRegistry } from "../src/agents/registry.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { coordinatorProfiles } from "../src/mcp/task-tools.js";
import { createMcpService } from "../src/mcp/server.js";
import { confine, confineProfileCheck, type AntigravityState } from "../src/m8/confinement.js";
import { inspectProject } from "../src/m8/inspect.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { signInTimeoutMs } from "../src/profiles/accounts.js";
import { signInAnswer, signInLink } from "../src/profiles/sign-in-link.js";
import { createProfiles } from "../src/profiles/store.js";
import { createSessionManager } from "../src/sessions/manager.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const sandboxTest = process.platform === "darwin" && process.env.YGG_CONFINED !== "1" ? test : test.skip;
const model = "gemini-4-neon";
const redirect = "https://antigravity.google/oauth-callback";
const signInFile = "antigravity-cli/antigravity-oauth-token";

test("only Google's sign-in page with the expected return address is a link", () => {
  const query = new URLSearchParams({ redirect_uri: redirect, response_type: "code", state: "abc", client_id: "x" });
  const link = `https://accounts.google.com/o/oauth2/auth?${query}`;
  expect(signInLink(`  ${link}\r`)).toEqual({ url: link, state: "abc" });
  expect(signInLink("Open this link in a browser to log in with Google:")).toBeUndefined();
  expect(signInLink("See https://example.com/help")).toBeUndefined();
  const changed = (name: string, value?: string) => {
    const next = new URLSearchParams(query);
    if (value === undefined) next.delete(name);
    else next.append(name, value);
    return `https://accounts.google.com/o/oauth2/auth?${next}`;
  };
  for (const other of [
    link.replace("https:", "http:"), link.replace("accounts.google.com", "accounts.google.com.example.test"),
    link.replace("accounts.google.com", "person@accounts.google.com"), link.replace("/o/oauth2/auth", "/o/other"),
    link.replace("/o/oauth2/auth", "/o/oauth2/auth/../x"), `${link}#part`, `${link}&padding=${"a".repeat(5000)}`,
    changed("state", "second"), changed("redirect_uri", "https://example.test/"), changed("response_type", "token"),
    link.replace(encodeURIComponent(redirect), encodeURIComponent(`${redirect}/x`)), link.replace("state=abc", "state="),
  ]) expect(signInLink(other), other.slice(0, 120)).toBe("refused");
});

test("an answer is a code, or the address of this sign-in's own page", () => {
  const address = `${redirect}?state=abc&code=4%2F0Afixture&scope=email`;
  expect(signInAnswer("abc", " 4/0AfixtureCode_-. \n")).toBe("4/0AfixtureCode_-.");
  expect(signInAnswer("abc", address)).toBe(address);
  for (const other of [
    "", "short", "two words here", "code-one\ncode-two", "-".repeat(5000), "x;rm -rf /tmp",
    address.replace("state=abc", "state=other"), `${address}&state=abc`, `${redirect}?state=abc`,
    address.replace("antigravity.google", "example.test"), `${address}#x`, address.replace("https:", "http:"),
  ]) expect(signInAnswer("abc", other), other.slice(0, 80)).toBeUndefined();
  expect(signInTimeoutMs).toBe(15 * 60_000);
});

async function until<T>(read: () => Promise<T | false | undefined> | T | false | undefined, ms = 10_000): Promise<T> {
  const deadline = performance.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (performance.now() > deadline) throw new Error("Timed out");
    await Bun.sleep(10);
  }
}

const gone = (pid: number) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

async function setup(options: { signInTimeoutMs?: number; checkTimeoutMs?: number } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-accounts-")));
  const root = join(dir, "project");
  const home = join(dir, "home");
  const logs = join(home, ".npm/_logs");
  const trace = join(logs, "agy.jsonl");
  const dataDir = join(dir, "data");
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(logs, { recursive: true }), mkdir(join(home, ".gemini/config"), { recursive: true })]);
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await writeFile(join(root, "tracked.txt"), "original\n");
  await gitLine(root, "add", "--", "tracked.txt");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--quiet", "--no-gpg-sign", "-m", "Initial");
  const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
  await writeFile(join(dataDir, "agents.json"), JSON.stringify([{
    id: "antigravity", command: process.execPath, args: [fixture, "--antigravity", "--models", "--no-options", "--config-modes"],
  }]));
  const env: NodeJS.ProcessEnv = {
    ...testAgentEnvironment, TMPDIR: process.env.TMPDIR, HOME: home, FAKE_AGY_TRACE: trace,
  };
  const output: string[] = [];
  const spies = (["log", "warn", "error"] as const)
    .map(key => spyOn(console, key).mockImplementation((...args) => { output.push(args.map(String).join(" ")); }));

  function boot() {
    const store = openStore(join(dataDir, "ygg.db"));
    const { project } = store.addProject(root, commonDir);
    const app = startServer({ store, dataDir, port: 0, agentEnvironment: env, branchLookMs: 0, directoryPicker: null, ...options });
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await fetch(new URL(path, app.server.url), {
        method, headers: { Authorization: `Bearer ${app.token}`, ...headers },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined, headers: response.headers };
    };
    return { store, project, app, call };
  }
  const commonDir = (await openRepository(root)).commonDir;
  let running = boot();

  const traces = async () => (await readFile(trace, "utf8").catch(() => "")).trim().split("\n").filter(Boolean)
    .map(line => JSON.parse(line));
  const h = {
    dir, root, home, dataDir, env, output, traces,
    get store() { return running.store; },
    get project() { return running.project; },
    get app() { return running.app; },
    call: (...args: Parameters<ReturnType<typeof boot>["call"]>) => running.call(...args),
    accounts: join(dataDir, "antigravity/accounts"),
    async account(name: string) {
      const { status, body } = await h.call("POST", "/api/profiles", { name, agentId: "antigravity", env: [], ownSignIn: true });
      expect(status).toBe(201);
      return (body as PublicProfile).id;
    },
    profile: async (id: string) => (await h.call("GET", `/api/profiles/${id}`)).body as PublicProfile,
    async signInStart(id: string) {
      const { status, body } = await h.call("POST", `/api/profiles/${id}/sign-in`);
      expect(status, JSON.stringify(body)).toBe(200);
      return body as ProfileSignIn;
    },
    answer: async (id: string, signIn: ProfileSignIn, code: string) =>
      h.call("POST", `/api/profiles/${id}/sign-in/code`, { signInId: (signIn as { signInId: string }).signInId, code }),
    async signIn(id: string) {
      const { body } = await h.answer(id, await h.signInStart(id), "fake-good-code");
      expect(body.state).toBe("succeeded");
    },
    /** The sign-in processes the fake agent reported. */
    logins: async () => (await traces()).filter(entry => entry.method === "login"),
    async restart() {
      await running.app.server.stop(true);
      running.store.close();
      running = boot();
    },
    async close() {
      for (const spy of spies) spy.mockRestore();
      await running.app.server.stop(true);
      running.store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
  return h;
}

sandboxTest("signing in: link, code, a check with models, and neither link nor code is kept", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    expect(await h.profile(id)).toMatchObject({ ownSignIn: true, signedIn: false });
    const unchecked = (await h.call("POST", `/api/profiles/${id}/check`)).body;
    expect(unchecked).toMatchObject({ auth: "unauthenticated", loginHint: expect.stringContaining("in Settings") });
    expect(await h.traces()).toEqual([]);
    expect((await h.call("GET", `/api/profiles/${id}/sign-in`)).body).toEqual({ state: "idle" });

    // The same token and Origin checks as every request.
    const url = new URL(`/api/profiles/${id}/sign-in`, h.app.server.url);
    expect((await fetch(url, { method: "POST" })).status).toBe(401);
    expect((await h.call("POST", url.pathname, undefined, { Origin: "https://example.test" })).status).toBe(403);

    const [first, second] = await Promise.all([h.signInStart(id), h.signInStart(id)]);
    expect(second).toEqual(first);
    expect(first.state).toBe("waiting");
    const link = (first as { url: string }).url;
    expect(new URL(link).host).toBe("accounts.google.com");
    const shown = await h.call("GET", `/api/profiles/${id}/sign-in`);
    expect(shown.body).toEqual(first);
    expect(shown.headers.get("Cache-Control")).toBe("no-store");

    for (const code of ["two words", "short", `${redirect}?state=wrong&code=fake-good-code`]) {
      expect(await h.answer(id, first, code)).toMatchObject({ status: 400, body: { code: "sign_in_code_invalid" } });
    }
    expect(await h.answer(id, { ...first, signInId: crypto.randomUUID() } as ProfileSignIn, "fake-good-code"))
      .toMatchObject({ status: 409, body: { code: "sign_in_not_waiting" } });

    const [login] = await h.logins();
    const address = `${redirect}?state=${login.state}&code=fake-good-code-SECRET`;
    expect((await h.answer(id, first, address)).body).toEqual({ state: "succeeded", signInId: (first as { signInId: string }).signInId });
    expect(await h.profile(id)).toMatchObject({ signedIn: true });
    const { checks } = (await h.call("GET", "/api/profiles/checks")).body;
    expect(checks).toMatchObject([{ profileId: id, auth: "authenticated", models: expect.arrayContaining([expect.objectContaining({ id: model })]) }]);
    expect(await h.call("POST", url.pathname)).toMatchObject({ status: 409, body: { code: "already_signed_in" } });
    // An edit keeps the sign-in, and no profile gets or loses one later.
    const renamed = await h.call("PATCH", `/api/profiles/${id}`, { name: "Renamed", ownSignIn: false, signedIn: false });
    expect(renamed.body).toMatchObject({ name: "Renamed", ownSignIn: true, signedIn: true });
    expect((await h.call("PATCH", `/api/profiles/${id}`, { agentId: "claude" })).status).toBe(400);
    expect((await h.call("POST", "/api/profiles", { name: "x", agentId: "claude", env: [], ownSignIn: true })))
      .toMatchObject({ status: 400, body: { code: "sign_in_unsupported" } });

    // agy ran on the account's private folder, with file storage, no browser and no Keychain.
    expect(login.home).toBe(join(h.accounts, id));
    expect((await stat(login.home)).mode & 0o777).toBe(0o700);
    expect(login).toMatchObject({ fileStorage: true, browser: "/usr/bin/false", reach: { keychainTool: "denied" } });
    expect(login.args).toContain("--login");
    expect(login.args.join(" ")).not.toContain("SECRET");
    await until(() => gone(login.pid));

    const database = (await Promise.all(["ygg.db", "ygg.db-wal"].map(file =>
      readFile(join(h.dataDir, file), "latin1").catch(() => "")))).join();
    const kept = [database, h.output.join("\n"), JSON.stringify([h.store.replayEvents(), checks, await h.profile(id)])].join();
    expect(kept).not.toMatch(/SECRET|fixture-state|oauth2\/auth|fixture-person|opaque-login-data/);
  } finally {
    await h.close();
  }
}, 30000);

sandboxTest("every way a sign-in can fail or stop leaves no process, and it can start again", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    const last = async () => (await h.logins()).at(-1)!;
    async function ended() {
      const login = await last();
      await until(() => gone(login.pid) && (!login.child || gone(login.child)));
      expect(await h.profile(id)).toMatchObject({ signedIn: false });
    }

    h.env.FAKE_AGY_LOGIN = "child";
    const wrong = await h.signInStart(id);
    const refused = (await h.answer(id, wrong, "a-wrong-code-SECRET")).body;
    expect(refused).toMatchObject({ state: "failed", reason: "code_rejected" });
    expect(JSON.stringify([refused, h.output])).not.toContain("SECRET");
    expect((await last()).child).toBeNumber();
    await ended();

    const cancelled = await h.signInStart(id);
    expect((cancelled as { signInId: string }).signInId).not.toBe((wrong as { signInId: string }).signInId);
    expect((await h.call("DELETE", `/api/profiles/${id}/sign-in`)).status).toBe(204);
    const login = await last();
    expect(gone(login.pid)).toBeTrue();
    expect(gone(login.child)).toBeTrue();
    expect((await h.call("GET", `/api/profiles/${id}/sign-in`)).body).toEqual({ state: "idle" });
    expect((await h.call("DELETE", `/api/profiles/${id}/sign-in`)).status).toBe(204);
    expect(await h.answer(id, cancelled, "fake-good-code")).toMatchObject({ status: 409, body: { code: "sign_in_not_waiting" } });

    h.env.FAKE_AGY_LOGIN = "bad-link";
    const unshown = await h.signInStart(id);
    expect(unshown).toMatchObject({ state: "failed", reason: "agent_failed" });
    expect(JSON.stringify(unshown)).not.toContain("example.test");
    await ended();

    h.env.FAKE_AGY_LOGIN = "crash,child";
    const crashed = await h.signInStart(id);
    await until(async () => (await h.call("GET", `/api/profiles/${id}/sign-in`)).body.state === "failed");
    expect((await h.call("GET", `/api/profiles/${id}/sign-in`)).body)
      .toMatchObject({ reason: "agent_failed", signInId: (crashed as { signInId: string }).signInId });
    await ended();

    h.env.FAKE_AGY_LOGIN = "unkept";
    expect((await h.answer(id, await h.signInStart(id), "fake-good-code")).body)
      .toMatchObject({ state: "failed", reason: "agent_failed" });
    await ended();

    // A restart in the middle.
    h.env.FAKE_AGY_LOGIN = "child";
    await h.signInStart(id);
    const interrupted = await last();
    await h.restart();
    expect(gone(interrupted.pid)).toBeTrue();
    expect(gone(interrupted.child)).toBeTrue();
    expect((await h.call("GET", `/api/profiles/${id}/sign-in`)).body).toEqual({ state: "idle" });

    // Deleting the profile meanwhile.
    await h.signInStart(id);
    const deleted = await last();
    expect((await h.call("DELETE", `/api/profiles/${id}`)).status).toBe(204);
    expect(gone(deleted.pid)).toBeTrue();
    expect(gone(deleted.child)).toBeTrue();
    expect(await readdir(h.accounts)).toEqual([]);
    expect((await h.call("GET", `/api/profiles/${id}`)).status).toBe(404);
  } finally {
    await h.close();
  }
}, 60000);

sandboxTest("a sign-in expires", async () => {
  const h = await setup({ signInTimeoutMs: 1500 });
  try {
    const id = await h.account("Work");
    const waiting = await h.signInStart(id);
    expect(waiting.state).toBe("waiting");
    const expired = await until(async () => {
      const { body } = await h.call("GET", `/api/profiles/${id}/sign-in`);
      return body.state === "failed" && body;
    });
    expect(expired).toMatchObject({ reason: "expired" });
    expect(gone((await h.logins())[0].pid)).toBeTrue();
    expect(await h.answer(id, waiting, "fake-good-code")).toMatchObject({ status: 409 });
  } finally {
    await h.close();
  }
}, 30000);

sandboxTest("two accounts run at once on two folders, and sign-out and deletion touch only their own", async () => {
  const h = await setup();
  try {
    const ids = [await h.account("One"), await h.account("Two")];
    const [one, two] = ids;
    // Not signed in: it can't be chosen, and nothing starts.
    for (const orchestration of [{ coordinator: { profileId: one } }, { workers: [{ profileId: one }] }]) {
      expect(await h.call("PATCH", "/api/settings/agents", { orchestration }))
        .toMatchObject({ status: 409, body: { code: "not_signed_in" } });
    }
    const start = async (profileId: string) => h.call("POST", "/api/sessions", { projectId: h.project.id, profileId });
    expect(await start(one)).toMatchObject({ status: 409, body: { code: "not_signed_in" } });

    const flows = await Promise.all(ids.map(id => h.signInStart(id)));
    expect(flows.map(flow => flow.state)).toEqual(["waiting", "waiting"]);
    const answers = await Promise.all(ids.map((id, index) => h.answer(id, flows[index], "fake-good-code")));
    expect(answers.map(answer => answer.body.state)).toEqual(["succeeded", "succeeded"]);
    expect((await h.call("PATCH", "/api/settings/agents", {
      orchestration: { coordinator: { profileId: one }, workers: [{ profileId: two }] },
    })).status).toBe(200);

    const sessions = await Promise.all(ids.map(async id => { const r = await start(id); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body; }));
    const started = (await h.traces()).filter(entry => entry.method === "session/new" && entry.names !== undefined).slice(-2);
    // Each session has a folder of its own, with a link to its account's sign-in.
    const folders = sessions.map(session => join(h.dataDir, "antigravity/sessions", session.id));
    expect(new Set(started.map(entry => entry.home))).toEqual(new Set(folders));
    expect(await Promise.all(folders.map(folder => readlink(join(folder, signInFile)))))
      .toEqual(ids.map(id => join(h.accounts, id, signInFile)));
    for (const entry of started) expect(entry).toMatchObject({ fileStorage: true, reach: { keychainTool: "denied" } });
    // The computer's own sign-in has neither the variable nor an account folder.
    const builtIn = (await start("default:antigravity")).body;
    expect((await h.traces()).at(-1)).toMatchObject({
      fileStorage: false, home: join(h.dataDir, "antigravity/sessions", builtIn.id),
    });
    for (const path of ["sign-out", "sign-in"]) {
      expect(await h.call("POST", `/api/profiles/default:antigravity/${path}`))
        .toMatchObject({ status: 409, body: { code: "sign_in_unsupported" } });
    }

    // While a session works, sign-out and deletion are refused and the turn goes on.
    await h.call("POST", `/api/sessions/${sessions[0].id}/prompt`, { text: "cancel" });
    const refused = { status: 409, body: { code: "profile_in_use" } };
    expect(await h.call("POST", `/api/profiles/${one}/sign-out`)).toMatchObject(refused);
    expect(await h.call("DELETE", `/api/profiles/${one}`)).toMatchObject(refused);
    expect(h.store.getSession(sessions[0].id)?.status).toBe("running");
    await h.call("POST", `/api/sessions/${sessions[0].id}/cancel`);
    await until(() => h.store.getSession(sessions[0].id)?.status === "idle");

    await h.call("POST", `/api/profiles/${one}/check`);
    expect((await h.call("POST", `/api/profiles/${one}/sign-out`)).status).toBe(204);
    expect((await h.traces()).filter(entry => entry.method === "logout"))
      .toMatchObject([{ home: join(h.accounts, one), fileStorage: true, reach: { keychainTool: "denied" } }]);
    expect(await readdir(h.accounts)).toEqual([two]);
    expect(await h.profile(one)).toMatchObject({ signedIn: false });
    expect(await h.profile(two)).toMatchObject({ signedIn: true });
    // The idle session was disconnected, lost its state and can't go on without a sign-in.
    expect(await stat(folders[0]).catch(() => undefined)).toBeUndefined();
    const after = await h.call("POST", `/api/sessions/${sessions[0].id}/prompt`, { text: "agy recall" });
    expect(after).toMatchObject({ status: 409 });

    // A failing agy sign-out still removes the folder.
    h.env.FAKE_AGY_LOGOUT = "fails";
    expect((await h.call("DELETE", `/api/profiles/${two}`)).status).toBe(204);
    expect(await readdir(h.accounts)).toEqual([]);
  } finally {
    await h.close();
  }
}, 60000);

sandboxTest("removing a folder never follows a link or leaves its parent", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    await h.signIn(id);
    const outside = join(h.dir, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "keep"), "keep");
    const folder = join(h.accounts, id);
    await rm(folder, { recursive: true });
    await symlink(outside, folder);
    expect((await h.call("POST", `/api/profiles/${id}/sign-out`)).status).toBe(204);
    expect(await lstat(folder).catch(() => undefined)).toBeUndefined();
    expect(await readdir(outside)).toEqual(["keep"]);

    await h.signIn(id);
    await mkdir(join(outside, id));
    await writeFile(join(outside, id, "keep"), "keep");
    await rm(h.accounts, { recursive: true });
    await symlink(outside, h.accounts);
    expect((await h.call("DELETE", `/api/profiles/${id}`)).status).toBe(500);
    expect(await readdir(join(outside, id))).toEqual(["keep"]);
    expect((await h.call("GET", `/api/profiles/${id}`)).status).toBe(200);
  } finally {
    await h.close();
  }
}, 60000);

sandboxTest("a conversation survives a new connection and a restart, for an account and for this computer's sign-in", async () => {
  const h = await setup();
  try {
    const account = await h.account("Work");
    await h.signIn(account);
    const notes: string[] = [];
    const ids: Record<string, string> = {};
    const ask = async (id: string, text: string) => {
      expect((await h.call("POST", `/api/sessions/${id}/prompt`, { text })).status).toBe(202);
      await until(() => h.store.getSession(id)?.status === "idle");
      // A reply arrives in pieces: the redactor holds back what could start a secret.
      const events = h.store.replayEvents().filter(entry => entry.sessionId === id).map(({ event }) => event);
      return events.slice(events.map(event => event.kind).lastIndexOf("user_message"))
        .flatMap(event => event.kind === "agent_message" ? [event.text] : []).join("");
    };
    // Two sessions of one account at the same time, and one on the computer's sign-in.
    for (const [name, profileId] of [["first", account], ["second", account], ["own", "default:antigravity"]]) {
      ids[name] = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId })).body.id;
      await ask(ids[name], `agy remember ${name}`);
    }
    await h.restart();
    for (const [name, id] of Object.entries(ids)) {
      expect((await h.call("POST", `/api/sessions/${id}/resume`)).status).toBe(200);
      expect(await ask(id, "agy recall")).toBe(name);
    }
    notes.push(...h.store.replayEvents().flatMap(({ event }) => event.kind === "status" && event.detail ? [event.detail] : []));
    expect(notes.join()).not.toContain("context not restored");

    // A closed session takes its folder with it. An account keeps its folder.
    const own = join(h.dataDir, "antigravity/sessions", ids.own);
    expect((await stat(own)).isDirectory()).toBeTrue();
    for (const id of Object.values(ids)) await h.call("DELETE", `/api/sessions/${id}`);
    expect(await stat(own).catch(() => undefined)).toBeUndefined();
    expect(await readdir(h.accounts)).toEqual([account]);

    // A renewed sign-in stays in the session's folder only, and goes with the connection.
    const signIn = join(h.accounts, account, signInFile);
    const before = await stat(signIn);
    const renewing = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId: account })).body.id;
    expect(await ask(renewing, "agy renew")).toBe("EPERM");
    await h.restart();
    expect(await stat(signIn)).toMatchObject({ ino: before.ino, size: before.size, mtimeMs: before.mtimeMs });
    expect(await lstat(join(h.dataDir, "antigravity/sessions", renewing, signInFile)).catch(() => undefined)).toBeUndefined();

    // After signing out and in again, the earlier conversation is gone and the session says so.
    const session = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId: account })).body.id;
    await ask(session, "agy remember forgotten");
    await h.call("POST", `/api/profiles/${account}/sign-out`);
    await h.signIn(account);
    expect(await ask(session, "agy recall")).toBe("nothing");
    expect(h.store.replayEvents().some(({ sessionId, event }) =>
      sessionId === session && event.kind === "status" && event.detail?.includes("context not restored"))).toBeTrue();

    // A folder left by a session that is over goes at the next start.
    const leftover = join(h.dataDir, "antigravity/sessions", crypto.randomUUID());
    await mkdir(leftover, { recursive: true });
    await h.restart();
    await until(async () => !(await stat(leftover).catch(() => false)));
  } finally {
    await h.close();
  }
}, 60000);

sandboxTest("only sessions and checks of an account reach its folder, and no session reaches another's", async () => {
  const h = await setup();
  try {
    const [own, other] = [await h.account("Own"), await h.account("Other")];
    await h.signIn(own);
    await h.signIn(other);
    const account = join(h.accounts, own);
    const tree = await createTaskWorktree(h.root, "reach", await gitLine(h.root, "rev-parse", "HEAD"));
    await mkdir(join(h.home, ".codex"), { recursive: true });

    async function session(profileId?: string): Promise<AntigravityState> {
      const { path } = await openAntigravityFolder(h.dataDir, "sessions", crypto.randomUUID());
      await writeFile(join(path, "conversation"), "private");
      return { folder: path, account: !!profileId, ...(profileId && { signIn: await linkAntigravitySignIn(h.dataDir, path, profileId) }) };
    }
    const [mine, others, computer] = [await session(own), await session(other), await session()];

    type Boundary = Awaited<ReturnType<typeof confine>> | Awaited<ReturnType<typeof confineProfileCheck>>;
    async function run(boundary: Boundary, probes: string[]) {
      const script = probes.map(probe => `if ( ${probe} ) >/dev/null 2>&1; then printf 1; else printf 0; fi`).join("\n");
      try {
        const result = Bun.spawnSync([boundary.command, ...boundary.args, "/bin/sh", "-c", script], {
          cwd: tree.path, env: { ...h.env, ...boundary.env }, stdout: "pipe", stderr: "pipe",
        });
        return result.stdout.toString() || result.stderr.toString();
      } finally {
        await boundary.dispose();
      }
    }
    const options = (agentId: string, antigravity?: AntigravityState) =>
      ({ agentId, env: h.env, fixtureHome: h.home, antigravity });
    const worker = (agentId: string, antigravity?: AntigravityState) =>
      confine("task-worker", tree.path, h.root, h.dataDir, crypto.randomUUID(), options(agentId, antigravity));
    const coordinator = (agentId: string, antigravity?: AntigravityState) =>
      confine("coordinator", h.root, h.root, h.dataDir, crypto.randomUUID(), options(agentId, antigravity));

    // The account's folder: list, stat, read the sign-in, write next to it.
    const folder = [`ls ${account}`, `stat ${account}`, `test -r ${join(account, signInFile)}`, `touch ${account}/planted`];
    expect(await run(await confineProfileCheck(h.dataDir, crypto.randomUUID(),
      options("antigravity", { folder: account, account: true })), folder), "its own check").toBe("1111");
    for (const boundary of [await worker("antigravity", mine), await coordinator("antigravity", mine)]) {
      // It may also stat the folder: SQLite asks about every folder above a file.
      expect(await run(boundary, folder), "a session of the account only reads the sign-in").toBe("0110");
    }
    const denied: [string, () => Promise<Boundary>][] = [
      ["a Codex worker", () => worker("codex")],
      ["a Claude worker", () => worker("claude")],
      ["a worker of another account", () => worker("antigravity", others)],
      ["a worker on the computer's sign-in", () => worker("antigravity", computer)],
      ["a Codex coordinator", () => coordinator("codex")],
      ["a Claude coordinator", () => coordinator("claude")],
      ["a coordinator of another account", () => coordinator("antigravity", others)],
      ["a coordinator on the computer's sign-in", () => coordinator("antigravity", computer)],
      ["another profile's check", () => confineProfileCheck(h.dataDir, crypto.randomUUID(), options("codex"))],
      ["integration checks", () => confine("integration-check", tree.path, h.root, h.dataDir, crypto.randomUUID())],
    ];
    const private_ = [...folder, `cat ${mine.folder}/conversation`, `stat ${mine.folder}`];
    // Only a session on an Antigravity folder may stat the folders above it, and nothing of another session.
    for (const [who, boundary] of denied) expect(await run(await boundary(), private_), who).toBe("000000");
    const seen = await inspectProject(h.root, h.dataDir,
      private_.map(probe => `${probe} >/dev/null && echo reached`).join("; "), { env: h.env });
    expect(seen.output).not.toContain("reached\n");

    // A session has its own folder, can't swap it for a link and can't change the account's sign-in.
    const within = [
      `cat ${mine.folder}/conversation`, `test -r ${join(mine.folder, signInFile)}`, `echo x > ${mine.folder}/new`,
      `echo x > ${join(mine.folder, signInFile)}`, `mv ${mine.folder}/antigravity-cli ${mine.folder}/moved`,
      `mv ${mine.folder} ${mine.folder}-moved`, `ls ${others.folder}`, `ls ${h.dataDir}/antigravity`,
      "/usr/bin/security help",
    ];
    for (const boundary of [await worker("antigravity", mine), await coordinator("antigravity", mine)]) {
      expect(await run(boundary, within)).toBe("111000000");
    }
  } finally {
    await h.close();
  }
}, 60000);

sandboxTest("a coordinator on one account and a worker on another run at once, and a lost sign-in says where to go", async () => {
  const h = await setup();
  let sessions: ReturnType<typeof createSessionManager> | undefined;
  let store: ReturnType<typeof openStore> | undefined;
  try {
    const [boss, hand] = [await h.account("Coordinator"), await h.account("Worker")];
    await h.signIn(boss);
    await h.signIn(hand);
    const tree = await createTaskWorktree(h.root, "pair", await gitLine(h.root, "rev-parse", "HEAD"));
    store = openStore(join(h.dataDir, "ygg.db"));
    const registry = loadAgentRegistry(h.dataDir);
    const profiles = createProfiles(store, registry, h.dataDir);
    const mcp = createMcpService({ store, origin: () => "http://127.0.0.1:49832", bridgePath: "" });
    const manager = sessions = createSessionManager({ store, registry, profiles, mcp, dataDir: h.dataDir, agentEnvironment: h.env });
    const request = { projectId: h.project.id };
    const [coordinator, worker] = await Promise.all([
      manager.createManaged({ ...request, profileId: boss }, { role: "coordinator", model }),
      manager.createManaged({ ...request, profileId: hand, cwd: tree.path }, { role: "task-worker", worktreeId: tree.id, model }),
    ]);
    const started = (await h.traces()).filter(entry => entry.method === "session/new" && entry.names.length);
    const links = await Promise.all(started.map(entry => readlink(join(entry.home, signInFile))));
    expect(new Set(links)).toEqual(new Set([boss, hand].map(id => join(h.accounts, id, signInFile))));
    for (const entry of started) expect(entry).toMatchObject({ fileStorage: true, reach: { keychainTool: "denied", replace: "EPERM" } });
    const replies = await Promise.all([coordinator, worker].map(session => manager.promptAndWait(session.id, "agy remember both")));
    expect(replies.map(reply => reply.finalMessage)).toEqual(["OK", "OK"]);

    // The account's quota and sign-in failures name the next step.
    expect((await manager.promptAndWait(worker.id, "agy quota")).error).toContain("Antigravity quota exhausted");
    await manager.close(worker.id);
    await rm(join(h.accounts, hand, signInFile));
    await expect(manager.createManaged({ ...request, profileId: hand, cwd: tree.path }, { role: "task-worker", worktreeId: tree.id }))
      .rejects.toThrow("Sign in to this Antigravity account in Settings");
    expect(await manager.agents.checks.check({ profileId: hand })).toMatchObject({ auth: "unauthenticated" });
    expect(profiles.get(hand).signedIn).toBeFalse();
    expect(() => manager.agents.validate({ orchestration: { workers: [{ profileId: hand }] } })).toThrow("Sign in to this account");
  } finally {
    await sessions?.shutdown();
    store?.close();
    await h.close();
  }
}, 60000);

for (const restart of [false, true]) {
  sandboxTest(`a lost account blocks prompts and a new sign-in forgets the ${restart ? "restarted" : "live"} session`, async () => {
    const h = await setup();
    try {
      const profileId = await h.account("Work");
      await h.signIn(profileId);
      const session = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId })).body;
      const prompt = (text: string) => h.call("POST", `/api/sessions/${session.id}/prompt`, { text });
      expect((await prompt("agy remember private")).status).toBe(202);
      await until(() => h.store.getSession(session.id)?.status === "idle");
      const pid = (await h.traces()).at(-1).pid;
      const check = () => h.call("POST", `/api/profiles/${profileId}/check`);
      h.env.FAKE_AGY_CHECK = "fail";
      expect((await check()).body.auth).toBe("unknown");
      expect((await h.profile(profileId)).signedIn).toBeTrue();
      expect(gone(pid)).toBeFalse();
      delete h.env.FAKE_AGY_CHECK;
      await rm(join(h.accounts, profileId), { recursive: true });
      expect((await check()).body.auth).toBe("unauthenticated");
      if (restart) await h.restart();
      else expect(await prompt("agy recall")).toMatchObject({ status: 409, body: { code: "not_signed_in" } });
      await h.signIn(profileId);
      expect(gone(pid)).toBeTrue();
      if (restart) expect((await h.call("POST", `/api/sessions/${session.id}/resume`)).status).toBe(200);
      expect((await prompt("agy recall")).status).toBe(202);
      await until(() => h.store.getSession(session.id)?.status === "idle");
      expect(h.store.getSession(session.id)?.agentSessionId).not.toBe(session.agentSessionId);
      expect(h.store.replayEvents().filter(entry => entry.sessionId === session.id)
        .flatMap(({ event }) => event.kind === "agent_message" ? [event.text] : []).join("")).toEndWith("nothing");
    } finally { await h.close(); }
  }, 30000);
}

for (const end of ["cancel", "expire"]) {
  sandboxTest(`a sign-in can ${end} after agy saves its result without a check reviving it`, async () => {
    const h = await setup(end === "expire" ? { signInTimeoutMs: 4000 } : {});
    try {
      const id = await h.account("Work");
      h.env.FAKE_AGY_LOGIN = "pause-saved";
      const answer = h.answer(id, await h.signInStart(id), "fake-good-code");
      await until(async () => (await h.traces()).some(entry => entry.method === "saved"));
      expect((await h.call("POST", `/api/profiles/${id}/check`)).body.auth).toBe("unauthenticated");
      if (end === "cancel") await h.call("DELETE", `/api/profiles/${id}/sign-in`);
      expect((await answer).body.state).toBe(end === "cancel" ? "idle" : "failed");
      expect((await h.call("POST", `/api/profiles/${id}/check`)).body.auth).toBe("unauthenticated");
      expect(await readdir(h.accounts)).toEqual([]);
      expect((await h.profile(id)).signedIn).toBeFalse();
    } finally { await h.close(); }
  }, 30000);
}

sandboxTest("cancelling during verification aborts the check and discards the sign-in", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    h.env.FAKE_AGY_CHECK = "timeout";
    const answer = h.answer(id, await h.signInStart(id), "fake-good-code");
    await until(async () => (await h.traces()).some(entry => entry.method === "check"));
    expect((await h.call("DELETE", `/api/profiles/${id}/sign-in`)).status).toBe(204);
    expect((await answer).body).toEqual({ state: "idle" });
    expect(await readdir(h.accounts)).toEqual([]);
    expect((await h.profile(id)).signedIn).toBeFalse();
  } finally { await h.close(); }
}, 30000);

sandboxTest("startup drops a saved sign-in left before the database confirmed it", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    await h.signIn(id);
    // Simulate the on-disk state after agy wrote successfully but the server died before committing.
    h.store.saveProfile({ ...h.store.getProfile(id)!, signedIn: false });
    await h.restart();
    expect((await h.call("POST", `/api/profiles/${id}/check`)).body.auth).toBe("unauthenticated");
    await until(async () => !(await readdir(h.accounts)).includes(id));
    await h.signIn(id);
  } finally { await h.close(); }
}, 30000);

for (const result of ["fail-once", "timeout", "fail"]) {
  sandboxTest(`only a confirmed sign-in succeeds after an inconclusive check (${result})`, async () => {
    const h = await setup(result === "timeout" ? { checkTimeoutMs: 3500 } : {});
    try {
      const id = await h.account("Work");
      h.env.FAKE_AGY_CHECK = result;
      const { body } = await h.answer(id, await h.signInStart(id), "fake-good-code");
      const success = result === "fail-once";
      expect(body).toMatchObject(success ? { state: "succeeded" } :
        { state: "failed", reason: "agent_failed", error: expect.stringContaining("confirm") });
      const checks = (await h.traces()).filter(entry => entry.method === "check");
      expect(checks).toHaveLength(2);
      expect(checks.every(check => check.home === join(h.accounts, id))).toBeTrue();
      expect((await h.profile(id)).signedIn).toBe(success);
      delete h.env.FAKE_AGY_CHECK;
      expect((await h.call("POST", `/api/profiles/${id}/check`)).body.auth).toBe(success ? "authenticated" : "unauthenticated");
      expect(await readdir(h.accounts)).toEqual(success ? [id] : []);
    } finally { await h.close(); }
  }, 30000);
}

sandboxTest("a free account session leaves personal settings alone", async () => {
  const h = await setup();
  try {
    const profileId = await h.account("Work");
    await h.signIn(profileId);
    const settings = join(h.home, ".gemini/config/settings.json");
    await writeFile(settings, "original");
    h.env.FAKE_AGY_WRITE = settings;
    const start = (profileId: string) => h.call("POST", "/api/sessions", { projectId: h.project.id, profileId });
    expect((await start(profileId)).status).toBe(201);
    expect((await h.traces()).at(-1).personalWrite).toBe("EPERM");
    expect(await readFile(settings, "utf8")).toBe("original");
    expect((await start("default:antigravity")).status).toBe(201);
    expect(await readFile(settings, "utf8")).toBe("changed");

    // The person's own files can be links, as with a dotfile manager.
    await mkdir(join(h.dir, "dotfiles"));
    for (const name of ["hooks.json", "mcp_config.json"]) {
      const target = join(h.dir, "dotfiles", name);
      const link = join(h.home, ".gemini/config", name);
      await writeFile(target, "original");
      await symlink(target, link);
      h.env.FAKE_AGY_WRITE = link;
      expect((await start(profileId)).status).toBe(201);
      expect((await h.traces()).at(-1).personalWrite).toBe("EPERM");
      expect(await readFile(target, "utf8")).toBe("original");
    }
  } finally { await h.close(); }
}, 30000);

sandboxTest("a saved worker pool omits a signed-out account and refuses it before preparing a Task", async () => {
  const h = await setup();
  try {
    const id = await h.account("Work");
    await h.signIn(id);
    const pool = [{ profileId: id, model }];
    const saved = await h.call("PATCH", `/api/projects/${h.project.id}/settings`, {
      agents: { orchestration: { coordinator: { profileId: id }, workers: pool } },
    });
    expect(saved.status).toBe(200);
    const profiles = createProfiles(h.store, loadAgentRegistry(h.dataDir), h.dataDir);
    expect(coordinatorProfiles(profiles, pool)).toHaveLength(1);
    await h.call("POST", `/api/profiles/${id}/sign-out`);
    await expect(h.app.m8.tasks.prepare(h.project, { ...pool[0], title: "Build", brief: "Build it" }))
      .rejects.toThrow(/Sign in/);
    expect(coordinatorProfiles(profiles, pool)).toEqual([]);
    expect(coordinatorProfiles(profiles).some(profile => profile.id === id)).toBeFalse();
    expect(h.app.m8.tasks.records(h.project.id)).toEqual([]);
    expect(await gitLine(h.root, "branch", "--list", "ygg/*")).toBe("");
  } finally { await h.close(); }
}, 30000);

sandboxTest("a temporary session/load failure keeps the conversation for the next resume", async () => {
  const h = await setup();
  try {
    const profileId = "default:antigravity";
    const { id, agentSessionId } = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId })).body;
    await h.restart();
    h.env.FAKE_AGY_LOAD_FAIL = "1";
    const resume = () => h.call("POST", `/api/sessions/${id}/resume`);
    expect((await resume()).status).toBe(502);
    expect(h.store.getSession(id)).toMatchObject({ status: "error", agentSessionId });
    delete h.env.FAKE_AGY_LOAD_FAIL;
    expect((await resume()).body).toMatchObject({ status: "idle", agentSessionId });
    expect((await h.traces()).at(-1).method).toBe("session/load");
  } finally { await h.close(); }
}, 30000);

sandboxTest("a conversation whose folder is gone is replaced, also when the first try fails", async () => {
  const h = await setup();
  try {
    const profileId = "default:antigravity";
    const { id, agentSessionId } = (await h.call("POST", "/api/sessions", { projectId: h.project.id, profileId })).body;
    await h.restart();
    await rm(join(h.dataDir, "antigravity/sessions", id), { recursive: true });
    h.env.FAKE_AGY_CHECK = "fail";
    const resume = () => h.call("POST", `/api/sessions/${id}/resume`);
    expect((await resume()).status).toBe(502);
    delete h.env.FAKE_AGY_CHECK;
    const { body } = await resume();
    expect(body.status, JSON.stringify(body)).toBe("idle");
    expect(body.agentSessionId).not.toBe(agentSessionId);
  } finally { await h.close(); }
}, 30000);

for (const failing of ["session/load", "the start of agy", "opening the folder", "linking the account", "folder replacement"]) {
sandboxTest(`a restarted Task handles ${failing} failure before delivering a follow-up`, async () => {
  const h = await setup();
  let restore: (() => void) | undefined;
  try {
    const profileId = failing === "linking the account" ? await h.account("Worker") : "default:antigravity";
    if (failing === "linking the account") await h.signIn(profileId);
    const id = crypto.randomUUID();
    const projectId = h.project.id;
    const at = new Date().toISOString();
    const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
    const script = join(h.dir, "worker.sh");
    await writeFile(script, "echo more >> tracked.txt\n");
    await writeFile(join(h.dataDir, "agents.json"), JSON.stringify([{
      id: "antigravity", command: process.execPath, args: [fixture, "--antigravity", "--m8-role=worker", "--config-modes"],
      env: { FAKE_WORKER_SCRIPT: script },
    }]));
    h.store.m8.tasks.set(projectId, id, { chainId: id, item: {
      id, projectId, number: 1, profileId, title: "Worker", brief: "Edit", branch: `ygg/${id}`, targetBranch: "main",
      state: "queued", featureIds: [], dependsOn: [], overlappingWorkItemIds: [], createdAt: at, updatedAt: at,
    } });
    await h.restart();
    const task = () => h.app.m8.tasks.check(projectId, id).item;
    await until(() => task().state === "ready" || task().state === "failed", 20000);
    expect(task().state, task().detail).toBe("ready");
    const sessionId = task().sessionId!;
    const session = () => h.store.getSession(sessionId)!;
    const original = session().agentSessionId;
    await h.restart();
    const folder = join(h.dataDir, "antigravity/sessions", sessionId);
    if (failing === "folder replacement") {
      await rm(folder, { recursive: true });
      await writeFile(folder, "replaced");
    } else if (failing === "opening the folder" || failing === "linking the account") {
      const method = failing === "opening the folder" ? "openAntigravityFolder" : "linkAntigravitySignIn";
      const spy = spyOn(folders, method).mockRejectedValueOnce(Object.assign(new Error("Temporary disk error"), { code: "EIO" }));
      restore = () => spy.mockRestore();
    } else {
      const variable = failing === "session/load" ? "FAKE_AGY_LOAD_FAIL" : "FAKE_AGY_START_FAIL";
      h.env[variable] = "1";
      restore = () => { delete h.env[variable]; };
    }
    const message = (text: string) => h.call("POST", `/api/projects/${projectId}/tasks/${id}/message`, { text });
    expect((await message("Add one more")).status).toBe(202);
    await until(() => ["failed", "interrupted"].includes(task().state));
    if (failing === "folder replacement") {
      expect(task().state).toBe("failed");
      expect(task().detail).toContain("An Antigravity folder was replaced");
      return;
    }
    expect(task().state, task().detail).toBe("interrupted");
    expect(h.store.m8.messages.list(projectId).map(m => m.delivery)).toEqual(["queued"]);
    expect((await stat(folder)).isDirectory()).toBeTrue();
    expect(session()).toMatchObject({ status: "error", agentSessionId: original });
    restore?.();
    restore = undefined;
    expect((await message("Continue")).status).toBe(202);
    await until(() => task().state === "ready", 20000);
    expect(session().agentSessionId).toBe(original);
    const prompts = h.store.replayEvents(0, sessionId).flatMap(({ event }) => event.kind === "user_message" ? [event.text] : []);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("Add one more");
    expect(prompts[1]).toContain("Continue");
  } finally { restore?.(); await h.close(); }
}, 60000);
}
