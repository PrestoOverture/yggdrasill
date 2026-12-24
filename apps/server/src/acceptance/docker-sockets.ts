import { lstat, readFile, readdir, readlink, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { isMissing } from "../board/files.js";
import { canonicalPath } from "../m8/worker-state.js";

// Default locations relative to a home. A policy covers each whole directory, because
// Colima profiles and Podman machines have names of their own and can start later.
// The named sockets are also followed at launch, since engines link them elsewhere.
const engines = [
  { directory: ".docker/run", sockets: ["docker.sock", "docker-proxy.sock"] },
  { directory: ".colima", sockets: ["docker.sock", "default/docker.sock"] },
  { directory: ".config/colima", sockets: ["docker.sock", "default/docker.sock"] },
  { directory: ".orbstack/run", sockets: ["docker.sock"] },
  { directory: ".rd", sockets: ["docker.sock"] },
  { directory: ".local/share/containers/podman/machine",
    sockets: ["podman.sock", "podman-machine-default/podman.sock", "qemu/podman.sock"] },
];
// Docker Desktop's backend sockets. macOS can ask the person for permission when a
// process looks inside another app's container, so nothing here is inspected.
const dockerDesktopData = "Library/Containers/com.docker.docker/Data";
const maxPathBytes = 1024;
const defaultPorts = new Map([["tcp", [2375, 2376]], ["http", [80]], ["https", [443]]]);

export type ContainerEndpoints = {
  /** Known sockets with every alias found at launch. */
  sockets: string[];
  /** Directories where any Unix socket belongs to a container engine. */
  directories: string[];
  ports: number[];
};

// A path that cannot be followed keeps the names found so far. The sandboxed
// process runs as the same user, so it cannot follow the path either.
async function socketAliases(path: string) {
  const aliases = new Set<string>();
  try {
    while (!aliases.has(path)) {
      aliases.add(path);
      const canonical = join(await canonicalPath(dirname(path)), basename(path));
      aliases.add(canonical);
      const entry = await lstat(canonical).catch(error => {
        if (!isMissing(error)) throw error;
      });
      if (!entry) break;
      if (!entry.isSymbolicLink()) {
        // Policies compare the name on disk, which can differ in case from the configured one.
        aliases.add(await realpath(canonical));
        break;
      }
      path = resolve(dirname(canonical), await readlink(canonical));
    }
  } catch {}
  return [...aliases];
}

// Docker reads a host without a scheme as TCP.
function parseHost(host: string): { socket?: string; ports?: number[] } {
  const [, scheme = "tcp", address = ""] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(.*)$/is.exec(host.trim()) ?? [];
  if (scheme.toLowerCase() === "unix") {
    const valid = isAbsolute(address) && !address.includes("\0") && Buffer.byteLength(address) <= maxPathBytes;
    return valid ? { socket: resolve(address) } : {};
  }
  const defaults = defaultPorts.get(scheme.toLowerCase());
  if (!defaults) return {};
  const port = Number(/:(\d+)$/.exec(address.split(/[/?#]/)[0])?.[1]);
  if (Number.isNaN(port)) return { ports: defaults };
  return port >= 1 && port <= 65535 ? { ports: [port] } : {};
}

async function contextHosts(configDirectory: string) {
  const root = join(configDirectory, "contexts", "meta");
  const contexts = await readdir(root).catch(() => []);
  return Promise.all(contexts.map(async context => {
    try {
      const metadata = JSON.parse(await readFile(join(root, context, "meta.json"), "utf8"));
      const host: unknown = metadata.Endpoints.docker.Host;
      return typeof host === "string" ? host : undefined;
    } catch {
      return undefined;
    }
  }));
}

/** Where container engines listen: default sockets, saved Docker contexts and DOCKER_HOST. */
export async function containerEndpoints(homes: string[], environments: NodeJS.ProcessEnv[],
  cwd = process.cwd()): Promise<ContainerEndpoints> {
  const configDirectories = [...homes.map(home => join(home, ".docker")),
    ...environments.flatMap(env => env.DOCKER_CONFIG ? [resolve(cwd, env.DOCKER_CONFIG)] : [])];
  const hosts = [...environments.map(env => env.DOCKER_HOST),
    ...(await Promise.all([...new Set(configDirectories)].map(contextHosts))).flat()];
  const configured = [...new Set(hosts)].flatMap(host => host ? [parseHost(host)] : []);
  // Podman 5 keeps its machine sockets in the temporary directory.
  const podman = join(tmpdir(), "podman");
  const directories = [podman, ...homes.flatMap(home => engines.map(({ directory }) => join(home, directory)))];
  const [sockets, resolved, containers] = await Promise.all([
    Promise.all([
      "/var/run/docker.sock",
      join(podman, "podman-machine-default-api.sock"),
      ...homes.flatMap(home => engines.flatMap(({ directory, sockets }) => sockets.map(name => join(home, directory, name)))),
      ...configured.flatMap(({ socket }) => socket ? [socket] : []),
    ].map(socketAliases)),
    // The name stands for itself if it cannot be followed.
    Promise.all(directories.map(path => canonicalPath(path).catch(() => path))),
    Promise.all(homes.map(async home => [home, await canonicalPath(home)].map(path => join(path, dockerDesktopData)))),
  ]);
  return {
    sockets: [...new Set(sockets.flat())],
    directories: [...new Set([...directories, ...resolved, ...containers.flat()])],
    ports: [...new Set(configured.flatMap(({ ports }) => ports ?? []))],
  };
}
