import { createHash } from "node:crypto";
import type { AcceptanceTestResult } from "@ygg/protocol";
import type { ContainerEngine, ContainerRun } from "../../src/acceptance/runner.js";

export const newRed = { test: "private feature check", kind: "new", outcome: "fail" } as const;
export const keepGreen = { test: "existing behavior", kind: "keep", outcome: "pass" } as const;

export class FakePackageEngine implements ContainerEngine {
  readonly volumes = new Map<string, Record<string, string>>();
  readonly uploads: { volume: string; image: string; files: Record<string, string> }[] = [];
  readonly runs: ContainerRun[] = [];
  readonly setups: string[] = [];
  readonly removed: string[] = [];
  reports: (AcceptanceTestResult[] | "infra")[] = [];
  hold?: Promise<void>;
  running?: ContainerRun;

  async writePackage(volume: string, image: string, files: Record<string, string>, signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.uploads.push({ volume, image, files: { ...files } });
    this.volumes.set(volume, { ...files });
  }

  async removePackage(volume: string) {
    this.volumes.delete(volume);
  }

  async start(run: ContainerRun) {
    this.runs.push(run);
    this.running = run;
  }

  async exec(_name: string, args: string[], opts: Parameters<ContainerEngine["exec"]>[2] = {}) {
    opts.signal?.throwIfAborted();
    let text = "";
    if (opts.cwd === "/acceptance") {
      text = Object.entries(this.volumes.get(this.running!.volume)!).map(([path, bytes]) =>
        `${createHash("sha256").update(bytes).digest("hex")}\0./${path}\0`).join("");
    } else if (args[1] === "/acceptance/run.sh" && this.hold) {
      const { promise, reject } = Promise.withResolvers<void>();
      const abort = () => reject(opts.signal!.reason);
      opts.signal?.addEventListener("abort", abort, { once: true });
      try {
        await Promise.race([promise, this.hold]);
      } finally {
        opts.signal?.removeEventListener("abort", abort);
      }
    } else if (args[2]?.startsWith('file="')) {
      const report = this.reports.shift() ?? [keepGreen, newRed];
      if (report !== "infra") text = report.map(test => JSON.stringify(test)).join("\n");
    } else if (args[1] === "-ec") {
      this.setups.push(args[2]);
    }
    return { exitCode: 0, stdout: Buffer.from(text) };
  }

  async prepare() {}
  async disableNetwork() {}
  async sample() { return { running: Boolean(this.running), cpuPercent: 0, outputBytes: 0 }; }
  async remove(name: string) { this.removed.push(name); this.running = undefined; }
  async listRuns() { return []; }
}
