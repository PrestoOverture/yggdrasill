import { randomBytes, randomUUID } from "node:crypto";
import type { Database } from "bun:sqlite";
import {
  DEFAULT_MAX_CONCURRENT_TASKS, DEFAULT_WORKER_AUTONOMY, NEW_PROJECT_WORKER_AUTONOMY, type AgentSettingsResponse, type AcceptanceRunReport, type PendingDecisionEntry, type ConversationEntry,
  type ConversationMessageEntry, type CreateWorkItemRequest,
  type ProjectConversation, type ProjectSettings, type ProjectWaiting, type SkipComparisonProblem, type TaskOutcome, type TaskOutcomeCaughtBy,
  type WorkItem, type WorkItemCommitMessage, type WorkItemCandidate, type WorkItemCandidateDiffFlags, type WorkItemMessage, type WorkItemReviewVerdict,
} from "@ygg/protocol";
import type { ProviderParts } from "../agents/provider-environment.js";
import type { BoardUpkeep } from "../board/upkeep.js";
import { skipReason, type JUnitCase } from "../board/junit.js";
import type { BoardVerificationRecord } from "../board/verification.js";
import type { FalsificationRecord } from "../m8/falsification.js";
import type { TestTally } from "../m8/skips.js";
import type { CheckoutUpdate } from "../m8/land.js";
import type { ConflictRepair, WorkerMove } from "../m8/worker-merge.js";
import type { PackageAttachment, PackageRecord, PackageWake } from "../acceptance/packages.js";

export type CoordinatorTurn = {
  id: string;
  chainId: string;
  relatedChainIds?: string[];
  text: string;
  kind: "user" | "wake" | "briefing";
  state: "queued" | "running" | "complete" | "interrupted" | "stopped";
  availableAt: number;
  /** Queued again after a turn that took it ended in an error. It never starts a new session by itself. */
  failed?: true;
  /** A failed turn had taken part of this update. Unlike `failed`, it stays until the update is delivered. */
  redelivered?: true;
  conversationMessageId?: string;
  // The turn delivers several person messages in place of their queued user turns: a briefing, or a user turn for those
  // that waited together. Newest first.
  carried?: { messageIds: string[]; throughSeq: number };
  signals?: { taskNumber: number; detail: string; report?: string; readyCandidateSha?: string }[];
  acceptanceSignals?: PackageWake[];
  upkeep?: BoardUpkeep;
  /** An update made way for the person. Recheck these bindings against the Board before delivery. */
  resumeUpkeep?: BoardUpkeep;
  review?: { workItemId: string; candidateSha: string; attempt: number; nudge: boolean };
  lastActivityAt?: number;
  stallCancelAt?: number;
};

export type PendingReview = {
  // A queued wake awaiting coordinator startup is bound once the session is live.
  sessionId?: string;
  turnId: string;
  tree: string;
  nudged: boolean;
  /** The person's Stop. It waits, whatever becomes of the coordinator, until a turn takes it. */
  stopped?: true;
};

/** What the person did to a Task that no coordinator turn has said yet. */
export type TaskNews = { id: string; workItemId: string; action: "cancelled" | "discarded" | "continued" };

export type ProjectState = {
  revision: number;
  seq: number;
  lastCoordinatorReplySeq?: number;
  // History only. Never requeue a delivery because it appears here.
  stoppedReplyId?: string;
  settings: ProjectSettings;
  conversation: ProjectConversation;
  provider?: string;
  /** What `provider` was made of. Missing until a configuration confirmed by an earlier version is found unchanged. */
  providerParts?: ProviderParts;
  awaitingMessage?: boolean;
  turn?: CoordinatorTurn;
  taskNews?: TaskNews[];
  /** Lines the person clicked Merge for, until each has a result. A start reports what a stopped server left here. */
  lineMerges?: LineMerge[];
};

/** Exactly what one click covers, in landing order. The last entry is the Task the person clicked on. */
export type LineMerge = {
  /** `upkeep` is what the coordinator hears of this entry, held until the line has its result. */
  entries: { workItemId: string; taskNumber: number; candidateSha: string; integrationId?: string; upkeep?: BoardUpkeep }[];
};

