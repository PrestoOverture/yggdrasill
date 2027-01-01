import { expect, test } from "bun:test";
import { workItemSchema } from "@ygg/protocol";
import { lineOffer, taskLines } from "../src/m8/task-lines.js";
import type { TaskRecord } from "../src/store/m8.js";

function ready(number: number, lower?: TaskRecord): TaskRecord {
  const id = String(number);
  const at = new Date().toISOString();
  const candidateSha = id.padStart(40, "0");
  const targetSha = lower?.item.candidateSha ?? "0".repeat(40);
  return { chainId: id, item: workItemSchema.parse({
    id, number, projectId: "project", title: id, brief: id, profileId: "worker", branch: "ygg/" + id,
    targetBranch: "main", featureIds: [], dependsOn: lower ? [lower.item.id] : [], overlappingWorkItemIds: [],
    state: "ready", createdAt: at, updatedAt: at, candidateSha, targetSha, tipSha: candidateSha, baseSha: targetSha,
    checks: { candidateSha, outcome: "passed", command: "true", cwd: ".", timeoutSec: 60, exitCode: 0, finishedAt: at },
    reviewVerdict: { outcome: "approved", summary: "OK" }, diffStat: "",
    buildsOn: lower && { workItemId: lower.item.id, taskNumber: lower.item.number, candidateSha: targetSha },
  }) };
}

test("only a fully checked, approved, idle line can supply a dispatch base", () => {
  const root = ready(1);
  const upper = ready(2, root);
  const sibling = ready(3, root);
  const tasks = [root, upper, sibling];
  const plan = (...ids: string[]) => taskLines(tasks, () => false).plan("main", ids);
  expect(plan("2", "1")).toEqual({ buildsOn: { workItemId: "2", taskNumber: 2, candidateSha: upper.item.candidateSha! } });
  expect(plan("2", "3").wait?.dependency.code).toBe("merge");
  expect(taskLines(tasks, r => r === root).plan("main", ["2"]).wait?.dependency).toMatchObject({ code: "ready", taskNumber: 1 });
  expect(taskLines(tasks, () => false).plan("other", ["2"]).wait?.dependency.code).toBe("merge");
  root.item.hostCheckRunning = true;
  expect(plan("2").wait?.dependency.code).toBe("ready");
  delete root.item.hostCheckRunning;
  root.item.reviewVerdict = { outcome: "concern", summary: "Concern" };
  expect(plan("2").wait?.dependency.code).toBe("merge");
  root.item.reviewVerdict = { outcome: "approved", summary: "OK" };
  root.acceptance = { packageId: "pkg", version: 1, baseSha: root.item.targetSha! };
  expect(plan("2").wait?.dependency.code).toBe("merge");
  delete root.acceptance;
  root.item.checks = { outcome: "unavailable", candidateSha: root.item.candidateSha! };
  expect(plan("2").wait?.dependency.code).toBe("merge");
  root.item.candidateSha = "f".repeat(40);
  expect(plan("2").wait?.dependency.code).toBe("changed");
});

test("ordinary queued work goes first, and landing a parent frees its children's slots", () => {
  const root = ready(1);
  const children = Array.from({ length: 6 }, (_, i) => ready(i + 2, root));
  const ordinary = ready(8);
  const tasks = [root, ...children, ordinary];
  const schedule = taskLines(tasks, () => false);
  expect(schedule.queue().map(r => r.item.number)).toEqual([1, 8, 2, 3, 4, 5, 6, 7]);
  expect(schedule.plan("main", ["8"]).wait?.dependency.code).toBe("project_full");
  root.item = workItemSchema.parse({ ...root.item, state: "landed", landedAt: new Date().toISOString() });
  expect(schedule.plan("main", ["8"]).wait).toBeUndefined();
  expect(schedule.plan("main", ["1"])).toEqual({});
});

test("a line is offered only when every Task in it can merge without a question", () => {
  const root = ready(1);
  const upper = ready(2, root);
  upper.item = { ...upper.item, mergeFirst: 1 };
  const tasks = [root, upper];
  const offer = (busy?: TaskRecord) => lineOffer(upper, id => tasks.find(task => task.item.id === id), task => task === busy);
  expect(offer()).toMatchObject({ enabled: true, candidates: [{ taskNumber: 1 }, { taskNumber: 2, subject: "2" }] });
  expect(offer(root)).toMatchObject({ enabled: false, taskNumber: 1, code: "busy" });
  root.item.hostCheckRunning = true;
  expect(offer()).toMatchObject({ taskNumber: 1, code: "busy" });
  delete root.item.hostCheckRunning;
  upper.item.reviewVerdict = { outcome: "concern", summary: "Concern" };
  expect(offer()).toMatchObject({ taskNumber: 2, code: "not_approved" });
  upper.item.reviewVerdict = { outcome: "approved", summary: "OK", mergeNote: "Back up first" };
  expect(offer()).toMatchObject({ candidates: [{}, { mergeNote: "Back up first" }] });
  upper.item.checks = { outcome: "unavailable", candidateSha: upper.item.candidateSha! };
  expect(offer()).toMatchObject({ taskNumber: 2, code: "confirmation_required" });
  root.item.candidateSha = "f".repeat(40);
  expect(offer()).toMatchObject({ enabled: false, taskNumber: 1, code: "base_changed" });
});
