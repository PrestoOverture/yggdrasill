import { expect, test } from "bun:test";
import { z } from "zod";
import {
  agentQuotaErrorSchema, answerQuestionCardRequestSchema, approvalCardSchema, askCoordinatorQuestionRequestSchema, boardSceneSchema,
  boardViewSchema, questionCardSchema,
  checksUnavailableConfirmationRequiredSchema, clientMessageSchema, conversationCardEntrySchema,
  conversationEntrySchema, conversationHistoryQuerySchema, coordinatorConfigurationChangedSchema, createWorkItemRequestSchema,
  landLineRequestSchema, landLineResponseSchema, mergeLineSchema, mergeFirstRefusedSchema,
  landWorkItemRequestSchema, m8ClientMessageSchema, m8InvalidRequestBodySchema,
  m8ServerMessageSchema, messageWorkItemRequestSchema, partialChecksConfirmationRequiredSchema,
  parseTaskAddress, presetSchema, projectConversationResponseSchema, projectConversationSchema,
  projectSettingsResponseSchema, projectSettingsSchema, providerChangeConfirmationRequiredSchema,
  reassignWorkItemRequestSchema, reassignWorkItemResponseSchema, rebaseWorkItemRequestSchema,
  resolveApprovalCardRequestSchema, resolveApprovalCardResponseSchema, selectCoordinatorRequestSchema,
  runWorkItemHostCheckRequestSchema,
  selectCoordinatorResponseSchema, sendConversationMessageRequestSchema, serverMessageSchema,
  startCoordinatorRefusedSchema, startCoordinatorResponseSchema, type ServerMessage, updateProjectSettingsRequestSchema, workItemCandidateChangedSchema,
  workItemCandidateSchema, workItemCheckSchema, workItemDetailResponseSchema, workItemListResponseSchema,
  workItemHostCheckSchema, workItemMessageSchema, workItemSchema, type WorkItem,
  workItemStateSchema, workItemWaitReasonSchema,
} from "../src/index.js";

test("only a leading Task address with a message routes", () => {
  expect(parseTaskAddress("#2 fix the slug")).toBe(2);
  expect(parseTaskAddress("  #2: fix")).toBe(2);
  expect(parseTaskAddress("#23:fix")).toBe(23);
  expect(parseTaskAddress("\n #1\nfix #2")).toBe(1);
  for (const prose of ["please cancel #2 and tell #1", "#2", " #2:  ", "#12abc", "##2 fix"]) {
    expect(parseTaskAddress(prose)).toBeNull();
  }
});

const golden = await Bun.file(new URL("../fixtures/m8/project.json", import.meta.url)).json();

test("a line lists the offered commits and accepts only explicit, distinct Task selections", () => {
  const first = { workItemId: "one", taskNumber: 1, candidateSha: "a".repeat(40) };
  const second = { workItemId: "two", taskNumber: 2, candidateSha: "b".repeat(40) };
  const offer = mergeLineSchema.parse({ enabled: true, candidates: [
    { ...first, title: "First", subject: "Add data", mergeNote: "Back up first" },
    { ...second, title: "Second", subject: "Add UI" },
  ] });
  const candidates = [first, second].map(({ workItemId, candidateSha }) => ({ workItemId, candidateSha }));
  expect(landLineRequestSchema.parse({ candidates })).toEqual({ candidates });
  for (const invalid of [[first, second], [candidates[0]], [...candidates, candidates[0]], [{ workItemId: "one" }, candidates[1]]]) {
    expect(landLineRequestSchema.safeParse({ candidates: invalid }).success).toBeFalse();
  }
  expect(landLineRequestSchema.safeParse({ candidates, confirmUnreviewed: true }).success).toBeFalse();
  const result = { merged: [first], at: new Date().toISOString(),
    stopped: { ...second, code: "land_refused", reason: "Local edit", refusal: { kind: "local_changes" } } };
  expect(landLineResponseSchema.parse(result)).toEqual(result);
  const workItem = { ...golden.workItems.find((item: WorkItem) => item.state === "ready"),
    buildsOn: first, mergeFirst: 1, mergeLine: offer, mergeLineResult: result };
  expect(workItemSchema.parse(workItem)).toEqual(workItem);
  expect(mergeFirstRefusedSchema.parse({ error: "Merge #1 first", code: "merge_first", buildsOn: first }).buildsOn).toEqual(first);
});

const goldenSchema = z.object({
  revision: z.int().nonnegative(),
  settings: projectSettingsSchema,
  conversation: projectConversationSchema,
  workItems: z.array(workItemSchema),
  entries: z.array(conversationEntrySchema),
  messages: z.array(workItemMessageSchema),
});

test("M8 golden round-trips every Task state, wait reason and conversation card", () => {
  const parsed = goldenSchema.parse(golden);
  expect(parsed).toEqual(golden);
  expect(new Set(parsed.workItems.map(task => task.state))).toEqual(new Set(workItemStateSchema.options));
  expect(new Set(parsed.workItems.flatMap(task => task.state === "waiting" ? [task.wait.reason] : [])))
    .toEqual(new Set(workItemWaitReasonSchema.options));
  const cards = parsed.entries.flatMap(entry => entry.kind === "card" ? [entry.card] : []);
  expect(new Set(cards.map(card => card.kind))).toEqual(new Set([
    "task_created", "task_routed", "task_ready", "task_failed", "task_stalled", "task_base_behind",
    "approval", "question", "task_landed",
  ]));
  expect(cards.flatMap(card => card.kind === "task_ready" ? [card.candidate.checks.outcome] : []))
    .toEqual(["passed", "unavailable", "partial"]);
});

