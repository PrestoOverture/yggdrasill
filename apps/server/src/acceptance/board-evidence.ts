import { isDeepStrictEqual } from "node:util";
import type { AcceptanceCheck, AcceptanceConcern, AcceptanceIsolation, AcceptanceRunReport, Board, BoardRun, Feature, Sample } from "@ygg/protocol";
import { bodyHash } from "../board/body-hash.js";
import { reportFile } from "../board/files.js";
import { git, gitLine, isBoardMetadataPath, readCommittedSource } from "../board/git.js";
import { boundTestMatcher } from "../board/junit.js";
import { matchPaths } from "../board/pathspecs.js";
import type { BoardVerificationRecord } from "../board/verification.js";
import { testCaseKey } from "../m8/falsification.js";
import type { TaskRecord } from "../store/m8.js";
import type { FrozenBindings, PackageVersion } from "./packages.js";
import { acceptanceFailingCount } from "./task-evidence.js";

type Anchor = {
  featureId: string;
  sampleId: string;
  synthetic: boolean;
  paths: string[];
  cases: string[];
  test?: Sample["test"];
  bodyHash?: string;
  publicKeys?: string[];
  outcome: "pass" | "fail" | "error" | "missing";
  proof: boolean;
  proofKind?: AcceptanceCheck;
};

export type AcceptanceLandRecord = {
  id: string;
  source: "acceptance";
  kind: "land";
  commit: string;
  candidateSha: string;
  targetSha: string;
  boardRefSha?: string;
  workItemId: string;
  packageId: string;
  version: number;
  isolation: AcceptanceIsolation;
  at: string;
  anchors: Anchor[];
  frozenBindingRev?: number;
  unanchored?: {
    test: string;
    featureId: string;
    sampleId?: string;
    reason: "binding_not_new_test" | "binding_unknown_feature" | "binding_unknown_sample" | "binding_board_unavailable";
  }[];
  withheld?: string;
  concern?: AcceptanceConcern;
  affectedPaths: Record<string, string[]>;
};

export type AcceptanceDiagnosticRecord = {
  id: string;
  source: "acceptance";
  kind: "diagnostic";
  landId: string;
  featureId: string;
  sampleId: string;
  commit: string;
  at: string;
  outcome: Anchor["outcome"];
};

export function mappedOutcome(report: AcceptanceRunReport, names: string[]): Anchor["outcome"] {
  if (report.outcome === "infra_error" || report.infraError) return "error";
  const outcomes = names.map(name => report.tests.find(test => test.test === name && test.kind === "new")?.outcome);
  if (outcomes.includes("fail")) return "fail";
  if (outcomes.includes("error")) return "error";
  return outcomes.every(outcome => outcome === "pass") ? "pass" : "missing";
}

export function changedBindingRev(frozen: FrozenBindings | undefined, features: Board["features"],
  selected?: { featureId: string; sampleId: string }) {
  if (!frozen) return;
  for (const anchor of frozen.anchors) {
    if (selected && (anchor.featureId !== selected.featureId || anchor.sampleId !== selected.sampleId)) continue;
    const feature = features.find(feature => feature.id === anchor.featureId);
    const sample = feature?.samples.find(sample => sample.id === anchor.sampleId);
    if (!feature || !isDeepStrictEqual(feature.paths, anchor.paths) ||
        (anchor.sampleId !== undefined && (!sample || !isDeepStrictEqual(sample.test, anchor.test)))) return frozen.rev;
  }
}

