import { randomUUID } from "node:crypto";
import type {
  AgentEvent, AskCoordinatorQuestionRequest, ConversationHistoryQuery, ConversationMessageEntry, CreateWorkItemRequest, EventEnvelope,
  Project, ReassignWorkItemRequest, SendConversationMessageRequest, UpdateProjectSettingsRequest, WorkItemCommitMessage,
} from "@ygg/protocol";
import { DEFAULT_CONVERSATION_PAGE_SIZE, parseTaskAddress, shortAnswerSchema, toolKindSchema } from "@ygg/protocol";
import { DockerContainerEngine } from "../acceptance/docker.js";
import { createAcceptancePackages } from "../acceptance/packages.js";
import type { AcceptanceRunOptions, ContainerEngine } from "../acceptance/runner.js";
import { recoverPublications } from "../board/publication.js";
import { changedFileCount, checkoutBase } from "./checkout-changes.js";
import { ApiError } from "../http/errors.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import type { CoordinatorTurn } from "../store/m8.js";
import type { createWebSocketHub } from "../ws/hub.js";
import { createBoardM8Signals, createWaitingSignals, readBoardM8Snapshot } from "./board-snapshot.js";
import { recoverSandboxes } from "./sandbox-processes.js";
import { inspectProject } from "./inspect.js";
import { createCoordinator, personTurnText } from "./coordinator.js";
import { personInstructions } from "./person-instructions.js";
import { createProjectState, type ProjectStateWrite } from "./project-state.js";
import { createTaskActivity } from "./task-activity.js";
import { createTestRuns, type TestRunInput } from "./test-run.js";
import { loadScopeBoard, openTaskWorktree, validateFeatureIds } from "./task-git.js";
import { createTasks, isTurnActivity } from "./tasks.js";

export type M8Timings = {
  now: () => number;
  activityMs: number;
  waitingMs: number;
  readyMs: number;
  wakeMs: number;
  tickMs: number;
  workerTempSweepMs: number;
};

const defaults: M8Timings = {
  now: Date.now, activityMs: 3 * 60_000, waitingMs: 5 * 60_000, readyMs: 30 * 60_000,
  wakeMs: 2000, tickMs: 1000, workerTempSweepMs: 60 * 60_000,
};
const affirmative = /^(?:yes|confirm|approve|okay|ok|确认|同意|是)[.!。！]?$/i;
const negative = /^(?:no|decline|cancel|deny|不|取消|拒绝)[.!。！]?$/i;
const approvalReply = /^(?:yes|no|approve|allow|confirm|reject|deny|go ahead|okay|ok|是|同意|允许|确认|拒绝)[.!。！]?$/i;

