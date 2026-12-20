import { randomUUID } from "node:crypto";
import type { Board, Sample, Project, AcceptanceReadiness, AcceptanceRunReport, AcceptanceTestResult } from "@ygg/protocol";
import type {
  acceptanceCancelInputSchema, acceptanceFreezeInputSchema, acceptanceFreezeOutputSchema,
  acceptanceReviseInputSchema, acceptanceStatusOutputSchema, AcceptanceSettings,
} from "@ygg/protocol";
import type { z } from "zod";
import { committedBoard } from "../board/files.js";
import { currentBoardRef } from "../board/ref.js";
import { BoardError, gitLine } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import type { Store } from "../store/index.js";
import { acceptanceDigest, packageFileEntries, runAcceptance, type AcceptanceRunOptions, type ContainerEngine } from "./runner.js";

type Freeze = z.infer<typeof acceptanceFreezeInputSchema>;
type Status = z.infer<typeof acceptanceStatusOutputSchema>;
type Problem = NonNullable<Status["problems"]>[number];
type Settings = AcceptanceSettings & { image: string };

export type FrozenBindings = {
  sha: string;
  rev: number;
  anchors: { featureId: string; sampleId?: string; paths: string[]; test?: Sample["test"] }[];
};

export type PackageVersion = Omit<Status, "activeVersion" | "retired"> & {
  volume: string;
  digest: string;
  settings: Settings;
  chainId?: string;
  privateReport: { bindings?: Freeze["bindings"]; reason?: string; frozen?: FrozenBindings };
};
export type PackageRecord = {
  packageId: string;
  activeVersion?: number;
  retired?: true;
  versions: PackageVersion[];
};
export type PackageAttachment = { packageId: string; version: number; baseSha: string };
export type PackageWake = Pick<Status, "packageId" | "version" | "state" | "infraError"> & { problems?: Problem["code"][] };

const probeReasons = {
  missing: "Docker is not installed or not on PATH.",
  unreachable: "Docker is not running or cannot be reached.",
  remote: "The configured Docker endpoint cannot be checked locally.",
};

export const volumePrefix = "ygg-acc-";
const packageIdPattern = /acc_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;

function sameClassification(expected: AcceptanceTestResult | undefined, actual: AcceptanceTestResult) {
  return expected?.kind === actual.kind && (expected.check ?? "behaviour") === (actual.check ?? "behaviour");
}

function checkBase([first, second]: AcceptanceRunReport[]): Problem[] {
  const before = new Map(first.tests.map(test => [test.test, test]));
  const after = new Map(second.tests.map(test => [test.test, test]));
  const problems: Problem[] = [];
  const names = new Set([...before.keys(), ...after.keys()]);
  for (const test of names) {
    const a = before.get(test);
    const b = after.get(test);
    if (!b || !sameClassification(a, b)) problems.push({ code: "test_set_changed", test });
    if (a && b && a.outcome !== b.outcome) problems.push({ code: "unstable", test });
    const codes = new Set<Problem["code"]>();
    for (const result of [a, b]) {
      if (result?.kind === "new" && result.outcome === "pass") codes.add("new_passes_on_base");
      if (result?.kind === "new" && result.outcome === "error") codes.add("new_error_on_base");
      if (result?.kind === "keep" && result.outcome !== "pass") codes.add("keep_not_passing_on_base");
    }
    for (const code of codes) problems.push({ code, test });
  }
  if ([first, second].some(run => !run.tests.some(test => test.kind === "new"))) problems.push({ code: "no_new_tests" });
  return problems;
}

function checkBindings(bindings: NonNullable<Freeze["bindings"]>, baseRuns: AcceptanceRunReport[], board: Board | undefined) {
  const problems: Problem[] = [];
  const newNames = baseRuns.map(run => new Set(run.tests.filter(test => test.kind === "new").map(test => test.test)));
  for (const [test, binding] of Object.entries(bindings)) {
    if (!newNames.every(names => names.has(test))) problems.push({ code: "binding_not_new_test", test, ...binding });
    const feature = board?.features.find(feature => feature.id === binding.featureId);
    if (!feature) problems.push({ code: "binding_unknown_feature", test, ...binding });
    else if (binding.sampleId !== undefined && !feature.samples.some(sample => sample.id === binding.sampleId)) {
      problems.push({ code: "binding_unknown_sample", test, ...binding });
    }
  }
  return problems;
}

function statusFields({ volume: _volume, digest: _digest, settings: _settings, chainId: _chain, privateReport: _report, ...status }: PackageVersion): Status {
  return status;
}

