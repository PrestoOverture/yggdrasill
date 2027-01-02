import { stat } from "node:fs/promises";
import { relative } from "node:path";
import {
  boardSampleSceneFields, boardSampleSceneSchema, boardSampleSceneText, MAX_SAMPLE_GROUP_TESTS,
  type BoardRun, type BoardSampleScene, type TestIdentity, type TestResult,
} from "@ygg/protocol";
import { acceptanceAnchorMatches, acceptanceLandHistory, changedBindingRev, withAcceptanceSamples } from "../acceptance/board-evidence.js";
import type { FrozenBindings } from "../acceptance/packages.js";
import type { OpenTasks } from "./activity.js";
import { testSourceBlock } from "./body-hash.js";
import { boardPath, isMissing, loadBoard, readTestSource, reportFile } from "./files.js";
import { BoardError, git, gitLine, type Repository } from "./git.js";
import { testParts } from "./groups.js";
import { boundTestMatcher, boundTestResult, skipReason } from "./junit.js";
import { getRunningBoardVerify } from "./run.js";
import { boardStatePath, readBoardState } from "./state.js";
import { boardTestClaims, createBoardView, groupResult, sampleKey, withPlanned } from "./view.js";
import type { BoardVerificationRecord } from "./verification.js";
import type { BoardVerifier } from "./verify.js";

async function resolveTestFile(root: string, file: string) {
  try {
    await boardPath(root, file);
    const identity = reportFile(root, file);
    if (identity === undefined) return;
    const path = await boardPath(root, identity);
    const info = await stat(path).catch(error => {
      if (!isMissing(error)) throw error;
    });
    if (info && !info.isFile()) return;
    return { identity, path, exists: info !== undefined };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (error instanceof BoardError || code === "ENOTDIR" || code === "ELOOP") return;
    throw error;
  }
}

type GroupTests = NonNullable<BoardSampleScene["groupTests"]>;

/** Keep report order within each status without sorting or copying the full run. */
function groupTests(rows: readonly TestResult[]): GroupTests {
  const items: GroupTests["items"] = [];
  for (const status of ["failed", "skipped", "passed"] as const) {
    for (const row of rows) {
      if (items.length === MAX_SAMPLE_GROUP_TESTS) break;
      if (row.status !== status) continue;
      // pytest reports classes separately, and its own name around every test, which says nothing.
      const { suite, title } = testParts(row);
      const message = status === "skipped" ? skipReason(row.message) : undefined;
      items.push({ name: suite ? `${suite} > ${title}` : title, status, ...(message && { message }) });
    }
  }
  return { items, remaining: rows.length - items.length };
}

async function sampleHistory(
  runs: BoardRun[], resultOf: (results: TestResult[]) => TestResult | undefined | Promise<TestResult | undefined>,
  labels: ReturnType<typeof boardSampleSceneText>["result"],
): Promise<BoardSampleScene["history"]> {
  const history: BoardSampleScene["history"] = [];
  for (let i = runs.length - 1; i >= 0 && history.length < 5; i--) {
    const { commit, startedAt, results } = runs[i];
    const result = await resultOf(results);
    if (result) history.push({
      commit, startedAt, result: {
        code: result.status, text: labels[result.status],
        ...(result.failureKind && { failureKind: result.failureKind }),
      }, durationMs: result.durationMs ?? null,
    });
  }
  return history;
}

