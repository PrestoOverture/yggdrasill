import { expect, mock, test } from "bun:test";
import { apiErrorSchema, pairingLinkResponseSchema, pickDirectoryResponseSchema } from "@ygg/protocol";
import { createRequestHandler } from "../src/http/handler.js";
import { createNativeDirectoryPicker, darwinPickerArgv, defaultDirectoryPicker, type DirectoryPicker } from "../src/http/pick-directory.js";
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

function fakeHelper() {
  const { promise: result, resolve } = Promise.withResolvers<{ exitCode: number | null; stdout: string }>();
  let alive = true;
  const finish = (stdout = "", exitCode: number | null = 0) => {
    alive = false;
    resolve({ exitCode, stdout });
  };
  const send = mock(async (_line: string) => true);
  const kill = mock(() => { if (alive) finish("", null); });
  return { get alive() { return alive; }, send, result, kill, finish };
}

function fakePicker() {
  const helpers: ReturnType<typeof fakeHelper>[] = [];
  const spawn = mock((_argv: typeof darwinPickerArgv) => {
    const helper = fakeHelper();
    helpers.push(helper);
    return helper;
  });
  return { picker: createNativeDirectoryPicker("darwin", spawn)!, spawn, helpers };
}

test("the picker uses fixed argv, script, and stdin regardless of caller input", async () => {
  const { picker, spawn, helpers } = fakePicker();
  const callerValue = '/caller-path"; throw new Error("injected")';
  await withPicker(picker.pick, async call => {
    picker.warm();
    const response = call(`${pickerPath}?path=${encodeURIComponent(callerValue)}`, { method: "POST", headers: bearer });
    expect(Object.isFrozen(darwinPickerArgv)).toBe(true);
    expect(darwinPickerArgv.slice(0, 4)).toEqual(["/usr/bin/osascript", "-l", "JavaScript", "-e"]);
    expect(darwinPickerArgv[4]).toContain('ObjC.import("AppKit")');
    expect(darwinPickerArgv[4]).toContain("$.NSApplicationActivationPolicyAccessory");
    expect(darwinPickerArgv[4]).toContain("app.activateIgnoringOtherApps(true)");
    expect(darwinPickerArgv[4]).toContain("panel.runModal");
    expect(darwinPickerArgv[4]).not.toContain(callerValue);
    expect(helpers[0]!.send.mock.calls).toEqual([["pick\n"]]);
    helpers[0]!.finish();
    expect((await response).status).toBe(200);
    expect(spawn.mock.calls.map(([argv]) => argv === darwinPickerArgv)).toEqual([true, true]);
  });
});

test("a request uses the waiting helper and replaces it after selection", async () => {
  const { picker, spawn, helpers } = fakePicker();
  picker.warm();
  picker.warm();
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(helpers[0]!.send).not.toHaveBeenCalled();

  await withPicker(picker.pick, async call => {
    const pending = call(pickerPath, { method: "POST", headers: bearer });
    expect(helpers[0]!.send).toHaveBeenCalledWith("pick\n");
    expect(spawn).toHaveBeenCalledTimes(1);

    helpers[0]!.finish("/Users/test/Project /\n");
    const response = await pending;
    expect(response.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual({
      status: "picked", path: "/Users/test/Project ",
    });
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(helpers[1]!.send).not.toHaveBeenCalled();
  });
});

test.each([
  { state: "missing", stdout: "/\n", body: { status: "picked", path: "/" }, spawnsBeforeRequest: 0 },
  { state: "dead", stdout: "", body: { status: "cancelled" }, spawnsBeforeRequest: 1 },
])("a cold helper serves the request when the warm helper is $state",
  async ({ stdout, body, spawnsBeforeRequest }) => {
    const { picker, spawn, helpers } = fakePicker();
    if (spawnsBeforeRequest) {
      picker.warm();
      helpers[0]!.finish("", null);
    }
    await withPicker(picker.pick, async call => {
      const pending = call(pickerPath, { method: "POST", headers: bearer });
      expect(spawn).toHaveBeenCalledTimes(spawnsBeforeRequest + 1);
      const cold = helpers[spawnsBeforeRequest]!;
      expect(cold.send).toHaveBeenCalledWith("pick\n");
      cold.finish(stdout);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(pickDirectoryResponseSchema.parse(await response.json())).toEqual(body);
      expect(spawn).toHaveBeenCalledTimes(spawnsBeforeRequest + 2);
      expect(helpers.at(-1)!.send).not.toHaveBeenCalled();
    });
  },
);

test("a helper whose input pipe closes before the token is sent is replaced with a cold helper", async () => {
  const { picker, spawn, helpers } = fakePicker();
  picker.warm();
  helpers[0]!.send.mockResolvedValueOnce(false);
  const cold = fakeHelper();
  cold.send.mockImplementationOnce(async () => {
    cold.finish("/project\n");
    return true;
  });
  spawn.mockReturnValueOnce(cold);

  await withPicker(picker.pick, async call => {
    const response = await call(pickerPath, { method: "POST", headers: bearer });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "picked", path: "/project" });
    expect(helpers[0]!.kill).toHaveBeenCalledTimes(1);
    expect(cold.send).toHaveBeenCalledWith("pick\n");
    expect(spawn).toHaveBeenCalledTimes(3);
  });
});

