import {
  acceptanceFailedConfirmationRequiredSchema,
  taskOutcomesResponseSchema,
  type TaskOutcome,
  answerQuestionCardRequestSchema,
  apiErrorSchema,
  checksUnavailableConfirmationRequiredSchema,
  conversationMessageEntrySchema,
  coordinatorConfigurationChangedSchema,
  landLineRequestSchema,
  landLineResponseSchema,
  landWorkItemRequestSchema,
  m8InvalidRequestBodySchema,
  mergeFirstRefusedSchema,
  messageWorkItemRequestSchema,
  partialChecksConfirmationRequiredSchema,
  projectConversationResponseSchema,
  projectSettingsResponseSchema,
  providerChangeConfirmationRequiredSchema,
  reassignWorkItemRequestSchema,
  reassignWorkItemResponseSchema,
  rebaseWorkItemRequestSchema,
  resolveApprovalCardRequestSchema,
  resolveApprovalCardResponseSchema,
  runWorkItemHostCheckRequestSchema,
  selectCoordinatorRequestSchema,
  selectCoordinatorResponseSchema,
  startCoordinatorResponseSchema,
  sendConversationMessageRequestSchema,
  stopCoordinatorTurnRequestSchema,
  stopCoordinatorTurnResponseSchema,
  unreviewedConfirmationRequiredSchema,
  updateProjectSettingsRequestSchema,
  updateWorkItemCommitMessageRefusedSchema,
  workItemCandidateChangedSchema,
  workItemDetailResponseSchema,
  workItemListResponseSchema,
  workItemMessageSchema,
  workItemSchema,
  type AnswerQuestionCardRequest,
  type ChecksUnavailableConfirmationRequired,
  type ConversationMessageEntry,
  type LandLineRequest,
  type LandLineResponse,
  type LandWorkItemRequest,
  type MessageWorkItemRequest,
  type PartialChecksConfirmationRequired,
  type ProjectConversationResponse,
  type ProjectSettingsResponse,
  type ProviderChangeConfirmationRequired,
  type ReassignWorkItemRequest,
  type ReassignWorkItemResponse,
  type RebaseWorkItemRequest,
  type ResolveApprovalCardRequest,
  type ResolveApprovalCardResponse,
  type RunWorkItemHostCheckRequest,
  type SelectCoordinatorRequest,
  type StartCoordinatorResponse,
  type SelectCoordinatorResponse,
  type SendConversationMessageRequest,
  type StopCoordinatorTurnRequest,
  type StopCoordinatorTurnResponse,
  type UpdateProjectSettingsRequest,
  type UpdateWorkItemCommitMessageRequest,
  type WorkItem,
  type WorkItemCandidateChanged,
  type WorkItemDetailResponse,
  type WorkItemListResponse,
  type WorkItemMessage,
} from "@ygg/protocol";
import { ApiClientError } from "./client.js";
import { getStrings } from "../i18n/strings.js";

export type SelectCoordinatorResult =
  | { status: "ok"; data: SelectCoordinatorResponse }
  | { status: "confirmation_required"; confirmation: ProviderChangeConfirmationRequired };

export type RebaseWorkItemResult =
  | { status: "accepted"; workItem: WorkItem }
  | { status: "candidate_changed"; error: WorkItemCandidateChanged };

export type RunHostCheckResult =
  | { status: "accepted"; workItem: WorkItem }
  | { status: "candidate_changed"; error: WorkItemCandidateChanged };

export type UnreviewedConfirmationRequired = ReturnType<
  typeof unreviewedConfirmationRequiredSchema.parse
>;

export type LandConfirmationRequired =
  | ChecksUnavailableConfirmationRequired
  | PartialChecksConfirmationRequired
  | UnreviewedConfirmationRequired
  | ReturnType<typeof acceptanceFailedConfirmationRequiredSchema.parse>;

export type LandWorkItemResult =
  | { status: "accepted"; workItem: WorkItem }
  | { status: "confirmation_required"; confirmation: LandConfirmationRequired }
  | { status: "candidate_changed"; error: WorkItemCandidateChanged };

export type UpdateCommitMessageRefusalCode =
  | "candidate_changed"
  | "task_not_ready"
  | "queued_follow_up"
  | "host_check_running"
  | "private_commit_message"
  | "not_found"
  | "invalid_request"
  | "other";

export type UpdateCommitMessageResult =
  | { status: "accepted"; workItem: WorkItem }
  | {
      status: "refused";
      code: UpdateCommitMessageRefusalCode;
      message: string;
      candidateSha?: string | null;
      issues?: readonly { path: string; message: string }[];
    };