export function createM8Engine(store: Store, sessions: SessionManager, hub: ReturnType<typeof createWebSocketHub>,
  dataDir: string, overrides?: Partial<M8Timings>, engine: ContainerEngine = new DockerContainerEngine(),
  acceptanceOptions?: AcceptanceRunOptions) {
  const timings = { ...defaults, ...overrides };
  const boardSignals = createBoardM8Signals(hub.publishBoardM8);
  const waitingSignals = createWaitingSignals(store.m8.waiting, hub.publishWaiting);
  const projectState = createProjectState(store, frame => {
    hub.publishM8(frame);
    boardSignals.frame(frame);
    waitingSignals(frame);
  }, timings.now, profileId => sessions.providerConfiguration(profileId, store.m8.providerKey));
  const { db, date, now } = projectState;
  const taskActivity = createTaskActivity(hub.publishTaskActivity, { async changedFiles(projectId, taskId) {
    const record = db.tasks.get(projectId, taskId);
    const base = record && checkoutBase(record);
    if (!base) return;
    return changedFileCount((await openTaskWorktree(project(projectId), record.item)).path, base);
  } });
  const coordinator = createCoordinator(store, projectState, sessions, timings.wakeMs, reviewProgress, id => acceptance.readiness(id));
  const acceptance = createAcceptancePackages(store, engine, dataDir, (project, signal, chainId) => {
    coordinator.acceptanceWake(project, signal, chainId);
    queueMicrotask(() => { void ready.then(() => {
      tasks.pump(project);
      coordinator.pump(project);
    }); });
  }, acceptanceOptions, (project, check): (() => void) | undefined => tasks.stageAcceptanceCheck(project, check));
  const tasks = createTasks(store, projectState, sessions, coordinator, timings.waitingMs, dataDir, hub.publishBoard, acceptance);
  let stopped = false;
  const stopInspecting = new AbortController();
  const inspections = new Set<Promise<unknown>>();
  const testRuns = createTestRuns({ db, dataDir, date, redact: text => sessions.redactTaskPatch(text, false),
    publishBoard: hub.publishBoard });

  function reviewProgress(current: Project) {
    tasks.watchReviews(current, timings.activityMs);
  }

  function project(id: string) {
    const result = store.getProject(id);
    if (!result) throw new ApiError(404, "Project not found");
    return result;
  }

  function approvalEvent(project: Project, sessionId: string, taskId: string | undefined,
    event: Extract<AgentEvent, { kind: "approval_request" | "approval_resolved" }>) {
    const { id } = project;
    const previous = db.entries.byField(id, "$.card.requestId", event.requestId).find(entry =>
      entry.kind === "card" && entry.card.kind === "approval" && entry.card.sessionId === sessionId);
    if (event.kind === "approval_request") {
      if (previous) return;
      projectState.write(id, tx => {
        tx.card({
          kind: "approval", sessionId, workItemId: taskId, requestId: event.requestId, title: event.title,
          toolKind: toolKindSchema.safeParse(event.toolKind).data,
          purpose: event.purpose, touchesCheckout: event.touchesCheckout,
          options: event.options, toolCallId: event.toolCallId, subagentId: event.subagentId, resolution: null,
        });
        if (taskId) tasks.refreshWait(tx, tasks.check(id, taskId));
      });
    } else if (previous?.kind === "card" && previous.card.kind === "approval" && !previous.card.resolution) {
      const card = previous.card;
      projectState.write(id, tx => {
        tx.entry({ ...previous, card: { ...card, resolution: { optionId: event.optionId, resolvedAt: date() } } });
        if (taskId) tasks.refreshWait(tx, tasks.check(id, taskId));
      });
    }
  }

  function sessionEvent({ sessionId, event }: EventEnvelope) {
    if (stopped) return;
    const session = store.getSession(sessionId);
    if (session?.role !== "coordinator" && session?.role !== "task-worker") return;
    const current = store.getProject(session.projectId);
    if (!current) return;
    const record = tasks.fromSession(current.id, sessionId);
    const { conversation, revision } = db.project(current.id);
    const isCoordinator = conversation.coordinator?.sessionId === sessionId;
    // A location may arrive between throttled lastActivityAt writes, even as the last event of a burst.
    if (record && (isTurnActivity(event) || event.kind === "status")) boardSignals.schedule(current.id, revision);
    if (!record && !isCoordinator) return;
    if (event.kind === "approval_request" || event.kind === "approval_resolved") {
      approvalEvent(current, sessionId, record?.item.id, event);
    }
    if (record) {
      if (session.role === "task-worker") taskActivity.event(current.id, record.item.id, event);
      tasks.activity(current, tasks.scanWorkerEvent(record, event), event, session.mode);
    }
    if (isCoordinator) {
      coordinator.event(current, sessionId, event);
      if (event.kind === "status" && ["closed", "error", "interrupted"].includes(event.status)) reviewProgress(current);
    }
  }

  sessions.subscribe(sessionEvent);

  const projects = store.listProjects();
  const publicationsRecovered = recoverPublications(store);
  const ready = (async () => {
    for (const project of projects) {
      coordinator.reconcile(project);
      acceptance.reconcile(project);
      // Repair the small gap between the durable session event and its M8 card.
      for (const session of store.listSessions(project.id)) {
        if (session.role !== "coordinator" && session.role !== "task-worker") continue;
        let record = tasks.fromSession(project.id, session.id);
        for (const { event } of store.replayEvents(0, session.id)) {
          if (record) record = tasks.scanWorkerEvent(record, event);
          if (event.kind === "approval_request" || event.kind === "approval_resolved") {
            approvalEvent(project, session.id, record?.item.id, event);
          }
        }
      }
    }
    // Stop orphaned code before reusing a checkout or starting another attempt.
    await recoverSandboxes(dataDir);
    // Interrupted Merges and queued Tasks use the same checkouts.
    await publicationsRecovered;
    if (!stopped) await Promise.all(projects.map(current => tasks.reconcile(current, timings.activityMs)));
    if (!stopped) for (const project of projects) coordinator.pump(project);
  })();
  // Reconcile Task ownership before the startup scan of the temp root.
  const tempCleanup = ready.then(() => stopped ? [] : tasks.sweepTemp(), () => []);
  let periodicTempCleanup: Promise<string[]> | undefined;
  const tempTimer = timings.workerTempSweepMs > 0 ? setInterval(() => {
    if (stopped || periodicTempCleanup) return;
    periodicTempCleanup = tempCleanup.then(() => stopped ? [] : tasks.sweepTemp())
      .finally(() => { periodicTempCleanup = undefined; });
  }, timings.workerTempSweepMs) : undefined;
  tempTimer?.unref();

  function tick() {
    if (stopped) return;
    for (const id of db.projectIds()) {
      const current = store.getProject(id);
      if (!current || current.id !== id) continue;
      coordinator.endQuotaError(current);
      tasks.watchdog(current, timings);
      coordinator.pump(current);
    }
  }

  const timer = timings.tickMs > 0 ? setInterval(() => {
    void ready.then(tick).catch(error => console.error("Project scheduler failed", error));
  }, timings.tickMs) : undefined;
  timer?.unref();

  function userTurn(current: Project, entry: ConversationMessageEntry, chainId = entry.id, relatedChainIds?: string[], context = "") {
    const { message } = entry;
    if (message.role !== "user") throw new Error("Expected a user message");
    const delivery = coordinator.questionTurn(entry) ?? { chainId, relatedChainIds, text: personTurnText(message) + context };
    const turn: CoordinatorTurn = {
      id: randomUUID(), ...delivery, kind: "user", state: "queued",
      availableAt: now(), conversationMessageId: entry.id,
    };
    db.turns.set(current.id, turn.id, turn);
  }

  function enqueueCoordinatorMessage(tx: ProjectStateWrite, current: Project, entry: ConversationMessageEntry) {
    coordinator.activate(tx);
    for (const { entry: questionEntry, question } of coordinator.openQuestions(current.id)) {
      tx.entry({ ...questionEntry, card: { ...questionEntry.card, resolution: { status: "cancelled", resolvedAt: date() } } });
      db.coordinatorQuestions.set(current.id, question.cardId, { ...question, supersededByMessageId: entry.id });
    }
    userTurn(current, entry);
  }

  function reassign(current: Project, taskId: string, { routeCardId, targetWorkItemId }: ReassignWorkItemRequest) {
    const { route, message } = tasks.queuedRoute(current.id, taskId, routeCardId);
    if (targetWorkItemId !== undefined) return tasks.reassign(current, route, message, targetWorkItemId);
    const entry = db.entries.get(current.id, route.card.messageId);
    if (message.source !== "user" || entry?.kind !== "message" || entry.message.role !== "user" ||
        message.conversationMessageId !== entry.id) {
      throw new ApiError(409, "Only a queued person message can be redirected to the coordinator");
    }
    coordinator.flushUpdate(current.id);
    const updated = projectState.write(current.id, tx => {
      enqueueCoordinatorMessage(tx, current, entry);
      const revised = tx.entry({ ...route, card: { ...route.card, delivery: "cancelled" as const, reassignedTo: "coordinator" as const } });
      tx.delivery({ ...message, delivery: "cancelled" });
      return revised;
    });
    tasks.pump(current);
    coordinator.unblock(current.id);
    coordinator.pump(current);
    return updated;
  }

  function send(current: Project, { text, anchors = [], route, intent }: SendConversationMessageRequest) {
    const id = current.id;
    const forceCoordinator = route === "coordinator" || intent !== undefined;
    const number = forceCoordinator ? null : parseTaskAddress(text);
    const target = number === null ? undefined : tasks.records(id).find(({ item }) => item.number === number);
    if (number !== null && !target) throw new ApiError(404, `Task #${number} not found`);
    const pending = !forceCoordinator && !target && approvalReply.test(text.trim()) ? projectState.cards(id).filter(({ card }) =>
      card.kind === "approval" && !card.resolution).map(entry => entry.id) : [];
    if (!target && !pending.length) coordinator.flushUpdate(id);
    const message = projectState.write(id, tx => {
      const entry = tx.message({ role: "user", text, anchors, ...(intent && { intent }),
        ...(pending.length && { pendingApprovalCardIds: pending }) });
      if (target) tasks.queue(tx, target, text, "user", { conversationMessageId: entry.id, route: true });
      else if (!pending.length) enqueueCoordinatorMessage(tx, current, entry);
      return entry;
    });
    if (target) tasks.pump(current);
    else if (!pending.length) {
      coordinator.unblock(id);
      coordinator.pump(current);
    }
    return message;
  }

  function activeCoordinator(current: Project, sessionId: string) {
    const meta = db.project(current.id);
    if (meta.conversation.coordinator?.sessionId !== sessionId || !meta.turn ||
        (meta.turn.kind === "briefing" && !meta.turn.carried)) {
      throw new ApiError(409, "Task changes require an active coordinator user turn or wake");
    }
    return meta.turn;
  }

  function requireActiveReviewCoordinator(current: Project, sessionId: string) {
    const turn = activeCoordinator(current, sessionId);
    if (db.turns.get(current.id, turn.id)?.stallCancelAt !== undefined) {
      throw new ApiError(409, "The stalled coordinator turn has been superseded");
    }
    return turn;
  }

  async function askCoordinatorQuestion(current: Project, sessionId: string, input: AskCoordinatorQuestionRequest) {
    const turn = requireActiveReviewCoordinator(current, sessionId);
    const board = input.featureIds?.length ? await loadScopeBoard(current) : undefined;
    if (requireActiveReviewCoordinator(current, sessionId).id !== turn.id) throw new ApiError(409, "The coordinator turn has ended");
    const featureIds = validateFeatureIds(input.featureIds, new Set(board?.features.map(feature => feature.id)));
    // The person's words come first. The coordinator gets them with this result and asks what is still open.
    if (coordinator.personWrote(current.id, turn)) return;
    const text = sessions.redact(sessionId, input.text);
    // Redaction can make it too long for a card. It then has no button, and the person types.
    const shortAnswer = input.shortAnswer &&
      shortAnswerSchema.safeParse(sessions.redact(sessionId, input.shortAnswer)).data;
    const posted = projectState.write(current.id, tx => {
      const entry = tx.card({ kind: "question", sessionId, text, resolution: null, ...(shortAnswer && { shortAnswer }),
        ...(featureIds.length && { featureIds }) });
      db.coordinatorQuestions.set(current.id, entry.id, {
        cardId: entry.id, text, chainId: turn.chainId, relatedChainIds: turn.relatedChainIds,
      });
      return entry;
    });
    coordinator.cardPosted(turn.id);
    return posted;
  }

  /** Runs a command that can only look at the project. The sandbox replaces the person's approval. */
  async function inspect(current: Project, command: string) {
    const run = inspectProject(current.path, dataDir, command, { signal: stopInspecting.signal });
    const settled = run.catch(() => {}).finally(() => inspections.delete(settled));
    inspections.add(settled);
    const result = await run;
    return { ...result, output: sessions.redactTaskPatch(result.output, result.truncated) };
  }

  /** Runs the tests confined, for an answer. Like an automatic check it needs no approval. */
  async function runTests(current: Project, sessionId: string, input: TestRunInput) {
    if (requireActiveReviewCoordinator(current, sessionId).review) {
      throw new ApiError(409, "A candidate review judges that candidate's own checks. Run the tests in another turn.");
    }
    const turn = coordinator.testing(current.id, sessionId);
    const signal = AbortSignal.any([turn.signal, stopInspecting.signal]);
    let started = false;
    const run = testRuns.run(current, input, signal, () => { started = true; turn.show(true); });
    const settled = run.catch(() => {}).finally(() => inspections.delete(settled));
    inspections.add(settled);
    try {
      return await run;
    } catch (error) {
      if (signal.aborted) throw new ApiError(409, "The test run was stopped");
      throw error;
    } finally {
      // A call that was refused must not end what another call shows.
      if (started) turn.show(false);
    }
  }

  async function createTask(current: Project, sessionId: string, input: CreateWorkItemRequest) {
    const id = current.id;
    const turn = activeCoordinator(current, sessionId);
    if (input.model && sessions.redact(sessionId, input.model) !== input.model) throw new ApiError(400, "Invalid model ID");
    const choice = sessions.agents.worker(db.project(id).settings, input);
    const request = { ...input, ...choice, title: sessions.redact(sessionId, input.title), brief: sessions.redact(sessionId, input.brief) };
    const create = await tasks.prepare(current, request, input);
    if (activeCoordinator(current, sessionId).id !== turn.id) throw new ApiError(409, "The coordinator turn has ended");
    const result = projectState.write(id, tx => {
      const records = tasks.records(id);
      // The person started this turn, so the Tasks carry out what they asked for or agreed to.
      const personStarted = turn.kind === "user" || Boolean(turn.carried);
      const needsConfirmation = !personStarted && [turn.chainId, ...(turn.relatedChainIds ?? [])].some(chainId =>
        records.filter(record => record.chainId === chainId || record.relatedChainIds?.includes(chainId)).length >= 2);
      const open = db.decisions.list(id).flatMap(decision => {
        const entry = JSON.stringify(decision.request) === JSON.stringify(request) && db.entries.get(id, decision.cardId);
        return entry && entry.kind === "card" && entry.card.kind === "question" && !entry.card.resolution
          ? [{ decision, entry: { ...entry, card: entry.card } }] : [];
      });
      if (!needsConfirmation) {
        // A card that still asks about this same Task would create it a second time.
        if (personStarted) for (const { entry } of open) {
          tx.entry({ ...entry, card: { ...entry.card, resolution: { status: "cancelled", resolvedAt: date() } } });
        }
        return create(tx, turn.chainId, turn.relatedChainIds);
      }
      const pending = open.find(({ decision }) => decision.chainId === turn.chainId);
      if (pending) return pending.entry;
      const card = tx.card({ kind: "question", sessionId,
        text: `Start another Task from this request, “${request.title}”? Reply “confirm” or “decline”.`,
        taskConfirmation: { title: request.title }, resolution: null });
      db.decisions.set(id, card.id, { chainId: turn.chainId, relatedChainIds: turn.relatedChainIds, cardId: card.id, request });
      coordinator.cardPosted(turn.id);
      return card;
    });
    tasks.pump(current);
    return result;
  }

  async function answer(current: Project, cardId: string, text: string) {
    const { id } = current;
    const decision = db.decisions.get(id, cardId);
    const coordinatorQuestion = db.coordinatorQuestions.get(id, cardId);
    const get = () => {
      const entry = db.entries.get(id, cardId);
      if (entry?.kind !== "card" || entry.card.kind !== "question") throw new ApiError(404, "Question card not found");
      if (entry.card.resolution) throw new ApiError(409, "Question was already settled");
      return { ...entry, card: entry.card };
    };
    get();
    if (decision && !affirmative.test(text.trim()) && !negative.test(text.trim())) {
      throw new ApiError(400, "Reply with confirm or decline");
    }
    const create = decision && affirmative.test(text.trim()) && await tasks.prepare(current, decision.request);
    const question = get();
    const card = question.card;
    if (decision || coordinatorQuestion) coordinator.flushUpdate(id);
    const message = projectState.write(id, tx => {
      if (decision || coordinatorQuestion) coordinator.activate(tx);
      const entry = tx.message({ role: "user", text, anchors: [], questionCardId: cardId });
      tx.entry({ ...question, card: { ...card, resolution: { status: "answered", messageId: entry.id, resolvedAt: date() } } });
      if (decision) {
        const task = create ? create(tx, decision.chainId, decision.relatedChainIds, entry.id) : undefined;
        userTurn(current, entry, decision.chainId, decision.relatedChainIds, task
          ? `\n\nServer confirmation: Task #${task.number} has been created. ${tasks.schedule(id, task.id)}`
          : "\n\nServer confirmation: The person declined the proposed Task.");
      } else if (card.workItemId) {
        tasks.queue(tx, tasks.check(id, card.workItemId), text, "user", { conversationMessageId: entry.id, questionCardId: cardId });
        tasks.refreshWait(tx, tasks.check(id, card.workItemId));
      } else if (coordinatorQuestion) {
        userTurn(current, entry);
      }
      return entry;
    });
    tasks.pump(current);
    if (decision || coordinatorQuestion) {
      coordinator.unblock(id);
      coordinator.pump(current);
    }
    return message;
  }

  // Both kinds of follow-up wake a parked worker through the normal delivery
  // queue, including when an integration diagnostic is already waiting.
  function messageTask(current: Project, taskId: string, text: string, source: "user" | "coordinator", conversationMessageId?: string,
    title?: string) {
    const message = projectState.write(current.id, tx => {
      const queued = tasks.queue(tx, tasks.check(current.id, taskId), text, source,
        { conversationMessageId, route: Boolean(conversationMessageId) });
      if (title) {
        const record = tasks.check(current.id, taskId);
        tx.task({ ...record, item: { ...record.item, title, updatedAt: date() } });
      }
      return queued;
    });
    tasks.pump(current);
    return message;
  }

  return {
    ready, tempCleanup, tick, tasks, project, coordinator, acceptance,
    profileChanged: projectState.profileChanged,
    async shutdown() {
      const activityDrain = taskActivity.stop();
      stopped = true;
      stopInspecting.abort(new ApiError(409, "Server is stopping"));
      clearInterval(timer);
      clearInterval(tempTimer);
      boardSignals.stop();
      const taskDrain = tasks.stop();
      coordinator.stop();
      const acceptanceDrain = acceptance.stop();
      await sessions.shutdown();
      await Promise.all(inspections);
      await activityDrain;
      await taskDrain;
      await acceptanceDrain;
      await ready;
      await tempCleanup;
      await periodicTempCleanup;
    },
    /** The Board's M8 snapshot (M12), read synchronously so its records share one revision. */
    boardSnapshot(projectId: string) {
      return { ...readBoardM8Snapshot(store, projectId, tasks.boardContext), acceptanceUnavailable: acceptance.unavailableReason(projectId) };
    },
    status(current: Project) {
      const { revision, settings } = coordinator.snapshot(current.id);
      return { revision, settings };
    },
    settings(current: Project, patch: UpdateProjectSettingsRequest) {
      if (patch.maxConcurrentTasks !== undefined && patch.maxConcurrentTasks < tasks.occupied(current.id)) {
        throw new ApiError(409, "The limit cannot be lower than the number of occupied Task slots");
      }
      const { revision, settings } = coordinator.save(current, patch);
      if (patch.workerAutonomy !== undefined) sessions.applyWorkerAutonomy(current.id, patch.workerAutonomy);
      tasks.pump(current);
      return { revision, settings };
    },
    history(current: Project, { beforeSeq, limit = DEFAULT_CONVERSATION_PAGE_SIZE }: ConversationHistoryQuery) {
      const { revision, conversation } = coordinator.snapshot(current.id);
      const page = db.history(current.id, beforeSeq, limit + 1);
      const entries = page.slice(-limit);
      return { revision, conversation, entries, pendingDecisions: db.pendingDecisionCards(current.id),
        nextBeforeSeq: page.length > limit ? entries[0].seq : null };
    },
    list(current: Project) {
      return { revision: db.project(current.id).revision, workItems: tasks.records(current.id).map(({ item }) => item) };
    },
    outcomes(current: Project) {
      return { outcomes: db.outcomes.list(current.id, store.projectIds(current.id)) };
    },
    send, answer, reassign,
    async approve(current: Project, cardId: string, optionId: string) {
      const { id } = current;
      const entry = db.entries.get(id, cardId);
      if (entry?.kind !== "card" || entry.card.kind !== "approval") throw new ApiError(404, "Approval card not found");
      if (entry.card.resolution) throw new ApiError(409, "Approval was already settled");
      await sessions.resolveApproval(entry.card.sessionId, { requestId: entry.card.requestId, optionId });
      return db.entries.get(id, cardId)!;
    },
    managedSession(id: string) {
      const session = store.getSession(id);
      if (session?.role !== "coordinator" && session?.role !== "task-worker") return;
      return { session, project: project(session.projectId) };
    },
    tools(current: Project, sessionId: string, role?: string) {
      const id = current.id;
      if (role === "coordinator") {
        const scheduled = <T extends object>(taskId: string, result: T) => ({ schedule: tasks.schedule(id, taskId), ...result });
        return { kind: "coordinator" as const,
          workerPool: () => db.project(id).settings.agents?.orchestration.workers,
          mark: sessions.personMark(sessionId),
          inspect: (command: string) => inspect(current, command),
          runTests: (input: TestRunInput) => runTests(current, sessionId, input),
          ask: (request: AskCoordinatorQuestionRequest) => askCoordinatorQuestion(current, sessionId, request),
          acceptance: {
            readiness: () => acceptance.readiness(id),
            freeze(input: Parameters<typeof acceptance.freeze>[1]) {
              const turn = activeCoordinator(current, sessionId);
              return acceptance.freeze(current, input, turn.chainId, () => {
                if (activeCoordinator(current, sessionId).id !== turn.id) throw new ApiError(409, "The coordinator turn has ended");
              });
            },
            status: (packageId: string) => acceptance.status(id, packageId),
            revise(input: Parameters<typeof acceptance.revise>[1]) {
              requireActiveReviewCoordinator(current, sessionId);
              return acceptance.revise(current, input, activeCoordinator(current, sessionId).chainId);
            },
            cancel(input: Parameters<typeof acceptance.cancel>[1]) {
              return acceptance.cancel(current, input, activeCoordinator(current, sessionId).chainId);
            },
            retire(packageId: string) {
              activeCoordinator(current, sessionId);
              return acceptance.retire(id, packageId);
            },
            retry(taskId: string, sha: string, attempt: number) {
              requireActiveReviewCoordinator(current, sessionId);
              return tasks.retryAcceptance(current, taskId, sha, attempt);
            },
          },
          async create(request: CreateWorkItemRequest) {
            const created = await createTask(current, sessionId, request);
            // A question card instead of a Task waits for the person's confirmation.
            return "kind" in created ? created : scheduled(created.id, created);
          },
          message(taskId: string, text: string, title?: string) {
            const turn = activeCoordinator(current, sessionId);
            tasks.guardWorkerText(tasks.check(id, taskId), title ? `${title}\n${text}` : text);
            return scheduled(taskId, messageTask(current, taskId, sessions.redact(sessionId, text), "coordinator",
              turn.conversationMessageId, title && sessions.redact(sessionId, title)));
          },
          cancel(taskId: string) {
            activeCoordinator(current, sessionId);
            return tasks.cancel(current, taskId, "coordinator");
          },
          moveToBranch(taskId: string) {
            activeCoordinator(current, sessionId);
            return tasks.moveToBranch(current, taskId);
          },
          list: () => tasks.records(id).map(({ item }) => item),
          get(taskId: string) {
            const { item } = tasks.check(id, taskId);
            const failedCheckCards = projectState.cards(id, taskId).filter(({ card }) => card.kind === "task_failed" && card.checks);
            return { ...item, ...(failedCheckCards.length && { failedCheckCards }), personInstructions: personInstructions(db, sessions, id, [item]) };
          },
          diff: (taskId: string) => tasks.candidateDiff(current, taskId),
          approveCandidate(taskId: string, sha: string, attempt: number, summary: string, mergeNote?: string) {
            requireActiveReviewCoordinator(current, sessionId);
            return tasks.approveCandidate(current, taskId, sha, attempt, sessions.redactTaskPatch(summary, false).trim(),
              mergeNote && sessions.redactTaskPatch(mergeNote, false).trim());
          },
          decideAcceptance(taskId: string, sha: string, attempt: number, decision: "rerun" | "keep") {
            requireActiveReviewCoordinator(current, sessionId);
            return tasks.decideAcceptance(current, taskId, sha, attempt, decision);
          },
          requestRework(taskId: string, sha: string, attempt: number, findings: string) {
            requireActiveReviewCoordinator(current, sessionId);
            tasks.guardWorkerText(tasks.check(id, taskId), findings);
            return tasks.requestRework(current, taskId, sha, attempt, sessions.redactTaskPatch(findings, false).trim());
          },
        };
      }
      if (role === "task-worker") {
        return { kind: "worker" as const,
          setCommitMessage: (message: WorkItemCommitMessage) => tasks.setWorkerCommitMessage(id, sessionId, message),
          ask(text: string) {
            const record = tasks.fromSession(id, sessionId);
            if (!record?.activeDelivery) throw new ApiError(409, "A worker question requires an active Task turn");
            return projectState.write(id, tx => {
              const entry = tx.card({ kind: "question", sessionId, workItemId: record.item.id,
                text: sessions.redact(sessionId, text), resolution: null });
              tasks.refreshWait(tx, record);
              return entry;
            });
          },
        };
      }
    },
    direct(current: Project, taskId: string, text: string) {
      return messageTask(current, taskId, text, "user");
    },
  };
}

export type M8Engine = ReturnType<typeof createM8Engine>;
