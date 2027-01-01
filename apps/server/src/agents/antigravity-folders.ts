import { readdirSync } from "node:fs";
import { chmod, lstat, mkdir, realpath, rm, symlink, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isMissing } from "../board/files.js";

// The folders agy gets as --gemini-dir, in the server data.
//   sessions/<session ID>  one session's conversation and caches, until the session is closed.
//   accounts/<profile ID>  the sign-in of a profile with its own account, until sign-out.
// agy writes a session's MCP address with its token into the conversation, so no two sessions share a
// folder. A session of an account gets a link to the account's sign-in file and may only read it.
// The server makes every path from an ID of its own. No path comes from a client.
export type AntigravityFolderKind = "accounts" | "sessions";

export const antigravityRoot = (serverData: string) => join(serverData, "antigravity");
/** Where agy 1.5 keeps a file sign-in below --gemini-dir. */
export const antigravitySignInFile = (folder: string) => join(folder, "antigravity-cli", "antigravity-oauth-token");

/** A folder failed validation. Retrying an I/O operation cannot make this path safe. */
export class UnsafeAntigravityFolder extends Error {}

function checkedId(id: string) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new UnsafeAntigravityFolder("Invalid Antigravity folder ID");
  return id;
}

async function ownDirectory(path: string) {
  try {
    await mkdir(path, { mode: 0o700 });
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const entry = await lstat(path);
    if (!entry.isDirectory() || entry.uid !== process.getuid?.()) {
      throw new UnsafeAntigravityFolder("An Antigravity folder was replaced");
    }
    await chmod(path, 0o700);
    return true;
  }
}

export async function antigravityFolderPath(dataDir: string, kind: AntigravityFolderKind, id: string) {
  return join(antigravityRoot(await realpath(dataDir)), kind, checkedId(id));
}

/** Creates the folder, or checks that it and its parents are still real directories of this account. */
export async function openAntigravityFolder(dataDir: string, kind: AntigravityFolderKind, id: string) {
  const path = await antigravityFolderPath(dataDir, kind, id);
  await ownDirectory(join(path, "../.."));
  await ownDirectory(join(path, ".."));
  const existed = await ownDirectory(path);
  await ownDirectory(join(path, "antigravity-cli"));
  await ownDirectory(join(path, "config"));
  return { path, existed };
}

/** Gives a session of an account the account's sign-in, without reading it. Returns the file agy opens. */
export async function linkAntigravitySignIn(dataDir: string, folder: string, profileId: string) {
  const signIn = antigravitySignInFile(await antigravityFolderPath(dataDir, "accounts", profileId));
  await dropAntigravitySignIn(folder);
  await symlink(signIn, antigravitySignInFile(folder));
  return signIn;
}

/**
 * Removes a session folder's link, or the copy of a sign-in that agy wrote there: when it can't save
 * to the Keychain, or saves a renewed token, it puts a file in its folder. Nothing reads it here.
 */
export async function dropAntigravitySignIn(folder: string) {
  const file = antigravitySignInFile(folder);
  try {
    if (await realpath(join(file, "..")) !== join(file, "..")) throw new UnsafeAntigravityFolder("The Antigravity folders were moved");
    await unlink(file);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function hasAntigravityFolder(dataDir: string, kind: AntigravityFolderKind, id: string) {
  const path = await antigravityFolderPath(dataDir, kind, id);
  return lstat(path).then(entry => entry.isDirectory(), error => {
    if (isMissing(error)) return false;
    throw error;
  });
}

/** Removes one folder. It refuses a moved parent, and of a link in its place only the link goes. */
export async function removeAntigravityFolder(dataDir: string, kind: AntigravityFolderKind, id: string) {
  const path = await antigravityFolderPath(dataDir, kind, id);
  const parent = join(path, "..");
  try {
    if (await realpath(parent) !== parent) throw new UnsafeAntigravityFolder("The Antigravity folders were moved");
    if (!(await lstat(path)).isDirectory()) return await unlink(path);
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  try {
    await rm(path, { recursive: true, force: true });
  } catch {
    // An agent can have taken away its own access. chmod -R follows no links.
    await Bun.spawn(["/bin/chmod", "-R", "u+rwx", path], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited;
    await rm(path, { recursive: true, force: true });
  }
}

/**
 * Removes the folders of sessions that are over and any sign-in left in the others, also those left by a
 * server that stopped in between.
 */
export function sweepAntigravitySessions(dataDir: string, over: (sessionId: string) => boolean) {
  // Listed at once, so a session that starts meanwhile is never taken for a leftover.
  let names: string[];
  try {
    names = readdirSync(join(antigravityRoot(dataDir), "sessions"));
  } catch (error) {
    if (isMissing(error)) return Promise.resolve();
    throw error;
  }
  return Promise.allSettled(names.filter(name => /^[A-Za-z0-9-]{1,64}$/.test(name)).map(async name =>
    over(name) ? removeAntigravityFolder(dataDir, "sessions", name)
      : dropAntigravitySignIn(await antigravityFolderPath(dataDir, "sessions", name)))).then(() => {});
}