export interface M8Client {
  getConversation(
    projectId: string,
    query?: { beforeSeq?: number; limit?: number },
  ): Promise<ProjectConversationResponse>;
  sendConversationMessage(
    projectId: string,
    payload: SendConversationMessageRequest,
  ): Promise<ConversationMessageEntry>;
  stopCoordinatorTurn(
    projectId: string,
    payload: StopCoordinatorTurnRequest,
  ): Promise<StopCoordinatorTurnResponse>;
  selectCoordinator(
    projectId: string,
    payload: SelectCoordinatorRequest,
  ): Promise<SelectCoordinatorResult>;
  startCoordinator(projectId: string): Promise<StartCoordinatorResponse>;
  resolveApprovalCard(
    projectId: string,
    cardId: string,
    payload: ResolveApprovalCardRequest,
  ): Promise<ResolveApprovalCardResponse>;
  answerQuestionCard(
    projectId: string,
    cardId: string,
    payload: AnswerQuestionCardRequest,
  ): Promise<ConversationMessageEntry>;
  getProjectSettings(projectId: string): Promise<ProjectSettingsResponse>;
  updateProjectSettings(
    projectId: string,
    payload: UpdateProjectSettingsRequest,
  ): Promise<ProjectSettingsResponse>;
  listTaskOutcomes(projectId: string): Promise<TaskOutcome[]>;
  listWorkItems(projectId: string): Promise<WorkItemListResponse>;
  getWorkItemDetail(projectId: string, taskId: string): Promise<WorkItemDetailResponse>;
  messageWorkItem(
    projectId: string,
    taskId: string,
    payload: MessageWorkItemRequest,
  ): Promise<WorkItemMessage>;
  reassignWorkItem(
    projectId: string,
    taskId: string,
    payload: ReassignWorkItemRequest,
  ): Promise<ReassignWorkItemResponse>;
  cancelWorkItem(projectId: string, taskId: string): Promise<WorkItem>;
  discardWorkItem(projectId: string, taskId: string): Promise<WorkItem>;
  rebaseRetestWorkItem(
    projectId: string,
    taskId: string,
    payload: RebaseWorkItemRequest,
  ): Promise<RebaseWorkItemResult>;
  runHostCheckWorkItem(
    projectId: string,
    taskId: string,
    payload: RunWorkItemHostCheckRequest,
  ): Promise<RunHostCheckResult>;
  landWorkItem(
    projectId: string,
    taskId: string,
    payload: LandWorkItemRequest,
  ): Promise<LandWorkItemResult>;
  landLine(
    projectId: string,
    taskId: string,
    payload: LandLineRequest,
  ): Promise<LandLineResponse>;
  updateWorkItemCommitMessage(
    projectId: string,
    taskId: string,
    payload: UpdateWorkItemCommitMessageRequest,
  ): Promise<UpdateCommitMessageResult>;
  /** Refused with 409 and `merge_started` or `no_pending_merge`. */
  takeBackMerge(projectId: string, taskId: string): Promise<WorkItem>;
}

async function parseJsonBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function extractErrorCode(raw: unknown): string | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const code = (raw as Record<string, unknown>).code;
  return typeof code === "string" && code.length > 0 ? code : undefined;
}

