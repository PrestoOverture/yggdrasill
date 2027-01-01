import { expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { projectSchema } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { allowsOrigin } from "../src/http/auth.js";
import { MAX_REQUEST_BODY_BYTES } from "../src/http/errors.js";
import { createRequestHandler } from "../src/http/handler.js";
import { openStore } from "../src/store/index.js";

const origin = "http://127.0.0.1:4317";
const token = "test-token";

const appCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

test.each(["/", "/pair"])("GET %s serves the app index with its exact CSP", async (path) => {
  const webRoot = await mkdtemp(join(tmpdir(), "ygg-web-"));
  const store = openStore(":memory:");
  try {
    const html = '<!doctype html><div id="root"></div>';
    await Bun.write(join(webRoot, "index.html"), html);
    const handle = createRequestHandler({ store, token, webRoot });
    const response = await handle(new Request(`${origin}${path}`), { origin, upgrade: () => false });
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toStartWith("text/html");
    expect(response?.headers.get("Content-Security-Policy")).toBe(appCsp);
    expect(response?.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await response?.text()).toBe(html);
  } finally {
    store.close();
    await rm(webRoot, { recursive: true, force: true });
  }
});

test("JavaScript assets are served with nosniff and their JavaScript MIME type", async () => {
  const webRoot = await mkdtemp(join(tmpdir(), "ygg-web-"));
  const store = openStore(":memory:");
  try {
    const script = "export {};";
    await Bun.write(join(webRoot, "assets", "app.js"), script);
    const handle = createRequestHandler({ store, token, webRoot });
    const response = await handle(new Request(`${origin}/assets/app.js`), { origin, upgrade: () => false });
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toStartWith("text/javascript");
    expect(response?.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response?.headers.get("Content-Security-Policy")).toBeNull();
    expect(await response?.text()).toBe(script);
  } finally {
    store.close();
    await rm(webRoot, { recursive: true, force: true });
  }
});

test("oversized declared and streamed REST bodies return a JSON 413", async () => {
  const store = openStore(":memory:");
  try {
    const handler = createRequestHandler({ store, token, webRoot: "" });
    const post = (request: RequestInit) => handler(new Request(`${origin}/api/projects`, {
      method: "POST", ...request, headers: { Authorization: `Bearer ${token}`, ...request.headers },
    }), { origin, upgrade: () => false });
    const declared = await post({ headers: { "Content-Length": "268435456", Expect: "100-continue" } });
    const chunk = new Uint8Array(MAX_REQUEST_BODY_BYTES);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(Uint8Array.of(0));
        controller.close();
      },
    });
    const streamed = await post({ body });
    for (const response of [declared, streamed]) {
      expect(response?.status).toBe(413);
      expect(await response?.json()).toEqual({ error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes` });
    }
  } finally {
    store.close();
  }
});

test("project REST requests require both a bearer token and an allowed Origin", async () => {
  const store = openStore(":memory:");
  try {
    const handle = createRequestHandler({ store, token, webRoot: "" });
    const connection = { origin, upgrade: () => false };

    const noToken = await handle(new Request(`${origin}/api/projects`, {
      headers: { Origin: origin },
    }), connection);
    expect(noToken?.status).toBe(401);

    const foreignOrigin = await handle(new Request(`${origin}/api/projects`, {
      headers: { Authorization: `Bearer ${token}`, Origin: "https://foreign.example" },
    }), connection);
    expect(foreignOrigin?.status).toBe(403);

    const valid = await handle(new Request(`${origin}/api/projects`, {
      headers: { Authorization: `Bearer ${token}`, Origin: origin },
    }), connection);
    expect(valid?.status).toBe(200);
    expect(valid?.headers.get("Content-Security-Policy")).toBeNull();
    expect(valid?.headers.get("X-Content-Type-Options")).toBeNull();
    expect(valid?.headers.get("Referrer-Policy")).toBeNull();
    expect(await valid?.json()).toEqual([]);
  } finally {
    store.close();
  }
});

test("WebSocket upgrades require the query token and an allowed Origin", async () => {
  const store = openStore(":memory:");
  try {
    const handle = createRequestHandler({ store, token, webRoot: "" });
    let upgrades = 0;
    const connection = { origin, upgrade: () => { upgrades++; return true; } };
    const ws = new URL("/ws", origin);
    const queryToken = new URL(ws);
    queryToken.searchParams.set("token", token);

    const noToken = await handle(new Request(ws, {
      headers: { Origin: origin, Authorization: `Bearer ${token}` },
    }), connection);
    expect(noToken?.status).toBe(401);

    const foreignOrigin = await handle(new Request(queryToken, {
      headers: { Origin: "https://foreign.example" },
    }), connection);
    expect(foreignOrigin?.status).toBe(403);
    expect(upgrades).toBe(0);

    expect(handle(new Request(queryToken, { headers: { Origin: origin } }), connection))
      .toBeUndefined();
    expect(upgrades).toBe(1);
  } finally {
    store.close();
  }
});

test("POST /api/projects accepts only absolute, existing Git roots and stores the real path", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ygg-projects-"));
  const store = openStore(":memory:");
  try {
    const repository = join(folder, "repository");
    const child = join(repository, "child");
    const nonGit = join(folder, "non-git");
    const alias = join(folder, "alias");
    await mkdir(child, { recursive: true });
    await mkdir(nonGit);
    await symlink(repository, alias);
    await gitLine(repository, "init", "--quiet", "--template=", "--initial-branch=main");
    await gitLine(repository, "-c", "user.name=Test", "-c", "user.email=test@example.test",
      "-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "--no-gpg-sign", "-m", "Initial");

    const handle = createRequestHandler({ store, token, webRoot: "" });
    const connection = { origin, upgrade: () => false };
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    function post(path: string) {
      return handle(new Request(`${origin}/api/projects`, {
        method: "POST",
        headers,
        body: JSON.stringify({ path }),
      }), connection);
    }

    for (const path of [".", join(folder, "missing"), nonGit, child]) {
      expect((await post(path))?.status).toBe(400);
    }
    expect(store.listProjects()).toEqual([]);

    const added = await post(alias);
    expect(added?.status).toBe(201);
    const project = projectSchema.parse(await added?.json());
    expect(project.path).toBe(await realpath(repository));
    expect(project.name).toBe(basename(repository));

    const duplicate = await post(repository);
    expect(duplicate?.status).toBe(200);
    expect(await duplicate?.json()).toEqual(project);

    const list = await handle(new Request(`${origin}/api/projects`, { headers }), connection);
    expect(await list?.json()).toEqual([project]);
  } finally {
    store.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a page opened as localhost on the server's own port counts as the server origin", () => {
  expect(allowsOrigin("http://localhost:4420", "http://127.0.0.1:4420", false)).toBe(true);
  expect(allowsOrigin("http://localhost:4421", "http://127.0.0.1:4420", false)).toBe(false);
  expect(allowsOrigin("https://localhost:4420", "http://127.0.0.1:4420", false)).toBe(false);
  expect(allowsOrigin("http://localhost.example:4420", "http://127.0.0.1:4420", false)).toBe(false);
  expect(allowsOrigin("http://localhost:5173", "http://127.0.0.1:4420", false)).toBe(false);
});
