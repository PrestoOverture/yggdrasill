import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Profile, ProviderChangeConfirmationRequired } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS } from "../i18n/strings.js";
import { createAnchorChipFromBoard } from "./m8-anchors.js";
import type { CoordinatorAgentInfo } from "./m8-coordinator.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import { deriveProjectRuns } from "./orchestration.js";
import { deriveProjectSessions } from "./viewModels.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationView } from "../views/ConversationView.js";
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
  onLandTask: async () => true,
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
        onLand={async () => true}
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
        onLand={async () => true}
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
        onLand={async () => true}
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
        onLand={async () => true}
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
        onLand={async () => true}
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
        onLand={async () => false}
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
});