export async function createBoardSampleScene(repo: Repository, featureId: string, sampleId: string,
  verifications: readonly BoardVerificationRecord[] = [], verifier?: BoardVerifier, projectId?: string,
  readyBindings: FrozenBindings[] = [], openTasks?: OpenTasks): Promise<BoardSampleScene> {
  // The selected binding is validated below so an unsafe file can render as missing source.
  const board = await loadBoard(repo.root, { checkSamplePaths: false });
  const feature = board.features.find(feature => feature.id === featureId);
  if (!feature) throw new BoardError(404, "Feature not found");
  const head = await gitLine(repo.root, "rev-parse", "--verify", "HEAD");
  const lands = await acceptanceLandHistory(repo.root, head, verifications);
  const sample = withAcceptanceSamples(feature, lands, board.language).samples.find(sample => sample.id === sampleId);
  if (!sample) throw new BoardError(404, "Sample not found");

  const { runs } = readBoardState(await boardStatePath(repo));
  const test = sample.test;
  const file = test ? await resolveTestFile(repo.root, test.file) : undefined;
  const committedSample = feature.samples.some(candidate => candidate.id === sampleId);
  const viewSample = test && !file ? { ...sample, test: { ...test, file: "" } } : sample;
  const safeFeature = { ...feature, samples: committedSample ? [viewSample] : [] };
  // A group stands for what no other sample of the Board holds, so all of them take part.
  const covers = !test ? sample.covers : undefined;
  const claimsFor = (results: TestResult[]) =>
    boardTestClaims(repo.root, board.features, results, file => readTestSource(repo.root, file));
  const latest = runs.at(-1)?.results;
  const latestClaims = covers && latest ? await claimsFor(latest) : undefined;
  const key = sampleKey(featureId, sampleId);
  const rows = latestClaims?.get(key);
  const view = await createBoardView(repo.root, { ...board, features: [safeFeature] },
    { runs }, new Map(), undefined, verifications, undefined, latestClaims);
  const sampleView = view.features[0].samples.find(sample => sample.id === sampleId);
  if (!sampleView) throw new BoardError(404, "Sample not found");
  const text = boardSampleSceneText(board.language);
  const verification = sampleView.verification;
  const proofSha = verification?.commit ?? verification?.candidateSha;
  const structureProofText = verification?.source === "acceptance" && verification.state === "verified" &&
    verification.proofKind === "structure" && proofSha ? text.structureProof(proofSha) : undefined;
  let source: BoardSampleScene["source"] = { code: "not_found", text: covers ? text.groupSource : text.sourceMissing };
  if (test && file?.exists) {
    // The source and line numbers refer to the returned commit, even in a dirty checkout.
    const text = await git(repo.root, "cat-file", "blob", `${view.head}:${relative(repo.root, file.path)}`).catch(error => {
      if (error.code !== 128) throw error;
    });
    const block = text === undefined ? undefined : testSourceBlock(file.identity, text, test.name);
    if (block) source = { code: "found", file: file.identity, ...block, commit: view.head };
  }

  let history: BoardSampleScene["history"] = [];
  if (test && file) {
    const identity = { ...test, file: file.identity };
    const matches = await boundTestMatcher(identity, () => readTestSource(repo.root, file.identity));
    history = await sampleHistory(runs, results => boundTestResult(results, identity, matches), text.result);
  } else if (covers) {
    const group = reportFile(repo.root, covers.file);
    history = await sampleHistory(runs, async results => {
      const matches = results === latest ? rows : (await claimsFor(results)).get(key);
      return group && matches ? groupResult(group, matches) : undefined;
    }, text.result);
  }
  const params = { featureId, sampleId };
  const land = [...lands].reverse().find(land => land.anchors.some(a => a.featureId === featureId && a.sampleId === sampleId));
  const anchor = land?.anchors.find(a => a.featureId === featureId && a.sampleId === sampleId);
  const frozenBindingRev = readyBindings.map(pin => changedBindingRev(pin, [feature], params)).find(rev => rev !== undefined)
    ?? (anchor && !acceptanceAnchorMatches(feature, anchor) ? land?.frozenBindingRev : undefined);
  const { disabledReason, runningVerify } = verifier ? await verifier.availability(repo, params, projectId) : {
    disabledReason: "Board verification service is unavailable",
    runningVerify: getRunningBoardVerify(repo),
  };
  return boardSampleSceneSchema.parse({
    // The view above saw only this sample; whether it is planned depends on the feature's other ones.
    ...boardSampleSceneFields(openTasks ? withPlanned(feature, sampleView, openTasks) : sampleView, board.language),
    version: 1, featureId, language: board.language,
    ...(rows?.length && { groupTests: groupTests(rows) }),
    ...(frozenBindingRev !== undefined && { frozenBindingRev }),
    boundBy: test || covers ? text.bindingAuthor : null,
    failureMessage: sampleView.status === "failed" ? sampleView.result?.message ?? null : null,
    ...(sampleView.status === "failed" && sampleView.result?.failureKind && { failureKind: sampleView.result.failureKind }),
    ...(verification && { verification: { ...verification, ...(structureProofText && { text: structureProofText }) } }),
    ...(runningVerify && { runningVerify }),
    verifyIntent: { code: "verify_sample", params, enabled: disabledReason === null, disabledReason },
    source,
    history,
    intents: [
      { code: "zoom_to_feature", params: { featureId }, enabled: true, disabledReason: null },
      { code: "zoom_out", enabled: true, disabledReason: null },
      { code: "ask_agent", params: { anchor: { featureId, sampleId } }, enabled: true, disabledReason: null },
    ],
  });
}