function formatErrorPayload(status: number, raw: unknown): string {
  const invalid = m8InvalidRequestBodySchema.safeParse(raw);
  if (invalid.success) {
    const details = invalid.data.issues
      .map(issue => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
      .join("; ");
    return details ? `${invalid.data.error} (${details})` : invalid.data.error;
  }
  const err = apiErrorSchema.safeParse(raw);
  if (err.success) {
    return err.data.error;
  }
  if (status === 404 || status === 501) {
    return `Endpoint not available on server yet (${status})`;
  }
  return `Request failed (${status})`;
}

export type HttpM8ClientOptions = {
  onUnauthorized?: () => void;
};

export function createHttpM8Client(token: string | null, options: HttpM8ClientOptions = {}): M8Client {
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(path, {
      ...init,
      headers,
      credentials: "same-origin",
    });
    if (response.status === 401) {
      options.onUnauthorized?.();
    }
    return response;
  }

  async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await request(path, init);
    const raw = await parseJsonBody(response);
    if (!response.ok) {
      throw new ApiClientError(
        response.status,
        formatErrorPayload(response.status, raw),
        extractErrorCode(raw),
        coordinatorConfigurationChangedSchema.safeParse(raw).data?.changes,
      );
    }
    return raw;
  }

  function projectBase(projectId: string): string {
    return `/api/projects/${encodeURIComponent(projectId)}`;
  }

  return {
    async getConversation(projectId, query) {
      const params = new URLSearchParams();
      if (query?.beforeSeq !== undefined) params.set("beforeSeq", String(query.beforeSeq));
      if (query?.limit !== undefined) params.set("limit", String(query.limit));
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      const raw = await requestJson(`${projectBase(projectId)}/conversation${suffix}`);
      return projectConversationResponseSchema.parse(raw);
    },

    async sendConversationMessage(projectId, payload) {
      const body = sendConversationMessageRequestSchema.parse(payload);
      const raw = await requestJson(`${projectBase(projectId)}/conversation/messages`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      return conversationMessageEntrySchema.parse(raw);
    },

    async stopCoordinatorTurn(projectId, payload) {
      const body = stopCoordinatorTurnRequestSchema.parse(payload);
      const raw = await requestJson(`${projectBase(projectId)}/conversation/stop`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      return stopCoordinatorTurnResponseSchema.parse(raw);
    },

    async startCoordinator(projectId) {
      const raw = await requestJson(`${projectBase(projectId)}/conversation/start`, { method: "POST" });
      return startCoordinatorResponseSchema.parse(raw);
    },

    async selectCoordinator(projectId, payload) {
      const body = selectCoordinatorRequestSchema.parse(payload);
      const response = await request(`${projectBase(projectId)}/conversation/coordinator`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      const raw = await parseJsonBody(response);
      if (response.status === 409) {
        const confirmation = providerChangeConfirmationRequiredSchema.safeParse(raw);
        if (confirmation.success) {
          return { status: "confirmation_required", confirmation: confirmation.data };
        }
      }
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          formatErrorPayload(response.status, raw),
          extractErrorCode(raw),
        );
      }
      return { status: "ok", data: selectCoordinatorResponseSchema.parse(raw) };
    },

    async resolveApprovalCard(projectId, cardId, payload) {
      const body = resolveApprovalCardRequestSchema.parse(payload);
      const raw = await requestJson(
        `${projectBase(projectId)}/conversation/cards/${encodeURIComponent(cardId)}/approval`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      return resolveApprovalCardResponseSchema.parse(raw);
    },

    async answerQuestionCard(projectId, cardId, payload) {
      const body = answerQuestionCardRequestSchema.parse(payload);
      const raw = await requestJson(
        `${projectBase(projectId)}/conversation/cards/${encodeURIComponent(cardId)}/answer`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      return conversationMessageEntrySchema.parse(raw);
    },

    async getProjectSettings(projectId) {
      const raw = await requestJson(`${projectBase(projectId)}/settings`);
      return projectSettingsResponseSchema.parse(raw);
    },

    async updateProjectSettings(projectId, payload) {
      const body = updateProjectSettingsRequestSchema.parse(payload);
      const raw = await requestJson(`${projectBase(projectId)}/settings`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      return projectSettingsResponseSchema.parse(raw);
    },

    async listTaskOutcomes(projectId) {
      return taskOutcomesResponseSchema.parse(
        await requestJson(`${projectBase(projectId)}/task-outcomes`),
      ).outcomes;
    },

    async listWorkItems(projectId) {
      const raw = await requestJson(`${projectBase(projectId)}/tasks`);
      return workItemListResponseSchema.parse(raw);
    },

    async getWorkItemDetail(projectId, taskId) {
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      );
      return workItemDetailResponseSchema.parse(raw);
    },

    async messageWorkItem(projectId, taskId, payload) {
      const body = messageWorkItemRequestSchema.parse(payload);
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/message`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      return workItemMessageSchema.parse(raw);
    },

    async reassignWorkItem(projectId, taskId, payload) {
      const body = reassignWorkItemRequestSchema.parse(payload);
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/reassign`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      return reassignWorkItemResponseSchema.parse(raw);
    },

    async cancelWorkItem(projectId, taskId) {
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/cancel`,
        { method: "POST" },
      );
      return workItemSchema.parse(raw);
    },

    async discardWorkItem(projectId, taskId) {
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/discard`,
        { method: "POST" },
      );
      return workItemSchema.parse(raw);
    },

    async rebaseRetestWorkItem(projectId, taskId, payload) {
      const body = rebaseWorkItemRequestSchema.parse(payload);
      const response = await request(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/rebase-retest`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      const raw = await parseJsonBody(response);
      if (response.status === 409) {
        const mergeFirst = mergeFirstRefusedSchema.safeParse(raw);
        if (mergeFirst.success) {
          throw new ApiClientError(
            409,
            getStrings().chain.mergeFirst(mergeFirst.data.buildsOn.taskNumber),
            "merge_first",
          );
        }
        const changed = workItemCandidateChangedSchema.safeParse(raw);
        if (changed.success) {
          return { status: "candidate_changed", error: changed.data };
        }
      }
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          formatErrorPayload(response.status, raw),
          extractErrorCode(raw),
        );
      }
      return { status: "accepted", workItem: workItemSchema.parse(raw) };
    },

    async runHostCheckWorkItem(projectId, taskId, payload) {
      const body = runWorkItemHostCheckRequestSchema.parse(payload);
      const response = await request(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/host-check`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      const raw = await parseJsonBody(response);
      if (response.status === 409) {
        const mergeFirst = mergeFirstRefusedSchema.safeParse(raw);
        if (mergeFirst.success) {
          throw new ApiClientError(
            409,
            getStrings().chain.mergeFirst(mergeFirst.data.buildsOn.taskNumber),
            "merge_first",
          );
        }
        const changed = workItemCandidateChangedSchema.safeParse(raw);
        if (changed.success) {
          return { status: "candidate_changed", error: changed.data };
        }
      }
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          formatErrorPayload(response.status, raw),
          extractErrorCode(raw),
        );
      }
      return { status: "accepted", workItem: workItemSchema.parse(raw) };
    },

    async takeBackMerge(projectId, taskId) {
      const response = await request(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/land/take-back`,
        { method: "POST" },
      );
      const raw = await parseJsonBody(response);
      if (!response.ok) {
        throw new ApiClientError(response.status, formatErrorPayload(response.status, raw), extractErrorCode(raw));
      }
      return workItemSchema.parse(raw);
    },

    async landWorkItem(projectId, taskId, payload) {
      const body = landWorkItemRequestSchema.parse(payload);
      const response = await request(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/land`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      const raw = await parseJsonBody(response);
      if (response.status === 409) {
        const mergeFirst = mergeFirstRefusedSchema.safeParse(raw);
        if (mergeFirst.success) {
          throw new ApiClientError(
            409,
            getStrings().chain.mergeFirst(mergeFirst.data.buildsOn.taskNumber),
            "merge_first",
          );
        }
        const confirmation = checksUnavailableConfirmationRequiredSchema.safeParse(raw);
        if (confirmation.success) {
          return { status: "confirmation_required", confirmation: confirmation.data };
        }
        const partialConfirmation = partialChecksConfirmationRequiredSchema.safeParse(raw);
        if (partialConfirmation.success) {
          return { status: "confirmation_required", confirmation: partialConfirmation.data };
        }
        const acceptanceConfirmation = acceptanceFailedConfirmationRequiredSchema.safeParse(raw);
        if (acceptanceConfirmation.success) {
          return { status: "confirmation_required", confirmation: acceptanceConfirmation.data };
        }
        const unreviewedConfirmation = unreviewedConfirmationRequiredSchema.safeParse(raw);
        if (unreviewedConfirmation.success) {
          return { status: "confirmation_required", confirmation: unreviewedConfirmation.data };
        }
        const changed = workItemCandidateChangedSchema.safeParse(raw);
        if (changed.success) {
          return { status: "candidate_changed", error: changed.data };
        }
      }
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          formatErrorPayload(response.status, raw),
          extractErrorCode(raw),
        );
      }
      return { status: "accepted", workItem: workItemSchema.parse(raw) };
    },

    async landLine(projectId, taskId, payload) {
      const body = landLineRequestSchema.parse(payload);
      const raw = await requestJson(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/land-line`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      return landLineResponseSchema.parse(raw);
    },

    async updateWorkItemCommitMessage(projectId, taskId, payload) {
      const response = await request(
        `${projectBase(projectId)}/tasks/${encodeURIComponent(taskId)}/commit-message`,
        {
          method: "POST",
          body: JSON.stringify({
            candidateSha: payload.candidateSha,
            subject: payload.subject,
            ...(payload.body !== undefined ? { body: payload.body } : {}),
          }),
        },
      );
      const raw = await parseJsonBody(response);
      if (response.status === 400) {
        const invalid = m8InvalidRequestBodySchema.safeParse(raw);
        if (invalid.success) {
          return {
            status: "refused",
            code: "invalid_request",
            message: invalid.data.error,
            issues: invalid.data.issues,
          };
        }
        return {
          status: "refused",
          code: "invalid_request",
          message: formatErrorPayload(400, raw),
        };
      }
      if (response.status === 404) {
        return {
          status: "refused",
          code: "not_found",
          message: formatErrorPayload(404, raw),
        };
      }
      if (response.status === 409) {
        const refused = updateWorkItemCommitMessageRefusedSchema.safeParse(raw);
        if (refused.success) {
          if (refused.data.code === "candidate_changed") {
            return {
              status: "refused",
              code: "candidate_changed",
              message: refused.data.error,
              candidateSha: refused.data.candidateSha,
            };
          }
          return {
            status: "refused",
            code: refused.data.code,
            message: refused.data.error,
          };
        }
      }
      if (!response.ok) {
        return {
          status: "refused",
          code: "other",
          message: formatErrorPayload(response.status, raw),
        };
      }
      return { status: "accepted", workItem: workItemSchema.parse(raw) };
    },
  };
}