test("a conversation can list the waiting messages, and each start refusal has its own code", () => {
  const conversation = { projectId: "project", coordinator: null };
  expect(projectConversationSchema.parse(conversation)).toEqual(conversation);
  const waiting = { ...conversation, waitingMessageIds: ["message-1", "message-2"] };
  expect(startCoordinatorResponseSchema.parse({ revision: 3, conversation: waiting })).toEqual({ revision: 3, conversation: waiting });
  expect(m8ServerMessageSchema.parse({ type: "m8_conversation", revision: 3, conversation: waiting }))
    .toEqual({ type: "m8_conversation", revision: 3, conversation: waiting });
  for (const code of ["coordinator_active", "no_waiting_messages", "coordinator_configuration_changed"]) {
    expect(startCoordinatorRefusedSchema.parse({ error: "Refused", code })).toEqual({ error: "Refused", code });
  }
});

test("a changed coordinator configuration has one code on refusals and in the conversation", () => {
  const refusal = { error: "Coordinator configuration changed", code: "coordinator_configuration_changed" };
  expect(coordinatorConfigurationChangedSchema.parse(refusal)).toEqual(refusal);
  expect(startCoordinatorRefusedSchema.parse(refusal)).toEqual(refusal);
  expect(coordinatorConfigurationChangedSchema.safeParse({ ...refusal, code: "coordinator_required" }).success).toBeFalse();
  const coordinator = { profileId: "claude", sessionId: null, status: "error", detail: refusal.error };
  const conversation = { projectId: "project", coordinator };
  expect(projectConversationSchema.parse(conversation)).toEqual(conversation);
  const coded = { projectId: "project", coordinator: { ...coordinator, errorCode: refusal.code } };
  expect(projectConversationSchema.parse(coded)).toEqual(coded);
  expect(projectConversationSchema.safeParse({ projectId: "project", coordinator: { ...coordinator, errorCode: "other" } }).success).toBeFalse();
});

test("a changed coordinator configuration lists kinds and names of variables, and nothing else", () => {
  const changes = [
    { kind: "agent" }, { kind: "command" }, { kind: "address", name: "ANTHROPIC_BASE_URL", change: "changed" },
    { kind: "account", name: "ANTHROPIC_API_KEY", change: "removed" }, { kind: "proxy", name: "HTTPS_PROXY", change: "added" },
    { kind: "setting", name: "PLAIN", change: "changed" },
  ];
  const refusal = { error: "Coordinator configuration changed", code: "coordinator_configuration_changed", changes };
  expect(coordinatorConfigurationChangedSchema.parse(refusal)).toEqual(refusal);
  expect(startCoordinatorRefusedSchema.parse(refusal)).toEqual(refusal);
  const conversation = (configurationChanges: unknown[]) => ({ projectId: "project", coordinator: {
    profileId: "claude", sessionId: null, status: "closed", errorCode: refusal.code, configurationChanges,
  } });
  expect(projectConversationSchema.parse(conversation(changes))).toEqual(conversation(changes) as never);
  for (const invalid of [[], [{ kind: "command", name: "npx" }], [{ kind: "address", name: "ANTHROPIC_BASE_URL" }],
    [{ ...changes[2], value: "https://first.test" }]]) {
    expect(coordinatorConfigurationChangedSchema.safeParse({ ...refusal, changes: invalid }).success).toBeFalse();
    expect(projectConversationSchema.safeParse(conversation(invalid)).success).toBeFalse();
  }
});

test("a quota error can say when the limit resets and since when it stands", () => {
  const quota = { model: "small", hint: "Choose another model in the profile", resetsAt: "2026-12-26T12:00:00.000Z" };
  expect(agentQuotaErrorSchema.parse(quota)).toEqual(quota);
  expect(agentQuotaErrorSchema.safeParse({ ...quota, resetsAt: 1_798_286_400 }).success).toBeFalse();
  const { resetsAt: _, ...legacy } = quota;
  for (const quotaError of [legacy, quota, { ...quota, since: "2026-12-26T10:00:00.000Z" }]) {
    const conversation = { projectId: "project", coordinator: { profileId: "claude", sessionId: null, status: "error", detail: "quota", quotaError } };
    expect(projectConversationSchema.parse(conversation)).toEqual(conversation as never);
  }
});

test("quota hints round-trip with and without a localization code", () => {
  const legacy = { model: "agent default", hint: "Choose another model in the profile" };
  const coded = { ...legacy, code: "choose_another_model" };
  expect(agentQuotaErrorSchema.parse(legacy)).toEqual(legacy);
  expect(agentQuotaErrorSchema.parse(coded)).toEqual(coded);
});