export type TaskRecord = {
  createdByTurnId?: string;
  creationMessageId?: string;
  item: WorkItem & { diffFlags?: WorkItemCandidateDiffFlags };
  acceptance?: PackageAttachment;
  packageExposed?: boolean;
  pendingAcceptance?: { tree?: string; revision?: number };
  acceptanceResult?: CandidateAcceptance;
  acceptanceRebuild?: {
    candidateSha: string;
    targetSha: string;
    previous?: CandidateAcceptance;
    decision?: "rerun" | "keep";
  };
  landOverride?: TaskOutcome["override"];
  suppressAcceptanceProof?: boolean;
  chainId: string;
  relatedChainIds?: string[];
  started?: boolean;
  activeDelivery?: string;
  /** A failed session/load keeps its queued messages until an explicit retry or new message. */
  loadInterrupted?: true;
  workerFinished?: boolean;
  pendingFinish?: { report: string };
  integrationReport?: string;
  integrationId?: string;
  candidateRecordSha?: string;
  workerCommitMessage?: WorkItemCommitMessage;
  commitMessageEdit?: { tipSha: string; message: WorkItemCommitMessage };
  integrationAttempt?: number;
  integrationBlocked?: boolean;
  hostCheckId?: string;
  integrationRepairSent?: boolean;
  integrationRepairMessageId?: string;
  // The next worker turn resolves this merge in the worker's checkout. Kept until its result is committed.
  conflictRepair?: ConflictRepair;
  /**
   * Transplant baseSha..tipSha onto buildsOn, or onto the branch without a pin. Kept until
   * the worker checkout moves or a conflict repair commits the pinned candidate.
   */
  replaying?: true;
  /** A restart cut the worker's turn short. Its checkout stays where it is until another turn finishes the work. */
  unfinished?: true;
  /** Written before changing the worker checkout, retired together with the new base and tip. */
  workerMove?: WorkerMove;
  // Set while a Merge that needed no confirmation runs, and `remembered` while it waits for a rebuild.
  // `order` counts the project's clicks. Only the worker commit the person clicked on may merge.
  mergeClick?: { order: number; at: string; tipSha: string; remembered?: true; afterTaskNumber?: number };
  // The coordinator's approval of exactly this worker commit, without a note that it was carried over.
  approval?: { tipSha: string; summary: string; mergeNote?: string };
  readyAt?: string;
  /** Ready since its worker last started a turn, so the next turn starts the worker's clock anew. */
  wasReady?: true;
  // Saved before Merge first changes the checkout, and kept until those changes have landed or are gone.
  // It outlives a refused recovery, even if the Task gets a new candidate.
  checkoutUpdate?: CheckoutUpdate;
  // Earlier versions set this after Git had updated the checkout, and nothing before that.
  // False marks a Merge that saves checkoutUpdate.
  checkoutPrepared?: boolean;
  recoveryBlocked?: boolean;
  review?: PendingReview;
  reworkFindings?: string[];
  reworkTree?: string;
  reworkFrom?: WorkItemCandidate;
  reworkAcceptance?: { result?: CandidateAcceptance; rebuild?: TaskRecord["acceptanceRebuild"] };
  pendingReady?: { verdict: WorkItemReviewVerdict; falsify: boolean };
};

/** How the tests ended in a confined run of one commit with one set of test settings. */
export type CommitTests =
  | { state: "running"; id: string }
  | { state: "ready"; tests: TestTally[] }
  | { state: "failed"; problem: SkipComparisonProblem; timeoutSec: number };

type CandidateAcceptance = {
  integrationId: string;
  version: number;
  candidateSha: string;
  targetSha: string;
  report: AcceptanceRunReport;
  movedBase?: AcceptanceRunReport;
  overlap?: string[];
};

export type FanoutDecision = {
  chainId: string;
  relatedChainIds?: string[];
  cardId: string;
  request: CreateWorkItemRequest;
};

export type CoordinatorQuestion = Pick<CoordinatorTurn, "chainId" | "relatedChainIds"> & {
  cardId: string;
  text: string;
  supersededByMessageId?: string;
};

