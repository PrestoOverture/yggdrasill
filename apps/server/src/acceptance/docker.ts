import { spawn } from "node:child_process";
import {
  acceptanceOwnerLabel, acceptanceRunLabel, candidateUid, packageManifestCommand, parsePackageManifest, revisedPackageDigest,
  type ContainerEngine, type ContainerRun, type PackageVolumeRevision,
} from "./runner.js";

type DockerOptions = {
  capture?: boolean;
  signal?: AbortSignal;
  onOutput?: () => void;
  input?: string | Uint8Array;
};

export class DockerCli {
  constructor(private readonly bin = process.env.YGG_DOCKER_BIN ?? "docker") {}

  run(args: string[], { signal, capture, onOutput, input }: DockerOptions = {}) {
    return new Promise<{ exitCode: number | null; stdout: Buffer; stderr: string }>((resolve, reject) => {
      const child = spawn(this.bin, args, {
        signal, stdio: [input === undefined ? "ignore" : "pipe", capture || onOutput ? "pipe" : "ignore", "pipe"],
      });
      const chunks: Buffer[] = [];
      let stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        if (capture) chunks.push(chunk);
        onOutput?.();
      });
      child.stderr!.on("data", (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-1000);
        onOutput?.();
      });
      child.once("error", reject);
      child.once("close", exitCode => resolve({ exitCode, stdout: Buffer.concat(chunks), stderr }));
      if (input !== undefined) {
        child.stdin!.on("error", reject);
        child.stdin!.end(input);
      }
    });
  }

  async require(args: string[], options?: DockerOptions) {
    const result = await this.run(args, options);
    if (result.exitCode !== 0) throw new Error("Docker command failed");
    return result.stdout;
  }
}

const mountArgs = (...fields: string[]) => ["--mount", fields.map(field =>
  /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field).join(",")];

export const defaultContainerPath = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
// The PATH is baked into shell text, so only plain absolute directory lists are accepted.
const safePath = /^\/[A-Za-z0-9_.+@\/-]*(?::\/[A-Za-z0-9_.+@\/-]*)*$/;

/** Returns the PATH from an image's configured environment, or the standard default. Never reads the host environment. */
export function imagePath(configEnv: unknown): string {
  if (!Array.isArray(configEnv)) return defaultContainerPath;
  const entry = [...configEnv].reverse().find((value): value is string => typeof value === "string" && value.startsWith("PATH="));
  const path = entry?.slice("PATH=".length);
  return path && safePath.test(path) ? path : defaultContainerPath;
}

const envArgs = (path: string, candidate = false) => [
  "YGG_ACCEPTANCE=/acceptance", "YGG_OUT=/out",
  candidate ? "HOME=/tmp/candidate" : "HOME=/tmp/home", "TMPDIR=/tmp", `PATH=${path}`,
];

const initialize = String.raw`
  cp -a /snapshot/. /work
  rm -f /work/.git
  mkdir -m 700 /tmp/home
  if test "$1" = separated; then
    test "$(stat -c '%u:%a' /acceptance)" = 0:700
    test "$(stat -c '%u:%a' /out)" = 0:700
    command -v su >/dev/null
    if grep -Eq '(^ygg-candidate:|^[^:]*:[^:]*:${candidateUid}:)' /etc/passwd /etc/group; then exit 1; fi
    printf '%s\n' 'ygg-candidate:x:${candidateUid}:${candidateUid}::/tmp/candidate:/bin/sh' >> /etc/passwd
    printf '%s\n' 'ygg-candidate:x:${candidateUid}:' >> /etc/group
    mkdir -m 700 /tmp/candidate
    chown -hR ${candidateUid}:${candidateUid} /work /tmp/candidate
    cat > /usr/local/bin/ygg-candidate <<WRAPPER
#!/bin/sh
exec su -s /bin/sh -c 'exec /usr/bin/env -i YGG_ACCEPTANCE=/acceptance YGG_OUT=/out HOME=/tmp/candidate TMPDIR=/tmp PATH=$PATH "\$@"' ygg-candidate -- ygg-candidate "\$@"
WRAPPER
    chmod 700 /usr/local/bin/ygg-candidate
  fi
`;

const copyPackage = String.raw`
  cp -a /src/. .
  chmod 700 .
  for file do rm -f "./$file"; done
  find . -depth -type d -exec sh -c '
    for dir do
      if test "$dir" != .; then rmdir "$dir" 2>/dev/null || :; fi
    done
  ' prune {} +
`;

export class DockerContainerEngine implements ContainerEngine {
  private readonly paths = new Map<string, string>();

  constructor(private readonly docker = new DockerCli(), private readonly pull: "missing" | "never" = "missing") {}