export function createAcceptancePackages(store: Store, engine: ContainerEngine, dataDir: string,
  wake: (project: Project, signal: PackageWake, chainId: string) => void, runOptions?: AcceptanceRunOptions,
  stageCheck?: (project: Project, check: Pick<PackageVersion, "packageId" | "version" | "state" | "infraError">) => (() => void) | undefined) {
  const db = store.m8;
  const active = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let stopped = false;
  let probe: { until: number; result: ReturnType<ContainerEngine["probe"]> } | undefined;

  let lastProbe: Awaited<ReturnType<ContainerEngine["probe"]>> | undefined;
  async function readiness(projectId: string, image = db.project(projectId).settings.acceptance?.image,
    refresh = false): Promise<AcceptanceReadiness> {
    if (!probe || refresh || Date.now() >= probe.until) {
      probe = { until: Date.now() + 5000, result: engine.probe().catch(() => "unreachable" as const) };
    }
    const result = await probe.result;
    lastProbe = result;
    if (result !== "ready") return { ready: false, reason: probeReasons[result] };
    if (!image) return { ready: false, reason: "No default acceptance image. Supply an image in acceptance_freeze." };
    return { ready: true };
  }

  function get(projectId: string, packageId: string): PackageRecord {
    const record = db.acceptance.get(projectId, packageId);
    if (!record) throw new ApiError(404, "Acceptance package not found in this project");
    return record;
  }

  function save(projectId: string, record: PackageRecord, version: PackageVersion) {
    const versions = [...record.versions];
    versions[version.version - 1] = version;
    db.acceptance.set(projectId, record.packageId, {
      ...record, versions, activeVersion: version.state === "frozen" ? version.version : record.activeVersion,
    });
  }

  function finish(project: Project, record: PackageRecord, version: PackageVersion, chainId: string) {
    const { packageId, state, infraError, problems } = version;
    const publish = store.transaction(() => {
      save(project.id, record, { ...version, step: undefined, stalled: undefined });
      wake(project, { packageId, version: version.version, state, infraError,
        problems: problems && [...new Set(problems.map(problem => problem.code))] }, chainId);
      return stageCheck?.(project, version);
    });
    publish?.();
  }

  function launch(project: Project, record: PackageRecord, input: Omit<PackageVersion, "digest" | "version" | "volume" | "state">,
    files: Freeze["files"], chainId: string,
    copy?: { source: PackageVersion; deleteFiles: string[] }):
      z.infer<typeof acceptanceFreezeOutputSchema> {
    if (stopped) throw new ApiError(409, "Server is stopping");
    const { packageId } = record;
    const version = record.versions.length + 1;
    const volume = `${volumePrefix}${packageId}-v${version}`;
    const initial: PackageVersion = { ...input, packageId, version, volume, digest: "", chainId, state: "checking", step: "container" };
    const publish = store.transaction(() => {
      save(project.id, record, initial);
      return stageCheck?.(project, initial);
    });
    publish?.();
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => get(project.id, packageId);
    const update = (patch: Partial<PackageVersion>) => {
      const record = current();
      const existing = record.versions[version - 1];
      if (existing.state === "checking") save(project.id, record, { ...existing, ...patch });
    };
    const done = Promise.resolve().then(async () => {
      const baseRuns: AcceptanceRunReport[] = [];
      let infraError: string | undefined;
      const bindings = initial.privateReport.bindings;
      let board: Board | undefined;
      try {
        // Capture the public mapping before either base check, including for a
        // revision. Keep only the mapped paths and tests in the private report.
        if (bindings && Object.keys(bindings).length) {
          const sha = (await currentBoardRef(project.path)).sha || initial.baseSha;
          board = await committedBoard(project.path, sha);
          if (board) {
            const features = board.features;
            const anchors = Object.values(bindings).flatMap(binding => {
              const feature = features.find(feature => feature.id === binding.featureId);
              const sample = feature?.samples.find(sample => sample.id === binding.sampleId);
              return feature ? [{ ...binding, paths: feature.paths, test: sample?.test }] : [];
            });
            update({ privateReport: { ...initial.privateReport, frozen: { sha, rev: board.rev, anchors } } });
          }
        }
        const { image } = initial.settings;
        let digest: string;
        if (copy) {
          digest = await engine.revisePackage({ volume, image, files, deleteFiles: copy.deleteFiles,
            sourceVolume: copy.source.volume, sourceDigest: copy.source.digest }, signal);
        } else {
          digest = acceptanceDigest(packageFileEntries(files));
          await engine.writePackage(volume, image, files, signal);
        }
        update({ digest });
        for (let i = 0; i < 2; i++) {
          signal.throwIfAborted();
          const report = await runAcceptance(engine, {
            packageId, volume, digest, projectPath: project.path, commit: initial.baseSha,
            settings: initial.settings, isolation: initial.isolation, dataDir,
          }, {
            ...runOptions, signal, onStep: step => update({ step }), onStalled: stalled => update({ stalled }),
          });
          baseRuns.push(report);
          update({ baseRuns });
        }
        const failure = baseRuns.find(run => run.outcome === "infra_error");
        if (failure) infraError = failure.infraError ?? "Acceptance run failed";
      } catch (error) {
        // Probe again on failure: Docker may have stopped since the briefing.
        const runner = !signal.aborted && await readiness(project.id, initial.settings.image, true);
        infraError = error instanceof BoardError ? "Could not read the Board for the acceptance bindings" :
          runner && !runner.ready ? runner.reason : "Could not write or run the acceptance package.";
      }
      let problems: Problem[] | undefined;
      if (!signal.aborted && !infraError) {
        problems = checkBase(baseRuns);
        if (bindings) problems.push(...checkBindings(bindings, baseRuns, board));
      }
      if (signal.aborted || infraError || problems?.length) {
        try {
          await engine.removePackage(volume);
        } catch {
          // Preserve the check outcome even if Docker is unavailable during volume cleanup.
        }
      }
      const record = current();
      const existing = record.versions[version - 1];
      if (existing.state !== "checking") return; // Explicit cancellation already recorded its outcome.
      if (signal.aborted) infraError = "interrupted";
      finish(project, record, {
        ...existing, baseRuns, infraError, problems,
        state: infraError ? "infra_error" : problems?.length ? "rejected" : "frozen",
      }, chainId);
    }).finally(() => active.delete(volume));
    active.set(volume, { controller, done });
    void done.catch(() => console.error("Could not record acceptance check completion"));
    return { packageId, version, state: "checking" };
  }

  return {
    readiness,
    // A Board refresh must never start a probe or a host check.
    unavailableReason(projectId: string) {
      if (lastProbe && lastProbe !== "ready") return probeReasons[lastProbe];
      if (!db.project(projectId).settings.acceptance?.image && !db.acceptance.list(projectId).some(p => p.activeVersion && !p.retired))
        return "No default acceptance image or active acceptance package.";
    },

    version(projectId: string, { packageId, version }: Pick<PackageAttachment, "packageId" | "version">) {
      const record = db.acceptance.get(projectId, packageId);
      return record?.versions[version - 1];
    },

    replacement(projectId: string, attachment: PackageAttachment) {
      const record = db.acceptance.get(projectId, attachment.packageId);
      const latest = record?.versions.at(-1);
      const replacement = record?.activeVersion && record.activeVersion > attachment.version
        ? record.versions[record.activeVersion - 1] : latest?.state === "checking" ? latest : undefined;
      if (replacement && replacement.version > attachment.version) return replacement;
    },

    async run(project: Project, version: PackageVersion, commit: string, options: AcceptanceRunOptions) {
      const report = await runAcceptance(engine, {
        packageId: version.packageId, volume: version.volume, digest: version.digest, projectPath: project.path,
        commit, settings: version.settings, isolation: version.isolation, dataDir,
      }, { ...runOptions, ...options });
      if (report.outcome === "infra_error") return report;
      const expected = new Map(version.baseRuns?.[0]?.tests.map(test => [test.test, test]));
      if (report.tests.length !== expected.size || report.tests.some(test => !sameClassification(expected.get(test.test), test))) {
        return { ...report, outcome: "error" as const, infraError: "The reported test set differs from the frozen package" };
      }
      return report;
    },

    async freeze(project: Project, input: Freeze, chainId: string, authorize: () => void) {
      if (input.cacheMounts !== undefined) throw new ApiError(400, "Acceptance cache mounts are set in project settings");
      const baseSha = await gitLine(project.path, "rev-parse", "--verify", `${input.baseSha ?? "HEAD"}^{commit}`)
        .catch(() => { throw new ApiError(409, "Acceptance base must be an existing commit"); });
      if (input.baseSha && input.baseSha !== baseSha) throw new ApiError(409, "Acceptance base must be a commit SHA");
      authorize();
      const defaults = db.project(project.id).settings.acceptance;
      const image = input.image ?? defaults?.image;
      if (!image) throw new ApiError(400, "Hidden acceptance is not ready. Provide an acceptance image or set a project default");
      const snapshot = await readiness(project.id, image);
      authorize();
      const packageId = `acc_${randomUUID()}`;
      const ref = launch(project, { packageId, versions: [] }, {
        packageId, baseSha, isolation: input.isolation ?? "in-process", privateReport: { bindings: input.bindings },
        settings: { image, setupCommands: input.setupCommands ?? defaults?.setupCommands,
          network: input.network ?? defaults?.network, cacheMounts: defaults?.cacheMounts },
      }, input.files, chainId);
      return { ...ref, readiness: snapshot };
    },

    status(projectId: string, packageId: string) {
      const { versions, activeVersion, retired } = get(projectId, packageId);
      return { ...statusFields(versions.at(-1)!), activeVersion, retired };
    },

    retire(projectId: string, packageId: string) {
      const record = get(projectId, packageId);
      if (!record.retired) {
        if (!record.activeVersion) throw new ApiError(409, "Only a frozen package can be retired");
        if (record.versions.at(-1)?.state === "checking") throw new ApiError(409, "An acceptance check is still running");
        const attached = db.tasks.list(projectId).some(({ acceptance, item }) =>
          acceptance?.packageId === packageId && !["landed", "cancelled", "discarded", "failed"].includes(item.state));
        if (attached) throw new ApiError(409, "The acceptance package is attached to a non-terminal Task");
        db.acceptance.set(projectId, packageId, { ...record, activeVersion: undefined, retired: true });
      }
      return { packageId, retired: true as const };
    },

    revise(project: Project, input: z.infer<typeof acceptanceReviseInputSchema>, chainId: string) {
      const record = get(project.id, input.packageId);
      const latest = record.versions.at(-1)!;
      if (latest.state === "checking") throw new ApiError(409, "An acceptance check is still running");
      if (!record.activeVersion) throw new ApiError(409, "Only a frozen package can be revised");
      const original = record.versions[(input.fromVersion ?? record.activeVersion) - 1];
      if (original?.state !== "frozen") throw new ApiError(409, "Choose a frozen version of this acceptance package");
      const { packageId, baseSha, isolation, settings } = original;
      return launch(project, record, { packageId, baseSha, isolation,
        settings: { ...settings, cacheMounts: db.project(project.id).settings.acceptance?.cacheMounts },
        privateReport: { bindings: input.bindings ?? original.privateReport.bindings, reason: input.reason },
      }, input.files ?? {}, chainId,
      input.fromVersion === undefined ? undefined : { source: original, deleteFiles: input.deleteFiles ?? [] });
    },

    cancel(project: Project, input: z.infer<typeof acceptanceCancelInputSchema>, chainId: string) {
      const record = get(project.id, input.packageId);
      const version = input.version ?? record.versions.length;
      const existing = record.versions[version - 1];
      if (!existing) throw new ApiError(404, "Acceptance package version not found");
      if (existing.state !== "checking") return { packageId: input.packageId, version, state: existing.state, cancelled: false };
      finish(project, record, { ...existing, state: "infra_error", infraError: "cancelled" }, chainId);
      active.get(existing.volume)?.controller.abort();
      return { packageId: input.packageId, version, state: "infra_error" as const, cancelled: true };
    },

    reconcile(project: Project) {
      for (const record of db.acceptance.list(project.id)) {
        const latest = record.versions.at(-1)!;
        if (latest.state !== "checking" || active.has(latest.volume)) continue;
        finish(project, record, { ...latest, state: "infra_error", infraError: "interrupted" }, latest.chainId ?? randomUUID());
      }
    },

    async stop() {
      stopped = true;
      const jobs = [...active.values()];
      for (const job of jobs) job.controller.abort();
      await Promise.allSettled(jobs.map(job => job.done));
    },

    attach(projectId: string, packageId: string, baseSha: string): PackageAttachment {
      const record = get(projectId, packageId);
      const version = record.activeVersion;
      if (!version) throw new ApiError(409, "Acceptance package has no frozen version");
      if (record.versions[version - 1].baseSha !== baseSha) throw new ApiError(409, "Acceptance package does not match the Task dispatch base");
      return { packageId, version, baseSha };
    },

    guard(projectId: string, attachment: PackageAttachment | undefined, texts: string[], additionalNames: string[] = []) {
      const versions = attachment ? get(projectId, attachment.packageId).versions : [];
      const names = new Set([...additionalNames, ...versions.flatMap(version => [
        ...Object.keys(version.privateReport.bindings ?? {}),
        ...(version.baseRuns?.flatMap(run => run.tests.map(test => test.test)) ?? []),
      ])]);
      for (const text of texts) {
        if (packageIdPattern.test(text) || text.toLowerCase().includes(volumePrefix) ||
            [...names].some(name => name && containsTestName(text, name))) {
          throw new ApiError(409, "Worker-bound text references private acceptance data");
        }
      }
    },
  };
}

function containsTestName(text: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u").test(text);
}

const dockerAccess = /\bdocker\s+(?:(?:volume|cp)\b|run\b[^\r\n;&|]*?\s(?:-v|--volume)(?=\s|=|[^-\s]|$))/i;

export function exposesPackage(text: string) {
  return packageIdPattern.test(text) || text.toLowerCase().includes(volumePrefix) || dockerAccess.test(text);
}
