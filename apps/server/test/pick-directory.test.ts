import { expect, mock, test } from "bun:test";
import { apiErrorSchema, pairingLinkResponseSchema, pickDirectoryResponseSchema } from "@ygg/protocol";
import { createRequestHandler } from "../src/http/handler.js";
import { buildDarwinPickerArgv, createNativeDirectoryPicker, type DirectoryPicker } from "../src/http/pick-directory.js";
import { openStore } from "../src/store/index.js";

const origin = "http://127.0.0.1:4317";
const token = "test-token";
const bearer = { Authorization: `Bearer ${token}`, Origin: origin };
const pickerPath = "/api/system/pick-directory";

type Call = (path: string, init?: RequestInit) => Promise<Response>;

async function withPicker(picker: DirectoryPicker | null, check: (call: Call) => Promise<void>) {
  const store = openStore(":memory:");
  try {
    const handle = createRequestHandler({ store, token, webRoot: "", directoryPicker: picker });
    await check(async (path, init) => {
      const response = await handle(new Request(origin + path, init), { origin, upgrade: () => false });
      if (!response) throw new Error("Expected an HTTP response");
      return response;
    });
  } finally {
    store.close();
  }
}

test("the macOS picker builds its argument array from constants", () => {
  expect(buildDarwinPickerArgv()).toEqual([
    "/usr/bin/osascript",
    "-e", "activate",
    "-e", 'POSIX path of (choose folder with prompt "Choose a project folder")',
  ]);
});

test.each([
  ["/Users/test/Project /\n", "/Users/test/Project "],
  ["/\n", "/"],
])("the picker returns the selected directory from %j", async (stdout, path) => {
  const run = mock(async (_argv: string[]) => ({ exitCode: 0, stdout, stderr: "" }));
  await withPicker(createNativeDirectoryPicker("darwin", run), async call => {
    const response = await call(pickerPath, { method: "POST", headers: bearer });
    expect(response.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual({ status: "picked", path });
    expect(run.mock.calls).toEqual([[buildDarwinPickerArgv()]]);
  });
});

test.each(["execution error: Abgebrochen. (-128)\n", "execution error: User canceled.\n"])(
  "the picker reports cancellation for %j", async stderr => {
    const picker = createNativeDirectoryPicker("darwin", async () => ({ exitCode: 1, stdout: "", stderr }));
    await withPicker(picker, async call => {
      const response = await call(pickerPath, { method: "POST", headers: bearer });
      expect(response.status).toBe(200);
      expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual({ status: "cancelled" });
    });
  },
);

test("a second request conflicts while the picker is open and can retry after it closes", async () => {
  const selection = Promise.withResolvers<string>();
  const pick = mock(async () => "/other/").mockImplementationOnce(() => selection.promise);
  await withPicker(pick, async call => {
    const request = () => call(pickerPath, { method: "POST", headers: bearer });
    const first = request();
    const second = await request();
    expect(second.status).toBe(409);
    expect(apiErrorSchema.parse(await second.json())).toEqual({ error: "Folder picker is already open" });
    expect(pick).toHaveBeenCalledTimes(1);

    selection.resolve("/project/");
    const response = await first;
    expect(response.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual({ status: "picked", path: "/project" });

    const retry = await request();
    expect(retry.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await retry.json())).toEqual({ status: "picked", path: "/other" });
    expect(pick).toHaveBeenCalledTimes(2);
  });
});

test("unsupported platforms return 501 without running a command", async () => {
  const run = mock(async () => ({ exitCode: 0, stdout: "", stderr: "" }));
  await withPicker(createNativeDirectoryPicker("linux", run), async call => {
    const response = await call(pickerPath, { method: "POST", headers: bearer });
    expect(response.status).toBe(501);
    expect(apiErrorSchema.parse(await response.json())).toEqual({ error: "Folder picker is unavailable on this platform" });
    expect(run).not.toHaveBeenCalled();
  });
});

test("an osascript failure returns a short error and releases the picker", async () => {
  const run = mock(async () => ({ exitCode: 0, stdout: "/project/\n", stderr: "" })).mockResolvedValueOnce({
    exitCode: 1, stdout: "", stderr: "execution error: operating system details (-1708)\n",
  });
  await withPicker(createNativeDirectoryPicker("darwin", run), async call => {
    const failed = await call(pickerPath, { method: "POST", headers: bearer });
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: "Could not pick a folder" });

    const retry = await call(pickerPath, { method: "POST", headers: bearer });
    expect(retry.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await retry.json())).toEqual({ status: "picked", path: "/project" });
  });
});

test("the picker shares API authentication and Origin checks and accepts a paired browser", async () => {
  const pick = mock(async () => null);
  await withPicker(pick, async call => {
    for (const [headers, status] of [
      [{ Origin: origin }, 401],
      [{ ...bearer, Authorization: "Bearer invalid" }, 401],
      [{ ...bearer, Origin: "https://foreign.example" }, 403],
    ] as const) {
      const response = await call(pickerPath, { method: "POST", headers });
      const projects = await call("/api/projects", { headers });
      expect(response.status).toBe(status);
      expect(response.status).toBe(projects.status);
      expect(await response.json()).toEqual(await projects.json());
    }
    expect(pick).not.toHaveBeenCalled();

    const link = await call("/api/auth/pairing-links", { method: "POST", headers: bearer });
    const { url } = pairingLinkResponseSchema.parse(await link.json());
    const credential = new URLSearchParams(new URL(url).hash.slice(1)).get("token");
    const exchange = await call("/api/auth/browser-session", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ credential }),
    });
    expect(exchange.status).toBe(200);
    const cookie = exchange.headers.get("Set-Cookie")!.split(";", 1)[0]!;
    const response = await call(pickerPath, { method: "POST", headers: { Origin: origin, Cookie: cookie } });
    expect(response.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual({ status: "cancelled" });
    expect(pick).toHaveBeenCalledTimes(1);
  });
});