  async probe(env: NodeJS.ProcessEnv = process.env): ReturnType<ContainerEngine["probe"]> {
    const signal = AbortSignal.timeout(1500);
    try {
      // Inspect context metadata locally. Pin the sampled socket so a context switch
      // cannot turn this read-only check into a remote Docker request.
      const host = env.DOCKER_HOST && !env.DOCKER_CONTEXT ? env.DOCKER_HOST :
        (await this.docker.require(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
          { capture: true, signal })).toString().trim();
      if (!host.startsWith("unix:///")) return "remote";
      const result = await this.docker.run(["--host", host, "version", "--format", "{{.Server.Version}}"], { signal });
      return result.exitCode === 0 ? "ready" : "unreachable";
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreachable";
    }
  }

  async writePackage(volume: string, image: string, files: Record<string, string>, signal?: AbortSignal) {
    const name = `${volume}-upload`;
    const packageId = volume.slice("ygg-acc-".length, volume.lastIndexOf("-v"));
    const archive = await new Bun.Archive(files).bytes();
    await this.docker.require(["volume", "create", volume], { signal });
    try {
      await this.docker.require([
        "container", "create", "--pull", this.pull, "--name", name,
        "--label", `${acceptanceRunLabel}=${packageId}`, "--label", `${acceptanceOwnerLabel}=${process.pid}`,
        "--network", "none", "--user", "0:0", "--no-healthcheck", "--security-opt", "no-new-privileges",
        "--cap-drop", "ALL", ...mountArgs("type=volume", `source=${volume}`, "target=/dst", "volume-nocopy"),
        "--entrypoint", "/bin/sh", image, "-ec", "chmod 700 /dst",
      ], { signal });
      await this.docker.require(["cp", "-", `${name}:/dst`], { input: archive, signal });
      await this.docker.require(["container", "start", "--attach", name], { signal });
    } finally {
      await this.remove(name);
    }
  }

  /** Reads PATH from the image config. Call after the image is local, for example after `container create`. */
  private async imagePath(image: string, signal?: AbortSignal) {
    const result = await this.docker.run(["image", "inspect", "--format", "{{json .Config.Env}}", image], { capture: true, signal });
    if (result.exitCode !== 0) throw new Error("Could not inspect the acceptance image");
    try {
      return imagePath(JSON.parse(result.stdout.toString()));
    } catch {
      return defaultContainerPath;
    }
  }

  async revisePackage(revision: PackageVolumeRevision, signal?: AbortSignal) {
    const { sourceVolume, volume, image, files, deleteFiles } = revision;
    const name = `${volume}-copy`;
    const packageId = volume.slice("ygg-acc-".length, volume.lastIndexOf("-v"));
    await this.docker.require(["volume", "inspect", sourceVolume], { signal });
    await this.docker.require(["volume", "create", volume], { signal });
    try {
      await this.docker.require([
        "container", "create", "--pull", this.pull, "--name", name,
        "--label", `${acceptanceRunLabel}=${packageId}`, "--label", `${acceptanceOwnerLabel}=${process.pid}`,
        "--network", "none", "--user", "0:0", "--no-healthcheck", "--security-opt", "no-new-privileges",
        "--cap-drop", "ALL", "--read-only",
        ...mountArgs("type=volume", `source=${sourceVolume}`, "target=/src", "readonly", "volume-nocopy"),
        ...mountArgs("type=volume", `source=${volume}`, "target=/dst", "volume-nocopy"),
        "--entrypoint", "/usr/bin/env", image, "-i", "sleep", "infinity",
      ], { signal });
      const path = `PATH=${await this.imagePath(image, signal)}`;
      await this.docker.require(["container", "start", name], { signal });
      const manifest = await this.docker.require([
        "exec", "--workdir", "/src", name, "/usr/bin/env", "-i", path, ...packageManifestCommand,
      ], { capture: true, signal });
      const digest = revisedPackageDigest(parsePackageManifest(manifest), revision);
      await this.docker.require([
        "exec", "--workdir", "/dst", name, "/usr/bin/env", "-i", path, "sh", "-ec", copyPackage, "copy", ...new Set(deleteFiles),
      ], { signal });
      if (Object.keys(files).length) {
        const input = await new Bun.Archive(files).bytes();
        await this.docker.require(["cp", "-", `${name}:/dst`], { input, signal });
      }
      return digest;
    } finally {
      await this.remove(name);
    }
  }

  async removePackage(volume: string) {
    const result = await this.docker.run(["volume", "rm", volume]);
    if (result.exitCode !== 0 && !result.stderr.includes("no such volume")) throw new Error("Docker volume cleanup failed");
  }

