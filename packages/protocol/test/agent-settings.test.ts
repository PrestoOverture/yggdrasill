import { expect, test } from "bun:test";
import {
  agentChoiceSchema, agentSettingsResponseSchema, agentSettingsSchema, checkProfileRequestSchema,
  createWorkItemRequestSchema, listProfilesEntrySchema, listProfilesResultSchema, m8ServerMessageSchema,
  orchestrationAgentSettingsSchema, profileAuthSchema, profileCheckResultSchema, profileChecksResponseSchema,
  projectConversationSchema, projectSettingsResponseSchema, projectSettingsSchema, selectCoordinatorRequestSchema,
  selectCoordinatorResponseSchema, sessionInfoSchema, updateAgentSettingsRequestSchema,
  updateProjectSettingsRequestSchema, workItemSchema,
} from "../src/index.js";

const legacy = await Bun.file(new URL("../fixtures/m8/project.json", import.meta.url)).json();
const coordinator = { profileId: "default:claude", model: "opus" };
const worker = { profileId: "default:codex" };
const workers = [{ ...worker, model: "sol" }, { ...worker, model: "astra" }];
const agents = { orchestration: { coordinator, workers } };
const checkedAt = "2026-12-13T08:00:00.000Z";

test("agent defaults preserve missing, empty and multi-model pools across PATCH and reads", () => {
  expect(agentChoiceSchema.parse(worker)).toEqual(worker);
  expect(agentChoiceSchema.parse(coordinator)).toEqual(coordinator);
  expect(updateAgentSettingsRequestSchema.parse({})).toEqual({});
  for (const orchestration of [{}, { coordinator }, { coordinator, workers: [] }, agents.orchestration]) {
    const settings = { orchestration };
    const response = { revision: 0, settings };
    expect(orchestrationAgentSettingsSchema.parse(orchestration)).toEqual(orchestration);
    expect(agentSettingsSchema.parse(settings)).toEqual(settings);
    expect(updateAgentSettingsRequestSchema.parse(settings)).toEqual(settings);
    expect(agentSettingsResponseSchema.parse(response)).toEqual(response);
  }
  expect(updateAgentSettingsRequestSchema.safeParse({ roundtable: {} }).success).toBeFalse();
  expect(agentSettingsResponseSchema.safeParse({ revision: -1, settings: agents }).success).toBeFalse();
});

test("project settings keep legacy payloads and carry choices through PATCH, REST and WS", () => {
  expect(projectSettingsSchema.parse(legacy.settings)).toEqual(legacy.settings);
  for (const patch of [{}, { agents }, { agents: { orchestration: { workers: [] } } }]) {
    const response = { revision: legacy.revision, settings: { ...legacy.settings, ...patch } };
    const frame = { type: "m8_project_settings", ...response } as const;
    expect(updateProjectSettingsRequestSchema.parse(patch)).toEqual(patch);
    expect(projectSettingsResponseSchema.parse(response)).toEqual(response);
    expect(m8ServerMessageSchema.parse(frame)).toEqual(frame);
  }
});

test("a project may have no coordinator or a selected model with no live session", () => {
  const { revision, settings, conversation } = legacy;
  const empty = {
    revision,
    settings: { ...settings, coordinatorProfileId: null, agents: { orchestration: {} } },
    conversation: { ...conversation, coordinator: null },
  };
  expect(selectCoordinatorResponseSchema.parse(empty)).toEqual(empty);
  expect(projectConversationSchema.parse(conversation)).toEqual(conversation);
  for (const request of [{ profileId: coordinator.profileId }, { ...coordinator, providerChangeConfirmation: "token" }]) {
    expect(selectCoordinatorRequestSchema.parse(request)).toEqual(request);
  }
  const selected = {
    revision, settings: { ...settings, agents },
    conversation: { ...conversation, coordinator: { ...coordinator, sessionId: null, status: "closed" } },
  };
  expect(selectCoordinatorResponseSchema.parse(selected)).toEqual(selected);
  const frame = { type: "m8_conversation", revision, conversation: selected.conversation } as const;
  expect(m8ServerMessageSchema.parse(frame)).toEqual(frame);
});

test("profile checks accept an omitted body, all four auth states and cached model options", () => {
  for (const body of [undefined, {}, { model: "sol" }]) {
    expect(checkProfileRequestSchema.parse(body)).toEqual(body);
  }
  const basic = { ...worker, mcp: false, checkedAt };
  for (const auth of ["authenticated", "unauthenticated", "not_required", "unknown"] as const) {
    expect(profileAuthSchema.parse(auth)).toBe(auth);
    expect(profileCheckResultSchema.parse({ ...basic, auth })).toEqual({ ...basic, auth });
  }
  expect(profileCheckResultSchema.safeParse({ ...basic, auth: "pending" }).success).toBeFalse();
  const full = {
    ...basic, auth: "unauthenticated" as const, loginHint: "codex login", mcp: true,
    models: [{ id: "sol" }, { id: "astra", name: "Astra" }], currentModel: "sol", error: "Login required",
  };
  expect(profileCheckResultSchema.parse(full)).toEqual(full);
  for (const checks of [[], [full]]) {
    expect(profileChecksResponseSchema.parse({ checks })).toEqual({ checks });
  }
});

test("profile checks reject private fields in results, model entries and cache responses", () => {
  const result = { ...worker, auth: "authenticated", mcp: true, checkedAt };
  for (const fields of [{ env: { KEY: "private" } }, { account: { id: "private" } }, { email: "private" }]) {
    expect(profileCheckResultSchema.safeParse({ ...result, ...fields }).success).toBeFalse();
    expect(profileCheckResultSchema.safeParse({ ...result, models: [{ id: "sol", ...fields }] }).success).toBeFalse();
    expect(profileChecksResponseSchema.safeParse({ checks: [result], ...fields }).success).toBeFalse();
  }
});

test("list_profiles keeps existing entries and exposes model and autonomous eligibility without env", () => {
  const entry = { id: worker.profileId, name: "Codex", agentId: "codex", builtIn: true };
  const full = { ...entry, model: "sol", autonomousEligible: true };
  for (const profile of [entry, { ...entry, model: "sol" }, full]) {
    expect(listProfilesEntrySchema.parse(profile)).toEqual(profile);
  }
  for (const profiles of [[], [entry], [full, { ...full, model: "astra" }]]) {
    expect(listProfilesResultSchema.parse({ profiles })).toEqual({ profiles });
  }
  expect(listProfilesEntrySchema.safeParse({ ...entry, env: [] }).success).toBeFalse();
});

test("create_task, resolved Tasks and sessions round-trip with and without a model", () => {
  const task = legacy.workItems[0];
  const request = { title: task.title, brief: task.brief, profileId: task.profileId };
  const session = {
    id: task.sessionId, projectId: task.projectId, profileId: task.profileId, agentId: "codex",
    title: task.title, cwd: "/repo", status: "idle" as const, createdAt: task.createdAt,
  };
  for (const choice of [{}, { model: "sol" }]) {
    expect(createWorkItemRequestSchema.parse({ ...request, ...choice })).toEqual({ ...request, ...choice });
    expect(workItemSchema.parse({ ...task, ...choice })).toEqual({ ...task, ...choice });
    expect(sessionInfoSchema.parse({ ...session, ...choice })).toEqual({ ...session, ...choice });
  }
});