test("a cold helper that exits before receiving the token returns 500", async () => {
  const { picker, spawn } = fakePicker();
  const cold = fakeHelper();
  cold.send.mockImplementationOnce(async () => {
    cold.finish();
    return false;
  });
  spawn.mockReturnValueOnce(cold);

  await withPicker(picker.pick, async call => {
    const response = await call(pickerPath, { method: "POST", headers: bearer });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Could not pick a folder" });
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});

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

test("YGG_NO_FOLDER_PICKER=1 turns the native picker off", () => {
  expect(defaultDirectoryPicker({ YGG_NO_FOLDER_PICKER: "1" })).toBeNull();
  expect(defaultDirectoryPicker({}) === null).toBe(process.platform !== "darwin");
});

test("unsupported platforms return 501 without running a command", async () => {
  const spawn = mock(fakeHelper);
  const picker = createNativeDirectoryPicker("linux", spawn);
  expect(picker).toBeNull();
  await withPicker(picker?.pick ?? null, async call => {
    const response = await call(pickerPath, { method: "POST", headers: bearer });
    expect(response.status).toBe(501);
    expect(apiErrorSchema.parse(await response.json())).toEqual({ error: "Folder picker is unavailable on this platform" });
    expect(spawn).not.toHaveBeenCalled();
  });
});

test.each([
  { exitCode: 1, stdout: "", reason: "osascript fails" },
  { exitCode: 0, stdout: "relative/path\n", reason: "osascript returns a relative path" },
])("the picker returns a short error and warms a replacement when $reason", async ({ exitCode, stdout }) => {
  const { picker, spawn, helpers } = fakePicker();
  picker.warm();
  await withPicker(picker.pick, async call => {
    const request = () => call(pickerPath, { method: "POST", headers: bearer });
    const pending = request();
    helpers[0]!.finish(stdout, exitCode);
    const failed = await pending;
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: "Could not pick a folder" });
    expect(spawn).toHaveBeenCalledTimes(2);

    const retryPending = request();
    helpers[1]!.finish("/project/\n");
    const retry = await retryPending;
    expect(retry.status).toBe(200);
    expect(pickDirectoryResponseSchema.parse(await retry.json())).toEqual({ status: "picked", path: "/project" });
  });
});

test.each([false, true])("stopping kills the helper and prevents replacement (active=%j)", async active => {
  const { picker, spawn, helpers } = fakePicker();
  picker.warm();
  const pending = active ? picker.pick() : undefined;
  const completed = pending?.catch(error => error);

  await picker.stop();
  expect(helpers[0]!.kill).toHaveBeenCalledTimes(1);
  if (completed) expect(await completed).toBeInstanceOf(Error);
  picker.warm();
  expect(spawn).toHaveBeenCalledTimes(1);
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
