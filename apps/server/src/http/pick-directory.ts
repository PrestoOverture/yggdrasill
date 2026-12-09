import type { PickDirectoryResponse } from "@ygg/protocol";

export const pickDirectoryRoute = new URLPattern({ pathname: "/api/system/pick-directory" });

export type DirectoryPicker = () => Promise<string | null>;

export function buildDarwinPickerArgv(): string[] {
  return [
    "/usr/bin/osascript",
    "-e", "activate",
    "-e", 'POSIX path of (choose folder with prompt "Choose a project folder")',
  ];
}

async function runOsascript(argv: string[]) {
  const child = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

export function createNativeDirectoryPicker(platform = process.platform, run = runOsascript): DirectoryPicker | null {
  if (platform !== "darwin") return null;
  return async () => {
    const { exitCode, stdout, stderr } = await run(buildDarwinPickerArgv());
    if (exitCode !== 0) {
      if (stderr.trimEnd().endsWith("(-128)") || /\bUser canceled\b/i.test(stderr)) return null;
      throw new Error("Could not pick a folder");
    }
    // Remove the output terminator without trimming characters from the selected name.
    return stdout.replace(/\n$/, "");
  };
}

export function createPickDirectoryHandler(pickDirectory = createNativeDirectoryPicker()) {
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
