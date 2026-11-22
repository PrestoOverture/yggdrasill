import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { addProjectRequestSchema } from "@ygg/protocol";
import type { Store } from "../store/index.js";

const execFileAsync = promisify(execFile);

async function gitProjectRoot(path: string): Promise<string | undefined> {
  if (!isAbsolute(path)) return undefined;
  try {
    const resolved = await realpath(path);
    // Discover the candidate's repository independently of the launch environment.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    );
    const { stdout } = await execFileAsync(
      "git", ["-C", resolved, "rev-parse", "--show-toplevel"], { env },
    );
    const root = await realpath(stdout.replace(/\n$/, ""));
    if (root === resolved) return resolved;
  } catch {
    return undefined;
  }
}

export async function postProject(request: Request, store: Store): Promise<Response> {
  const body = addProjectRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return Response.json({ error: "Expected a project path" }, { status: 400 });

  const path = await gitProjectRoot(body.data.path);
  if (!path) {
    return Response.json(
      { error: "Path must be an absolute, existing Git repository root" },
      { status: 400 },
    );
  }

  const { project, created } = store.addProject(path);
  return Response.json(project, { status: created ? 201 : 200 });
}
