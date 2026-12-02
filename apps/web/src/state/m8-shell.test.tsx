import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  workItemSchema,
  type ConversationCardEntry,
  type Profile,
  type ProviderChangeConfirmationRequired,
  type WorkItem,
  type WorkItemCandidateDiffFlags,
  type WorkItemCheck,
  type WorkItemCheckFailureKind,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS } from "../i18n/strings.js";
import { createAnchorChipFromBoard } from "./m8-anchors.js";
import {
  getInitialLandConfirmation,
  getLandConfirmationFromResponse,
} from "./m8-checks.js";
import type { CoordinatorAgentInfo } from "./m8-coordinator.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import { deriveProjectRuns } from "./orchestration.js";
import { deriveProjectSessions } from "./viewModels.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";
import { DiffFlagChips, LandConfirmationBox } from "../views/CheckEvidence.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
} from "../views/ConversationCardView.js";
import { ClosedTaskOfferBanner, ConversationView } from "../views/ConversationView.js";
import { CoordinatorPicker } from "../views/CoordinatorPicker.js";
import { FilePreviewPanel } from "../views/FilePreviewPanel.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { Sidebar } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";

const noopCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

describe("M8 Web Shell SSR rendering against stubbed runtime", () => {
  it("renders expanded Sidebar groups + collapsed Done/Files placeholder and narrow 48px icon rail", async () => {
    const stub = createM8StubRuntime();
    const [projectsRes, itemsRes] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.listWorkItems("records"),
    ]);
    const projects = projectsRes.data;
    const taskGroups = groupWorkItemsForSidebar(itemsRes.workItems);
    const files = stub.stubFiles.records ?? [];

    const expandedHtml = renderToStaticMarkup(
      <Sidebar
        projects={projects}
        selectedProjectId="records"
        taskGroups={taskGroups}
        selectedTaskId="task-1"
        selectedFilePath={null}
        sidebarMode="expanded"
        canToggleExpandInPlace={true}
        onToggleExpandInPlace={() => {}}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        connectionStatus="Connected"
        isDemoMode={true}
        files={files}
      />,
    );

    expect(expandedHtml).toContain('class="m8-sidebar"');
    expect(expandedHtml).toContain(STRINGS.sidebar.groups.needs_you);
    expect(expandedHtml).toContain(STRINGS.sidebar.groups.working);
    expect(expandedHtml).toContain(STRINGS.sidebar.groups.ready);
    expect(expandedHtml).toContain(STRINGS.sidebar.groups.done);
    expect(expandedHtml).toContain(STRINGS.sidebar.filesHeading);
    expect(expandedHtml).toContain(STRINGS.sidebar.filesStubHint);
    expect(expandedHtml).toContain("records");
    expect(expandedHtml).toContain("empty-repo");
    // Done and Files both start collapsed (no `open` attribute on either <details>)
    expect(expandedHtml).not.toContain('<details class="m8-sidebar-collapsible" open');

    const emptyFilesHtml = renderToStaticMarkup(
      <Sidebar
        projects={projects}
        selectedProjectId="empty-repo"
        taskGroups={groupWorkItemsForSidebar([])}
        selectedTaskId={null}
        selectedFilePath={null}
        sidebarMode="expanded"
        canToggleExpandInPlace={true}
        onToggleExpandInPlace={() => {}}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        connectionStatus="Connected"
        isDemoMode={true}
        files={[]}
      />,
    );
    expect(emptyFilesHtml).toContain(STRINGS.sidebar.filesPlaceholder);

    const railHtml = renderToStaticMarkup(
      <Sidebar
        projects={projects}
        selectedProjectId="records"
        taskGroups={taskGroups}
        selectedTaskId={null}
        selectedFilePath={null}
        sidebarMode="rail"
        canToggleExpandInPlace={false}
        onToggleExpandInPlace={() => {}}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        connectionStatus="Connected"
        isDemoMode={true}
        files={files}
      />,
    );
    expect(railHtml).toContain('class="m8-sidebar-rail"');
    expect(railHtml).not.toContain('class="m8-sidebar"');
  });

  it("renders CoordinatorPicker on empty-repo and disables unavailable/non-MCP profiles", async () => {
    const stub = createM8StubRuntime();
    const [emptyConv, profilesRes, agentsRes] = await Promise.all([
      stub.m8.getConversation("empty-repo"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
    ]);

    const pickerViaConversationHtml = renderToStaticMarkup(
      <ConversationView
        conversation={emptyConv.conversation}
        entries={emptyConv.entries}
        nextBeforeSeq={emptyConv.nextBeforeSeq}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        composerAnchors={[]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenProfilesSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(pickerViaConversationHtml).toContain(STRINGS.coordinator.pickerTitle);
    expect(pickerViaConversationHtml).toContain("disabled");

    const customProfiles: Profile[] = [
      { id: "p-ok", name: "Compatible Claude", agentId: "claude-ok", env: [] },
      { id: "p-nomcp", name: "Plain CLI", agentId: "no-mcp", env: [] },
      { id: "p-off", name: "Offline CLI", agentId: "offline", env: [] },
    ];
    const customAgents: CoordinatorAgentInfo[] = [
      { id: "claude-ok", name: "Claude", command: "claude", available: true, mcpSupported: true },
      { id: "no-mcp", name: "Plain", command: "plain", available: true, mcpSupported: false },
      {
        id: "offline",
        name: "Offline",
        command: "offline",
        available: false,
        reason: "Not found on PATH",
        mcpSupported: true,
      },
    ];
    const directPickerHtml = renderToStaticMarkup(
      <CoordinatorPicker
        profiles={customProfiles}
        agents={customAgents}
        busy={false}
        error={null}
        onSelectProfile={async () => {}}
        onManageProfiles={() => {}}
      />,
    );
    expect(directPickerHtml).toContain("Compatible Claude");
    expect(directPickerHtml).toContain(STRINGS.coordinator.incompatibleMcp);
    expect(directPickerHtml).toContain("Not found on PATH");
  });

  it("renders all 9 card kinds, option-button-only approvals, question inputs, anchor chips, and 'yes' pointer notice", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes, boardRes, profilesRes, agentsRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.api.getBoardScene("records"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
    ]);

    expect(boardRes.status).toBe("ok");
    if (boardRes.status !== "ok") return;

    // Trigger a "yes" message while an approval is pending so the transcript includes the pointer callout
    const yesEntry = await stub.m8.sendConversationMessage("records", { text: "yes" });
    const entriesWithYes = [...conv.entries, yesEntry];

    const feature = boardRes.scene.rail.features[0]!;
    const sample = feature.samples.items[0]!;
    const chip = createAnchorChipFromBoard(
      { featureId: feature.featureId, sampleId: sample.id },
      boardRes.scene,
    );

    const html = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={entriesWithYes}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={itemsRes.workItems}
        boardScene={boardRes.scene}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        composerAnchors={[chip]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenProfilesSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );

    const expectedCardKinds = [
      "task_created",
      "task_routed",
      "task_ready",
      "task_failed",
      "task_stalled",
      "task_base_behind",
      "approval",
      "question",
      "task_landed",
    ] as const;

    for (const kind of expectedCardKinds) {
      expect(html).toContain(`data-card-kind="${kind}"`);
    }

    // Routing chip -> #n and Reassign button
    expect(html).toContain("→");
    expect(html).toContain(STRINGS.cards.reassignButton);

    // Structured anchor chip in composer (label + rev <boardRev>)
    expect(html).toContain(chip.label);
    expect(html).toContain(`${STRINGS.conversation.anchorRevPrefix} ${chip.boardRev}`);

    // Pending approval pointer banner on "yes" message
    expect(html).toContain(STRINGS.conversation.pendingApprovalJumpHint);

    // Every pending approval card renders option buttons ONLY (no <input or <textarea inside it)
    const approvalCardMatches =
      html.match(/<article[^>]*data-card-kind="approval"[\s\S]*?<\/article>/g) ?? [];
    expect(approvalCardMatches.length).toBeGreaterThan(0);
    for (const articleHtml of approvalCardMatches) {
      expect(articleHtml).not.toContain("<input");
      expect(articleHtml).not.toContain("<textarea");
      expect(articleHtml).toContain("<button");
    }

    // Pending question card renders an answer input & submit button
    const questionMatch =
      html.match(/<article[^>]*data-card-kind="question"[\s\S]*?<\/article>/)?.[0] ?? "";
    expect(questionMatch).toContain("<input");
    expect(questionMatch).toContain(STRINGS.cards.questionSubmit);
  });

  it("renders TaskPanel tabs (Thread, Diff, Checks, Land) for ready and checks-unavailable tasks plus FilePreviewPanel", async () => {
    const stub = createM8StubRuntime();
    const [list, detail1, detail2, detail13] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-1"),
      stub.m8.getWorkItemDetail("records", "task-2"),
      stub.m8.getWorkItemDetail("records", "task-13"),
    ]);
    const workerEvents1 = detail1.workItem.sessionId
      ? (await stub.api.getSessionEvents(detail1.workItem.sessionId)).map(e => e.event)
      : [];

    const threadHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1.workItem}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents1}
        workItems={list.workItems}
        activeTab="thread"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(threadHtml).toContain("#1");
    expect(threadHtml).toContain("<textarea");
    expect(threadHtml).toContain(detail1.workItem.brief);

    const diffHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1.workItem}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents1}
        workItems={list.workItems}
        activeTab="diff"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(diffHtml).toContain("m8-diff-line");
    expect(diffHtml).toContain("src/records.ts");

    const checks1Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1.workItem}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents1}
        workItems={list.workItems}
        activeTab="checks"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(checks1Html).toContain("bun test");

    const land1Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1.workItem}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents1}
        workItems={list.workItems}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(land1Html).toContain(STRINGS.task.actions.land);
    expect(land1Html).toContain(STRINGS.task.actions.rebaseRetest.replaceAll("&", "&amp;"));
    expect(land1Html).toContain(STRINGS.task.actions.discard);
    if (detail1.workItem.state === "ready") {
      expect(land1Html).toContain(detail1.workItem.candidateSha);
    }

    const working2Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail2.workItem}
        detail={detail2}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={list.workItems}
        activeTab="thread"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(working2Html).toContain(STRINGS.task.actions.cancel);

    const land13Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail13.workItem}
        detail={detail13}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={list.workItems}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async (_taskId, candidateSha) => ({
          status: "confirmation_required",
          confirmation: {
            error: "Confirm landing without checks",
            code: "checks_unavailable_confirmation_required",
            candidateSha,
          },
        })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(land13Html).toContain(STRINGS.task.checksUnavailableTitle);
    expect(land13Html).toContain(STRINGS.task.actions.land);

    const stubFile = stub.stubFiles.records?.[0];
    const fileHtml = renderToStaticMarkup(
      <FilePreviewPanel
        filePath={stubFile?.path ?? "README.md"}
        fileEntry={stubFile}
        onBoardMode={false}
        onClose={() => {}}
      />,
    );
    expect(fileHtml).toContain(stubFile?.path ?? "README.md");
  });

  it("renders ProjectSettingsDialog across Coordinator (with provider confirmation), Project, Profiles, and History tabs", async () => {
    const stub = createM8StubRuntime();
    let ws = initialWorkspace;
    const disconnect = stub.connect(
      msg => {
        if (msg.type === "snapshot" || msg.type === "event") {
          ws = reduceWorkspace(ws, msg);
        }
      },
      () => {},
    );
    disconnect();

    const [projectsRes, settingsRes, convRes, profilesRes, agentsRes, runsRes] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.getProjectSettings("records"),
      stub.m8.getConversation("records"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
      stub.api.listRuns("records"),
    ]);

    ws = reduceWorkspace(ws, { type: "runs_loaded", runs: runsRes.data });

    const projects = projectsRes.data;
    const profiles = profilesRes.data;
    const agents = agentsRes.data;
    const legacySessions = deriveProjectSessions(ws, "records", {});
    const legacyRuns = deriveProjectRuns(ws, "records");
    const project = projects.find(p => p.id === "records") ?? null;

    const pendingProviderChange: ProviderChangeConfirmationRequired = {
      error: "Confirm provider change",
      code: "provider_change_confirmation_required",
      confirmationToken: "tok-switch",
      fromProfileId: "default:claude",
      toProfileId: "default:codex",
    };

    const coordHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="coordinator"
        project={project}
        settings={settingsRes.settings}
        conversation={convRes.conversation}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={legacySessions}
        legacyRuns={legacyRuns}
        timelines={ws.timelines}
        pendingProviderChange={pendingProviderChange}
        onRefreshCatalog={() => {}}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateSettings={async () => {}}
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({
          id,
          name: p.name ?? "Updated",
          agentId: "claude-acp",
          env: [],
        })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(coordHtml).toContain(STRINGS.coordinator.providerChangeTitle);
    expect(coordHtml).toContain(STRINGS.coordinator.confirmSwitch);

    const projectTabHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="project"
        project={project}
        settings={settingsRes.settings}
        conversation={convRes.conversation}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={legacySessions}
        legacyRuns={legacyRuns}
        timelines={ws.timelines}
        pendingProviderChange={null}
        onRefreshCatalog={() => {}}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateSettings={async () => {}}
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({
          id,
          name: p.name ?? "Updated",
          agentId: "claude-acp",
          env: [],
        })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(projectTabHtml).toContain("Keep record links stable.");

    const profilesTabHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="profiles"
        project={project}
        settings={settingsRes.settings}
        conversation={convRes.conversation}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={legacySessions}
        legacyRuns={legacyRuns}
        timelines={ws.timelines}
        pendingProviderChange={null}
        onRefreshCatalog={() => {}}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateSettings={async () => {}}
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({
          id,
          name: p.name ?? "Updated",
          agentId: "claude-acp",
          env: [],
        })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(profilesTabHtml).toContain(STRINGS.settings.tabs.profiles);

    const historyTabHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="history"
        project={project}
        settings={settingsRes.settings}
        conversation={convRes.conversation}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={legacySessions}
        legacyRuns={legacyRuns}
        timelines={ws.timelines}
        pendingProviderChange={null}
        onRefreshCatalog={() => {}}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateSettings={async () => {}}
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({
          id,
          name: p.name ?? "Updated",
          agentId: "claude-acp",
          env: [],
        })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(historyTabHtml).toContain(STRINGS.settings.tabs.history);
  });

  it("renders partial checks with counts (not 'Checks passed'), passed with counts, and old passed without counts across ready card and TaskPanel", () => {
    const baseTime = "2026-12-03T09:05:00.000Z";
    const shaPartial = "1".repeat(40);
    const shaPassedCounts = "2".repeat(40);
    const shaPassedLegacy = "3".repeat(40);

    const makeReadyPair = (
      id: string,
      num: number,
      sha: string,
      checks: Extract<WorkItemCheck, { outcome: "passed" | "partial" | "unavailable" }>,
      diffFlags?: WorkItemCandidateDiffFlags,
    ): { workItem: WorkItem; cardEntry: ConversationCardEntry } => {
      const workItem = workItemSchema.parse({
        id,
        projectId: "records",
        number: num,
        title: `Task ${num}`,
        brief: `Brief ${num}`,
        profileId: "default:codex",
        branch: `ygg/${id}`,
        targetBranch: "main",
        featureIds: ["lookup"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: baseTime,
        updatedAt: baseTime,
        state: "ready",
        baseSha: "a".repeat(40),
        tipSha: "b".repeat(40),
        targetSha: "c".repeat(40),
        candidateSha: sha,
        diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
        ...(diffFlags ? { diffFlags } : {}),
        checks,
      });
      const cardEntry = conversationEntrySchema.parse({
        id: `card-${id}`,
        projectId: "records",
        seq: num,
        createdAt: baseTime,
        kind: "card",
        card: {
          kind: "task_ready",
          workItemId: id,
          taskNumber: num,
          candidate: {
            baseSha: "a".repeat(40),
            tipSha: "b".repeat(40),
            targetSha: "c".repeat(40),
            candidateSha: sha,
            diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
            ...(diffFlags ? { diffFlags } : {}),
            checks,
          },
        },
      }) as ConversationCardEntry;
      return { workItem, cardEntry };
    };

    const partial = makeReadyPair(
      "t-partial",
      20,
      shaPartial,
      {
        outcome: "partial",
        candidateSha: shaPartial,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: baseTime,
        counts: { passed: 33, failed: 0, skipped: 2 },
      },
      { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false },
    );

    const passedWithCounts = makeReadyPair("t-passed-counts", 21, shaPassedCounts, {
      outcome: "passed",
      candidateSha: shaPassedCounts,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: baseTime,
      counts: { passed: 40, failed: 0, skipped: 0 },
    });

    const passedLegacy = makeReadyPair("t-passed-legacy", 22, shaPassedLegacy, {
      outcome: "passed",
      candidateSha: shaPassedLegacy,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: baseTime,
    });

    const workItemsById = new Map<string, WorkItem>([
      [partial.workItem.id, partial.workItem],
      [passedWithCounts.workItem.id, passedWithCounts.workItem],
      [passedLegacy.workItem.id, passedLegacy.workItem],
    ]);

    // 1. Partial check on ready card, Checks tab, and Land tab
    const partialCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={partial.cardEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(partialCardHtml).toContain('data-outcome="partial"');
    expect(partialCardHtml).toContain(STRINGS.checks.outcomes.partial);
    expect(partialCardHtml).not.toContain(STRINGS.cards.checksPassed);
    expect(partialCardHtml).toContain("33 passed · 0 failed · 2 skipped");

    const partialChecksTabHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={partial.workItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[partial.workItem]}
        activeTab="checks"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(partialChecksTabHtml).toContain('data-outcome="partial"');
    expect(partialChecksTabHtml).toContain(STRINGS.checks.outcomes.partial);
    expect(partialChecksTabHtml).not.toContain(STRINGS.cards.checksPassed);
    expect(partialChecksTabHtml).toContain("33 passed · 0 failed · 2 skipped");

    const partialLandTabHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={partial.workItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[partial.workItem]}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(partialLandTabHtml).toContain('data-outcome="partial"');
    expect(partialLandTabHtml).toContain(STRINGS.checks.outcomes.partial);
    expect(partialLandTabHtml).not.toContain(STRINGS.cards.checksPassed);
    expect(partialLandTabHtml).toContain("33 passed · 0 failed · 2 skipped");

    // 2. Passed with counts shows both "Checks passed" and the counts
    const passedCountsCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={passedWithCounts.cardEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(passedCountsCardHtml).toContain(STRINGS.cards.checksPassed);
    expect(passedCountsCardHtml).toContain("40 passed · 0 failed · 0 skipped");

    const passedCountsChecksTabHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={passedWithCounts.workItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[passedWithCounts.workItem]}
        activeTab="checks"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(passedCountsChecksTabHtml).toContain(STRINGS.cards.checksPassed);
    expect(passedCountsChecksTabHtml).toContain("40 passed · 0 failed · 0 skipped");

    // 3. Old passed without counts renders as today (no counts element)
    const passedLegacyCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={passedLegacy.cardEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(passedLegacyCardHtml).toContain(STRINGS.cards.checksPassed);
    expect(passedLegacyCardHtml).not.toContain("m8-checks-counts");

    const passedLegacyChecksTabHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={passedLegacy.workItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[passedLegacy.workItem]}
        activeTab="checks"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(passedLegacyChecksTabHtml).toContain(STRINGS.cards.checksPassed);
    expect(passedLegacyChecksTabHtml).not.toContain("m8-checks-counts");
    expect(passedLegacyChecksTabHtml).not.toContain(STRINGS.task.checksCountsLabel);
  });

  it("renders diff flags as labelled chips when true and nothing when absent or all false", () => {
    expect(renderToStaticMarkup(<DiffFlagChips diffFlags={undefined} />)).toBe("");
    expect(
      renderToStaticMarkup(
        <DiffFlagChips
          diffFlags={{
            testsChanged: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          }}
        />,
      ),
    ).toBe("");

    const partialFlagsHtml = renderToStaticMarkup(
      <DiffFlagChips
        diffFlags={{
          testsChanged: true,
          testEntryPointsChanged: false,
          dependencyFilesChanged: true,
        }}
      />,
    );
    expect(partialFlagsHtml).toContain(STRINGS.checks.diffFlags.testsChanged);
    expect(partialFlagsHtml).toContain(STRINGS.checks.diffFlags.dependencyFilesChanged);
    expect(partialFlagsHtml).not.toContain(STRINGS.checks.diffFlags.testEntryPointsChanged);

    const allFlagsHtml = renderToStaticMarkup(
      <DiffFlagChips
        diffFlags={{
          testsChanged: true,
          testEntryPointsChanged: true,
          dependencyFilesChanged: true,
        }}
      />,
    );
    expect(allFlagsHtml).toContain(STRINGS.checks.diffFlags.testsChanged);
    expect(allFlagsHtml).toContain(STRINGS.checks.diffFlags.testEntryPointsChanged);
    expect(allFlagsHtml).toContain(STRINGS.checks.diffFlags.dependencyFilesChanged);
  });

  it("renders partial Land confirmation with skipped count, flags, and bound SHA (local and 409 rebuilt)", () => {
    const localSha = "4".repeat(40);
    const localConfirm = getInitialLandConfirmation(
      {
        outcome: "partial",
        candidateSha: localSha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:05:00.000Z",
        counts: { passed: 33, failed: 0, skipped: 2 },
      },
      localSha,
      {
        testsChanged: true,
        testEntryPointsChanged: true,
        dependencyFilesChanged: false,
      },
    )!;

    const localConfirmHtml = renderToStaticMarkup(
      <LandConfirmationBox
        confirmation={localConfirm}
        busy={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(localConfirmHtml).toContain('data-confirm-kind="partial"');
    expect(localConfirmHtml).toContain(`data-candidate-sha="${localSha}"`);
    expect(localConfirmHtml).toContain("2 tests were skipped");
    expect(localConfirmHtml).toContain(STRINGS.checks.diffFlags.testsChanged);
    expect(localConfirmHtml).toContain(STRINGS.checks.diffFlags.testEntryPointsChanged);
    expect(localConfirmHtml).not.toContain(STRINGS.checks.diffFlags.dependencyFilesChanged);
    expect(localConfirmHtml).toContain(STRINGS.task.landPartialConfirmProceed);
    expect(localConfirmHtml).toContain(STRINGS.task.landConfirmCancel);

    const rebuiltSha = "9".repeat(40);
    const serverConfirm = getLandConfirmationFromResponse(
      {
        error: "Candidate rebuilt with partial checks",
        code: "partial_checks_confirmation_required",
        candidateSha: rebuiltSha,
        skippedCount: 5,
      },
      localSha,
    );
    const serverConfirmHtml = renderToStaticMarkup(
      <LandConfirmationBox
        confirmation={serverConfirm}
        busy={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(serverConfirmHtml).toContain('data-confirm-kind="partial"');
    expect(serverConfirmHtml).toContain(`data-candidate-sha="${rebuiltSha}"`);
    expect(serverConfirmHtml).toContain("5 tests were skipped");
    expect(serverConfirmHtml).toContain(rebuiltSha.slice(0, 7));
  });

  it("renders failed check failure kinds (setup / runner / tests) when present and omits them when absent", () => {
    const baseTime = "2026-12-03T09:05:00.000Z";
    const sha = "b".repeat(40);

    const cases: { kind: WorkItemCheckFailureKind; outcome: "failed" | "timed_out" | "error" }[] = [
      { kind: "setup", outcome: "error" },
      { kind: "runner", outcome: "timed_out" },
      { kind: "tests", outcome: "failed" },
    ];

    for (const { kind, outcome } of cases) {
      const workItem = workItemSchema.parse({
        id: `t-fail-${kind}`,
        projectId: "records",
        number: 30,
        title: `Failed (${kind})`,
        brief: "Run check",
        profileId: "default:codex",
        branch: "ygg/t-fail",
        targetBranch: "main",
        featureIds: [],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: baseTime,
        updatedAt: baseTime,
        state: "failed",
        candidateSha: sha,
        detail: `Check failed during ${kind}.`,
        checks: {
          outcome,
          candidateSha: sha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: outcome === "timed_out" ? null : 1,
          finishedAt: baseTime,
          failureKind: kind,
          detail: `Failure detail (${kind})`,
        },
      });
      const failedCard = conversationEntrySchema.parse({
        id: `card-fail-${kind}`,
        projectId: "records",
        seq: 30,
        createdAt: baseTime,
        kind: "card",
        card: {
          kind: "task_failed",
          workItemId: workItem.id,
          taskNumber: workItem.number,
          detail: `Check failed during ${kind}.`,
        },
      }) as ConversationCardEntry;

      const cardHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={failedCard}
          workItemsById={new Map([[workItem.id, workItem]])}
          callbacks={noopCallbacks}
        />,
      );
      expect(cardHtml).toContain(`data-failure-kind="${kind}"`);
      expect(cardHtml).toContain(STRINGS.checks.failureKindBadges[kind]);

      const checksTabHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={workItem}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[workItem]}
          activeTab="checks"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCallbacks}
        />,
      );
      expect(checksTabHtml).toContain(`data-failure-kind="${kind}"`);
      expect(checksTabHtml).toContain(STRINGS.checks.failureKindBadges[kind]);
      expect(checksTabHtml).toContain(STRINGS.task.checksFailureKindLabel);
      expect(checksTabHtml).toContain(STRINGS.checks.failureKindNames[kind]);
    }

    // Without failureKind (older record)
    const legacyFailed = workItemSchema.parse({
      id: "t-fail-legacy",
      projectId: "records",
      number: 31,
      title: "Failed legacy",
      brief: "Run check",
      profileId: "default:codex",
      branch: "ygg/t-fail-legacy",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: baseTime,
      updatedAt: baseTime,
      state: "failed",
      candidateSha: sha,
      detail: "Legacy check failure.",
      checks: {
        outcome: "failed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: baseTime,
      },
    });
    const legacyCard = conversationEntrySchema.parse({
      id: "card-fail-legacy",
      projectId: "records",
      seq: 31,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: legacyFailed.id,
        taskNumber: legacyFailed.number,
        detail: "Legacy check failure.",
      },
    }) as ConversationCardEntry;

    const legacyCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={legacyCard}
        workItemsById={new Map([[legacyFailed.id, legacyFailed]])}
        callbacks={noopCallbacks}
      />,
    );
    expect(legacyCardHtml).not.toContain("m8-failure-kind-pill");

    const legacyChecksHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={legacyFailed}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[legacyFailed]}
        activeTab="checks"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(legacyChecksHtml).not.toContain("m8-failure-kind-pill");
    expect(legacyChecksHtml).not.toContain(STRINGS.task.checksFailureKindLabel);
  });

  it("renders partial ready card and failed check with failureKind in ?demo=m8 stub conversation", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes, profilesRes, agentsRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
    ]);

    const html = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={itemsRes.workItems}
        boardScene={null}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        composerAnchors={[]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenProfilesSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );

    expect(html).toContain('data-card-id="ready-partial"');
    expect(html).toContain('data-outcome="partial"');
    expect(html).toContain(STRINGS.checks.outcomes.partial);
    expect(html).toContain("33 passed · 0 failed · 2 skipped");
    expect(html).toContain(STRINGS.checks.diffFlags.testsChanged);
    expect(html).toContain('data-failure-kind="tests"');
    expect(html).toContain(STRINGS.checks.failureKindBadges.tests);
  });

  it("renders candidate targetSha with Candidate base label when a candidate exists and dispatch baseSha with Dispatch base otherwise", async () => {
    const stub = createM8StubRuntime();
    const [list, readyDetail, workingDetail, queuedDetail] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-1"),
      stub.m8.getWorkItemDetail("records", "task-2"),
      stub.m8.getWorkItemDetail("records", "task-6"),
    ]);

    const renderPanel = (workItem: WorkItem) =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={workItem}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={list.workItems}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCallbacks}
        />,
      );

    // Task #1 (ready): has baseSha = aaa..., targetSha = ccc..., candidateSha = ddd...
    const readyHtml = renderPanel(readyDetail.workItem);
    expect(readyHtml).toContain('data-base-kind="candidate"');
    expect(readyHtml).toContain(STRINGS.task.candidateBaseLabel);
    expect(readyHtml).toContain("@ccccccc");
    expect(readyHtml).not.toContain("@aaaaaaa");
    expect(readyHtml).not.toContain(STRINGS.task.dispatchBaseLabel);

    // After Rebase & retest, targetSha advances to eee... while baseSha remains aaa...
    expect(readyDetail.workItem.state).toBe("ready");
    if (readyDetail.workItem.state === "ready") {
      const rebased = await stub.m8.rebaseRetestWorkItem("records", "task-1", {
        candidateSha: readyDetail.workItem.candidateSha,
      });
      expect(rebased.status).toBe("accepted");
      if (rebased.status === "accepted") {
        const rebasedHtml = renderPanel(rebased.workItem);
        expect(rebasedHtml).toContain('data-base-kind="candidate"');
        expect(rebasedHtml).toContain(STRINGS.task.candidateBaseLabel);
        expect(rebasedHtml).toContain("@eeeeeee");
        expect(rebasedHtml).not.toContain("@aaaaaaa");
        expect(rebasedHtml).not.toContain("@ccccccc");
      }
    }

    // Task #2 (working): no candidate yet, has dispatch baseSha = aaa...
    const workingHtml = renderPanel(workingDetail.workItem);
    expect(workingHtml).toContain('data-base-kind="dispatch"');
    expect(workingHtml).toContain(STRINGS.task.dispatchBaseLabel);
    expect(workingHtml).toContain("@aaaaaaa");
    expect(workingHtml).not.toContain(STRINGS.task.candidateBaseLabel);

    // Task #6 (queued): neither candidate nor dispatch baseSha
    const queuedHtml = renderPanel(queuedDetail.workItem);
    expect(queuedHtml).not.toContain("m8-task-panel-base");
    expect(queuedHtml).not.toContain(STRINGS.task.candidateBaseLabel);
    expect(queuedHtml).not.toContain(STRINGS.task.dispatchBaseLabel);
  });

  it("renders ClosedTaskOfferBanner with reason, 'Send to coordinator instead', and 'Keep editing' for local and 409 offers", () => {
    const localHtml = renderToStaticMarkup(
      <ClosedTaskOfferBanner
        offer={{
          taskNumber: 9,
          taskTitle: "Try indexed search",
          taskState: "failed",
          reason: STRINGS.conversation.closedTaskReason(9, "failed"),
          text: "#9 why did this fail?",
          source: "local",
        }}
        sending={false}
        onSendToCoordinator={() => {}}
        onKeepEditing={() => {}}
      />,
    );
    expect(localHtml).toContain('data-closed-task-number="9"');
    expect(localHtml).toContain('data-closed-task-state="failed"');
    expect(localHtml).toContain('data-offer-source="local"');
    expect(localHtml).toContain("Task #9 (Try indexed search) cannot accept messages");
    expect(localHtml).toContain(STRINGS.conversation.closedTaskReason(9, "failed"));
    expect(localHtml).toContain(STRINGS.conversation.sendToCoordinatorInstead);
    expect(localHtml).toContain(STRINGS.conversation.keepEditing);

    const server409Html = renderToStaticMarkup(
      <ClosedTaskOfferBanner
        offer={{
          taskNumber: 2,
          taskTitle: "Improve the help text",
          taskState: "working",
          reason: "Task cannot accept messages in its current state",
          text: "please ask #2 to retry",
          source: "server_409",
        }}
        sending={false}
        onSendToCoordinator={() => {}}
        onKeepEditing={() => {}}
      />,
    );
    expect(server409Html).toContain('data-closed-task-number="2"');
    expect(server409Html).toContain('data-offer-source="server_409"');
    expect(server409Html).toContain("Task cannot accept messages in its current state");
    expect(server409Html).toContain(STRINGS.conversation.sendToCoordinatorInstead);
    expect(server409Html).toContain(STRINGS.conversation.keepEditing);
  });
});