test("Tasks round-trip with either acceptance activity or without it", () => {
  const legacy = golden.workItems.find((item: { state: string }) => item.state === "working");
  expect(workItemSchema.parse(legacy)).toEqual(legacy);
  for (const acceptanceActivity of ["candidate", "base_revision"]) {
    const checking = { ...legacy, acceptanceActivity };
    expect(workItemSchema.parse(checking)).toEqual(checking);
  }
});

test("live Task rows carry optional phase and the watchdog's current stall", () => {
  const legacy = golden.workItems.find((item: { state: string }) => item.state === "working");
  expect(workItemSchema.parse(legacy)).toEqual(legacy);
  for (const phase of ["worker", "integrating", "checking", "acceptance", "repairing"]) {
    const item = { ...legacy, phase };
    expect(workItemSchema.parse(item)).toEqual(item);
  }
  expect(workItemSchema.safeParse({ ...legacy, phase: "running tests" }).success).toBe(false);

  const since = legacy.updatedAt;
  for (const reason of ["no_activity", "waiting_overdue", "ready_overdue"]) {
    const stall = { reason, since };
    const state = reason === "no_activity" ? "working" : reason === "waiting_overdue" ? "waiting" : "ready";
    const workItem = { ...golden.workItems.find((item: { state: string }) => item.state === state), stall };
    const frame = { type: "m8_work_item", revision: 1, workItem } as const;
    expect(m8ServerMessageSchema.parse(frame)).toEqual(frame);
  }
  for (const stall of [
    { reason: "blocked", since }, { reason: "no_activity" }, { reason: "ready_overdue", since: "yesterday" },
    { reason: "no_activity", since, clearedAt: since },
  ]) {
    expect(workItemSchema.safeParse({ ...legacy, stall }).success).toBe(false);
  }
});

test("coordinator activity carries a structured signal with an optional ACP tool kind", () => {
  const legacy = golden.conversation;
  expect(projectConversationSchema.parse(legacy)).toEqual(legacy);
  const withActivity = (activity: unknown) => ({
    ...legacy, coordinator: { ...legacy.coordinator, status: "running", activity },
  });
  for (const activity of [{ kind: "thinking" }, { kind: "tool" }, { kind: "tool", toolKind: "read" }]) {
    const frame = { type: "m8_conversation", revision: 1, conversation: withActivity(activity) } as const;
    expect(m8ServerMessageSchema.parse(frame)).toEqual(frame);
  }
  for (const activity of [
    { kind: "working" }, { kind: "thinking", toolKind: "read" }, { kind: "tool", toolKind: "reading file" },
    { kind: "tool", output: "private" },
  ]) {
    expect(projectConversationSchema.safeParse(withActivity(activity)).success).toBe(false);
  }
});

test("pending decisions include older Task and coordinator cards independently of the conversation page", () => {
  const { revision, conversation, entries } = golden;
  const page = { revision, conversation, entries: entries.slice(-1), nextBeforeSeq: entries.at(-1).seq };
  expect(projectConversationResponseSchema.parse(page)).toEqual(page);
  const entry = (id: string) => entries.find((e: { id: string }) => e.id === id);
  const approval = entry("approval");
  const question = entry("question");
  const answered = entry("coordinator-question");
  const { workItemId, ...origin } = approval.card;
  const coordinatorApproval = {
    ...approval, id: "coord-approval", seq: 11,
    card: { ...origin, sessionId: conversation.coordinator.sessionId, toolKind: "execute" },
  };
  const coordinatorQuestion = { ...answered, card: { ...answered.card, resolution: null } };
  const pending = [approval, coordinatorApproval, question, coordinatorQuestion];
  for (const pendingDecisions of [[], pending]) {
    const response = { ...page, pendingDecisions };
    expect(projectConversationResponseSchema.parse(response)).toEqual(response);
  }
  const resolved = { ...approval, card: {
    ...approval.card, resolution: { optionId: null, resolvedAt: approval.createdAt },
  } };
  for (const pendingDecisions of [[answered], [resolved], [entry("ready")], [entry("prompt")], [question, approval]]) {
    expect(projectConversationResponseSchema.safeParse({ ...page, pendingDecisions }).success).toBe(false);
  }
});

test("approval tool kinds are optional ACP codes and cannot carry commands", () => {
  const { card } = golden.entries.find((e: { id: string }) => e.id === "approval");
  expect(approvalCardSchema.parse(card)).toEqual(card);
  const edit = { ...card, toolKind: "edit" };
  expect(approvalCardSchema.parse(edit)).toEqual(edit);
  for (const toolKind of ["", "git status", null]) {
    expect(approvalCardSchema.safeParse({ ...card, toolKind }).success).toBe(false);
  }
});