export async function makeAcceptanceLand(root: string, board: Board | undefined | null, record: TaskRecord, version: PackageVersion,
  changed: string[], run?: BoardRun): Promise<AcceptanceLandRecord> {
  const { item, integrationId, acceptanceResult: result } = record;
  const commit = item.candidateSha!;
  const targetSha = item.targetSha!;
  const exact = result?.candidateSha === commit && result.targetSha === targetSha &&
    result.version === version.version && result.integrationId === integrationId;
  const frozenNew = new Map(version.baseRuns?.[0]?.tests.filter(test => test.kind === "new").map(test => [test.test, test]));
  const keeps = result?.report.tests.filter(test => test.kind === "keep") ?? [];
  const keepsPassed = keeps.length > 0 && keeps.every(test => test.outcome === "pass");
  const frozenRuns = version.baseRuns ?? [];
  const withheld = record.packageExposed ? "Acceptance package exposed" :
    record.suppressAcceptanceProof ? "Merge used an override" :
    !exact ? "Kept acceptance from the earlier candidate" :
    result.report.outcome !== "pass" ? "Acceptance did not pass" : undefined;
  const anchors: Anchor[] = [];
  const unanchored: NonNullable<AcceptanceLandRecord["unanchored"]> = [];
  const features = board?.features ?? [];
  const mappedFeatures = new Set<string>();
  for (const [name, binding] of Object.entries(version.privateReport.bindings ?? {})) {
    const { featureId, sampleId } = binding;
    if (!frozenNew.has(name)) {
      unanchored.push({ test: name, ...binding, reason: "binding_not_new_test" });
      continue;
    }
    const feature = features.find(feature => feature.id === featureId);
    if (!feature) {
      unanchored.push({ test: name, ...binding, reason: board === null ? "binding_board_unavailable" : "binding_unknown_feature" });
      continue;
    }
    mappedFeatures.add(featureId);
    const sample = feature.samples.find(sample => sample.id === sampleId);
    if (sampleId !== undefined && !sample) {
      unanchored.push({ test: name, ...binding, reason: "binding_unknown_sample" });
      continue;
    }
    const frozen = version.privateReport.frozen?.anchors.find(anchor =>
      anchor.featureId === featureId && anchor.sampleId === sampleId);
    const anchorId = sampleId ?? availableAcceptanceSampleId(feature, item.number);
    const anchor = anchors.find(anchor => anchor.featureId === featureId && anchor.sampleId === anchorId);
    if (anchor) anchor.cases.push(name);
    else anchors.push({
      featureId, sampleId: anchorId, synthetic: sample === undefined, paths: frozen?.paths ?? feature.paths,
      cases: [name], test: frozen ? frozen.test : sample?.test, outcome: "missing", proof: false,
    });
  }

  for (const anchor of anchors) {
    if (exact && !record.packageExposed) anchor.outcome = mappedOutcome(result.report, anchor.cases);
    if (withheld || anchor.outcome !== "pass") continue;
    const feature = features.find(feature => feature.id === anchor.featureId);
    if (!feature || !acceptanceAnchorMatches(feature, anchor)) continue;
    // A sample that stands for a group gets no independent proof.
    const proven = feature.samples.find(sample => sample.id === anchor.sampleId);
    if (proven?.covers && !proven.test) continue;
    const redOn = (report: AcceptanceRunReport, name: string) =>
      report.outcome !== "infra_error" && !report.infraError &&
      report.tests.some(test => test.test === name && test.kind === "new" && test.outcome === "fail");
    if (frozenRuns.length !== 2 || !anchor.cases.every(name =>
      frozenRuns.every(run => redOn(run, name)) &&
      (targetSha === version.baseSha || (result!.movedBase && redOn(result!.movedBase, name))))) continue;
    const proofKind = anchor.cases.every(name => frozenNew.get(name)?.check === "structure") ? "structure" : "behaviour";
    if (proofKind === "structure" && !keepsPassed) continue;
    const test = anchor.test;
    if (test) {
      const file = reportFile(root, test.file);
      if (!file || !run) continue;
      const source = await readCommittedSource(root, commit, file);
      if (source === undefined) continue;
      const matcher = await boundTestMatcher(test, async () => source);
      const cases = run.results.filter(result => result.file === file &&
        (matcher ? matcher(result) : result.name === test.name));
      const hash = bodyHash(file, source, test.name);
      if (!hash || (test.bodyHash !== undefined && test.bodyHash !== hash) ||
          !cases.length || cases.some(test => test.status !== "passed")) continue;
      anchor.bodyHash = hash;
      anchor.publicKeys = cases.map(testCaseKey);
    }
    anchor.proof = true;
    anchor.proofKind = proofKind;
  }

  const concern: AcceptanceConcern | undefined = record.landOverride === "acceptance_failed" ? {
    code: "acceptance_overridden", workItemId: item.id, taskNumber: item.number, failingCount: acceptanceFailingCount(record),
  } : undefined;
  const paths = changed.filter(path => !isBoardMetadataPath(path));
  const affected = await Promise.all(features.map(async feature => {
    if (!withheld) return;
    const related = item.featureIds.includes(feature.id) || mappedFeatures.has(feature.id);
    const matches = [...await matchPaths(root, paths, feature.paths, commit)];
    if (matches.length || related) return [feature.id, matches.length ? matches : paths] as const;
  }));
  const affectedPaths = Object.fromEntries(affected.filter(entry => entry !== undefined));
  return {
    id: `acceptance-land-${integrationId}`, source: "acceptance", kind: "land", commit, candidateSha: commit,
    targetSha, boardRefSha: item.boardRefSha, workItemId: item.id, packageId: version.packageId, version: version.version,
    isolation: version.isolation, at: item.updatedAt, anchors, concern, affectedPaths, withheld,
    ...(version.privateReport.frozen && { frozenBindingRev: version.privateReport.frozen.rev }),
    ...(unanchored.length && { unanchored }),
  };
}