  async start(run: ContainerRun, signal?: AbortSignal) {
    const { image, name, network, ownerPid, packageId, snapshot, volume } = run;
    await this.docker.require(["volume", "inspect", volume], { signal });
    await this.docker.require([
      "container", "create", "--pull", this.pull, "--name", name,
      "--label", `${acceptanceRunLabel}=${packageId}`, "--label", `${acceptanceOwnerLabel}=${ownerPid}`,
      "--network", network, "--user", "0:0", "--no-healthcheck", "--security-opt", "no-new-privileges",
      "--cap-drop", "ALL", ...["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETUID", "SETGID"].flatMap(cap => ["--cap-add", cap]),
      ...mountArgs("type=bind", `source=${snapshot}`, "target=/snapshot", "readonly"),
      ...mountArgs("type=volume", `source=${volume}`, "target=/acceptance", "readonly", "volume-nocopy"),
      ...run.cacheMounts.flatMap(({ hostPath, containerPath }) =>
        mountArgs("type=bind", `source=${hostPath}`, `target=${containerPath}`, "readonly", "bind-propagation=rprivate", "bind-recursive=readonly")),
      "--tmpfs", "/tmp:exec,mode=1777", "--tmpfs", "/out:mode=0700",
      "--tmpfs", "/work:exec,mode=0755",
      "--workdir", "/work", "--entrypoint", "/usr/bin/env", image,
      "-i", "YGG_ACCEPTANCE=/acceptance", "YGG_OUT=/out", "HOME=/tmp/home", "TMPDIR=/tmp", "sleep", "infinity",
    ], { signal });
    this.paths.set(name, await this.imagePath(image, signal));
    await this.docker.require(["container", "start", name], { signal });
  }

  exec(name: string, args: string[], options: Parameters<ContainerEngine["exec"]>[2] = {}) {
    return this.docker.run([
      "exec", "--workdir", options.cwd ?? "/work",
      ...(options.candidate ? ["--user", `${candidateUid}:${candidateUid}`] : []),
      name, "/usr/bin/env", "-i", ...envArgs(this.paths.get(name) ?? defaultContainerPath, options.candidate), ...args,
    ], options);
  }

  async prepare(run: ContainerRun, options?: Parameters<ContainerEngine["exec"]>[2]) {
    const result = await this.exec(run.name, ["/bin/sh", "-ec", initialize, "ygg-init", run.isolation], options);
    if (result.exitCode !== 0) throw new Error("Could not initialize acceptance users or workspace");
  }

  async disableNetwork(run: ContainerRun, signal?: AbortSignal) {
    if (run.network === "bridge") await this.docker.require(["network", "disconnect", "bridge", run.name], { signal });
    const stdout = await this.docker.require(["inspect", "--type", "container", "--format", "{{json .NetworkSettings.Networks}}", run.name], { capture: true, signal });
    const attached = Object.keys(JSON.parse(stdout.toString()) ?? {});
    if (attached.some(network => network !== "none")) throw new Error("External network is still attached");
  }

  async sample(name: string) {
    const state = await this.docker.run(["inspect", "--type", "container", "--format", "{{.State.Running}}", name], { capture: true });
    if (state.stdout.toString().trim() !== "true") return { running: false };
    const [stats, output] = await Promise.all([
      this.docker.run(["stats", "--no-stream", "--format", "{{.CPUPerc}}", name], { capture: true }),
      this.exec(name, ["sh", "-ec", `find "$YGG_OUT" -type f -exec stat -c %s {} + | awk '{ bytes += $1 } END { printf "%.0f", bytes }'`], { capture: true }),
    ]);
    const percent = /^(\d+(?:\.\d+)?)%$/.exec(stats.stdout.toString().trim());
    const bytes = /^\d+$/.test(output.stdout.toString()) ? Number(output.stdout.toString()) : undefined;
    return { running: true, cpuPercent: percent ? Number(percent[1]) : undefined, outputBytes: bytes };
  }

  async remove(name: string) {
    this.paths.delete(name);
    const result = await this.docker.run(["rm", "-f", "-v", name]);
    if (result.exitCode !== 0 && !result.stderr.includes("No such container")) throw new Error("Docker cleanup failed");
  }

  async listRuns() {
    const stdout = await this.docker.require([
      "ps", "-a", "--no-trunc", "--filter", `label=${acceptanceRunLabel}`,
      "--format", `{{.ID}} {{.Label "${acceptanceOwnerLabel}"}}`,
    ], { capture: true });
    return stdout.toString().split("\n").flatMap(line => {
      const match = /^([a-f0-9]{64}) ([0-9]+)$/.exec(line);
      return match ? [{ name: match[1], ownerPid: Number(match[2]) }] : [];
    });
  }
}