function records<T>(db: Database, table: string) {
  const get = db.query<{ body: string }, [string, string]>(`SELECT body FROM ${table} WHERE project = ? AND id = ?`);
  const list = db.query<{ body: string }, [string]>(`SELECT body FROM ${table} WHERE project = ? ORDER BY rowid`);
  const set = db.query(`
    INSERT INTO ${table} (project, id, body) VALUES (?, ?, ?)
    ON CONFLICT(project, id) DO UPDATE SET body = excluded.body
  `);
  const remove = db.query(`DELETE FROM ${table} WHERE project = ?`);
  const byField = db.query<{ body: string }, [string, string, string]>(`
    SELECT body FROM ${table} WHERE project = ? AND json_extract(body, ?) = ? ORDER BY rowid
  `);
  return {
    get(project: string, id: string): T | undefined {
      const row = get.get(project, id);
      return row && JSON.parse(row.body);
    },
    list: (project: string): T[] => list.all(project).map(row => JSON.parse(row.body)),
    remove: (project: string) => remove.run(project),
    byField: (project: string, field: string, value: string): T[] =>
      byField.all(project, field, value).map(row => JSON.parse(row.body)),
    set: (project: string, id: string, value: T) => set.run(project, id, JSON.stringify(value)),
  };
}

const openCardFilter = `json_extract(body, '$.kind') = 'card'
  AND json_extract(body, '$.card.kind') IN ('approval', 'question')
  AND json_type(body, '$.card.resolution') = 'null'`;

/** Ready Tasks on unmerged work, and Tasks that still carry an offer to merge their line. */
const lineTaskFilter = `(json_extract(body, '$.item.state') = 'ready' AND json_type(body, '$.item.mergeFirst') IS NOT NULL)
  OR json_type(body, '$.item.mergeLine') IS NOT NULL`;

/** Ready Tasks that wait for a Merge click; one with a remembered click merges by itself. */
const awaitingMergeFilter = `json_extract(body, '$.item.state') = 'ready'
  AND json_type(body, '$.item.pendingMerge') IS NULL`;

/** Tasks that the person's Needs-you list holds, as the web sorts them: failed, interrupted, blocked or asking. */
const needsPersonFilter = `(json_extract(body, '$.item.state') = 'waiting' AND (
    json_extract(body, '$.item.wait.reason') IN ('approval', 'input') OR json_extract(body, '$.item.wait.owner.kind') = 'user'
    OR json_type(body, '$.item.wait.blocker') IS NOT NULL))
  OR (json_extract(body, '$.item.state') IN ('failed', 'interrupted') AND json_type(body, '$.item.coordinatorHandles') IS NULL)
  OR (json_extract(body, '$.item.state') = 'reviewing' AND json_extract(body, '$.item.blockedBy.kind') = 'coordinator_approval'
    AND json_extract(body, '$.item.blockedBy.cardId') <> '')`;

type NeedsPerson = { task: string; number: number; state: string; reason: string | null; blocked: number; card: string | null };

/** Which of the Tasks that wait for the person go first, as the web orders them. It decides who a shared card stands for. */
function needsPersonPriority({ state, reason, blocked, card }: NeedsPerson) {
  if (state === "waiting") return reason === "approval" ? 0 : reason === "input" ? 1 : blocked ? 3 : 5;
  return card ? 0 : state === "failed" ? 2 : state === "interrupted" ? 4 : 6;
}

/** The Tasks that no open approval or question card stands for. Each card stands for one Task. */
function tasksWithoutCard(tasks: NeedsPerson[], cards: { id: string; task: string | null }[]) {
  const open = new Map(cards.map(card => [card.id, card]));
  let count = 0;
  for (const task of tasks.sort((a, b) => needsPersonPriority(a) - needsPersonPriority(b) || a.number - b.number)) {
    const card = (task.card && open.get(task.card)) || [...open.values()].find(card => card.task === task.task);
    if (card) open.delete(card.id);
    else count++;
  }
  return count;
}