test("a merge conflict names the files, target and repair disposition on a failure card", () => {
  const legacy = golden.entries.find((e: { id: string }) => e.id === "failed");
  expect(conversationCardEntrySchema.parse(legacy)).toEqual(legacy);
  const withFailure = (failure: unknown) => ({ ...legacy, card: { ...legacy.card, failure } });
  const conflict = { kind: "merge_conflict", files: ["bun.lock", "src/a b.ts"], targetBranch: "main" };
  for (const repair of ["retrying", "paused"]) {
    const entry = withFailure({ ...conflict, repair });
    expect(conversationCardEntrySchema.parse(entry)).toEqual(entry);
  }
  const failure = { ...conflict, repair: "paused" };
  for (const invalid of [
    conflict, { ...conflict, repair: "done" }, { ...failure, targetBranch: "" }, { ...failure, files: [] },
    { ...failure, files: ["/tmp/a"] }, { ...failure, files: ["src/../a"] }, { ...failure, output: "worker text" },
  ]) {
    expect(conversationCardEntrySchema.safeParse(withFailure(invalid)).success).toBe(false);
  }
});

test("a zero-exit check with skipped cases is partial and requires report counts", () => {
  const legacyPassed = golden.workItems[0].checks;
  const counts = { passed: 33, failed: 0, skipped: 2 };
  const partial = { ...legacyPassed, outcome: "partial", counts };
  expect(workItemCheckSchema.parse(partial)).toEqual(partial);
  expect(workItemCheckSchema.safeParse({ ...partial, counts: { ...counts, skipped: 0 } }).success).toBe(false);
  expect(workItemCheckSchema.safeParse({ ...partial, counts: { ...counts, passed: -1 } }).success).toBe(false);
  expect(workItemCheckSchema.safeParse({ ...partial, counts: undefined }).success).toBe(false);
  expect(workItemCheckSchema.safeParse({ ...partial, exitCode: 1 }).success).toBe(false);
  expect(workItemCheckSchema.safeParse({ ...legacyPassed, counts }).success).toBe(false);
  const passed = { ...legacyPassed, counts: { ...counts, skipped: 0 } };
  expect(workItemCheckSchema.parse(passed)).toEqual(passed);
  expect(workItemCheckSchema.parse(legacyPassed)).toEqual(legacyPassed);
});

test("M8 follow-up fields round-trip and remain optional for existing Tasks, checks and cards", () => {
  const task = golden.workItems[0];
  const failed = golden.entries.find((entry: { card?: { kind: string } }) => entry.card?.kind === "task_failed");
  expect(workItemSchema.parse(task)).toEqual(task);
  expect(workItemCheckSchema.parse(task.checks)).toEqual(task.checks);
  expect(conversationCardEntrySchema.parse(failed)).toEqual(failed);

  const refused = { ...failed, card: {
    ...failed.card, detail: "The registered checkout has local changes", failure: { kind: "land_refused", candidateSha: task.candidateSha },
  } };
  expect(conversationCardEntrySchema.parse(refused)).toEqual(refused);
  const setup = { outcome: "passed", command: "bun install --frozen-lockfile --ignore-scripts", durationMs: 98, exitCode: 0 };
  const updated = { ...task, effectiveMode: { id: "default", name: "Manual" }, checks: { ...task.checks, setup } };
  expect(workItemSchema.parse(updated)).toEqual(updated);
  const skipped = { ...task.checks, setup: { outcome: "skipped" } };
  expect(workItemCheckSchema.parse(skipped)).toEqual(skipped);
  expect(workItemCheckSchema.safeParse({ ...task.checks, setup: { ...setup, durationMs: -1 } }).success).toBe(false);
});

test("WorkItem carries a Merge refusal for the attempted SHA, including a stale click", () => {
  const task = golden.workItems[0];
  const landRefusal = { candidateSha: "a".repeat(40), reason: "The Task candidate changed", at: task.updatedAt };
  const item = { ...task, landRefusal };
  expect(workItemSchema.parse(item)).toEqual(item);
  const structured = { ...landRefusal, kind: "local_changes", paths: ["a b"], more: 2, hasTracked: false };
  expect(workItemSchema.parse({ ...task, landRefusal: structured }).landRefusal).toEqual(structured);
  for (const invalid of [{ candidateSha: "HEAD" }, { reason: "" }, { at: "today" }, { kind: "unknown" },
    { paths: Array(51).fill("path") }, { more: -1 }, { hasTracked: 1 }]) {
    expect(workItemSchema.safeParse({ ...task, landRefusal: { ...landRefusal, ...invalid } }).success).toBeFalse();
  }
});

test("WorkItem carries a remembered Merge click and the reason it ended", () => {
  const task = golden.workItems[0];
  const pendingMerge = { clickedAt: task.updatedAt, afterTaskNumber: 2 };
  const mergeFallback = { code: "taken_back", reason: "You took the merge back.", at: task.updatedAt };
  const item = { ...task, pendingMerge, mergeFallback };
  expect(workItemSchema.parse(item)).toEqual(item);
  for (const invalid of [{ pendingMerge: {} }, { pendingMerge: { ...pendingMerge, afterTaskNumber: 0 } },
    { mergeFallback: { ...mergeFallback, code: "unknown" } }, { mergeFallback: { ...mergeFallback, reason: "" } }]) {
    expect(workItemSchema.safeParse({ ...task, ...invalid }).success).toBeFalse();
  }
});

