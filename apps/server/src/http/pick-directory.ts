import { spawn } from "node:child_process";
import type { PickDirectoryResponse } from "@ygg/protocol";

export const pickDirectoryRoute = new URLPattern({ pathname: "/api/system/pick-directory" });

export type DirectoryPicker = () => Promise<string | null>;

const pickCommand = "pick\n";
export const darwinPickerArgv = Object.freeze([
  "/usr/bin/osascript", "-l", "JavaScript", "-e", String.raw`
ObjC.import("AppKit");

function run() {
  const app = $.NSApplication.sharedApplication;
  if (!app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)) {
    throw new Error("Could not set the activation policy");
  }

  const panel = $.NSOpenPanel.openPanel;
  panel.canChooseDirectories = true;
  panel.canChooseFiles = false;
  panel.allowsMultipleSelection = false;
  panel.message = "Choose a project folder";

  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const command = $.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding);
  if (ObjC.unwrap(command) !== ${JSON.stringify(pickCommand)}) return;

  app.activateIgnoringOtherApps(true);
  const response = Number(panel.runModal);
  if (response === Number($.NSModalResponseCancel)) return;
  if (response !== Number($.NSModalResponseOK)) throw new Error("Unexpected modal response");
  return ObjC.unwrap(panel.URL.path);
}
`,
] as const);

type PickerProcess = {
  readonly alive: boolean;
  send(line: string): Promise<boolean>;
  result: Promise<{ exitCode: number | null; stdout: string }>;
  kill(): void;
};

function spawnOsascript([command, ...args]: typeof darwinPickerArgv): PickerProcess {
  const child = spawn(command, args, { env: {}, stdio: ["pipe", "pipe", "ignore"] });
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
  child.stdin.on("error", () => {});
  // Spawn errors also emit "close", which settles the result.
  child.on("error", () => {});
  const result = new Promise<Awaited<PickerProcess["result"]>>(resolve => {
    child.once("close", exitCode => resolve({ exitCode, stdout }));
  });

  return {
    get alive() {
      return child.pid !== undefined && child.exitCode === null && child.signalCode === null && !child.killed;
    },
    send(line) {
      const { stdin } = child;
      if (stdin.destroyed) return Promise.resolve(false);
      return new Promise(resolve => {
        // Bun can report a broken pipe after the write callback has completed.
        stdin.once("close", () => resolve(stdin.errored === null));
        stdin.end(line);
      });
    },
    result,
    kill() {
      if (this.alive) child.kill("SIGKILL");
    },
  };
}

export type NativeDirectoryPicker = {
  warm(): void;
  pick: DirectoryPicker;
  stop(): Promise<void>;
};

export function createNativeDirectoryPicker(
  platform = process.platform,
  spawnHelper = spawnOsascript,
): NativeDirectoryPicker | null {
  if (platform !== "darwin") return null;
  let helper: PickerProcess | undefined;
  let stopped = false;

  function startHelper() {
    helper = spawnHelper(darwinPickerArgv);
    return helper;
  }

  function warm() {
    if (stopped || helper?.alive) return;
    try {
      startHelper();
    } catch {
      // A later request can try a cold spawn.
    }
  }

  return {
    warm,
    async pick() {
      let current = helper?.alive ? helper : undefined;
      try {
        if (current && !await current.send(pickCommand)) {
          current.kill();
          await current.result;
          current = undefined;
        }
        if (!current && !stopped) {
          current = startHelper();
          if (!await current.send(pickCommand)) {
            current.kill();
            await current.result;
            throw new Error("Could not send the picker command");
          }
        }
        const result = await current?.result;
        if (stopped || result?.exitCode !== 0) throw new Error("Could not pick a folder");
        // osascript emits no output for cancellation. Strip only its output terminator.
        return result.stdout === "" ? null : result.stdout.replace(/\n$/, "");
      } finally {
        helper = undefined;
        warm();
      }
    },
    async stop() {
      stopped = true;
      const current = helper;
      current?.kill();
      await current?.result;
    },
  };
}

/** A test server must not open windows on the person's screen. Without a picker, the web app asks for a path. */
export function defaultDirectoryPicker(env: NodeJS.ProcessEnv = process.env): NativeDirectoryPicker | null {
  return env.YGG_NO_FOLDER_PICKER === "1" ? null : createNativeDirectoryPicker();
}

export function createPickDirectoryHandler(pickDirectory: DirectoryPicker | null = null) {
  let pending = false;

  return async function pickDirectoryResponse(): Promise<Response> {
    if (!pickDirectory) {
      return Response.json({ error: "Folder picker is unavailable on this platform" }, { status: 501 });
    }
    if (pending) {
      return Response.json({ error: "Folder picker is already open" }, { status: 409 });
    }
    pending = true;
    try {
      const path = await pickDirectory();
      if (path === null) return Response.json({ status: "cancelled" } satisfies PickDirectoryResponse);
      if (!path.startsWith("/")) throw new Error("Expected an absolute folder path");
      const selectedPath = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
      return Response.json({ status: "picked", path: selectedPath } satisfies PickDirectoryResponse);
    } catch {
      return Response.json({ error: "Could not pick a folder" }, { status: 500 });
    } finally {
      pending = false;
    }
  };
}
