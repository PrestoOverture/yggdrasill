import { lstat, readlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { isMissing } from "../board/files.js";
import { canonicalPath } from "../m8/worker-state.js";

async function socketAliases(path: string) {
  const aliases = new Set<string>();
  while (!aliases.has(path)) {
    aliases.add(path);
    const canonical = join(await canonicalPath(dirname(path)), basename(path));
    aliases.add(canonical);
    const entry = await lstat(canonical).catch(error => {
      if (!isMissing(error)) throw error;
    });
    if (!entry?.isSymbolicLink()) break;
    path = resolve(dirname(canonical), await readlink(canonical));
  }
  return [...aliases];
}

export async function dockerSocketPaths(homes: string[], dockerHosts: (string | undefined)[]) {
  const configured = dockerHosts.flatMap(host => {
    if (!host?.startsWith("unix://")) return [];
    const path = host.slice("unix://".length);
    if (!isAbsolute(path) || path.includes("\0")) return [];
    return [resolve(path)];
  });
  return [...new Set((await Promise.all([
    "/var/run/docker.sock",
    ...homes.flatMap(home => ["docker.sock", "docker-proxy.sock"].map(socket => join(home, ".docker", "run", socket))),
    ...configured,
  ].map(socketAliases))).flat())];
}