test("failed checks can distinguish setup, runner and test failures", () => {
  const legacyFailed = golden.workItems[8].checks;
  expect(workItemCheckSchema.parse(legacyFailed)).toEqual(legacyFailed);
  for (const failureKind of ["setup", "runner", "tests"]) {
    const check = { ...legacyFailed, failureKind };
    expect(workItemCheckSchema.parse(check)).toEqual(check);
  }
  const testsFailed = { ...legacyFailed, failureKind: "tests", counts: { passed: 33, failed: 1, skipped: 2 } };
  expect(workItemCheckSchema.parse(testsFailed)).toEqual(testsFailed);
  const runnerError = { ...legacyFailed, outcome: "error", exitCode: null, failureKind: "runner" };
  expect(workItemCheckSchema.parse(runnerError)).toEqual(runnerError);
  expect(workItemCheckSchema.safeParse({ ...legacyFailed, failureKind: "unknown" }).success).toBe(false);
});

test("ready candidates can include diff flags for tests, entry points and dependency files", () => {
  const { entries } = golden;
  const partial = entries.find((entry: { id: string }) => entry.id === "ready-partial").card.candidate;
  const legacy = entries.find((entry: { id: string }) => entry.id === "ready").card.candidate;
  expect(workItemCandidateSchema.parse(partial)).toEqual(partial);
  expect(workItemCandidateSchema.parse(legacy)).toEqual(legacy);
  expect(workItemCandidateSchema.safeParse({ ...partial, diffFlags: { testsChanged: true } }).success).toBe(false);
});

test("host check evidence is optional, names its boundary, and belongs to the selected candidate", () => {
  const entry = golden.entries.find((entry: { id: string }) => entry.id === "ready-partial");
  const { candidate } = entry.card;
  const { candidateSha } = candidate;
  const counts = { passed: 12, failed: 0, skipped: 0 };
  const hostCheck = { ...candidate.checks, boundary: "host", outcome: "passed", counts };
  const completed = { ...candidate, hostCheck };
  const card = { ...entry, card: { ...entry.card, candidate: completed } };
  const wrongSha = { ...hostCheck, candidateSha: "f".repeat(40) };
  expect(workItemCheckSchema.parse(candidate.checks)).toEqual(candidate.checks);
  expect(workItemCandidateSchema.parse(candidate)).toEqual(candidate);
  expect(workItemHostCheckSchema.parse(hostCheck)).toEqual(hostCheck);
  expect(workItemHostCheckSchema.safeParse({ ...hostCheck, boundary: undefined }).success).toBe(false);
  expect(workItemHostCheckSchema.safeParse({ ...hostCheck, boundary: "confined" }).success).toBe(false);
  expect(workItemHostCheckSchema.safeParse({ ...hostCheck, counts: { ...counts, skipped: 1 } }).success).toBe(false);
  expect(workItemCandidateSchema.safeParse({ ...candidate, hostCheck: wrongSha }).success).toBe(false);
  expect(conversationCardEntrySchema.parse(card)).toEqual(card);
  const item = { ...golden.workItems[0], ...completed, hostCheckRunning: true };
  expect(workItemSchema.parse(item)).toEqual(item);
  expect(workItemSchema.safeParse({ ...item, hostCheck: wrongSha }).success).toBe(false);
  expect(workItemSchema.safeParse({ ...item, hostCheckRunning: false }).success).toBe(false);
  expect(runWorkItemHostCheckRequestSchema.parse({ candidateSha })).toEqual({ candidateSha });
  expect(runWorkItemHostCheckRequestSchema.safeParse({ candidateSha: candidateSha.slice(0, 7) }).success).toBe(false);
  expect(runWorkItemHostCheckRequestSchema.safeParse({ candidateSha, command: "exit 0" }).success).toBe(false);
});

test("a Task rejects unknown states, incomplete waits, and evidence for another candidate", () => {
  const { workItems } = golden;
  expect(workItemSchema.safeParse({ ...workItems[0], state: "merged" }).success).toBe(false);
  expect(workItemSchema.safeParse({ ...workItems[0], candidateSha: undefined }).success).toBe(false);
  expect(workItemSchema.safeParse({ ...workItems[0], candidateSha: "1".repeat(40) }).success).toBe(false);
  expect(workItemSchema.safeParse({ ...workItems[0], checks: workItems[8].checks }).success).toBe(false);
  expect(workItemSchema.safeParse({
    ...workItems[2], wait: { ...workItems[2].wait, nextCheckAt: undefined },
  }).success).toBe(false);
  expect(workItemSchema.safeParse({
    ...workItems[2], wait: { ...workItems[2].wait, owner: undefined },
  }).success).toBe(false);
});

test("permission cards require the request ID and resolve only a listed option", () => {
  const { entries } = golden;
  const approval = entries.find((entry: { id: string }) => entry.id === "approval");
  expect(conversationCardEntrySchema.safeParse({
    ...approval, card: { ...approval.card, requestId: undefined },
  }).success).toBe(false);
  const resolved = {
    ...approval, card: { ...approval.card, resolution: { optionId: "allow", resolvedAt: approval.createdAt } },
  };
  expect(resolveApprovalCardResponseSchema.parse(resolved)).toEqual(resolved);
  expect(approvalCardSchema.safeParse({
    ...resolved.card, resolution: { ...resolved.card.resolution, optionId: "unknown" },
  }).success).toBe(false);
});