export function openM8Store(db: Database) {
  for (const table of ["m8_projects", "m8_entries", "m8_tasks", "m8_messages", "m8_turns", "m8_decisions",
    "m8_coordinator_questions", "m11_acceptance"]) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${table} (
        project TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(project, id)
      );
    `);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS m8_entries_by_seq ON m8_entries(project, json_extract(body, '$.seq'))`);
  db.exec(`
    CREATE INDEX IF NOT EXISTS m8_turns_waiting ON m8_turns(project)
      WHERE json_extract(body, '$.kind') = 'user' AND json_extract(body, '$.state') = 'queued'
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS m8_entries_open_cards ON m8_entries(project) WHERE ${openCardFilter}`);
  db.exec("DROP INDEX IF EXISTS m8_tasks_ready");
  db.exec(`CREATE INDEX IF NOT EXISTS m8_tasks_awaiting_merge ON m8_tasks(project) WHERE ${awaitingMergeFilter}`);
  db.exec(`CREATE INDEX IF NOT EXISTS m8_tasks_lines ON m8_tasks(project) WHERE ${lineTaskFilter}`);
  db.exec(`CREATE INDEX IF NOT EXISTS m8_tasks_need_person ON m8_tasks(project) WHERE ${needsPersonFilter}`);
  // Tasks that became Ready under an earlier version kept the time outside the item that clients see.
  db.exec(`
    UPDATE m8_tasks SET body = json_set(body, '$.item.readyAt', json_extract(body, '$.readyAt'))
    WHERE json_extract(body, '$.item.state') = 'ready' AND json_extract(body, '$.readyAt') IS NOT NULL
      AND json_extract(body, '$.item.readyAt') IS NULL
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS m9_check_results (
      task TEXT NOT NULL, candidate_sha TEXT NOT NULL, attempt_id TEXT NOT NULL,
      attempt INTEGER NOT NULL, boundary TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (task, candidate_sha, attempt_id)
    );
    CREATE TABLE IF NOT EXISTS m9_task_outcomes (
      seq INTEGER PRIMARY KEY, project TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS m9_task_outcomes_by_project ON m9_task_outcomes(project, seq);
    CREATE TABLE IF NOT EXISTS m9_falsifications (
      task TEXT NOT NULL, candidate_sha TEXT NOT NULL, target_sha TEXT NOT NULL,
      attempt_id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (task, candidate_sha, target_sha)
    );
    CREATE TABLE IF NOT EXISTS m9_board_verifications (
      project TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (project, id)
    );
    CREATE TABLE IF NOT EXISTS m12_commit_tests (
      project TEXT NOT NULL, sha TEXT NOT NULL, settings TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (project, sha, settings)
    );
  `);
  const insertResults = db.query(`
    INSERT INTO m9_check_results (task, candidate_sha, attempt_id, attempt, boundary, body)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const selectResults = db.query<{ body: string }, [string, string, string]>(`
    SELECT body FROM m9_check_results WHERE task = ? AND candidate_sha = ? AND attempt_id = ?
  `);
  const putCommitTests = db.query(`
    INSERT INTO m12_commit_tests (project, sha, settings, body) VALUES (?, ?, ?, ?)
    ON CONFLICT(project, sha, settings) DO UPDATE SET body = excluded.body
  `);
  const getCommitTests = db.query<{ body: string }, [string, string, string]>(
    "SELECT body FROM m12_commit_tests WHERE project = ? AND sha = ? AND settings = ?");
  const runningCommitTests = db.query<{ sha: string; settings: string; id: string }, [string]>(`
    SELECT sha, settings, json_extract(body, '$.id') AS id FROM m12_commit_tests
    WHERE project = ? AND json_extract(body, '$.state') = 'running'
  `);
  const stoppedCommitTests = db.query(`
    DELETE FROM m12_commit_tests WHERE project = ? AND sha = ? AND settings = ? AND json_extract(body, '$.id') = ?
  `);
  const failedCommitTests = db.query(
    "DELETE FROM m12_commit_tests WHERE project = ? AND sha = ? AND json_extract(body, '$.state') = 'failed'");
  const appendOutcome = db.query("INSERT INTO m9_task_outcomes (project, body) VALUES (?, ?)");
  const listOutcomes = db.query<{ body: string }, [string]>(`
    SELECT body FROM m9_task_outcomes WHERE project IN (SELECT value FROM json_each(?)) ORDER BY seq
  `);
  const page = db.query<{ body: string }, [string, number, number]>(`
    SELECT body FROM m8_entries
    WHERE project = ? AND json_extract(body, '$.seq') < ?
    ORDER BY json_extract(body, '$.seq') DESC LIMIT ?
  `);
  const priorReply = db.query<{ text: string }, [string, number]>(`
    SELECT json_extract(body, '$.message.text') AS text FROM m8_entries
    WHERE project = ? AND json_extract(body, '$.seq') < ?
      AND json_extract(body, '$.message.role') = 'coordinator'
      AND json_extract(body, '$.message.status') = 'complete' AND json_extract(body, '$.message.failure') IS NULL
    ORDER BY json_extract(body, '$.seq') DESC LIMIT 1
  `);
  const recent = db.query<{ body: string }, [string, number]>(`
    SELECT body FROM m8_entries WHERE project = ? AND json_extract(body, '$.kind') = 'message'
    ORDER BY json_extract(body, '$.seq') DESC LIMIT ?
  `);
  // Filtering before the limit keeps cancelled routes and coordinator deliveries out of the budget.
  const instructionFilter = `FROM m8_messages WHERE project = ?
    AND json_extract(body, '$.source') = 'user' AND json_extract(body, '$.delivery') = 'delivered'
    AND json_extract(body, '$.workItemId') IN (SELECT value FROM json_each(?))`;
  const instructionCount = db.query<{ count: number }, [string, string]>(`SELECT count(*) AS count ${instructionFilter}`);
  const instructions = db.query<{ body: string }, [string, string, number]>(
    `SELECT body ${instructionFilter} ORDER BY rowid DESC LIMIT ?`);
  const lastCoordinatorReply = db.query<{ seq: number | null }, [string]>(`
    SELECT max(json_extract(body, '$.seq')) AS seq FROM m8_entries
    WHERE project = ? AND json_extract(body, '$.message.role') = 'coordinator'
      AND json_extract(body, '$.message.status') = 'complete' AND json_extract(body, '$.message.failure') IS NULL
  `);
  const unanswered = db.query<{ body: string }, [string, number, number]>(`
    SELECT body FROM m8_entries
    WHERE project = ? AND json_extract(body, '$.message.role') = 'user'
      AND json_extract(body, '$.seq') > ? AND json_extract(body, '$.seq') < ?
    ORDER BY json_extract(body, '$.seq') DESC LIMIT 1
  `);
  // Every project write reads this, so its filter matches the partial index m8_turns_waiting.
  const waiting = db.query<{ id: string | null }, [string]>(`
    SELECT json_extract(body, '$.conversationMessageId') AS id FROM m8_turns
    WHERE project = ? AND json_extract(body, '$.kind') = 'user' AND json_extract(body, '$.state') = 'queued'
    ORDER BY rowid
  `);
  // Board mode (M12): every pending decision card, however old the conversation page that holds it.
  const pendingDecisions = db.query<{ body: string }, [string]>(`
    SELECT body FROM m8_entries
    WHERE project = ? AND ${openCardFilter}
    ORDER BY json_extract(body, '$.seq')
  `);
  // The project list reads these for every project, so each filter matches its partial index above.
  const openCards = db.query<{ kind: "approval" | "question"; count: number }, [string]>(`
    SELECT json_extract(body, '$.card.kind') AS kind, count(*) AS count FROM m8_entries
    WHERE project = ? AND ${openCardFilter} GROUP BY 1
  `);
  const readyTasks = db.query<{ count: number }, [string]>(`
    SELECT count(*) AS count FROM m8_tasks WHERE project = ? AND ${awaitingMergeFilter}
  `);
  // The project list reads these too, so each matches its partial index.
  const needsPerson = db.query<NeedsPerson, [string]>(`
    SELECT json_extract(body, '$.item.id') AS task, json_extract(body, '$.item.number') AS number,
      json_extract(body, '$.item.state') AS state, json_extract(body, '$.item.wait.reason') AS reason,
      json_type(body, '$.item.wait.blocker') IS NOT NULL AS blocked, json_extract(body, '$.item.blockedBy.cardId') AS card
    FROM m8_tasks WHERE project = ? AND (${needsPersonFilter})
  `);
  const openCardTasks = db.query<{ id: string; task: string | null }, [string]>(`
    SELECT json_extract(body, '$.id') AS id, json_extract(body, '$.card.workItemId') AS task FROM m8_entries
    WHERE project = ? AND ${openCardFilter} ORDER BY json_extract(body, '$.seq')
  `);
  // Every project write reads this, so its filter matches the partial index m8_tasks_lines.
  const lineTasks = db.query<{ body: string }, [string]>(`
    SELECT body FROM m8_tasks WHERE project = ? AND (${lineTaskFilter}) ORDER BY rowid
  `);
  const projects = records<ProjectState>(db, "m8_projects");
  const entries = records<ConversationEntry>(db, "m8_entries");
  const tasks = records<TaskRecord>(db, "m8_tasks");
  const messages = records<WorkItemMessage>(db, "m8_messages");
  const turns = records<CoordinatorTurn>(db, "m8_turns");
  const decisions = records<FanoutDecision>(db, "m8_decisions");
  const coordinatorQuestions = records<CoordinatorQuestion>(db, "m8_coordinator_questions");
  const acceptance = records<PackageRecord>(db, "m11_acceptance");
  const verifications = records<BoardVerificationRecord>(db, "m9_board_verifications");
  const putFalsification = db.query(`
    INSERT INTO m9_falsifications (task, candidate_sha, target_sha, attempt_id, body) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(task, candidate_sha, target_sha) DO UPDATE SET attempt_id = excluded.attempt_id, body = excluded.body
  `);
  const getFalsification = db.query<{ body: string }, [string, string, string, string]>(`
    SELECT body FROM m9_falsifications WHERE task = ? AND candidate_sha = ? AND target_sha = ? AND attempt_id = ?
  `);
  const defaults = records<AgentSettingsResponse>(db, "m8_projects");
  const agentSettings = (): AgentSettingsResponse => defaults.get("", "agent-settings") ??
    { revision: 0, settings: { orchestration: {} } };
  const keys = records<string>(db, "m8_projects");
  const providerKey = keys.get("", "provider-key") ?? randomBytes(32).toString("hex");
  keys.set("", "provider-key", providerKey);

  const newProject = (projectId: string, workerAutonomy = NEW_PROJECT_WORKER_AUTONOMY): ProjectState => ({
    revision: 0, seq: 0,
    settings: { projectId, coordinatorProfileId: null, instructions: "", decisions: "",
      maxConcurrentTasks: DEFAULT_MAX_CONCURRENT_TASKS, workerAutonomy, autoFalsify: false },
    conversation: { projectId, coordinator: null },
  });
  db.transaction(() => {
    if (keys.get("", "worker-autonomy-default")) return;
    // A project that was only registered has no saved settings yet. Write down the default it was registered with.
    for (const { id } of db.query<{ id: string }, []>("SELECT id FROM projects").all()) {
      if (!projects.get(id, id)) projects.set(id, id, newProject(id, DEFAULT_WORKER_AUTONOMY));
    }
    keys.set("", "worker-autonomy-default", NEW_PROJECT_WORKER_AUTONOMY);
  }).immediate();

  return {
    providerKey, agentSettings,
    effectiveSettings(settings: ProjectSettings) {
      const profileId = settings.coordinatorProfileId;
      const agents = profileId ? settings.agents ?? { orchestration: { coordinator: { profileId } } }
        : agentSettings().settings;
      return { ...settings, agents, coordinatorProfileId: agents.orchestration.coordinator?.profileId ?? null };
    },
    saveAgentSettings(settings: AgentSettingsResponse["settings"]) {
      const result = { revision: agentSettings().revision + 1, settings };
      defaults.set("", "agent-settings", result);
      return result;
    },
    projectIds: () => db.query<{ project: string }, []>("SELECT project FROM m8_projects WHERE project <> ''").all().map(row => row.project),
    hasActivity(id: string) {
      const state = projects.get(id, id);
      return Boolean(state && (state.seq || state.conversation.coordinator));
    },
    moveAlias(from: string, to: string) {
      const alias = projects.get(from, from);
      if (!alias) return;
      const canonical = projects.get(to, to);
      // An undiscovered checkout can have its settings edited before it becomes
      // available. Only the discovered repository can have Task or turn history.
      const active = alias.seq || alias.conversation.coordinator ? alias : canonical ?? alias;
      const instructions = canonical?.settings.instructions || alias.settings.instructions;
      const decisionsText = canonical?.settings.decisions || alias.settings.decisions;
      const settings = {
        ...(canonical?.settings ?? alias.settings), projectId: to,
        agents: active.settings.agents, coordinatorProfileId: active.settings.coordinatorProfileId, instructions, decisions: decisionsText,
        workerAutonomy: canonical?.settings.workerAutonomy ?? alias.settings.workerAutonomy ?? DEFAULT_WORKER_AUTONOMY,
        autoFalsify: canonical?.settings.autoFalsify ?? alias.settings.autoFalsify,
        acceptance: canonical?.settings.acceptance ?? alias.settings.acceptance,
      };
      projects.set(to, to, {
        ...active, settings, conversation: { ...active.conversation, projectId: to },
        revision: Math.max(alias.revision, canonical?.revision ?? 0) + 1,
      });
      for (const entry of entries.list(from)) entries.set(to, entry.id, { ...entry, projectId: to });
      for (const task of tasks.list(from)) tasks.set(to, task.item.id, { ...task, item: { ...task.item, projectId: to } });
      for (const message of messages.list(from)) messages.set(to, message.id, message);
      for (const turn of turns.list(from)) turns.set(to, turn.id, turn);
      for (const decision of decisions.list(from)) decisions.set(to, decision.cardId, decision);
      for (const question of coordinatorQuestions.list(from)) coordinatorQuestions.set(to, question.cardId, question);
      for (const record of acceptance.list(from)) acceptance.set(to, record.packageId, record);
      for (const record of verifications.list(from)) verifications.set(to, record.id, record);
      for (const table of [projects, entries, tasks, messages, turns, decisions, coordinatorQuestions, verifications, acceptance]) {
        table.remove(from);
      }
    },
    project(projectId: string): ProjectState {
      const existing = projects.get(projectId, projectId);
      if (existing) {
        existing.settings.workerAutonomy ??= DEFAULT_WORKER_AUTONOMY;
        existing.settings.autoFalsify ??= false;
        return existing;
      }
      return newProject(projectId);
    },
    saveProject: (state: ProjectState) => projects.set(state.settings.projectId, state.settings.projectId, state),
    entries, tasks, messages, turns, decisions, coordinatorQuestions, acceptance,
    lineTasks: (projectId: string): TaskRecord[] => lineTasks.all(projectId).map(row => JSON.parse(row.body)),
    pendingDecisionCards: (projectId: string): PendingDecisionEntry[] =>
      pendingDecisions.all(projectId).map(row => JSON.parse(row.body)),
    /** What waits for the person: open approval and question cards, Ready Tasks, and other Tasks without a card. */
    waiting(projectId: string): ProjectWaiting {
      const open = Object.fromEntries(openCards.all(projectId).map(row => [row.kind, row.count]));
      const stuck = needsPerson.all(projectId);
      return { approvals: open.approval ?? 0, questions: open.question ?? 0, ready: readyTasks.get(projectId)!.count,
        tasks: stuck.length ? tasksWithoutCard(stuck, openCardTasks.all(projectId)) : 0 };
    },
    verifications: {
      ...verifications,
      list: (projectId: string) => verifications.list(projectId).filter(record => record.source === "revert"),
      listAll: verifications.list,
    },
    falsifications: {
      save(task: string, candidate: string, target: string, attempt: string, record: FalsificationRecord) {
        putFalsification.run(task, candidate, target, attempt, JSON.stringify(record));
      },
      get(task: string, candidate: string, target: string, attempt: string): FalsificationRecord | undefined {
        const row = getFalsification.get(task, candidate, target, attempt);
        return row ? JSON.parse(row.body) : undefined;
      },
    },
    checkResults: {
      save(record: TaskRecord, candidateSha: string, attemptId: string, boundary: "confined" | "host", cases: JUnitCase[],
        redact: (text: string) => string) {
        // Test output belongs to the runner diagnostic. The result identities and statuses are evidence, and the Board
        // says why a test was skipped.
        const results = cases.map(({ message, ...result }) => {
          const reason = result.status === "skipped" && message !== undefined ? skipReason(redact(message)) : undefined;
          return reason ? { ...result, message: reason } : result;
        });
        insertResults.run(record.item.id, candidateSha, attemptId, record.integrationAttempt ?? 1, boundary, JSON.stringify(results));
      },
      get(taskId: string, candidateSha: string, attemptId: string): JUnitCase[] | undefined {
        const row = selectResults.get(taskId, candidateSha, attemptId);
        return row ? JSON.parse(row.body) : undefined;
      },
    },
    commitTests: {
      save(projectId: string, sha: string, settings: string, value: CommitTests) {
        putCommitTests.run(projectId, sha, settings, JSON.stringify(value));
      },
      get(projectId: string, sha: string, settings: string): CommitTests | undefined {
        const row = getCommitTests.get(projectId, sha, settings);
        return row ? JSON.parse(row.body) : undefined;
      },
      running: (projectId: string) => runningCommitTests.all(projectId),
      /** A run that ended without a result, unless another one has taken its place. */
      stopped(projectId: string, sha: string, settings: string, id: string) {
        stoppedCommitTests.run(projectId, sha, settings, id);
      },
      /** Lets the next candidate on this commit try its failed run again. */
      forgetFailed(projectId: string, sha: string) {
        failedCommitTests.run(projectId, sha);
      },
    },
    outcomes: {
      append(record: TaskRecord, at: string, event: TaskOutcome["event"], caughtBy?: TaskOutcomeCaughtBy,
        override?: TaskOutcome["override"]) {
        const { projectId, id: workItemId, number: taskNumber, candidateSha, checks, diffFlags } = record.item;
        const outcome: TaskOutcome = {
          id: randomUUID(), projectId, workItemId, taskNumber, attempt: record.integrationAttempt ?? 1, at,
          event, caughtBy, override, candidateSha, diffFlags,
          check: checks && {
            outcome: checks.outcome, counts: "counts" in checks ? checks.counts : undefined,
            failureKind: "failureKind" in checks ? checks.failureKind : undefined,
          },
        };
        appendOutcome.run(projectId, JSON.stringify(outcome));
      },
      list(projectId: string, aliases: string[]): TaskOutcome[] {
        // Keep the original rows when legacy project IDs are consolidated.
        return listOutcomes.all(JSON.stringify(aliases)).map(({ body }) => ({ ...JSON.parse(body), projectId }));
      },
    },
    history: (id: string, before: number | undefined, limit: number): ConversationEntry[] =>
      page.all(id, before ?? Number.MAX_SAFE_INTEGER, limit).reverse().map(row => JSON.parse(row.body)),
    priorCoordinatorReply: (id: string, before: number) => priorReply.get(id, before)?.text,
    recentMessages: (id: string, limit: number): ConversationEntry[] =>
      recent.all(id, limit).reverse().map(row => JSON.parse(row.body)),
    personInstructionCount: (id: string, taskIds: string[]) => instructionCount.get(id, JSON.stringify(taskIds))!.count,
    personInstructions: (id: string, taskIds: string[], limit: number): WorkItemMessage[] =>
      instructions.all(id, JSON.stringify(taskIds), limit).reverse().map(row => JSON.parse(row.body)),
    /** The person's messages whose coordinator turn is queued, also again after a failure, in delivery order. */
    waitingMessageIds: (id: string): string[] => waiting.all(id).flatMap(row => row.id ?? []),
    lastCoordinatorReplySeq: (id: string): number => lastCoordinatorReply.get(id)?.seq ?? 0,
    /** Newest first, read one at a time: a caller that stops early must not leave a cached statement open. */
    *unansweredMessages(id: string, after: number) {
      let before = Number.MAX_SAFE_INTEGER;
      for (let row = unanswered.get(id, after, before); row; row = unanswered.get(id, after, before)) {
        const entry: ConversationMessageEntry = JSON.parse(row.body);
        before = entry.seq;
        yield entry;
      }
    },
  };
}