function availableAcceptanceSampleId(feature: Feature, taskNumber: number) {
  let id = `acceptance-${taskNumber}`;
  while (feature.samples.some(sample => sample.id === id)) id += "-sample";
  return id;
}

export function acceptanceAnchorMatches(feature: Pick<Feature, "samples" | "paths">, anchor: Anchor) {
  if (!isDeepStrictEqual(feature.paths, anchor.paths)) return false;
  const sample = feature.samples.find(sample => sample.id === anchor.sampleId);
  return anchor.synthetic ? !sample : !!sample && isDeepStrictEqual(sample.test, anchor.test);
}

export function withAcceptanceSamples<T extends Feature>(feature: T, lands: AcceptanceLandRecord[], language?: string): T {
  const ids = new Set(feature.samples.map(sample => sample.id));
  const samples = [...feature.samples];
  for (const { anchors } of lands) {
    for (const anchor of anchors) {
      if (anchor.featureId !== feature.id || !anchor.synthetic || ids.has(anchor.sampleId)) continue;
      ids.add(anchor.sampleId);
      samples.push({ id: anchor.sampleId, text: /^zh(?:-|$)/i.test(language ?? "") ? "验收测试" : "Acceptance test", layer: "intent" });
    }
  }
  return { ...feature, samples };
}

export async function acceptanceLandHistory(root: string, head: string, records: readonly BoardVerificationRecord[]) {
  const lands = records.filter(record => record.source === "acceptance" && record.kind === "land");
  const applicable = await Promise.all(lands.map(land => land.commit === head ||
    git(root, "merge-base", "--is-ancestor", land.commit, head).then(() => true, () => false)));
  return lands.filter((_, index) => applicable[index]);
}

async function findAcceptanceConcern(root: string, head: string, featureId: string, lands: AcceptanceLandRecord[]) {
  for (const land of [...lands].reverse()) {
    if (land.anchors.some(anchor => anchor.featureId === featureId && anchor.proof)) return;
    if (!land.concern || !Object.hasOwn(land.affectedPaths, featureId)) continue;
    const paths = land.affectedPaths[featureId];
    if (paths.length && land.commit !== head) {
      const literalPaths = paths.map(path => `:(literal)${path}`);
      const touched = await gitLine(root, "log", "--first-parent", "--format=%H", `${land.commit}..${head}`, "--", ...literalPaths);
      const reverted = await Promise.all(touched.split("\n").filter(Boolean).map(commit =>
        git(root, "diff", "--quiet", land.targetSha, commit, "--", ...literalPaths).then(() => true, () => false)));
      if (reverted.includes(true)) continue;
    }
    return { commit: land.commit, concern: land.concern };
  }
}

export async function acceptanceSceneConcerns(root: string, head: string, features: readonly Pick<Feature, "id">[],
  records: readonly BoardVerificationRecord[], seenCommit?: string) {
  const concerns = new Map<string, { concern: AcceptanceConcern; unseen: boolean }>();
  if (!records.some(record => record.source === "acceptance" && record.kind === "land" && record.concern)) return concerns;
  const lands = await acceptanceLandHistory(root, head, records);
  const seen = new Map<string, Promise<boolean>>();
  await Promise.all(features.map(async ({ id }) => {
    const active = await findAcceptanceConcern(root, head, id, lands);
    if (!active) return;
    let wasSeen = seen.get(active.commit);
    if (!wasSeen && seenCommit) {
      wasSeen = git(root, "merge-base", "--is-ancestor", active.commit, seenCommit).then(() => true, () => false);
      seen.set(active.commit, wasSeen);
    }
    concerns.set(id, { concern: active.concern, unseen: !await wasSeen });
  }));
  return concerns;
}