test("typed question answers and clicked permission options use distinct bodies", () => {
  expect(resolveApprovalCardRequestSchema.parse({ optionId: "allow" })).toEqual({ optionId: "allow" });
  expect(answerQuestionCardRequestSchema.parse({ text: "Yes" })).toEqual({ text: "Yes" });
  expect(resolveApprovalCardRequestSchema.safeParse({ text: "Yes" }).success).toBe(false);
  expect(resolveApprovalCardRequestSchema.safeParse({ optionId: null }).success).toBe(false);
  expect(resolveApprovalCardRequestSchema.safeParse({ optionId: "allow", text: "Yes" }).success).toBe(false);
  expect(answerQuestionCardRequestSchema.safeParse({ optionId: "allow" }).success).toBe(false);
});

test("Land requires a full candidate SHA even when checks are unavailable", () => {
  expect(landWorkItemRequestSchema.safeParse({}).success).toBe(false);
  expect(landWorkItemRequestSchema.safeParse({ confirmChecksUnavailable: true }).success).toBe(false);
  expect(landWorkItemRequestSchema.safeParse({ candidateSha: "aaaaaaa" }).success).toBe(false);
  const candidateSha = "a".repeat(40);
  const request = { candidateSha, confirmChecksUnavailable: true };
  expect(landWorkItemRequestSchema.parse(request)).toEqual(request);
  expect(rebaseWorkItemRequestSchema.parse({ candidateSha })).toEqual({ candidateSha });
  const unavailable = { error: "Confirm Land without checks", code: "checks_unavailable_confirmation_required", candidateSha };
  expect(checksUnavailableConfirmationRequiredSchema.parse(unavailable)).toEqual(unavailable);
  const changed = { error: "Candidate changed", code: "candidate_changed", candidateSha: null };
  expect(workItemCandidateChangedSchema.parse(changed)).toEqual(changed);
});

test("Land on partial checks supports confirmation for the candidate named in the conflict", () => {
  const conflict = {
    error: "Confirm Land with skipped tests",
    code: "partial_checks_confirmation_required",
    candidateSha: "a".repeat(40),
    skippedCount: 2,
  };
  expect(partialChecksConfirmationRequiredSchema.parse(conflict)).toEqual(conflict);
  expect(partialChecksConfirmationRequiredSchema.safeParse({ ...conflict, skippedCount: 0 }).success).toBe(false);
  expect(partialChecksConfirmationRequiredSchema.safeParse({ ...conflict, candidateSha: null }).success).toBe(false);

  const { candidateSha } = conflict;
  expect(landWorkItemRequestSchema.parse({ candidateSha })).toEqual({ candidateSha });
  const request = { candidateSha, confirmPartialChecks: true };
  expect(landWorkItemRequestSchema.parse(request)).toEqual(request);
  expect(landWorkItemRequestSchema.safeParse({ confirmPartialChecks: true }).success).toBe(false);
  expect(landWorkItemRequestSchema.safeParse({ ...request, confirmPartialChecks: false }).success).toBe(false);
});

test("Task messages and redirects preserve the routed conversation entry", () => {
  const { entries } = goldenSchema.parse(golden);
  const route = entries.find(entry => entry.kind === "card" && entry.card.kind === "task_routed");
  if (!route || route.kind !== "card" || route.card.kind !== "task_routed") throw new Error("Missing routed card");
  const request = { routeCardId: route.id, targetWorkItemId: "task-6" };
  const reply = {
    ...route,
    card: { ...route.card, workItemId: request.targetWorkItemId, taskNumber: 6, previousWorkItemId: route.card.workItemId },
  };
  expect(reassignWorkItemRequestSchema.parse(request)).toEqual(request);
  const redirect = { routeCardId: request.routeCardId, target: "coordinator" };
  expect(reassignWorkItemRequestSchema.parse(redirect)).toEqual(redirect);
  expect(reassignWorkItemRequestSchema.safeParse({ ...request, ...redirect }).success).toBeFalse();
  expect(reassignWorkItemResponseSchema.parse(reply)).toEqual(reply);
  expect(messageWorkItemRequestSchema.parse({ text: "Include the keyboard shortcut." }))
    .toEqual({ text: "Include the keyboard shortcut." });
});

test("history, settings, Task list and Task detail accept golden REST payloads", () => {
  const { revision, conversation, settings, entries, workItems, messages } = goldenSchema.parse(golden);
  const history = { revision, conversation, entries, nextBeforeSeq: null };
  const list = { revision, workItems };
  const detail = {
    revision,
    workItem: workItems[1],
    messages,
    cards: entries.filter(entry => entry.kind === "card" && entry.card.workItemId === "task-2"),
    diff: null,
  };
  expect(projectConversationResponseSchema.parse(history)).toEqual(history);
  expect(projectSettingsResponseSchema.parse({ revision, settings })).toEqual({ revision, settings });
  expect(workItemListResponseSchema.parse(list)).toEqual(list);
  expect(workItemDetailResponseSchema.parse(detail)).toEqual(detail);
  expect(conversationHistoryQuerySchema.parse({ beforeSeq: "123", limit: "200" })).toEqual({ beforeSeq: 123, limit: 200 });
  for (const limit of ["", "-1", "0", "1.5", "201"]) {
    expect(conversationHistoryQuerySchema.safeParse({ limit }).success).toBe(false);
  }
});

test("coordinator selection and confirmation are separate from writable settings", () => {
  const { revision, conversation, settings } = goldenSchema.parse(golden);
  const selected = { revision, conversation, settings };
  const confirmation = {
    error: "Confirm switching providers",
    code: "provider_change_confirmation_required",
    confirmationToken: "switch-token",
    fromProfileId: "default:claude",
    toProfileId: "default:codex",
  };
  const select = { profileId: confirmation.toProfileId, providerChangeConfirmation: confirmation.confirmationToken };
  expect(selectCoordinatorRequestSchema.parse(select)).toEqual(select);
  expect(selectCoordinatorResponseSchema.parse(selected)).toEqual(selected);
  expect(providerChangeConfirmationRequiredSchema.parse(confirmation)).toEqual(confirmation);
  expect(updateProjectSettingsRequestSchema.safeParse({ coordinatorProfileId: select.profileId }).success).toBe(false);
  expect(updateProjectSettingsRequestSchema.safeParse({ maxConcurrentTasks: 0 }).success).toBe(false);
  const fresh = { ...selected, conversation: { ...conversation, coordinator: null }, settings: { ...settings, coordinatorProfileId: null } };
  expect(selectCoordinatorResponseSchema.parse(fresh)).toEqual(fresh);
});

test("project settings parse legacy and explicit worker autonomy values without defaulting PATCH fields", () => {
  const legacy = projectSettingsSchema.parse(golden.settings);
  expect(legacy.workerAutonomy).toBeUndefined();
  for (const workerAutonomy of ["ask", "autonomous"]) {
    expect(projectSettingsSchema.parse({ ...legacy, workerAutonomy }).workerAutonomy).toBe(workerAutonomy);
    expect(updateProjectSettingsRequestSchema.parse({ workerAutonomy })).toEqual({ workerAutonomy });
  }
  expect(updateProjectSettingsRequestSchema.parse({ decisions: "Keep the current mode" }))
    .toEqual({ decisions: "Keep the current mode" });
  expect(updateProjectSettingsRequestSchema.safeParse({ workerAutonomy: "auto" }).success).toBeFalse();
});

test("conversation input keeps Board IDs and revision and rejects server-owned fields", () => {
  const message = { text: "Add record ID search.", anchors: [{ featureId: "lookup", sampleId: "exact-match", boardRev: 4 }] };
  expect(sendConversationMessageRequestSchema.parse(message)).toEqual(message);
  expect(sendConversationMessageRequestSchema.safeParse({ ...message, pendingApprovalCardIds: ["approval"] }).success)
    .toBe(false);
  expect(sendConversationMessageRequestSchema.safeParse({
    ...message, anchors: [{ featureId: "lookup", sampleId: "exact-match" }],
  }).success).toBe(false);
  expect(createWorkItemRequestSchema.parse({
    title: "Search by ID", brief: "Find exact matches", profileId: "default:codex", dependsOn: ["task-2"],
  })).toMatchObject({ dependsOn: ["task-2"] });
  const invalidBody = { error: "Invalid request body", issues: [{ path: "anchors.0.boardRev", message: "Required" }] };
  expect(m8InvalidRequestBodySchema.parse(invalidBody)).toEqual(invalidBody);
});

test("Board requests carry a known intent and the person's line, never instructions", () => {
  for (const intent of ["draft_board", "bind_tests"]) {
    const request = { text: "请整理看板。", intent };
    expect(sendConversationMessageRequestSchema.parse(request)).toEqual(request);
    const entry = {
      id: "entry-1", projectId: "project-1", seq: 1, createdAt: "2026-12-27T10:00:00.000Z", kind: "message",
      message: { role: "user", anchors: [], ...request },
    };
    expect(conversationEntrySchema.parse(entry)).toEqual(entry);
    expect(sendConversationMessageRequestSchema.safeParse({ ...request, instructions: "extra" }).success).toBeFalse();
  }
  expect(sendConversationMessageRequestSchema.safeParse({ text: "Draft", intent: "other" }).success).toBeFalse();
});

test("conversation input optionally selects the coordinator route", () => {
  const message = { text: "  #2 Review the failure.\n" };
  expect(sendConversationMessageRequestSchema.parse(message)).toEqual(message);
  const routed = { ...message, route: "coordinator" };
  expect(sendConversationMessageRequestSchema.parse(routed)).toEqual(routed);
  expect(sendConversationMessageRequestSchema.safeParse({ ...message, route: "task" }).success).toBeFalse();
});

test("M8 clients opt into settings, coordinator, conversation and Task frames", () => {
  const { revision, conversation, settings, entries, workItems } = goldenSchema.parse(golden);
  const hello = { type: "hello", afterSeq: 25, m8: true };
  expect(m8ClientMessageSchema.parse(hello)).toEqual(hello);
  const frames = [
    { type: "m8_ready" },
    { type: "m8_project_settings", revision, settings },
    { type: "m8_conversation", revision, conversation },
    { type: "m8_conversation_entry", revision, entry: entries[0] },
    { type: "m8_work_item", revision, workItem: workItems[0] },
  ];
  expect(m8ServerMessageSchema.array().parse(frames)).toEqual(frames);
  expect(frames.every(frame => !serverMessageSchema.safeParse(frame).success)).toBe(true);
});

test("legacy project, session, event, run, preset and Board frames round-trip unchanged", () => {
  // These are the same record shapes exercised by the existing server and web fixtures.
  const ts = "2026-11-22T00:00:00.000Z";
  const project = { id: "proj-1", name: "Example", path: "/repo", addedAt: ts };
  const session = {
    id: "sess-1", projectId: project.id, profileId: "prof-1", agentId: "claude",
    title: "Implement feature", cwd: "/repo", status: "starting", createdAt: ts,
  } as const;
  const run = {
    id: "run-1", projectId: project.id, presetId: "preset-a", topology: "lead_workers",
    prompt: "Build feature X", status: "running", sessionIds: [session.id], createdAt: ts,
  } as const;
  const frames: ServerMessage[] = [
    { type: "snapshot", sessions: [session], projects: [project] },
    { type: "session", session },
    { type: "event", envelope: { seq: 1, sessionId: session.id, ts, event: { kind: "user_message", text: "Hello" } } },
    { type: "run", run },
    { type: "board", projectId: project.id, rev: 4 },
  ];
  expect(serverMessageSchema.array().parse(frames)).toEqual(frames);
  expect(m8ServerMessageSchema.array().parse(frames)).toEqual(frames);
  const hello = { type: "hello", afterSeq: 1 };
  expect(clientMessageSchema.parse(hello)).toEqual(hello);
  expect(m8ClientMessageSchema.safeParse(hello).success).toBe(false);
  const preset = {
    id: run.presetId, name: "Solo", topology: "solo",
    roles: [{ role: "participant", profileId: "default:claude", access: "rw", isolation: "none" }],
  };
  expect(presetSchema.parse(preset)).toEqual(preset);
});

test("existing Board view and scene goldens still parse unchanged", async () => {
  const view = await Bun.file(new URL("../fixtures/board-scene/calm/view.json", import.meta.url)).json();
  const scene = await Bun.file(new URL("../fixtures/board-scene/calm/scene.json", import.meta.url)).json();
  expect(boardViewSchema.parse(view)).toEqual({
    ...view,
    features: view.features.map(({ confirmed: _, ...feature }: Record<string, unknown>) => feature),
  });
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
});

test("conversation messages take the optional marks, and entries without them still parse", () => {
  const entry = { id: "entry-1", projectId: "project-1", seq: 1, createdAt: "2026-12-27T10:00:00.000Z", kind: "message" } as const;
  const person = { role: "user", text: "Plan the export", anchors: [] } as const;
  const coordinator = { role: "coordinator", text: "API Error: 400 rejected", sessionId: "session-1", status: "complete" } as const;
  for (const message of [person, { ...person, stopped: true }, coordinator, { ...coordinator, failure: true }]) {
    expect(conversationEntrySchema.parse({ ...entry, message })).toEqual({ ...entry, message } as ReturnType<typeof conversationEntrySchema.parse>);
  }
  for (const message of [{ ...person, stopped: false }, { ...coordinator, failure: "yes" }]) {
    expect(conversationEntrySchema.safeParse({ ...entry, message }).success).toBeFalse();
  }
});

test("a stopped review, the reason for no review and for a later attempt are optional, so stored Tasks still parse", () => {
  const ready = golden.workItems.find((item: WorkItem) => item.state === "ready");
  const stored = { ...ready, reviewVerdict: { outcome: "not_reviewed", summary: "no coordinator" } };
  expect(workItemSchema.parse(stored)).toEqual(stored);
  const coded = { ...stored, attemptReason: "base", reviewVerdict: { ...stored.reviewVerdict, code: "no_coordinator" } };
  expect(workItemSchema.parse(coded)).toEqual(coded);
  const stopped = { ...ready, state: "reviewing", readyAt: undefined, reviewStopped: true };
  expect(workItemSchema.parse(stopped)).toMatchObject({ reviewStopped: true });
  expect(workItemSchema.safeParse({ ...stored, reviewVerdict: { ...stored.reviewVerdict, code: "other" } }).success).toBeFalse();
});

test("a question can carry one short answer of one line, and cards without one stay valid", () => {
  const ask = (shortAnswer?: string) => askCoordinatorQuestionRequestSchema.safeParse({ text: "Plan?", shortAnswer });
  expect(ask("按推荐的做").data?.shortAnswer).toBe("按推荐的做");
  expect(ask(" Go with A ").data?.shortAnswer).toBe("Go with A");
  expect(ask().success).toBeTrue();
  expect(ask("a".repeat(40)).success).toBeTrue();
  expect(["", "  ", "a".repeat(41), "yes\nand more", "yes\u2028more"].map(text => ask(text).success)).toEqual(Array(5).fill(false));

  const card = { kind: "question", sessionId: "session", text: "Plan?", resolution: null };
  expect(questionCardSchema.parse(card)).toEqual(card);
  expect(questionCardSchema.parse({ ...card, shortAnswer: "Yes" }).shortAnswer).toBe("Yes");
});
