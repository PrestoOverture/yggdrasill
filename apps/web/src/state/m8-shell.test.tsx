import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  projectSettingsSchema,
  workItemSchema,
  type ConversationCardEntry,
  type Profile,
  type ProjectSettings,
  type ProviderChangeConfirmationRequired,
  type WorkItem,
  type WorkItemCandidateDiffFlags,
  type WorkItemCheck,
  type WorkItemCheckFailureKind,
} from "@ygg/protocol";
import { boardSampleSceneSchema } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { renderTaskPanelElement } from "../App.js";
import { STRINGS, setUiLocale } from "../i18n/strings.js";
import { createAnchorChipFromBoard } from "./m8-anchors.js";
import {
  buildBranchRailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  computeBoardAreas,
  isBoardHeaderCompact,
} from "./board.js";
import {
  deriveCardActions,
  deriveCardSupersedingMaps,
  getLatestReadyCardIdByWorkItem,
  getQuestionResolutionLabel,
  isSupersededCoordinatorQuestion,
} from "./m8-cards.js";
import {
  getInitialLandConfirmation,
  getLandConfirmationFromResponse,
} from "./m8-checks.js";
import {
  describeCoordinatorInactiveState,
  type CoordinatorAgentInfo,
} from "./m8-coordinator.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import { deriveProjectRuns } from "./orchestration.js";
import { deriveProjectSessions, deriveSessionViewModel } from "./viewModels.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";
import { BranchRail, L1FeatureRail, L2SampleRail } from "../views/BoardView.js";
import { ConnectionBanner } from "../views/ConnectionBanner.js";
import {
  CheckSetupEvidence,
  DiffFlagChips,
  FalsificationEvidence,
  HostCheckConfirmationBox,
  LandConfirmationBox,
  ReviewVerdictLine,
} from "../views/CheckEvidence.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
} from "../views/ConversationCardView.js";
import {
  ClosedTaskOfferBanner,
  ComposerErrorBanner,
  ConversationView,
} from "../views/ConversationView.js";
import { FilePreviewPanel } from "../views/FilePreviewPanel.js";
import { HistoryView } from "../views/HistoryView.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { Sidebar, SidebarContent, SidebarView } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";

const noopCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

describe("M8 Web Shell SSR rendering against stubbed runtime", () => {
  it("renders model guidance on coordinator quota errors while generic errors keep their existing presentation", async () => {
    const stub = createM8StubRuntime();
    const { conversation } = await stub.m8.getConversation("records");
    const coordinator = conversation.coordinator!;
    const codedQuota = {
      model: "fixture-coordinator-model",
      hint: "Legacy English server hint",
      code: "choose_another_model" as const,
    };
    const legacyQuota = {
      model: "fixture-coordinator-model",
      hint: "Legacy server hint without code",
    };
    const render = (quotaError?: typeof codedQuota | typeof legacyQuota) => renderToStaticMarkup(
      <ConversationView
        conversation={{ ...conversation, coordinator: { ...coordinator, status: "error", quotaError } }}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        profiles={[]}
        agents={[]}
        composerAnchors={[]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    const html = render(codedQuota);
    expect(html).toContain('class="inline-error m8-sync-error-banner m8-quota-error-banner"');
    expect(html).toContain(
      '<div class="m8-quota-error-copy"><strong>Coordinator quota exhausted</strong><div class="m8-quota-hint"><div>Model: <strong>fixture-coordinator-model</strong></div><div>Choose another agent or model in the agent settings</div></div></div>',
    );
    expect(html).not.toContain(codedQuota.hint);
    expect(html).toContain(">Open agent settings</button>");
    expect(render()).not.toContain("Choose another agent or model");

    // Older payload without code falls back to hint verbatim
    const legacyHtml = render(legacyQuota);
    expect(legacyHtml).toContain(`<div>${legacyQuota.hint}</div>`);

    setUiLocale("zh");
    try {
      const zhHtml = render(codedQuota);
      expect(zhHtml).toContain("<strong>主 Agent 配额已用尽</strong>");
      expect(zhHtml).toContain("模型： <strong>fixture-coordinator-model</strong>");
      expect(zhHtml).toContain(`<div>${STRINGS.coordinator.quotaHints.choose_another_model}</div>`);
      expect(zhHtml).not.toContain(codedQuota.hint);
      expect(zhHtml).toContain(">打开 Agent 设置</button>");

      const zhLegacyHtml = render(legacyQuota);
      expect(zhLegacyHtml).toContain(`<div>${legacyQuota.hint}</div>`);
    } finally {
      setUiLocale("en");
    }
  });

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
    expect(expandedHtml).toContain('class="m8-sidebar-mini-btn"');
    expect(expandedHtml).not.toContain("m8-sidebar-empty-btn");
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
    expect(railHtml).toContain(`aria-label="${STRINGS.sidebar.expandSidebar}"`);
    expect(railHtml).not.toContain(`aria-label="${STRINGS.sidebar.projectsHeading}"`);
    expect(railHtml).not.toContain("<span>P</span>");
  });

  it("removes duplicate sidebar Add project and collapsed rail Projects controls (22.2)", async () => {
    const stub = createM8StubRuntime();
    const [projectsRes, itemsRes] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.listWorkItems("records"),
    ]);
    const projects = projectsRes.data;
    const taskGroups = groupWorkItemsForSidebar(itemsRes.workItems);
    const files = stub.stubFiles.records ?? [];

    type ElementProps = {
      children?: ReactNode;
      className?: string;
      title?: string;
      onClick?: () => void;
      "aria-label"?: string;
      "aria-expanded"?: boolean;
    };

    const collectElements = (
      node: ReactNode,
      predicate: (el: ReactElement<ElementProps>) => boolean,
      out: Array<ReactElement<ElementProps>> = [],
    ): Array<ReactElement<ElementProps>> => {
      if (Array.isArray(node)) {
        for (const child of node) collectElements(child, predicate, out);
        return out;
      }
      if (isValidElement<ElementProps>(node)) {
        if (predicate(node)) out.push(node);
        if (node.props.children !== undefined) {
          collectElements(node.props.children, predicate, out);
        }
      }
      return out;
    };

    const getTextContent = (node: ReactNode): string => {
      if (typeof node === "string" || typeof node === "number") return String(node);
      if (Array.isArray(node)) return node.map(getTextContent).join("");
      if (isValidElement<ElementProps>(node)) return getTextContent(node.props.children);
      return "";
    };

    // 1. Expanded sidebar with ZERO projects: only "+ Add project" CTA, no header "+"
    let addProjectClicks = 0;
    const onOpenAddProject = () => {
      addProjectClicks += 1;
    };
    const zeroProjectProps = {
      projects: [],
      selectedProjectId: null,
      taskGroups: groupWorkItemsForSidebar([]),
      selectedTaskId: null,
      selectedFilePath: null,
      sidebarMode: "expanded" as const,
      canToggleExpandInPlace: true,
      onToggleExpandInPlace: () => {},
      onSelectProject: () => {},
      onOpenAddProject,
      onSelectTask: () => {},
      onSelectFile: () => {},
      onOpenSettings: () => {},
      connectionStatus: "Connected" as const,
      isDemoMode: false,
      files: [],
    };

    const zeroProjectsHtml = renderToStaticMarkup(<Sidebar {...zeroProjectProps} />);
    expect(zeroProjectsHtml).toContain("m8-sidebar-empty-btn");
    expect(zeroProjectsHtml).toContain(STRINGS.shell.addProjectCta);
    expect(zeroProjectsHtml).not.toContain("m8-sidebar-mini-btn");
    expect(zeroProjectsHtml).not.toContain(`aria-label="${STRINGS.sidebar.addProject}"`);

    const zeroProjectsSectionMatch = zeroProjectsHtml.match(
      new RegExp(`<section[^>]*aria-label="${STRINGS.sidebar.projectsHeading}"[\\s\\S]*?<\\/section>`),
    );
    expect(zeroProjectsSectionMatch).not.toBeNull();
    const zeroProjectSectionButtons = zeroProjectsSectionMatch?.[0].match(/<button\b/g) ?? [];
    expect(zeroProjectSectionButtons).toHaveLength(1);

    const zeroContentTree = SidebarContent({
      ...zeroProjectProps,
      onCollapse: () => {},
    });
    const zeroAddProjectButtons = collectElements(
      zeroContentTree,
      el => el.type === "button" && el.props.onClick === onOpenAddProject,
    );
    expect(zeroAddProjectButtons).toHaveLength(1);
    expect(zeroAddProjectButtons[0]?.props.className).toContain("m8-sidebar-empty-btn");
    expect(getTextContent(zeroAddProjectButtons[0])).toBe(STRINGS.shell.addProjectCta);
    zeroAddProjectButtons[0]?.props.onClick?.();
    expect(addProjectClicks).toBe(1);

    // 2. Expanded sidebar with >= 1 projects: only header "+", no empty-state CTA
    const withProjectsProps = {
      ...zeroProjectProps,
      projects,
      selectedProjectId: projects[0]?.id ?? null,
    };
    const withProjectsHtml = renderToStaticMarkup(<Sidebar {...withProjectsProps} />);
    expect(withProjectsHtml).toContain("m8-sidebar-mini-btn");
    expect(withProjectsHtml).toContain(`aria-label="${STRINGS.sidebar.addProject}"`);
    expect(withProjectsHtml).toContain(`title="${STRINGS.sidebar.addProject}"`);
    expect(withProjectsHtml).not.toContain("m8-sidebar-empty-btn");
    expect(withProjectsHtml).not.toContain(STRINGS.shell.addProjectCta);

    const withProjectsTree = SidebarContent({
      ...withProjectsProps,
      onCollapse: () => {},
    });
    const withProjectsAddButtons = collectElements(
      withProjectsTree,
      el => el.type === "button" && el.props.onClick === onOpenAddProject,
    );
    expect(withProjectsAddButtons).toHaveLength(1);
    expect(withProjectsAddButtons[0]?.props.className).toBe("m8-sidebar-mini-btn");
    expect(getTextContent(withProjectsAddButtons[0])).toBe("+");
    withProjectsAddButtons[0]?.props.onClick?.();
    expect(addProjectClicks).toBe(2);

    // 3. Collapsed rail: no Projects/"P" button; remaining order is ☰, !, ⚡, ✓, 📁, spacer, ⚙
    let expandInPlaceCalls = 0;
    let selectedTaskIds: string[] = [];
    let settingsCalls = 0;
    let drawerOpen = false;
    const onSetDrawerOpen = (next: boolean | ((open: boolean) => boolean)) => {
      drawerOpen = typeof next === "function" ? next(drawerOpen) : next;
    };

    const railProps = {
      // With nothing waiting the rail lists no project (waiting-signals.test.tsx covers the marks).
      projects: projects.map(({ waiting: _waiting, ...project }) => project),
      selectedProjectId: "records",
      taskGroups,
      selectedTaskId: null,
      selectedFilePath: null,
      sidebarMode: "rail" as const,
      canToggleExpandInPlace: false,
      onToggleExpandInPlace: () => {
        expandInPlaceCalls += 1;
      },
      onSelectProject: () => {},
      onOpenAddProject,
      onSelectTask: (taskId: string) => {
        selectedTaskIds.push(taskId);
      },
      onSelectFile: () => {},
      onOpenSettings: () => {
        settingsCalls += 1;
      },
      connectionStatus: "Connected" as const,
      isDemoMode: true,
      files,
    };

    const railHtml = renderToStaticMarkup(<Sidebar {...railProps} />);
    expect(railHtml).toContain('class="m8-sidebar-rail"');
    expect(railHtml).not.toContain(`aria-label="${STRINGS.sidebar.projectsHeading}"`);
    expect(railHtml).not.toContain(`title="${STRINGS.sidebar.projectsHeading}"`);
    expect(railHtml).not.toContain("<span>P</span>");

    const railTree = SidebarView({
      ...railProps,
      drawerOpen,
      onSetDrawerOpen,
    });
    const railAside = collectElements(
      railTree,
      el => el.type === "aside" && el.props.className === "m8-sidebar-rail",
    )[0];
    expect(railAside).toBeDefined();

    const railChildren = (Array.isArray(railAside?.props.children)
      ? railAside.props.children
      : [railAside?.props.children]
    ).filter((child): child is ReactElement<ElementProps> => isValidElement<ElementProps>(child));

    expect(railChildren.map(child => child.type)).toEqual([
      "button",
      "button",
      "button",
      "button",
      "button",
      "div",
      "button",
    ]);
    expect(railChildren[5]?.props.className).toBe("m8-rail-spacer");

    const railButtons = railChildren.filter(child => child.type === "button");
    expect(railButtons).toHaveLength(6);
    expect(railButtons.map(btn => btn.props["aria-label"])).toEqual([
      STRINGS.sidebar.expandSidebar,
      STRINGS.sidebar.groups.needs_you,
      STRINGS.sidebar.groups.working,
      STRINGS.sidebar.groups.ready,
      STRINGS.sidebar.filesHeading,
      STRINGS.sidebar.settingsButton,
    ]);
    expect(railButtons.map(btn => getTextContent(btn).replace(/\d+$/u, ""))).toEqual([
      "☰",
      "!",
      "⚡",
      "✓",
      "📁",
      "⚙",
    ]);

    // Expand button opens the sidebar drawer when cannot expand in place (e.g. Board mode)
    expect(drawerOpen).toBe(false);
    railButtons[0]?.props.onClick?.();
    expect(drawerOpen).toBe(true);
    expect(expandInPlaceCalls).toBe(0);

    const openDrawerHtml = renderToStaticMarkup(
      <SidebarView {...railProps} drawerOpen={drawerOpen} onSetDrawerOpen={onSetDrawerOpen} />,
    );
    expect(openDrawerHtml).toContain('class="m8-sidebar m8-sidebar-drawer"');
    expect(openDrawerHtml).toContain('aria-expanded="true"');

    // Expand button expands in place when allowed (e.g. wide Conversation mode)
    drawerOpen = false;
    const inPlaceRailTree = SidebarView({
      ...railProps,
      canToggleExpandInPlace: true,
      drawerOpen,
      onSetDrawerOpen,
    });
    const inPlaceExpandBtn = collectElements(
      inPlaceRailTree,
      el => el.type === "button" && el.props["aria-label"] === STRINGS.sidebar.expandSidebar,
    )[0];
    inPlaceExpandBtn?.props.onClick?.();
    expect(expandInPlaceCalls).toBe(1);
    expect(drawerOpen).toBe(false);

    // Other rail buttons keep their exact actions (!, ⚡, ✓, 📁, ⚙)
    railButtons[1]?.props.onClick?.();
    railButtons[2]?.props.onClick?.();
    railButtons[3]?.props.onClick?.();
    expect(selectedTaskIds).toEqual([
      taskGroups.needsYou[0]!.id,
      taskGroups.working[0]!.id,
      taskGroups.ready[0]!.id,
    ]);
    railButtons[4]?.props.onClick?.();
    expect(drawerOpen).toBe(true);
    railButtons[5]?.props.onClick?.();
    expect(settingsCalls).toBe(1);

    // 4. ZH locale keeps accessible labels and single Add project controls consistent
    setUiLocale("zh");
    try {
      const zhZeroHtml = renderToStaticMarkup(<Sidebar {...zeroProjectProps} />);
      expect(zhZeroHtml).toContain(STRINGS.shell.addProjectCta);
      expect(zhZeroHtml).not.toContain("m8-sidebar-mini-btn");

      const zhWithProjectsHtml = renderToStaticMarkup(<Sidebar {...withProjectsProps} />);
      expect(zhWithProjectsHtml).toContain(`aria-label="${STRINGS.sidebar.addProject}"`);
      expect(zhWithProjectsHtml).not.toContain("m8-sidebar-empty-btn");

      const zhRailHtml = renderToStaticMarkup(<Sidebar {...railProps} />);
      expect(zhRailHtml).toContain(`aria-label="${STRINGS.sidebar.expandSidebar}"`);
      expect(zhRailHtml).not.toContain(`aria-label="${STRINGS.sidebar.projectsHeading}"`);
      expect(zhRailHtml).not.toContain("<span>P</span>");
    } finally {
      setUiLocale("en");
    }
  });

  it("renders no-coordinator empty state with Open agent settings button and disabled composer on empty-repo (no CoordinatorPicker)", async () => {
    const stub = createM8StubRuntime();
    const [emptyConv, profilesRes, agentsRes] = await Promise.all([
      stub.m8.getConversation("empty-repo"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
    ]);

    const emptyConversationHtml = renderToStaticMarkup(
      <ConversationView
        conversation={emptyConv.conversation}
        effectiveCoordinator={null}
        entries={emptyConv.entries}
        nextBeforeSeq={emptyConv.nextBeforeSeq}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(emptyConversationHtml).toContain(STRINGS.agents.noCoordinatorSentence);
    expect(emptyConversationHtml).toContain(STRINGS.agents.openAgentSettings);
    expect(emptyConversationHtml).toContain(STRINGS.agents.composerDisabledReason);
    expect(emptyConversationHtml).toContain("disabled");
    expect(emptyConversationHtml).not.toContain("m8-coordinator-picker");
    expect(emptyConversationHtml).not.toContain('role="radiogroup"');
    expect(emptyConversationHtml).not.toContain(STRINGS.coordinator.pickerTitle);
  });

  it("folds lifecycle cards in ConversationView into live rows, puts decisions in tray, renders all 9 card kinds in ConversationCardView, anchor chips, and 'yes' pointer notice", async () => {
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
    const blocked = {
      id: "blocked", projectId: "records", seq: yesEntry.seq + 1, createdAt: yesEntry.createdAt, kind: "card",
      card: { kind: "acceptance_blocked", packageId: "fixture", version: 1, state: "infra_error",
        detail: "Hidden acceptance tests could not run: Docker is not running." },
    } as const;
    const entriesWithYes = [...conv.entries, yesEntry, blocked];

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
        pendingDecisions={conv.pendingDecisions}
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
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );

    // ConversationView folds lifecycle cards into one live row per Task while keeping land_refused visible
    for (const lifecycleKind of [
      "task_created",
      "task_ready",
      "task_stalled",
      "task_base_behind",
      "task_landed",
    ] as const) {
      expect(html).not.toContain(`data-card-kind="${lifecycleKind}"`);
    }
    expect(html).not.toContain('data-card-id="failed"');
    expect(html).toContain('data-card-kind="acceptance_blocked"');
    expect(html).toContain(blocked.card.detail);
    expect(html).toContain('data-card-id="land-refused"');
    expect(html).toContain('data-card-variant="land_refused"');
    expect(html).toContain('data-task-row="task-6"');
    expect(html).toContain('data-task-row="task-1"');
    expect(html).toContain('data-task-row="task-8"');

    // Routing chip -> title and Reassign button under user message
    expect(html).toContain('data-routed-entry="routed"');
    expect(html).toContain("→");
    expect(html).toContain(STRINGS.legibility.reassign);

    // Structured anchor chip in composer (label + rev <boardRev>)
    expect(html).toContain(chip.label);
    expect(html).toContain(`${STRINGS.conversation.anchorRevPrefix} ${chip.boardRev}`);

    // Pending approval pointer banner on "yes" message
    expect(html).toContain(STRINGS.conversation.pendingApprovalJumpHint);

    // Pending decisions tray holds option-button-only approval cards (no <input>/<textarea>)
    expect(html).toContain('data-tray-decision="approval"');
    const trayHtml =
      html.match(/<section[^>]*m8-decisions-tray[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(trayHtml).not.toContain("<input");
    expect(trayHtml).not.toContain("<textarea");
    expect(trayHtml).toContain("approval-btn");

    // ConversationCardView continues rendering all 9 card kinds (inside TaskPanel & unit checks)
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const cardsHtml = conv.entries
      .filter((e): e is ConversationCardEntry => e.kind === "card")
      .map(entry =>
        renderToStaticMarkup(
          <ConversationCardView
            key={entry.id}
            entry={entry}
            workItemsById={workItemsById}
            callbacks={noopCallbacks}
          />,
        ),
      )
      .join("");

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
      expect(cardsHtml).toContain(`data-card-kind="${kind}"`);
    }

    const questionMatch =
      cardsHtml.match(/<article[^>]*data-card-kind="question"[\s\S]*?<\/article>/)?.[0] ?? "";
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

  it("renders ProjectSettingsDialog across Agents (with provider confirmation), Project, Profiles, and History tabs", async () => {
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
        initialTab="agents"
        initialAgentsScope="project"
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

  it("folds partial ready and failed tasks into live rows in ConversationView while cards render full check evidence", async () => {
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
        pendingDecisions={conv.pendingDecisions}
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
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );

    expect(html).toContain('data-task-row="task-14"');
    expect(html).toContain('data-task-row="task-9"');

    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const readyPartialEntry = conv.entries.find(e => e.id === "ready-partial") as ConversationCardEntry;
    const failedTestsEntry = conv.entries.find(
      e =>
        e.kind === "card" &&
        e.card.kind === "task_failed" &&
        e.card.checks !== undefined &&
        "failureKind" in e.card.checks &&
        e.card.checks.failureKind === "tests",
    ) as ConversationCardEntry;

    const cardHtml =
      renderToStaticMarkup(
        <ConversationCardView entry={readyPartialEntry} workItemsById={workItemsById} callbacks={noopCallbacks} />,
      ) +
      renderToStaticMarkup(
        <ConversationCardView entry={failedTestsEntry} workItemsById={workItemsById} callbacks={noopCallbacks} />,
      );

    expect(cardHtml).toContain('data-card-id="ready-partial"');
    expect(cardHtml).toContain('data-outcome="partial"');
    expect(cardHtml).toContain(STRINGS.checks.outcomes.partial);
    expect(cardHtml).toContain("33 passed · 0 failed · 2 skipped");
    expect(cardHtml).toContain(STRINGS.checks.diffFlags.testsChanged);
    expect(cardHtml).toContain('data-failure-kind="tests"');
    expect(cardHtml).toContain(STRINGS.checks.failureKindBadges.tests);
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

  it("renders Run full check on host only for ready+partial, host confirmation with outside-sandbox warning + Review diff, and running state with Land disabled", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes, detail1, detail13, detail14, detail15, detail16, detail17] =
      await Promise.all([
        stub.m8.getConversation("records"),
        stub.m8.listWorkItems("records"),
        stub.m8.getWorkItemDetail("records", "task-1"),
        stub.m8.getWorkItemDetail("records", "task-13"),
        stub.m8.getWorkItemDetail("records", "task-14"),
        stub.m8.getWorkItemDetail("records", "task-15"),
        stub.m8.getWorkItemDetail("records", "task-16"),
        stub.m8.getWorkItemDetail("records", "task-17"),
      ]);
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const cardById = (id: string) =>
      conv.entries.find((e): e is ConversationCardEntry => e.kind === "card" && e.id === id)!;

    const renderPanel = (workItem: WorkItem, tab: "checks" | "land") =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={workItem}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={itemsRes.workItems}
          activeTab={tab}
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

    // 1. ready + partial (#14) shows Run full check on host on card, Checks tab, and Land tab
    const partialCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardById("ready-partial")}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(partialCardHtml).toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail14.workItem, "checks")).toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail14.workItem, "land")).toContain(STRINGS.checks.runHostCheckButton);

    // 2. ready + passed (#1) and ready + unavailable (#13) do NOT show Run full check on host
    const passedCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardById("ready")}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(passedCardHtml).not.toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail1.workItem, "checks")).not.toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail1.workItem, "land")).not.toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail13.workItem, "checks")).not.toContain(STRINGS.checks.runHostCheckButton);
    expect(renderPanel(detail13.workItem, "land")).not.toContain(STRINGS.checks.runHostCheckButton);

    // 3. HostCheckConfirmationBox states outside-sandbox execution on this Mac and offers Review diff
    const confirmSha = "4".repeat(40);
    const hostConfirmHtml = renderToStaticMarkup(
      <HostCheckConfirmationBox
        confirmation={{
          candidateSha: confirmSha,
          diffFlags: { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false },
        }}
        busy={false}
        onOpenDiff={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(hostConfirmHtml).toContain('data-confirm-kind="host_check"');
    expect(hostConfirmHtml).toContain(`data-candidate-sha="${confirmSha}"`);
    expect(hostConfirmHtml).toContain("on this Mac outside the sandbox");
    expect(hostConfirmHtml).toContain(STRINGS.checks.hostCheckReviewDiff);
    expect(hostConfirmHtml).toContain(STRINGS.checks.hostCheckConfirmProceed);
    expect(hostConfirmHtml).toContain(STRINGS.task.landConfirmCancel);
    expect(hostConfirmHtml).toContain(STRINGS.checks.diffFlags.testsChanged);

    // 4. hostCheckRunning (#15): shows Host running state and Land is NOT clickable
    const runningCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardById("ready-host-running")}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(runningCardHtml).toContain('data-host-check-running="true"');
    expect(runningCardHtml).toContain(STRINGS.checks.hostBoundaryLabel);
    expect(runningCardHtml).toContain(STRINGS.checks.hostCheckRunningLabel);
    expect(runningCardHtml).not.toContain(STRINGS.checks.runHostCheckButton);
    expect(runningCardHtml).toMatch(/<button[^>]*disabled=""[^>]*>Merge<\/button>/);

    const runningChecksHtml = renderPanel(detail15.workItem, "checks");
    expect(runningChecksHtml).toContain('data-host-check-running="true"');
    expect(runningChecksHtml).toContain(STRINGS.checks.hostBoundaryLabel);
    expect(runningChecksHtml).not.toContain(STRINGS.checks.runHostCheckButton);

    const runningLandHtml = renderPanel(detail15.workItem, "land");
    expect(runningLandHtml).toContain('data-host-check-running="true"');
    expect(runningLandHtml).toContain(
      STRINGS.task.landHostCheckRunningNote.replaceAll("&", "&amp;"),
    );
    expect(runningLandHtml).not.toContain("m8-land-actions");
    expect(runningLandHtml).not.toContain(STRINGS.checks.runHostCheckButton);

    // 5. hostCheck passed (#16) and hostCheck failed (#17) show Host result beside confined result
    const hostPassedCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardById("ready-host-passed")}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(hostPassedCardHtml).toContain('data-boundary="host"');
    expect(hostPassedCardHtml).toContain(STRINGS.checks.hostBoundaryLabel);
    expect(hostPassedCardHtml).toContain(STRINGS.checks.outcomes.partial);
    expect(hostPassedCardHtml).toContain(STRINGS.checks.outcomes.passed);
    expect(hostPassedCardHtml).toContain("36 passed · 0 failed · 0 skipped");

    const hostPassedChecksHtml = renderPanel(detail16.workItem, "checks");
    expect(hostPassedChecksHtml).toContain('data-boundary="confined"');
    expect(hostPassedChecksHtml).toContain('data-boundary="host"');
    expect(hostPassedChecksHtml).toContain("Merge no longer requires partial-check confirmation");

    const hostPassedLandHtml = renderPanel(detail16.workItem, "land");
    expect(hostPassedLandHtml).toContain('data-boundary="host"');
    expect(hostPassedLandHtml).toContain("Merge no longer requires partial-check confirmation");
    expect(hostPassedLandHtml).not.toContain("m8-checks-partial-card");

    const hostFailedCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardById("ready-host-failed")}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(hostFailedCardHtml).toContain('data-boundary="host"');
    expect(hostFailedCardHtml).toContain('data-outcome="failed"');
    expect(hostFailedCardHtml).toContain(STRINGS.checks.failureKindBadges.tests);

    const hostFailedLandHtml = renderPanel(detail17.workItem, "land");
    expect(hostFailedLandHtml).toContain("m8-checks-partial-card");
    expect(hostFailedLandHtml).toContain(STRINGS.checks.hostFailedKeepsPartial);
  });

  it("renders the rebuild detail as a single neutral notice", () => {
    const detail = "The target branch moved. Rebuilding and retesting on the new target.";
    const entry: ConversationCardEntry = {
      id: "rebuilding", projectId: "records", seq: 1, createdAt: "2026-12-04T00:00:00Z", kind: "card",
      card: {
        kind: "task_rebuilding", workItemId: "task-1", taskNumber: 1, detail,
        refusedCandidateSha: "a".repeat(40), newTargetSha: "b".repeat(40),
      },
    };
    const html = renderToStaticMarkup(
      <ConversationCardView entry={entry} workItemsById={new Map()} callbacks={noopCallbacks} />,
    );
    expect(html).toContain('data-card-kind="task_rebuilding"');
    expect(html).toContain(`<span class="muted-note" data-rebuilding-event="true">${detail}</span>`);
    expect(html).not.toContain("m8-card-kind-label");
    expect(html).not.toContain("m8-card-body");
    expect(html).not.toContain("m8-card-error-text");
  });

  it("renders task_failed with failure.kind === 'land_refused' as a Land-refused card with reason and SHA while other task_failed cards render as before", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
    ]);
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const landRefusedEntry = conv.entries.find(
      (e): e is ConversationCardEntry => e.kind === "card" && e.id === "land-refused",
    )!;
    const regularFailedEntry = conv.entries.find(
      (e): e is ConversationCardEntry => e.kind === "card" && e.id === "failed",
    )!;

    const refusedHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={landRefusedEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(refusedHtml).toContain('data-card-kind="task_failed"');
    expect(refusedHtml).toContain('data-card-variant="land_refused"');
    expect(refusedHtml).toContain(STRINGS.cards.landRefusedTitle);
    expect(refusedHtml).not.toContain(STRINGS.cards.kinds.task_failed);
    expect(refusedHtml).toContain("The checkout has local changes in src/records.ts.");
    expect(refusedHtml).toContain("ddddddd");
    expect(refusedHtml).toContain("d".repeat(40));
    expect(refusedHtml).toContain(STRINGS.cards.openLandButton);
    expect(refusedHtml).not.toContain(STRINGS.cards.discardButton);
    expect(refusedHtml).not.toContain("m8-failure-kind-pill");

    const regularHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={regularFailedEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(regularHtml).toContain('data-card-kind="task_failed"');
    expect(regularHtml).not.toContain('data-card-variant="land_refused"');
    expect(regularHtml).toContain(STRINGS.cards.kinds.task_failed);
    expect(regularHtml).not.toContain(STRINGS.cards.landRefusedTitle);
    expect(regularHtml).toContain("Integration checks failed.");
    expect(regularHtml).toContain(STRINGS.cards.discardButton);
  });

  it("renders setup evidence (skipped, passed, failed, absent) and Task effectiveMode.name (present and absent)", async () => {
    // 1. CheckSetupEvidence states
    expect(renderToStaticMarkup(<CheckSetupEvidence setup={undefined} />)).toBe("");

    const skippedHtml = renderToStaticMarkup(
      <CheckSetupEvidence setup={{ outcome: "skipped" }} />,
    );
    expect(skippedHtml).toContain('data-setup-outcome="skipped"');
    expect(skippedHtml).toContain(STRINGS.task.checksSetupLabel);
    expect(skippedHtml).toContain(STRINGS.checks.setupOutcomes.skipped);
    expect(skippedHtml).not.toContain("m8-setup-command");

    const passedSetupHtml = renderToStaticMarkup(
      <CheckSetupEvidence
        setup={{
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 1420,
          exitCode: 0,
        }}
      />,
    );
    expect(passedSetupHtml).toContain('data-setup-outcome="passed"');
    expect(passedSetupHtml).toContain(STRINGS.checks.setupOutcomes.passed);
    expect(passedSetupHtml).toContain("1.42s");
    expect(passedSetupHtml).toContain("bun install --frozen-lockfile --ignore-scripts");
    expect(passedSetupHtml).not.toContain("m8-setup-exit");

    const failedSetupHtml = renderToStaticMarkup(
      <CheckSetupEvidence
        setup={{
          outcome: "failed",
          command: "npm ci --ignore-scripts",
          durationMs: 650,
          exitCode: 1,
        }}
      />,
    );
    expect(failedSetupHtml).toContain('data-setup-outcome="failed"');
    expect(failedSetupHtml).toContain(STRINGS.checks.setupOutcomes.failed);
    expect(failedSetupHtml).toContain("650ms");
    expect(failedSetupHtml).toContain("exit 1");
    expect(failedSetupHtml).toContain("npm ci --ignore-scripts");

    // 2. TaskPanel Checks tab + header effectiveMode for tasks with and without setup / effectiveMode
    const stub = createM8StubRuntime();
    const [list, detail1, detail9, detail13] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-1"),
      stub.m8.getWorkItemDetail("records", "task-9"),
      stub.m8.getWorkItemDetail("records", "task-13"),
    ]);

    const renderChecks = (workItem: WorkItem) =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={workItem}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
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

    // task-1 has Codex manual effectiveMode ("workspace-write" -> Ask, raw "Workspace write" in title)
    const task1Html = renderChecks(detail1.workItem);
    expect(task1Html).toContain('data-effective-mode-id="workspace-write"');
    expect(task1Html).toContain('data-effective-mode-autonomy="ask"');
    expect(task1Html).toContain('<span class="m8-task-panel-mode-value">Ask</span>');
    expect(task1Html).toContain('title="Mode: Ask — Workspace write (workspace-write)"');
    expect(task1Html).toContain('data-setup-outcome="passed"');
    expect(task1Html).toContain("bun install --frozen-lockfile --ignore-scripts");
    expect(task1Html).toContain("1.42s");

    // Claude manual/autonomous and Codex autonomous modes show Ask / Autonomous (EN) and 询问 / 自主 (ZH)
    const modeCases: Array<{
      id: string;
      name: string;
      en: string;
      zh: string;
      autonomy: "ask" | "autonomous";
    }> = [
      { id: "default", name: "Manual", en: "Ask", zh: "询问", autonomy: "ask" },
      { id: "workspace-write", name: "Workspace write", en: "Ask", zh: "询问", autonomy: "ask" },
      {
        id: "bypassPermissions",
        name: "Bypass permissions",
        en: "Autonomous",
        zh: "自主",
        autonomy: "autonomous",
      },
      {
        id: "agent-full-access",
        name: "Full access",
        en: "Autonomous",
        zh: "自主",
        autonomy: "autonomous",
      },
    ];
    for (const modeCase of modeCases) {
      const id = modeCase.id === "default" ? "" : ` (${modeCase.id})`;
      const sample: WorkItem = {
        ...detail1.workItem,
        effectiveMode: { id: modeCase.id, name: modeCase.name },
      };
      const enModeHtml = renderChecks(sample);
      expect(enModeHtml).toContain(`data-effective-mode-id="${modeCase.id}"`);
      expect(enModeHtml).toContain(`data-effective-mode-autonomy="${modeCase.autonomy}"`);
      expect(enModeHtml).toContain(`<span class="m8-task-panel-mode-value">${modeCase.en}</span>`);
      expect(enModeHtml).toContain(
        `title="Mode: ${modeCase.en} — ${modeCase.name}${id}"`,
      );

      setUiLocale("zh");
      try {
        const zhModeHtml = renderChecks(sample);
        expect(zhModeHtml).toContain(`<span class="m8-task-panel-mode-value">${modeCase.zh}</span>`);
        expect(zhModeHtml).toContain(
          `title="模式: ${modeCase.zh} — ${modeCase.name}${id}"`,
        );
      } finally {
        setUiLocale("en");
      }
    }

    // task-9 has setup: skipped
    const task9Html = renderChecks(detail9.workItem);
    expect(task9Html).toContain('data-setup-outcome="skipped"');
    expect(task9Html).toContain(STRINGS.checks.setupOutcomes.skipped);

    // task-13 has no effectiveMode and unavailable checks (no setup) -> omits both cleanly
    const task13Html = renderChecks(detail13.workItem);
    expect(task13Html).not.toContain("m8-task-panel-mode");
    expect(task13Html).not.toContain("m8-setup-pill");
    expect(task13Html).not.toContain("data-setup-outcome");

    // Record without setup or effectiveMode renders as before
    const sha = "a".repeat(40);
    const legacyPassed = workItemSchema.parse({
      id: "t-legacy-plain",
      projectId: "records",
      number: 40,
      title: "Legacy passed",
      brief: "Plain task",
      profileId: "default:codex",
      branch: "ygg/t-legacy-plain",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:00:00.000Z",
      state: "ready",
      baseSha: sha,
      tipSha: sha,
      targetSha: sha,
      candidateSha: sha,
      diffStat: " src/a.ts | 1 +",
      checks: {
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:00:00.000Z",
      },
    });
    const legacyHtml = renderChecks(legacyPassed);
    expect(legacyHtml).not.toContain("m8-task-panel-mode");
    expect(legacyHtml).not.toContain("m8-setup-pill");
    expect(legacyHtml).not.toContain("data-setup-outcome");
    expect(legacyHtml).not.toContain("m8-host-check-card");
  });

  it("renders Task worker autonomy (Ask / Autonomous, missing means Ask) with plain Still protected and Not protected copy", async () => {
    const stub = createM8StubRuntime();
    const [projectsRes, convRes, profilesRes, agentsRes] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.getConversation("records"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
    ]);
    const project = projectsRes.data.find(p => p.id === "records") ?? null;

    const renderProjectSettings = (settings: ProjectSettings) =>
      renderToStaticMarkup(
        <ProjectSettingsDialog
          initialTab="project"
          project={project}
          settings={settings}
          conversation={convRes.conversation}
          profiles={profilesRes.data}
          agents={agentsRes.data}
          catalogLoading={false}
          profilesUnavailable={false}
          agentsUnavailable={false}
          catalogError={null}
          legacySessions={[]}
          legacyRuns={[]}
          timelines={new Map()}
          pendingProviderChange={null}
          onRefreshCatalog={() => {}}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateSettings={async () => {}}
          onCreateProfile={async p => ({ ...p, id: "new-prof" })}
          onUpdateProfile={async (id, p) => ({
            id,
            name: p.name ?? "Updated",
            agentId: "claude",
            env: [],
          })}
          onDeleteProfile={async () => {}}
          onClose={() => {}}
        />,
      );

    const findRadioInput = (html: string, value: "ask" | "autonomous") =>
      html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))?.[0] ?? "";

    // Missing workerAutonomy defaults to Ask
    const omittedSettings = projectSettingsSchema.parse({
      projectId: "records",
      coordinatorProfileId: "default:claude",
      instructions: "Keep links stable.",
      decisions: "",
      maxConcurrentTasks: 2,
    });
    const escapeHtml = (s: string) => s.replaceAll("'", "&#x27;").replaceAll('"', "&quot;");
    const omittedHtml = renderProjectSettings(omittedSettings);
    expect(omittedHtml).toContain('data-worker-autonomy="ask"');
    expect(findRadioInput(omittedHtml, "ask")).toContain('checked=""');
    expect(findRadioInput(omittedHtml, "autonomous")).not.toContain('checked=""');
    expect(omittedHtml).toContain(escapeHtml(STRINGS.settings.workerAutonomyTimingNote));
    expect(omittedHtml).not.toContain("next prompt");

    // ZH Project settings renders the updated immediate-switching note (old text absent)
    setUiLocale("zh");
    try {
      const zhSettingsHtml = renderProjectSettings(omittedSettings);
      expect(zhSettingsHtml).toContain(escapeHtml(STRINGS.settings.workerAutonomyTimingNote));
      expect(zhSettingsHtml).not.toContain("下一轮指令");
    } finally {
      setUiLocale("en");
    }

    // Task workers section shows updated Still protected (both modes), Not protected (Autonomous), and single Requires macOS badge
    expect(omittedHtml).toContain(STRINGS.settings.workerAutonomyStillProtectedLabel);
    expect(omittedHtml).toContain(escapeHtml(STRINGS.settings.workerAutonomyStillProtectedBody));
    expect(omittedHtml).toContain(STRINGS.settings.workerAutonomyNotProtectedLabel);
    expect(omittedHtml).toContain(escapeHtml(STRINGS.settings.workerAutonomyNotProtectedBody));
    expect(omittedHtml).toContain(STRINGS.settings.workerAutonomyMacOsNote);

    // Must no longer claim workers can write elsewhere in the home folder
    expect(STRINGS.settings.workerAutonomyNotProtectedBody.toLowerCase()).not.toContain(
      "home folder",
    );
    expect(STRINGS.settings.workerAutonomyNotProtectedBody.toLowerCase()).not.toContain(
      "write elsewhere",
    );
    expect(omittedHtml.toLowerCase()).not.toContain("write elsewhere in your home folder");

    // Verify 14.4 accuracy in copy
    expect(STRINGS.settings.workerAutonomyStillProtectedBody).toContain(
      "guardrail in their Git environment, not an absolute guarantee",
    );
    expect(STRINGS.settings.workerAutonomyStillProtectedBody).toContain("GitHub CLI config");
    expect(STRINGS.settings.workerAutonomyStillProtectedBody).toContain(
      "write only to their worktree, their temp folder and their agent's own state, never to your agent settings",
    );
    expect(STRINGS.settings.workerAutonomyNotProtectedBody).toContain("commands run without asking");
    expect(STRINGS.settings.workerAutonomyNotProtectedBody).toContain("any website is reachable");
    expect(STRINGS.settings.workerAutonomyNotProtectedBody).toContain(
      "Keychain items that command-line tools store",
    );

    // "Requires macOS." is shown once at the Task workers legend level, not inside Autonomous
    const macOsMatches = omittedHtml.match(/Requires macOS\./g) ?? [];
    expect(macOsMatches).toHaveLength(1);
    const autonomousOptionHtml =
      omittedHtml.match(/<label[^>]*data-autonomy-option="autonomous"[\s\S]*?<\/label>/)?.[0] ??
      "";
    expect(autonomousOptionHtml).not.toContain(STRINGS.settings.workerAutonomyMacOsNote);
    expect(autonomousOptionHtml).not.toContain(STRINGS.settings.workerAutonomyStillProtectedLabel);
    expect(autonomousOptionHtml).toContain(STRINGS.settings.workerAutonomyNotProtectedLabel);

    // Explicit ask selects Ask
    const askSettings = projectSettingsSchema.parse({
      ...omittedSettings,
      workerAutonomy: "ask",
    });
    const askHtml = renderProjectSettings(askSettings);
    expect(askHtml).toContain('data-worker-autonomy="ask"');
    expect(findRadioInput(askHtml, "ask")).toContain('checked=""');
    expect(findRadioInput(askHtml, "autonomous")).not.toContain('checked=""');

    // Explicit autonomous selects Autonomous
    const autonomousSettings = projectSettingsSchema.parse({
      ...omittedSettings,
      workerAutonomy: "autonomous",
    });
    const autonomousHtml = renderProjectSettings(autonomousSettings);
    expect(autonomousHtml).toContain('data-worker-autonomy="autonomous"');
    expect(findRadioInput(autonomousHtml, "autonomous")).toContain('checked=""');
    expect(findRadioInput(autonomousHtml, "ask")).not.toContain('checked=""');
  });

  it("renders settled task_ready Land buttons as plainly inactive (no primary styling) while active ones keep primary styling", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
    ]);
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const latestReadyByWorkItem = getLatestReadyCardIdByWorkItem(conv.entries);
    const cardById = (id: string) =>
      conv.entries.find((e): e is ConversationCardEntry => e.kind === "card" && e.id === id)!;

    const renderReadyCard = (id: string) =>
      renderToStaticMarkup(
        <ConversationCardView
          entry={cardById(id)}
          workItemsById={workItemsById}
          latestReadyCardIdByWorkItem={latestReadyByWorkItem}
          callbacks={noopCallbacks}
        />,
      );

    // 1. Settled because Task is already landed (#8)
    const landedReadyHtml = renderReadyCard("ready-landed");
    expect(landedReadyHtml).toContain('data-settled="true"');
    expect(landedReadyHtml).toContain(STRINGS.cards.alreadyLandedReason);
    const landedLandBtn = landedReadyHtml.match(/<button[^>]*>Merge<\/button>/)?.[0] ?? "";
    expect(landedLandBtn).toContain('disabled=""');
    expect(landedLandBtn).toContain("btn-subtle");
    expect(landedLandBtn).not.toContain("btn-primary");

    // 2. Settled because a newer task_ready card exists for the same Task (#16)
    const supersededReadyHtml = renderReadyCard("ready-host-passed-initial");
    expect(supersededReadyHtml).toContain('data-settled="true"');
    expect(supersededReadyHtml).toContain(STRINGS.cards.supersededCardReason);
    const supersededLandBtn = supersededReadyHtml.match(/<button[^>]*>Merge<\/button>/)?.[0] ?? "";
    expect(supersededLandBtn).toContain('disabled=""');
    expect(supersededLandBtn).toContain("btn-subtle");
    expect(supersededLandBtn).not.toContain("btn-primary");

    // 3. Active newer task_ready card (#16) and active ready card (#1) keep primary styling
    const activeNewerHtml = renderReadyCard("ready-host-passed");
    expect(activeNewerHtml).toContain('data-settled="false"');
    const activeNewerLandBtn = activeNewerHtml.match(/<button[^>]*>Merge<\/button>/)?.[0] ?? "";
    expect(activeNewerLandBtn).toContain("btn-primary");
    expect(activeNewerLandBtn).not.toContain('disabled=""');

    const activeReadyHtml = renderReadyCard("ready");
    expect(activeReadyHtml).toContain('data-settled="false"');
    const activeLandBtn = activeReadyHtml.match(/<button[^>]*>Merge<\/button>/)?.[0] ?? "";
    expect(activeLandBtn).toContain("btn-primary");
    expect(activeLandBtn).not.toContain('disabled=""');
  });

  it("omits 'Review the omissions before merging' on a merged Task's Checks tab while keeping it on a ready partial Task", async () => {
    const stub = createM8StubRuntime();
    const [list, landedDetail, readyPartialDetail] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-8"),
      stub.m8.getWorkItemDetail("records", "task-14"),
    ]);

    const renderChecksTab = (workItem: WorkItem) =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={workItem}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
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

    // Merged Task (#8) with confined partial checks does NOT show "Review the omissions before merging"
    expect(landedDetail.workItem.state).toBe("landed");
    const landedChecksHtml = renderChecksTab(landedDetail.workItem);
    expect(landedChecksHtml).toContain('data-outcome="partial"');
    expect(landedChecksHtml).toContain("2 tests were skipped during integration checks.");
    expect(landedChecksHtml).not.toContain("Review the omissions before merging");
    expect(landedChecksHtml).not.toContain("Merge no longer requires partial-check confirmation");

    // Ready partial Task (#14) STILL shows "Review the omissions before merging"
    expect(readyPartialDetail.workItem.state).toBe("ready");
    const readyPartialChecksHtml = renderChecksTab(readyPartialDetail.workItem);
    expect(readyPartialChecksHtml).toContain('data-outcome="partial"');
    expect(readyPartialChecksHtml).toContain("Review the omissions before merging");
  });

  it("Task 14.6 SSR regressions: visible retryable sync/history errors, historical task_failed omits live checks & Discard, and TaskPanel is keyed by workItem.id", async () => {
    const stub = createM8StubRuntime();
    const [conv, itemsRes, profilesRes, agentsRes, detail1, detail2] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
      stub.m8.getWorkItemDetail("records", "task-1"),
      stub.m8.getWorkItemDetail("records", "task-2"),
    ]);

    // Item 1 & 11: visible retryable sync error & history error even when conversation is already loaded
    const convWithErrorsHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        nextBeforeSeq={5}
        loadingHistory={false}
        syncError="Reconnect sync returned 500"
        onRetrySync={() => {}}
        historyError="Failed to load earlier messages"
        workItems={itemsRes.workItems}
        boardScene={null}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        composerAnchors={[]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convWithErrorsHtml).toContain("m8-sync-error-banner");
    expect(convWithErrorsHtml).toContain("Reconnect sync returned 500");
    expect(convWithErrorsHtml).toContain(STRINGS.shell.retry);
    expect(convWithErrorsHtml).toContain("m8-load-more-error");
    expect(convWithErrorsHtml).toContain("Failed to load earlier messages");

    // Item 4: superseded historical task_failed card shows only its own detail, never live Task checks or Discard
    const baseTime = "2026-12-03T09:05:00.000Z";
    const sha = "f".repeat(40);
    const failedTwiceTask = workItemSchema.parse({
      id: "t-fail-hist",
      projectId: "records",
      number: 50,
      title: "Recovered then failed differently",
      brief: "Test historical failure rendering",
      profileId: "default:codex",
      branch: "ygg/t-fail-hist",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: baseTime,
      updatedAt: baseTime,
      state: "failed",
      candidateSha: sha,
      detail: "Second failure: tests failed",
      checks: {
        outcome: "failed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: baseTime,
        failureKind: "tests",
        counts: { passed: 10, failed: 2, skipped: 0 },
      },
    });
    const oldFailCard = conversationEntrySchema.parse({
      id: "fail-old",
      projectId: "records",
      seq: 50,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedTwiceTask.id,
        taskNumber: 50,
        detail: "First failure: setup lockfile mismatch",
      },
    }) as ConversationCardEntry;
    const newFailCard = conversationEntrySchema.parse({
      id: "fail-new",
      projectId: "records",
      seq: 52,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedTwiceTask.id,
        taskNumber: 50,
        detail: "Second failure: tests failed",
      },
    }) as ConversationCardEntry;
    const superseding = deriveCardSupersedingMaps([oldFailCard, newFailCard]);
    const workItemsById = new Map([[failedTwiceTask.id, failedTwiceTask]]);

    const oldFailHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={oldFailCard}
        workItemsById={workItemsById}
        cardSuperseding={superseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(oldFailHtml).toContain('data-settled="true"');
    expect(oldFailHtml).toContain("First failure: setup lockfile mismatch");
    expect(oldFailHtml).not.toContain(STRINGS.cards.discardButton);
    expect(oldFailHtml).not.toContain(STRINGS.checks.failureKindBadges.tests);
    expect(oldFailHtml).not.toContain("10 passed · 2 failed · 0 skipped");

    const newFailHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={newFailCard}
        workItemsById={workItemsById}
        cardSuperseding={superseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(newFailHtml).toContain('data-settled="false"');
    expect(newFailHtml).toContain("Second failure: tests failed");
    expect(newFailHtml).toContain(STRINGS.cards.discardButton);

    // Item 8: renderTaskPanelElement keys TaskPanel by workItem.id so switching Tasks resets local state
    const panel1 = renderTaskPanelElement({
      workItem: detail1.workItem,
      detail: detail1,
      detailLoading: false,
      detailError: null,
      workerEvents: [],
      workItems: itemsRes.workItems,
      activeTab: "thread",
      onChangeTab: () => {},
      onBoardMode: false,
      onClose: () => {},
      onSendMessage: async () => {},
      onCancel: async () => {},
      onDiscard: async () => {},
      onRebaseRetest: async () => {},
      onLand: async () => ({ status: "accepted" }),
      cardCallbacks: noopCallbacks,
    });
    const panel2 = renderTaskPanelElement({
      workItem: detail2.workItem,
      detail: detail2,
      detailLoading: false,
      detailError: null,
      workerEvents: [],
      workItems: itemsRes.workItems,
      activeTab: "thread",
      onChangeTab: () => {},
      onBoardMode: false,
      onClose: () => {},
      onSendMessage: async () => {},
      onCancel: async () => {},
      onDiscard: async () => {},
      onRebaseRetest: async () => {},
      onLand: async () => ({ status: "accepted" }),
      cardCallbacks: noopCallbacks,
    });
    expect(panel1.key).toBe(detail1.workItem.id);
    expect(panel2.key).toBe(detail2.workItem.id);
    expect(panel1.key).not.toBe(panel2.key);
  });

  it("M9.1 SSR rendering: existingTestsModified diff flags, conflict_markers card & TaskPanel, and blocked dependency in Sidebar & TaskPanel", async () => {
    // 1. Diff flags: existing modified (amber) vs added only (neutral) vs absent (legacy amber)
    const modifiedHtml = renderToStaticMarkup(
      <DiffFlagChips
        diffFlags={{
          testsChanged: true,
          existingTestsModified: true,
          testEntryPointsChanged: false,
          dependencyFilesChanged: false,
        }}
      />,
    );
    expect(modifiedHtml).toContain('data-diff-flag="existingTestsModified"');
    expect(modifiedHtml).toContain('data-tone="warning"');
    expect(modifiedHtml).toContain(STRINGS.checks.diffFlags.existingTestsModified);
    expect(modifiedHtml).not.toContain(STRINGS.checks.diffFlags.testsAdded);
    expect(modifiedHtml).not.toContain(STRINGS.checks.diffFlags.testsChanged);

    const addedHtml = renderToStaticMarkup(
      <DiffFlagChips
        diffFlags={{
          testsChanged: true,
          existingTestsModified: false,
          testEntryPointsChanged: false,
          dependencyFilesChanged: false,
        }}
      />,
    );
    expect(addedHtml).toContain('data-diff-flag="testsAdded"');
    expect(addedHtml).toContain('data-tone="neutral"');
    expect(addedHtml).toContain(STRINGS.checks.diffFlags.testsAdded);
    expect(addedHtml).not.toContain(STRINGS.checks.diffFlags.existingTestsModified);

    const legacyHtml = renderToStaticMarkup(
      <DiffFlagChips
        diffFlags={{
          testsChanged: true,
          testEntryPointsChanged: false,
          dependencyFilesChanged: false,
        }}
      />,
    );
    expect(legacyHtml).toContain('data-diff-flag="testsChanged"');
    expect(legacyHtml).toContain('data-tone="warning"');
    expect(legacyHtml).toContain(STRINGS.checks.diffFlags.testsChanged);

    // 2. Conflict-markers failure card & TaskPanel (with truncation and no Land / host-check actions)
    const shaTip = "9".repeat(40);
    const conflictTask = workItemSchema.parse({
      id: "task-cm-ssr",
      projectId: "records",
      number: 90,
      title: "Resolve tag merge",
      brief: "Merge tag helpers cleanly.",
      profileId: "default:codex",
      branch: "ygg/task-cm-ssr",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "failed",
      tipSha: shaTip,
      detail: "Unresolved conflict markers detected.",
    });
    const conflictFiles = [
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
      "src/d.ts",
      "src/e.ts",
      "src/f.ts",
      "src/g.ts",
    ];
    const conflictCard = conversationEntrySchema.parse({
      id: "card-cm-ssr",
      projectId: "records",
      seq: 30,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: conflictTask.id,
        taskNumber: 90,
        detail: "Unresolved conflict markers detected.",
        failure: {
          kind: "conflict_markers",
          tipSha: shaTip,
          files: conflictFiles,
        },
      },
    }) as ConversationCardEntry;

    const conflictCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={conflictCard}
        workItemsById={new Map([[conflictTask.id, conflictTask]])}
        callbacks={noopCallbacks}
      />,
    );
    expect(conflictCardHtml).toContain('data-card-variant="conflict_markers"');
    expect(conflictCardHtml).toContain("Conflict markers were left in 7 files");
    expect(conflictCardHtml).toContain("src/a.ts");
    expect(conflictCardHtml).toContain("src/e.ts");
    expect(conflictCardHtml).not.toContain("src/f.ts");
    expect(conflictCardHtml).toContain("+2 more files");
    expect(conflictCardHtml).not.toContain(`>${STRINGS.cards.landButton}<`);
    expect(conflictCardHtml).not.toContain(STRINGS.checks.runHostCheckButton);

    const conflictDetail = {
      revision: 40,
      workItem: conflictTask,
      messages: [],
      cards: [conflictCard],
      diff: null,
    };
    const conflictChecksHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={conflictTask}
        detail={conflictDetail}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[conflictTask]}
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
    expect(conflictChecksHtml).toContain("Conflict markers were left in 7 files");
    expect(conflictChecksHtml).toContain("+2 more files");
    expect(conflictChecksHtml).not.toContain(STRINGS.task.checksEmpty);
    expect(conflictChecksHtml).not.toContain(STRINGS.checks.runHostCheckButton);

    const conflictLandHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={conflictTask}
        detail={conflictDetail}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[conflictTask]}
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
    expect(conflictLandHtml).not.toContain('class="m8-land-actions"');
    expect(conflictLandHtml).toContain(STRINGS.task.landNotReadyNote("failed"));
    expect(conflictLandHtml).not.toContain(STRINGS.checks.runHostCheckButton);

    // 3. ?demo=m8 Sidebar & TaskPanel render blocked dependency (#21) under Needs you + unblocked (#5) under Working
    const stub = createM8StubRuntime();
    const [projectsRes, itemsRes, convRes, detail18, detail19, detail20, detail21] =
      await Promise.all([
        stub.api.listProjects(),
        stub.m8.listWorkItems("records"),
        stub.m8.getConversation("records"),
        stub.m8.getWorkItemDetail("records", "task-18"),
        stub.m8.getWorkItemDetail("records", "task-19"),
        stub.m8.getWorkItemDetail("records", "task-20"),
        stub.m8.getWorkItemDetail("records", "task-21"),
      ]);
    const sidebarHtml = renderToStaticMarkup(
      <Sidebar
        projects={projectsRes.data}
        selectedProjectId="records"
        taskGroups={groupWorkItemsForSidebar(itemsRes.workItems)}
        selectedTaskId="task-21"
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
        files={stub.stubFiles.records ?? []}
      />,
    );
    expect(sidebarHtml).toContain("Blocked by #11 (cancelled)");
    expect(sidebarHtml).toContain("Wait for Task #1 to merge");

    const blockedPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={detail21.workItem}
        detail={detail21}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(blockedPanelHtml).toContain('data-blocked="true"');
    expect(blockedPanelHtml).toContain(STRINGS.task.blockedStatusLabel);
    expect(blockedPanelHtml).toContain("Prerequisite #11 was cancelled.");

    // Live rows fold #18, #19, and #20 in ConversationView, while ConversationCardView renders diff flags & conflict markers in TaskPanel
    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={convRes.conversation}
        entries={convRes.entries}
        pendingDecisions={convRes.pendingDecisions}
        nextBeforeSeq={convRes.nextBeforeSeq}
        loadingHistory={false}
        workItems={itemsRes.workItems}
        boardScene={null}
        profiles={[]}
        agents={[]}
        composerAnchors={[]}
        coordinatorBusy={false}
        coordinatorError={null}
        onSelectCoordinator={async () => {}}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convHtml).toContain('data-task-row="task-18"');
    expect(convHtml).toContain('data-task-row="task-19"');
    expect(convHtml).toContain('data-task-row="task-20"');

    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const cardsM9Html = [
      convRes.entries.find(e => e.kind === "card" && e.card.kind === "task_ready" && e.card.workItemId === "task-18"),
      convRes.entries.find(e => e.kind === "card" && e.card.kind === "task_ready" && e.card.workItemId === "task-19"),
      convRes.entries.find(e => e.kind === "card" && e.card.kind === "task_failed" && e.card.workItemId === "task-20"),
    ]
      .filter((e): e is ConversationCardEntry => Boolean(e))
      .map(entry =>
        renderToStaticMarkup(
          <ConversationCardView key={entry.id} entry={entry} workItemsById={workItemsById} callbacks={noopCallbacks} />,
        ),
      )
      .join("");
    expect(cardsM9Html).toContain(STRINGS.checks.diffFlags.existingTestsModified);
    expect(cardsM9Html).toContain(STRINGS.checks.diffFlags.testsAdded);
    expect(cardsM9Html).toContain("Conflict markers were left in 2 files");

    // TaskPanel Checks tabs for #18, #19, and #20
    const checks18Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail18.workItem}
        detail={detail18}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(checks18Html).toContain(STRINGS.checks.diffFlags.existingTestsModified);

    const checks19Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail19.workItem}
        detail={detail19}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(checks19Html).toContain(STRINGS.checks.diffFlags.testsAdded);

    const thread20Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail20.workItem}
        detail={detail20}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(thread20Html).toContain('data-task-conflict-markers="true"');
    expect(thread20Html).toContain("Conflict markers were left in 2 files");

    // 4. Board L2 sample detail SSR for assertion, error, and absent failureKind
    const [boardSceneRes, assertionSampleRes, errorSampleRes] = await Promise.all([
      stub.api.getBoardScene("records"),
      stub.api.getBoardSampleScene("records", "edit", "reject-stale-rev"),
      stub.api.getBoardSampleScene("records", "edit", "parse-malformed-tags"),
    ]);
    expect(boardSceneRes.status).toBe("ok");
    expect(assertionSampleRes.status).toBe("ok");
    expect(errorSampleRes.status).toBe("ok");
    if (
      boardSceneRes.status === "ok" &&
      assertionSampleRes.status === "ok" &&
      errorSampleRes.status === "ok"
    ) {
      const assertionL2Html = renderToStaticMarkup(
        <L2SampleRail
          rail={buildL2RailViewModel(assertionSampleRes.sample, boardSceneRes.scene)}
          onDispatchIntent={() => {}}
        />,
      );
      expect(assertionL2Html).toContain("Assertion failure");
      expect(assertionL2Html).toContain('data-failure-kind="assertion"');
      expect(assertionL2Html).toContain("assertion failure");

      const errorL2Html = renderToStaticMarkup(
        <L2SampleRail
          rail={buildL2RailViewModel(errorSampleRes.sample, boardSceneRes.scene)}
          onDispatchIntent={() => {}}
        />,
      );
      expect(errorL2Html).toContain("Error (did not reach assertion)");
      expect(errorL2Html).toContain('data-failure-kind="error"');
      expect(errorL2Html).toContain("did not reach its assertion");
      expect(errorL2Html).toContain("error (did not reach assertion)");

      const { failureKind: _omit, ...legacySampleBase } = assertionSampleRes.sample;
      const legacySample = {
        ...legacySampleBase,
        history: legacySampleBase.history.map(h => {
          const { failureKind: _hk, ...res } = h.result;
          return { ...h, result: res };
        }),
      };
      const legacyL2Html = renderToStaticMarkup(
        <L2SampleRail
          rail={buildL2RailViewModel(legacySample, boardSceneRes.scene)}
          onDispatchIntent={() => {}}
        />,
      );
      expect(legacyL2Html).toContain("Failure message");
      expect(legacyL2Html).not.toContain("data-failure-kind=");
      expect(legacyL2Html).not.toContain("Assertion failure");
      expect(legacyL2Html).not.toContain("did not reach assertion");
    }
  });

  it("renders M9.2 FalsificationEvidence, L1/Branch verified+unfalsified counts, L2 verification states & Verify control, and ProjectSettings autoFalsify toggle", async () => {
    const stub = createM8StubRuntime();
    const [
      boardSceneRes,
      projectsRes,
      recordsSettingsRes,
      emptySettingsRes,
      recordsConvRes,
      emptyConvRes,
      profilesRes,
      agentsRes,
      tasksRes,
      detail22Res,
      detail23Res,
      detail1Res,
    ] = await Promise.all([
      stub.api.getBoardScene("records"),
      stub.api.listProjects(),
      stub.m8.getProjectSettings("records"),
      stub.m8.getProjectSettings("empty-repo"),
      stub.m8.getConversation("records"),
      stub.m8.getConversation("empty-repo"),
      stub.api.listProfiles(),
      stub.api.listAgents(),
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-22"),
      stub.m8.getWorkItemDetail("records", "task-23"),
      stub.m8.getWorkItemDetail("records", "task-1"),
    ]);

    expect(boardSceneRes.status).toBe("ok");
    if (boardSceneRes.status !== "ok") {
      return;
    }

    const scene = boardSceneRes.scene;
    expect(scene.hud.runningVerify).toMatchObject({
      id: "verify-demo-1",
      featureId: "edit",
      sampleId: "save-title",
    });
    const taskNumberById = new Map<string, number>();
    for (const task of tasksRes.workItems) {
      taskNumberById.set(task.id, task.number);
    }

    // 1. Branch & L1 rails separate Verified from Unverified counts
    const recordsBranch = buildBranchRailViewModel(scene, "records");
    expect(recordsBranch).not.toBeNull();
    expect(recordsBranch!.statusLine).toContain("verified");
    expect(recordsBranch!.statusLine).toContain("unverified");
    const branchHtml = renderToStaticMarkup(
      <BranchRail rail={recordsBranch!} onDispatchIntent={() => {}} />,
    );
    expect(branchHtml).toContain("Branch sample counts");
    expect(branchHtml).toContain(`data-board-status="passed_verified"`);
    expect(branchHtml).toContain(`data-board-status="passed_unfalsified"`);
    expect(branchHtml).toContain(recordsBranch!.statusLine);

    const lookupL1 = buildL1RailViewModel(scene, "lookup");
    const summaryL1 = buildL1RailViewModel(scene, "summary");
    expect(lookupL1).not.toBeNull();
    expect(summaryL1).not.toBeNull();
    const lookupL1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={lookupL1!}
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onJumpToSession={() => {}}
      />,
    );
    expect(lookupL1Html).toContain(`data-board-status="passed_unfalsified"`);
    expect(lookupL1Html).toContain(`title="Board verification is already running."`);
    expect(lookupL1Html).toContain("Run tests");

    const summaryL1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={summaryL1!}
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onJumpToSession={() => {}}
      />,
    );
    expect(summaryL1Html).toContain(`data-board-status="passed_unfalsified"`);

    // 2. L2 sample rail verification states + Verify control from demo + synthetic states
    const [
      verifiedSampleRes,
      unfalsifiedSampleRes,
      errorSampleRes,
      changedSampleRes,
      runningSampleRes,
      unboundSampleRes,
    ] = await Promise.all([
      stub.api.getBoardSampleScene("records", "links", "format-permalink"),
      stub.api.getBoardSampleScene("records", "summary", "header-fields"),
      stub.api.getBoardSampleScene("records", "summary", "empty-export"),
      stub.api.getBoardSampleScene("records", "lookup", "prefix-miss"),
      stub.api.getBoardSampleScene("records", "edit", "save-title"),
      stub.api.getBoardSampleScene("records", "csv", "csv-row"),
    ]);
    expect(verifiedSampleRes.status).toBe("ok");
    expect(unfalsifiedSampleRes.status).toBe("ok");
    expect(errorSampleRes.status).toBe("ok");
    expect(changedSampleRes.status).toBe("ok");
    expect(runningSampleRes.status).toBe("ok");
    expect(unboundSampleRes.status).toBe("ok");
    if (
      verifiedSampleRes.status !== "ok" ||
      unfalsifiedSampleRes.status !== "ok" ||
      errorSampleRes.status !== "ok" ||
      changedSampleRes.status !== "ok" ||
      runningSampleRes.status !== "ok" ||
      unboundSampleRes.status !== "ok"
    ) {
      return;
    }

    const l2Options = { taskNumberById };
    const verifiedL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(verifiedSampleRes.sample, scene, undefined, {
          ...l2Options,
          verifyError: "Board verification is already running.",
        })}
        onVerifySample={() => {}}
        onOpenTask={() => {}}
        onDispatchIntent={() => {}}
      />,
    );
    expect(verifiedL2Html).toContain("Revert-checked @eeeeeee (reference only)");
    expect(verifiedL2Html).toContain('data-status-symbol="hollow-tick"');
    expect(verifiedL2Html).not.toContain('data-status-symbol="solid-tick"');
    expect(verifiedL2Html).toContain("via Task #8");
    expect(verifiedL2Html).toContain('data-action="verify-sample"');
    expect(verifiedL2Html).toContain('data-verify-state="disabled"');
    expect(verifiedL2Html).toContain('title="Board verification is already running"');
    expect(verifiedL2Html).toContain("disabled");
    expect(verifiedL2Html).toContain("board-verify-error");
    expect(verifiedL2Html).toContain("Board verification is already running.");

    const legacySample = boardSampleSceneSchema.parse({
      ...verifiedSampleRes.sample,
      language: "zh-CN",
      status: { code: "passed_verified", text: "通过 · 已验证" },
      verification: { state: "verified", source: "revert", commit: "e".repeat(40) },
    });
    const legacyRail = buildL2RailViewModel(legacySample);
    expect(legacyRail.status.token).toEqual({ code: "passed_verified", text: "通过 · 已验证" });
    const legacyL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={legacyRail}
        onDispatchIntent={() => {}}
      />,
    );
    expect(legacyL2Html).toContain("Revert evidence");
    expect(legacyL2Html).toContain('data-reference-only="true"');
    expect(legacyL2Html).toContain("Revert-checked @eeeeeee (reference only)");
    expect(legacyL2Html).toContain('data-status-symbol="solid-tick"');
    expect(legacyL2Html).not.toContain('data-status-symbol="hollow-tick"');

    setUiLocale("zh");
    try {
      const legacyL2ZhHtml = renderToStaticMarkup(
        <L2SampleRail rail={buildL2RailViewModel(legacySample)} onDispatchIntent={() => {}} />,
      );
      expect(legacyL2ZhHtml).toContain("回退检查记录");
      expect(legacyL2ZhHtml).toContain("已做回退检查 @eeeeeee（仅供参考）");
    } finally {
      setUiLocale("en");
    }

    const runningL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(runningSampleRes.sample, scene, undefined, l2Options)}
        onVerifySample={() => {}}
        onDispatchIntent={() => {}}
      />,
    );
    expect(runningL2Html).toContain('data-verify-state="running"');
    expect(runningL2Html).toContain("Verifying…");
    expect(runningL2Html).toContain("Verifying @eeeeeee against @ccccccc…");

    const idleUnfalsifiedSample = boardSampleSceneSchema.parse({
      ...unfalsifiedSampleRes.sample,
      runningVerify: undefined,
      verifyIntent: {
        code: "verify_sample",
        params: { featureId: "summary", sampleId: "header-fields" },
        enabled: true,
        disabledReason: null,
      },
    });
    const unfalsifiedL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(idleUnfalsifiedSample, null, undefined, l2Options)}
        onVerifySample={() => {}}
        onDispatchIntent={() => {}}
      />,
    );
    expect(unfalsifiedL2Html).toContain("Revert check @ccccccc (reference only)");
    expect(unfalsifiedL2Html).toContain("A bound case still passed on the control");
    expect(unfalsifiedL2Html).toContain(`title="${STRINGS.boardEvidence.verifyHint}"`);
    expect(unfalsifiedL2Html).toContain('data-verify-state="idle"');

    const badRequestL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(idleUnfalsifiedSample, null, undefined, {
          ...l2Options,
          verifyError: "No first-parent base for this feature. Provide a base commit",
        })}
        onVerifySample={() => {}}
        onDispatchIntent={() => {}}
      />,
    );
    expect(badRequestL2Html).toContain("board-verify-error");
    expect(badRequestL2Html).toContain("No first-parent base for this feature. Provide a base commit");

    const errorL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(errorSampleRes.sample, scene, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(errorL2Html).toContain("The confined control check timed out");

    const changedL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(changedSampleRes.sample, scene, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(changedL2Html).toContain("Revert check @ccccccc (reference only)");
    expect(changedL2Html).toContain("The feature paths or bound test file changed");

    // Disabled verifyIntent disables the button with the scene's reason
    const unboundDisabledSample = boardSampleSceneSchema.parse({
      ...unboundSampleRes.sample,
      runningVerify: undefined,
      verifyIntent: {
        code: "verify_sample",
        params: { featureId: "csv", sampleId: "csv-row" },
        enabled: false,
        disabledReason: "The sample has no bound test",
      },
    });
    const unboundL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(unboundDisabledSample, null, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(unboundL2Html).toContain('data-action="verify-sample"');
    expect(unboundL2Html).toContain('data-verify-state="disabled"');
    expect(unboundL2Html).toContain('title="The sample has no bound test"');
    expect(unboundL2Html).toContain("The sample has no bound test");
    expect(unboundL2Html).not.toContain("board-verification-section");

    // Sample scene without verifyIntent omits the Verify button
    const noIntentSample = boardSampleSceneSchema.parse({
      ...unboundSampleRes.sample,
      runningVerify: undefined,
      verifyIntent: undefined,
    });
    const noIntentL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(noIntentSample, null, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(noIntentL2Html).not.toContain('data-action="verify-sample"');

    const missingSample = boardSampleSceneSchema.parse({
      ...unfalsifiedSampleRes.sample,
      verification: {
        state: "missing",
        commit: "ddddddd",
      },
    });
    const missingL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(missingSample, scene, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(missingL2Html).toContain("Revert check @ddddddd (reference only)");
    expect(missingL2Html).toContain("Comparable test results were missing");

    const declinedSample = boardSampleSceneSchema.parse({
      ...unfalsifiedSampleRes.sample,
      verification: {
        state: "declined",
        reason: "Dirty working tree prevents safe base checkout",
      },
    });
    const declinedL2Html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(declinedSample, scene, undefined, l2Options)}
        onDispatchIntent={() => {}}
      />,
    );
    expect(declinedL2Html).toContain("Dirty working tree prevents safe base checkout");

    // 3. FalsificationEvidence SSR for completed / declined / skipped / error / landed / absent
    const completedFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence falsification={detail22Res.workItem.falsification} />,
    );
    expect(completedFalsificationHtml).toContain(STRINGS.checks.falsification.heading);
    expect(completedFalsificationHtml).toContain(STRINGS.checks.falsification.outcomes.completed);
    expect(completedFalsificationHtml).toContain(STRINGS.checks.falsification.provisionalLabel);
    expect(completedFalsificationHtml).toContain("falsified");
    expect(completedFalsificationHtml).toContain('<details class="m8-falsification-cases">');
    expect(completedFalsificationHtml).not.toContain('<details class="m8-falsification-cases" open');

    const landedFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence falsification={detail22Res.workItem.falsification} isLanded />,
    );
    expect(landedFalsificationHtml).not.toContain(STRINGS.checks.falsification.provisionalLabel);

    const declinedFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence falsification={detail23Res.workItem.falsification} />,
    );
    expect(declinedFalsificationHtml).toContain(STRINGS.checks.falsification.outcomes.declined);

    const skippedFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence
        falsification={{
          outcome: "skipped",
          reason: "Disabled in project settings",
          counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
          finishedAt: "2026-12-03T11:00:00.000Z",
          cases: [],
        }}
      />,
    );
    expect(skippedFalsificationHtml).toContain(STRINGS.checks.falsification.outcomes.skipped);
    expect(skippedFalsificationHtml).toContain("Disabled in project settings");

    const errorFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence
        falsification={{
          outcome: "error",
          reason: "Test runner crashed on base commit",
          counts: { falsified: 0, unfalsified: 0, error: 1, missing: 0 },
          finishedAt: "2026-12-03T11:05:00.000Z",
          cases: [],
        }}
      />,
    );
    expect(errorFalsificationHtml).toContain(STRINGS.checks.falsification.outcomes.error);
    expect(errorFalsificationHtml).toContain("Test runner crashed on base commit");

    const absentFalsificationHtml = renderToStaticMarkup(
      <FalsificationEvidence falsification={undefined} />,
    );
    expect(absentFalsificationHtml).toBe("");

    // TaskPanel Checks tab renders falsification for task-22 and omits it for legacy task-1
    const panel22Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail22Res.workItem}
        detail={detail22Res}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={tasksRes.workItems}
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
    expect(panel22Html).toContain("m8-falsification-block");
    expect(panel22Html).toContain(STRINGS.checks.falsification.provisionalLabel);

    const panel1Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1Res.workItem}
        detail={detail1Res}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={tasksRes.workItems}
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
    expect(panel1Html).not.toContain("m8-falsification-block");

    // 4. ConversationCardView task_ready renders Falsification block
    const workItemsById = new Map<string, WorkItem>(
      tasksRes.workItems.map(item => [item.id, item]),
    );
    const ready22Entry = recordsConvRes.entries.find(
      entry =>
        entry.kind === "card" &&
        entry.card.kind === "task_ready" &&
        entry.card.workItemId === "task-22",
    );
    expect(ready22Entry).toBeDefined();
    if (ready22Entry && ready22Entry.kind === "card") {
      const cardHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={ready22Entry}
          workItemsById={workItemsById}
          callbacks={noopCallbacks}
        />,
      );
      expect(cardHtml).toContain("m8-falsification-block");
      expect(cardHtml).toContain(STRINGS.checks.falsification.outcomes.completed);
      expect(cardHtml).toContain(STRINGS.checks.falsification.provisionalLabel);
    }

    // 5. ProjectSettingsDialog renders autoFalsify toggle (default checked when omitted, unchecked when false)
    const emptyProject = projectsRes.data.find(p => p.id === "empty-repo") ?? null;
    const recordsProject = projectsRes.data.find(p => p.id === "records") ?? null;
    expect(emptyProject).not.toBeNull();
    expect(recordsProject).not.toBeNull();

    const emptySettingsHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="project"
        project={emptyProject}
        settings={emptySettingsRes.settings}
        conversation={emptyConvRes.conversation}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={[]}
        legacyRuns={[]}
        timelines={new Map()}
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
    expect(emptySettingsHtml).toContain(STRINGS.settings.autoFalsifyLabel);
    expect(emptySettingsHtml).toContain(STRINGS.settings.autoFalsifyHint);
    expect(emptySettingsHtml).toContain('data-auto-falsify="off"');
    expect(emptySettingsHtml).not.toMatch(/id="m8-auto-falsify"[^>]*checked/);

    const disabledSettingsHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="project"
        project={recordsProject}
        settings={{ ...recordsSettingsRes.settings, autoFalsify: false }}
        conversation={recordsConvRes.conversation}
        profiles={profilesRes.data}
        agents={agentsRes.data}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={[]}
        legacyRuns={[]}
        timelines={new Map()}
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
    expect(disabledSettingsHtml).toContain('data-auto-falsify="off"');
    expect(disabledSettingsHtml).not.toMatch(/id="m8-auto-falsify"[^>]*checked/);
  });

  it("renders M10 review verdicts (approved, concern, not_reviewed, absent), rework counts, reviewing Sidebar/TaskPanel, unreviewed Land confirmation, and all 4 demo states (16.3)", async () => {
    const stub = createM8StubRuntime();
    const [projectsRes, itemsRes, convRes, detail24, detail25, detail26, detail27, detail1] =
      await Promise.all([
        stub.api.listProjects(),
        stub.m8.listWorkItems("records"),
        stub.m8.getConversation("records"),
        stub.m8.getWorkItemDetail("records", "task-24"),
        stub.m8.getWorkItemDetail("records", "task-25"),
        stub.m8.getWorkItemDetail("records", "task-26"),
        stub.m8.getWorkItemDetail("records", "task-27"),
        stub.m8.getWorkItemDetail("records", "task-1"),
      ]);
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const taskGroups = groupWorkItemsForSidebar(itemsRes.workItems);

    // 1. ReviewVerdictLine unit rendering: absent, reworkCount 0 vs 2
    expect(renderToStaticMarkup(<ReviewVerdictLine verdict={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<ReviewVerdictLine verdict={undefined} reworkCount={0} />)).toBe("");
    const reworkOnlyHtml = renderToStaticMarkup(
      <ReviewVerdictLine verdict={undefined} reworkCount={2} />,
    );
    expect(reworkOnlyHtml).toContain("2 review rounds");
    expect(reworkOnlyHtml).not.toContain("data-review-outcome=");

    // 2. Reviewing task-24: Sidebar shows "Reviewing", TaskPanel header shows "Reviewing",
    //    Land tab offers Land for candidateSha, and no Ready card exists for task-24
    const sidebarHtml = renderToStaticMarkup(
      <Sidebar
        projects={projectsRes.data}
        selectedProjectId="records"
        taskGroups={taskGroups}
        selectedTaskId="task-24"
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
        files={stub.stubFiles.records ?? []}
      />,
    );
    expect(sidebarHtml).toContain("#24");
    expect(sidebarHtml).toContain("Add prefix fallback to lookup");
    // 35.2: the demo's #24 review waits on a coordinator approval, so the Reviewing label says so.
    expect(sidebarHtml).toContain(STRINGS.approvalContext.reviewWaitingForApproval);

    const reviewingPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={detail24.workItem}
        detail={detail24}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(reviewingPanelHtml).toContain(STRINGS.approvalContext.reviewWaitingForApproval);
    expect(reviewingPanelHtml).toContain(STRINGS.task.landReviewingNote.replace("'", "&#x27;"));
    expect(reviewingPanelHtml).toContain(STRINGS.task.actions.land);
    expect(reviewingPanelHtml).not.toContain("m8-review-verdict-row");
    expect(
      convRes.entries.some(
        entry =>
          entry.kind === "card" &&
          entry.card.kind === "task_ready" &&
          entry.card.workItemId === "task-24",
      ),
    ).toBe(false);

    // 3. Unreviewed Land confirmation box (local + server 409)
    const sha24 = detail24.workItem.candidateSha!;
    const localConfirm = getInitialLandConfirmation(
      detail24.workItem.checks,
      sha24,
      undefined,
      undefined,
      detail24.workItem.state,
    );
    expect(localConfirm?.kind).toBe("unreviewed");
    const localConfirmHtml = renderToStaticMarkup(
      <LandConfirmationBox
        confirmation={localConfirm!}
        busy={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(localConfirmHtml).toContain('data-confirm-kind="unreviewed"');
    expect(localConfirmHtml).toContain(`data-candidate-sha="${sha24}"`);
    expect(localConfirmHtml).toContain("Not reviewed yet — Merge anyway?");
    expect(localConfirmHtml).toContain(STRINGS.task.landUnreviewedConfirmProceed);

    const serverConfirm = getLandConfirmationFromResponse(
      {
        error: "Confirm merging before coordinator review",
        code: "unreviewed_confirmation_required",
        candidateSha: sha24,
      },
      sha24,
    );
    const serverConfirmHtml = renderToStaticMarkup(
      <LandConfirmationBox
        confirmation={serverConfirm}
        busy={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(serverConfirmHtml).toContain('data-confirm-kind="unreviewed"');
    expect(serverConfirmHtml).toContain("Not reviewed yet — Merge anyway?");

    // 4. Ready cards + TaskPanel for approved (task-25, reworkCount 0), concern (task-26, reworkCount 2),
    //    not_reviewed (task-27), and absent reviewVerdict (task-1)
    const cases: {
      taskId: string;
      detail: typeof detail25;
      outcome: "approved" | "concern" | "not_reviewed";
      tone: "quiet" | "warning" | "muted";
      label: string;
      summary: string;
      reworkText: string | null;
    }[] = [
      {
        taskId: "task-25",
        detail: detail25,
        outcome: "approved",
        tone: "quiet",
        label: "Approved",
        summary: detail25.workItem.reviewVerdict!.summary,
        reworkText: null,
      },
      {
        taskId: "task-26",
        detail: detail26,
        outcome: "concern",
        tone: "warning",
        label: "Concern",
        summary: detail26.workItem.reviewVerdict!.summary,
        reworkText: "2 review rounds",
      },
      {
        taskId: "task-27",
        detail: detail27,
        outcome: "not_reviewed",
        tone: "muted",
        label: "Not reviewed",
        summary: detail27.workItem.reviewVerdict!.summary,
        reworkText: null,
      },
    ];

    for (const c of cases) {
      const readyEntry = convRes.entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.kind === "card" &&
          entry.card.kind === "task_ready" &&
          entry.card.workItemId === c.taskId,
      );
      expect(readyEntry).toBeDefined();

      const cardHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={readyEntry!}
          workItemsById={workItemsById}
          callbacks={noopCallbacks}
        />,
      );
      expect(cardHtml).toContain(`data-review-outcome="${c.outcome}"`);
      expect(cardHtml).toContain(`data-tone="${c.tone}"`);
      expect(cardHtml).toContain(c.label);
      expect(cardHtml).toContain(c.summary);
      if (c.reworkText) {
        expect(cardHtml).toContain(c.reworkText);
      } else {
        expect(cardHtml).not.toContain("m8-rework-count");
      }

      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={c.detail.workItem}
          detail={c.detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={itemsRes.workItems}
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
      expect(panelHtml).toContain(`data-review-outcome="${c.outcome}"`);
      expect(panelHtml).toContain(`data-tone="${c.tone}"`);
      expect(panelHtml).toContain(c.label);
      expect(panelHtml).toContain(c.summary);
      if (c.reworkText) {
        expect(panelHtml).toContain(c.reworkText);
      } else {
        expect(panelHtml).not.toContain("m8-rework-count");
      }
    }

    // Absent reviewVerdict renders nothing on Ready card and TaskPanel
    const readyTask1Entry = convRes.entries.find(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" &&
        entry.card.kind === "task_ready" &&
        entry.card.workItemId === "task-1",
    );
    expect(readyTask1Entry).toBeDefined();
    const readyTask1Html = renderToStaticMarkup(
      <ConversationCardView
        entry={readyTask1Entry!}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(readyTask1Html).not.toContain("m8-review-verdict-row");
    expect(readyTask1Html).not.toContain("m8-rework-count");

    const panelTask1Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail1.workItem}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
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
    expect(panelTask1Html).not.toContain("m8-review-verdict-row");
    expect(panelTask1Html).not.toContain("m8-rework-count");
  });

  it("renders task_failed check snapshots (live and historical) and hostCheck.detail on Ready cards and TaskPanel (16.6)", async () => {
    const baseTime = "2026-12-04T09:00:00.000Z";
    const attempt1Sha = "1234567890abcdef1234567890abcdef12345678";
    const attempt2Sha = "fedcba0987654321fedcba0987654321fedcba09";
    const baseSha = "a".repeat(40);
    const targetSha = "c".repeat(40);

    // 1. Live task_failed card WITH checks renders short SHA, counts, and failure kind from card.checks
    const failedWorkItem = workItemSchema.parse({
      id: "t-16-6-fail",
      projectId: "records",
      number: 60,
      title: "Fix retry backoff",
      brief: "Retry on transient errors",
      profileId: "default:codex",
      branch: "ygg/t-16-6-fail",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: baseTime,
      updatedAt: baseTime,
      state: "failed",
      candidateSha: attempt2Sha,
      detail: "Second attempt failed.",
      checks: {
        outcome: "timed_out",
        candidateSha: attempt2Sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: null,
        finishedAt: baseTime,
        failureKind: "runner",
        counts: { passed: 20, failed: 0, skipped: 1 },
      },
    });

    const cardWithSnapshot = conversationEntrySchema.parse({
      id: "fail-snap-1",
      projectId: "records",
      seq: 1,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedWorkItem.id,
        taskNumber: 60,
        detail: "First attempt failed unit tests.",
        checks: {
          outcome: "failed",
          candidateSha: attempt1Sha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 1,
          finishedAt: baseTime,
          failureKind: "tests",
          counts: { passed: 9, failed: 2, skipped: 1 },
        },
      },
    }) as ConversationCardEntry;

    const cardWithoutSnapshot = conversationEntrySchema.parse({
      id: "fail-no-snap-2",
      projectId: "records",
      seq: 2,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedWorkItem.id,
        taskNumber: 60,
        detail: "Second attempt failed.",
      },
    }) as ConversationCardEntry;

    const workItemsById = new Map<string, WorkItem>([[failedWorkItem.id, failedWorkItem]]);

    // Live (not superseded): cardWithSnapshot renders its OWN snapshot (attempt1Sha, Tests failed, 9/2/1)
    const liveWithSnapHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardWithSnapshot}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(liveWithSnapHtml).toContain('data-check-snapshot="card"');
    expect(liveWithSnapHtml).toContain("1234567");
    expect(liveWithSnapHtml).toContain(`title="${attempt1Sha}"`);
    expect(liveWithSnapHtml).toContain(STRINGS.checks.failureKindBadges.tests);
    expect(liveWithSnapHtml).toContain("9 passed · 2 failed · 1 skipped");
    expect(liveWithSnapHtml).not.toContain("fedcba0");
    expect(liveWithSnapHtml).not.toContain(STRINGS.checks.failureKindBadges.runner);

    // Settled/historical (superseded by seq 2): cardWithSnapshot STILL renders its attempt1 snapshot
    const superseding = deriveCardSupersedingMaps([cardWithSnapshot, cardWithoutSnapshot]);
    const settledWithSnapHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardWithSnapshot}
        workItemsById={workItemsById}
        cardSuperseding={superseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(settledWithSnapHtml).toContain('data-settled="true"');
    expect(settledWithSnapHtml).toContain('data-check-snapshot="card"');
    expect(settledWithSnapHtml).toContain("1234567");
    expect(settledWithSnapHtml).toContain(STRINGS.checks.failureKindBadges.tests);
    expect(settledWithSnapHtml).toContain("9 passed · 2 failed · 1 skipped");
    expect(settledWithSnapHtml).not.toContain(STRINGS.checks.failureKindBadges.runner);
    expect(settledWithSnapHtml).not.toContain(STRINGS.cards.discardButton);

    // Settled/historical when Task is not even in workItemsById (e.g. History view): still renders snapshot
    const historyOnlyHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardWithSnapshot}
        workItemsById={new Map()}
        callbacks={noopCallbacks}
      />,
    );
    expect(historyOnlyHtml).toContain('data-settled="true"');
    expect(historyOnlyHtml).toContain("1234567");
    expect(historyOnlyHtml).toContain(STRINGS.checks.failureKindBadges.tests);
    expect(historyOnlyHtml).toContain("9 passed · 2 failed · 1 skipped");

    // Without card.checks: live card renders as today (live failureKind + counts, no card snapshot SHA)
    const liveWithoutSnapHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cardWithoutSnapshot}
        workItemsById={workItemsById}
        cardSuperseding={superseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(liveWithoutSnapHtml).not.toContain('data-check-snapshot="card"');
    expect(liveWithoutSnapHtml).not.toContain("board-sha");
    expect(liveWithoutSnapHtml).toContain(STRINGS.checks.failureKindBadges.runner);
    expect(liveWithoutSnapHtml).toContain("20 passed · 0 failed · 1 skipped");

    // 2. hostCheck.detail on Ready card and TaskPanel (Checks tab + Land tab) — present vs absent
    const hostDetailText =
      "The host test command timed out after 900 seconds. The Task is still ready and the candidate is still unlanded. Check for slow or stuck tests before retrying.";
    const readyWithHostDetail = workItemSchema.parse({
      id: "t-16-6-host",
      projectId: "records",
      number: 61,
      title: "Host check timeout task",
      brief: "Run host check",
      profileId: "default:codex",
      branch: "ygg/t-16-6-host",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: baseTime,
      updatedAt: baseTime,
      state: "ready",
      baseSha,
      tipSha: attempt1Sha,
      targetSha,
      candidateSha: attempt1Sha,
      diffStat: " src/a.ts | 2 ++",
      checks: {
        outcome: "partial",
        candidateSha: attempt1Sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: baseTime,
        counts: { passed: 10, failed: 0, skipped: 2 },
      },
      hostCheck: {
        boundary: "host",
        outcome: "timed_out",
        candidateSha: attempt1Sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: null,
        finishedAt: baseTime,
        failureKind: "runner",
        detail: hostDetailText,
      },
    });
    const readyCardWithHostDetail = conversationEntrySchema.parse({
      id: "ready-16-6-host",
      projectId: "records",
      seq: 10,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: readyWithHostDetail.id,
        taskNumber: 61,
        candidate: {
          baseSha,
          tipSha: attempt1Sha,
          targetSha,
          candidateSha: attempt1Sha,
          diffStat: " src/a.ts | 2 ++",
          checks: readyWithHostDetail.checks,
          hostCheck: readyWithHostDetail.hostCheck,
        },
      },
    }) as ConversationCardEntry;

    const readyCardDetailHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={readyCardWithHostDetail}
        workItemsById={new Map([[readyWithHostDetail.id, readyWithHostDetail]])}
        callbacks={noopCallbacks}
      />,
    );
    expect(readyCardDetailHtml).toContain('data-host-check-detail="true"');
    expect(readyCardDetailHtml).toContain(hostDetailText);

    const renderPanelTab = (item: WorkItem, tab: "checks" | "land") =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={item}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[item]}
          activeTab={tab}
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

    const checksTabDetailHtml = renderPanelTab(readyWithHostDetail, "checks");
    expect(checksTabDetailHtml).toContain('data-host-check-detail="true"');
    expect(checksTabDetailHtml).toContain(hostDetailText);
    // Host detail renders as plain-language block, not raw <pre class="board-failure-box">
    expect(checksTabDetailHtml).not.toContain("board-failure-box");

    const landTabDetailHtml = renderPanelTab(readyWithHostDetail, "land");
    expect(landTabDetailHtml).toContain('data-host-check-detail="true"');
    expect(landTabDetailHtml).toContain(hostDetailText);

    // Unavailable host check with detail also renders hostCheck.detail on Ready card and TaskPanel
    const unavailableHostDetail =
      "This candidate has no Board test command, so the host check did not run. The Task is still ready and the candidate is still unlanded.";
    const readyUnavailableHost = workItemSchema.parse({
      ...readyWithHostDetail,
      id: "t-16-6-unavail",
      number: 62,
      checks: { outcome: "unavailable", candidateSha: attempt1Sha },
      hostCheck: {
        boundary: "host",
        outcome: "unavailable",
        candidateSha: attempt1Sha,
        detail: unavailableHostDetail,
      },
    });
    const unavailChecksHtml = renderPanelTab(readyUnavailableHost, "checks");
    expect(unavailChecksHtml).toContain('data-host-check-detail="true"');
    expect(unavailChecksHtml).toContain(unavailableHostDetail);
    const unavailLandHtml = renderPanelTab(readyUnavailableHost, "land");
    expect(unavailLandHtml).toContain('data-host-check-detail="true"');
    expect(unavailLandHtml).toContain(unavailableHostDetail);

    // Absent hostCheck.detail renders unchanged (no host-check-detail element)
    const readyNoHostDetail = workItemSchema.parse({
      ...readyWithHostDetail,
      id: "t-16-6-nodetail",
      number: 63,
      hostCheck: {
        boundary: "host",
        outcome: "passed",
        candidateSha: attempt1Sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: baseTime,
        counts: { passed: 12, failed: 0, skipped: 0 },
      },
    });
    const readyCardNoDetail = conversationEntrySchema.parse({
      id: "ready-16-6-nodetail",
      projectId: "records",
      seq: 11,
      createdAt: baseTime,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: readyNoHostDetail.id,
        taskNumber: 63,
        candidate: {
          baseSha,
          tipSha: attempt1Sha,
          targetSha,
          candidateSha: attempt1Sha,
          diffStat: " src/a.ts | 2 ++",
          checks: readyNoHostDetail.checks,
          hostCheck: readyNoHostDetail.hostCheck,
        },
      },
    }) as ConversationCardEntry;

    expect(
      renderToStaticMarkup(
        <ConversationCardView
          entry={readyCardNoDetail}
          workItemsById={new Map([[readyNoHostDetail.id, readyNoHostDetail]])}
          callbacks={noopCallbacks}
        />,
      ),
    ).not.toContain("data-host-check-detail");
    expect(renderPanelTab(readyNoHostDetail, "checks")).not.toContain("data-host-check-detail");
    expect(renderPanelTab(readyNoHostDetail, "land")).not.toContain("data-host-check-detail");

    // 3. ?demo=m8 stub renders both failed-card checks snapshots (live + historical) and hostCheck.detail
    const stub = createM8StubRuntime();
    const [convRes, itemsRes, detail17, detail16] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-17"),
      stub.m8.getWorkItemDetail("records", "task-16"),
    ]);
    const stubItemsById = new Map(itemsRes.workItems.map(item => [item.id, item]));
    const stubSuperseding = deriveCardSupersedingMaps(convRes.entries);
    const stubCardById = (id: string) =>
      convRes.entries.find((e): e is ConversationCardEntry => e.kind === "card" && e.id === id)!;

    // Live demo failed card (#9) has checks snapshot
    const demoFailedHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={stubCardById("failed")}
        workItemsById={stubItemsById}
        cardSuperseding={stubSuperseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(demoFailedHtml).toContain('data-check-snapshot="card"');
    expect(demoFailedHtml).toContain("bbbbbbb");
    expect(demoFailedHtml).toContain(STRINGS.checks.failureKindBadges.tests);
    expect(demoFailedHtml).toContain("31 passed · 1 failed · 0 skipped");

    // Historical/settled demo failed card (#12 discarded) preserves checks snapshot
    const demoHistoricalFailedHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={stubCardById("failed-history-snapshot")}
        workItemsById={stubItemsById}
        cardSuperseding={stubSuperseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(demoHistoricalFailedHtml).toContain('data-settled="true"');
    expect(demoHistoricalFailedHtml).toContain('data-check-snapshot="card"');
    expect(demoHistoricalFailedHtml).toContain("9999999");
    expect(demoHistoricalFailedHtml).toContain(STRINGS.checks.failureKindBadges.runner);
    expect(demoHistoricalFailedHtml).toContain("14 passed · 1 failed · 2 skipped");

    // Demo host check with plain-language detail (#17) on Ready card + TaskPanel Checks & Land tabs
    const demoHostDetail = detail17.workItem.hostCheck!.detail!;
    expect(demoHostDetail).toContain("The Task is still ready and the candidate is awaiting merge.");

    const demoReadyHostFailedHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={stubCardById("ready-host-failed")}
        workItemsById={stubItemsById}
        cardSuperseding={stubSuperseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(demoReadyHostFailedHtml).toContain('data-host-check-detail="true"');
    expect(demoReadyHostFailedHtml).toContain(demoHostDetail);
    expect(renderPanelTab(detail17.workItem, "checks")).toContain(demoHostDetail);
    expect(renderPanelTab(detail17.workItem, "land")).toContain(demoHostDetail);

    // Demo host check without detail (#16) renders no detail block
    const demoReadyHostPassedHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={stubCardById("ready-host-passed")}
        workItemsById={stubItemsById}
        cardSuperseding={stubSuperseding}
        callbacks={noopCallbacks}
      />,
    );
    expect(demoReadyHostPassedHtml).not.toContain("data-host-check-detail");
    expect(renderPanelTab(detail16.workItem, "checks")).not.toContain("data-host-check-detail");
    expect(renderPanelTab(detail16.workItem, "land")).not.toContain("data-host-check-detail");
  });

  it("renders Task-scoped falsification on Ready card & TaskPanel, preserves no-test-change view, shows all verdict explanations, and renders demo task-28 (16.9)", async () => {
    const stub = createM8StubRuntime();
    const [tasksRes, convRes, detail28] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getConversation("records"),
      stub.m8.getWorkItemDetail("records", "task-28"),
    ]);
    const workItemsById = new Map<string, WorkItem>(
      tasksRes.workItems.map(item => [item.id, item]),
    );

    // 1. Cases from changed test files + many other files: headline & inline list show only Task's cases,
    //    other count appears as one line, and full list remains reachable behind <details>
    const m10Cases = [
      { file: "test/format-bytes.test.ts", name: "formats zero bytes", verdict: "missing" as const },
      { file: "test/format-bytes.test.ts", name: "formats kilobytes", verdict: "missing" as const },
      { file: "test/format-bytes.test.ts", name: "formats megabytes", verdict: "missing" as const },
      {
        file: "test/format-bytes.test.ts",
        name: "rejects negative byte sizes",
        verdict: "missing" as const,
      },
      ...Array.from({ length: 196 }, (_, idx) => ({
        file: `test/suite-${idx % 8}.test.ts`,
        name: `unrelated suite case ${idx}`,
        verdict: "unfalsified" as const,
      })),
    ];
    const scopedHtml = renderToStaticMarkup(
      <FalsificationEvidence
        falsification={{
          outcome: "completed",
          counts: { falsified: 0, unfalsified: 404, error: 0, missing: 4 },
          finishedAt: "2026-12-04T09:07:00.000Z",
          cases: m10Cases,
        }}
        diff={[
          "diff --git a/src/format-bytes.ts b/src/format-bytes.ts",
          "--- /dev/null",
          "+++ b/src/format-bytes.ts",
          "diff --git a/test/format-bytes.test.ts b/test/format-bytes.test.ts",
          "--- /dev/null",
          "+++ b/test/format-bytes.test.ts",
        ].join("\n")}
      />,
    );
    expect(scopedHtml).toContain('data-scoped-to-task="true"');
    expect(scopedHtml).toContain(
      "Your 4 tests: 4 missing on the control — their module does not exist without the change",
    );
    expect(scopedHtml).toContain("404 other tests unaffected");
    expect(scopedHtml).not.toContain('class="m8-falsification-counts"');

    // Task's inline list shows only the 4 Task cases (none of the unrelated suite cases)
    const taskListMatch = scopedHtml.match(
      /<ul class="m8-falsification-task-cases">([\s\S]*?)<\/ul>/,
    );
    expect(taskListMatch).not.toBeNull();
    expect(taskListMatch![1]).toContain("formats zero bytes");
    expect(taskListMatch![1]).toContain("formats kilobytes");
    expect(taskListMatch![1]).toContain("formats megabytes");
    expect(taskListMatch![1]).toContain("rejects negative byte sizes");
    expect(taskListMatch![1]).not.toContain("unrelated suite case 0");

    // Full list is still reachable behind the existing closed <details> disclosure
    expect(scopedHtml).toContain('<details class="m8-falsification-cases">');
    expect(scopedHtml).toContain("<summary>All 200 cases</summary>");
    const fullListMatch = scopedHtml.match(
      /<ul class="m8-falsification-case-list">([\s\S]*?)<\/ul>/,
    );
    expect(fullListMatch).not.toBeNull();
    expect(fullListMatch![1]).toContain("unrelated suite case 0");
    expect(fullListMatch![1]).toContain("formats zero bytes");

    // 2. No changed test files → existing rendering unchanged
    const noChangedTestsHtml = renderToStaticMarkup(
      <FalsificationEvidence
        falsification={{
          outcome: "completed",
          counts: { falsified: 1, unfalsified: 12, error: 0, missing: 0 },
          finishedAt: "2026-12-04T09:08:00.000Z",
          cases: [
            { file: "test/records.test.ts", name: "matches exact record ID", verdict: "falsified" },
            { file: "test/export.test.ts", name: "writes CSV header", verdict: "unfalsified" },
          ],
        }}
        diff="diff --git a/src/records.ts b/src/records.ts\n--- a/src/records.ts\n+++ b/src/records.ts\n"
        diffFlags={{
          testsChanged: false,
          testEntryPointsChanged: false,
          dependencyFilesChanged: false,
        }}
      />,
    );
    expect(noChangedTestsHtml).toContain('data-scoped-to-task="false"');
    expect(noChangedTestsHtml).toContain(
      '<div class="m8-falsification-counts">1 falsified · 12 still passing · 0 errored · 0 missing</div>',
    );
    expect(noChangedTestsHtml).toContain("<summary>2 cases</summary>");
    expect(noChangedTestsHtml).not.toContain("m8-falsification-headline");
    expect(noChangedTestsHtml).not.toContain("m8-falsification-task-cases");
    expect(noChangedTestsHtml).not.toContain("m8-falsification-other-summary");

    // 3. Verdict explanations render visibly for each verdict
    const allVerdictsHtml = renderToStaticMarkup(
      <FalsificationEvidence
        falsification={{
          outcome: "completed",
          counts: { falsified: 1, unfalsified: 1, error: 1, missing: 1 },
          finishedAt: "2026-12-04T09:09:00.000Z",
          cases: [
            { file: "test/all.test.ts", name: "case falsified", verdict: "falsified" },
            { file: "test/all.test.ts", name: "case unfalsified", verdict: "unfalsified" },
            { file: "test/all.test.ts", name: "case missing", verdict: "missing" },
            { file: "test/all.test.ts", name: "case errored", verdict: "error" },
          ],
        }}
        changedFiles={["test/all.test.ts"]}
      />,
    );
    expect(allVerdictsHtml).toContain(STRINGS.checks.falsification.verdictExplanations.falsified);
    expect(allVerdictsHtml).toContain(STRINGS.checks.falsification.verdictExplanations.unfalsified);
    expect(allVerdictsHtml).toContain(STRINGS.checks.falsification.verdictExplanations.missing);
    expect(allVerdictsHtml).toContain(STRINGS.checks.falsification.verdictExplanations.error);

    // 4. Demo state renders task-28 (all new tests missing) on Ready card and TaskPanel Checks tab
    const ready28Entry = convRes.entries.find(
      entry =>
        entry.kind === "card" &&
        entry.card.kind === "task_ready" &&
        entry.card.workItemId === "task-28",
    );
    expect(ready28Entry).toBeDefined();
    if (ready28Entry && ready28Entry.kind === "card") {
      const readyCardHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={ready28Entry}
          workItemsById={workItemsById}
          taskDetailsByWorkItemId={new Map([["task-28", detail28]])}
          callbacks={noopCallbacks}
        />,
      );
      expect(readyCardHtml).toContain('data-scoped-to-task="true"');
      expect(readyCardHtml).toContain(
        "Your 4 tests: 4 missing on the control — their module does not exist without the change",
      );
      expect(readyCardHtml).toContain("formats zero bytes");
      expect(readyCardHtml).toContain("404 other tests unaffected");
      expect(readyCardHtml).toContain(STRINGS.checks.falsification.verdictExplanations.missing);
      expect(readyCardHtml).toContain('<details class="m8-falsification-cases">');
    }

    const panel28Html = renderToStaticMarkup(
      <TaskPanel
        workItem={detail28.workItem}
        detail={detail28}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={tasksRes.workItems}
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
    expect(panel28Html).toContain('data-scoped-to-task="true"');
    expect(panel28Html).toContain(
      "Your 4 tests: 4 missing on the control — their module does not exist without the change",
    );
    expect(panel28Html).toContain("404 other tests unaffected");
    expect(panel28Html).toContain("rejects negative byte sizes");
    expect(panel28Html).toContain('<details class="m8-falsification-cases">');
  });

  it("renders disconnected and restarted connection banners, marks Working tasks disconnected, and shows readable send failure with retry", () => {
    // Disconnected & restarted top-of-main-area banners
    expect(renderToStaticMarkup(<ConnectionBanner connectionStatus="Connected" />)).toBe("");
    expect(
      renderToStaticMarkup(<ConnectionBanner connectionStatus="Reconnecting" isDemoMode={true} />),
    ).toBe("");

    const reconnectingBanner = renderToStaticMarkup(
      <ConnectionBanner connectionStatus="Reconnecting" />,
    );
    expect(reconnectingBanner).toContain("Server not reachable — retrying…");
    expect(reconnectingBanner).toContain('data-connection-banner="reconnecting"');

    const restartedBanner = renderToStaticMarkup(
      <ConnectionBanner connectionStatus="Restarted" />,
    );
    expect(restartedBanner).toContain("Signed out. Open the link printed in the terminal.");
    expect(restartedBanner).toContain('data-connection-banner="restarted"');

    // Disconnected Sidebar & TaskPanel do not show stale Working state as live
    const workingTask = workItemSchema.parse({
      id: "task-live-1",
      projectId: "proj-1",
      number: 5,
      title: "Hold during restart",
      brief: "hold",
      profileId: "default:codex",
      branch: "ygg/task-live-1",
      targetBranch: "main",
      baseSha: "a".repeat(40),
      state: "working",
      dependsOn: [],
      featureIds: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T10:00:00.000Z",
      updatedAt: "2026-12-04T10:01:00.000Z",
    });
    const groups = groupWorkItemsForSidebar([workingTask]);

    const disconnectedSidebarHtml = renderToStaticMarkup(
      <Sidebar
        projects={[]}
        selectedProjectId="proj-1"
        taskGroups={groups}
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
        connectionStatus="Restarted"
        isDemoMode={false}
        files={[]}
      />,
    );
    expect(disconnectedSidebarHtml).toContain(STRINGS.shell.disconnectedWorkingGroup);
    expect(disconnectedSidebarHtml).toContain("Last known: Working");
    expect(disconnectedSidebarHtml).toContain('data-conn="restarted"');

    const disconnectedRailHtml = renderToStaticMarkup(
      <Sidebar
        projects={[]}
        selectedProjectId="proj-1"
        taskGroups={groups}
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
        connectionStatus="Restarted"
        isDemoMode={false}
        files={[]}
      />,
    );
    expect(disconnectedRailHtml).toContain(STRINGS.shell.disconnectedWorkingGroup);
    expect(disconnectedRailHtml).not.toContain('m8-rail-badge is-active');

    const disconnectedPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={workingTask}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[workingTask]}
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
        connectionStatus="Restarted"
        isDemoMode={false}
      />,
    );
    expect(disconnectedPanelHtml).toContain(STRINGS.shell.disconnectedLabel);
    expect(disconnectedPanelHtml).not.toContain(">Working<");

    // Readable send failure with Try again action (retryable) vs Restarted (no retry button)
    const retryableErrHtml = renderToStaticMarkup(
      <ComposerErrorBanner
        message={STRINGS.conversation.sendFailedUnreachable}
        canRetry={true}
        sending={false}
        onRetry={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(retryableErrHtml).toContain(STRINGS.conversation.sendFailedUnreachable);
    expect(retryableErrHtml).toContain(STRINGS.conversation.retrySend);
    expect(retryableErrHtml).not.toContain("Failed to fetch");

    const restartedErrHtml = renderToStaticMarkup(
      <ComposerErrorBanner
        message={STRINGS.conversation.sendFailedRestarted}
        canRetry={false}
        sending={false}
        onRetry={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(restartedErrHtml).toContain(STRINGS.conversation.sendFailedRestarted);
    expect(restartedErrHtml).not.toContain(STRINGS.conversation.retrySend);
  });

  it("keeps header actions reachable at 390px and wraps long approval option labels inside their card", () => {
    // Header & Board narrow-width layout and CSS wrapping/stacking rules
    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    const stylesCss = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");

    expect(isBoardHeaderCompact(342)).toBe(true); // 390px viewport - 48px icon rail
    expect(isBoardHeaderCompact(752)).toBe(true); // 800px viewport - 48px icon rail
    expect(isBoardHeaderCompact(1232)).toBe(false); // 1280px viewport - 48px icon rail
    expect(computeBoardAreas(342, "L0").stacked).toBe(true);
    expect(computeBoardAreas(342, "L0").railOverlaysMap).toBe(false);

    // MiddleHeader allows wrapping and renders mode tabs + Task panel button
    const headerHtml = renderToStaticMarkup(
      <MiddleHeader
        project={{ id: "p1", name: "yggdrasill", path: "/repo", addedAt: "2026-12-04T00:00:00Z" }}
        coordinator={{
          profileId: "default:codex",
          sessionId: "s1",
          status: "idle",
        }}
        coordinatorProfileName="Codex · default"
        mode="chat"
        onChangeMode={() => {}}
        onOpenCoordinatorSettings={() => {}}
        isDemoMode={false}
        rightPanelOpen={false}
        onToggleRightPanel={() => {}}
        canToggleRightPanel={true}
      />,
    );
    expect(headerHtml).toContain(STRINGS.shell.modes.conversation);
    expect(headerHtml).toContain(STRINGS.shell.modes.board);
    expect(headerHtml).toContain(STRINGS.shell.openTaskPanel);
    expect(headerHtml).toContain("m8-coordinator-pill-text");

    expect(shellCss).toMatch(/\.m8-middle-header\s*\{[^}]*flex-wrap:\s*wrap;/su);
    expect(shellCss).toMatch(/\.board-view\[data-compact-header="true"\]\s+\.board-header-actions[^{]*\{[^}]*flex-wrap:\s*wrap;/su);
    expect(shellCss).toMatch(/\.board-view\[data-stacked="true"\]\s+\.board-body\s*\{[^}]*flex-direction:\s*column;/su);
    expect(shellCss).toMatch(/\.board-view\[data-stacked="true"\]\s+\.board-rail-pane\s*\{[^}]*width:\s*100%/su);

    // Long approval option label renders fully in .approval-btn and CSS enforces wrapping inside card
    const longOptionLabel =
      "Yes, and don't ask again for commands that start with `rg -n -C 4 \"deriveCardActions|openTaskId\" apps/web/src/views/ConversationCardView.tsx apps/web/src/state/m8-cards.ts`";
    const approvalEntry = conversationEntrySchema.parse({
      id: "entry-ap-long",
      projectId: "proj-1",
      seq: 10,
      createdAt: "2026-12-04T10:00:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "sess-1",
        requestId: "req-long",
        title: "Run search command",
        options: [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "allow_always", name: longOptionLabel, kind: "allow_always" },
          { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
        ],
        resolution: null,
      },
    }) as ConversationCardEntry;

    const approvalHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={approvalEntry}
        workItemsById={new Map()}
        callbacks={noopCallbacks}
      />,
    );
    expect(approvalHtml).toContain("approval-btn");
    expect(approvalHtml).toContain("Yes, and don&#x27;t ask again for commands that start with");
    expect(stylesCss).toMatch(
      /\.approval-btn\s*\{[^}]*max-width:\s*100%;[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/su,
    );
  });

  it("groups History sessions accurately, shows one Verify 409 message, and omits self Open Task inside TaskPanel", () => {
    // 1. HistoryView separates M8 coordinator & Task worker sessions from Legacy sessions
    //    and does not label the coordinator's internal briefing as "user message"
    const coordSession = {
      id: "sess-coord",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Project coordinator",
      cwd: "/repo",
      status: "idle" as const,
      role: "coordinator",
      createdAt: "2026-12-04T10:00:00.000Z",
    };
    const workerSession = {
      id: "sess-worker-1",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "#1 Add clamp helper",
      cwd: "/repo/wt-1",
      status: "closed" as const,
      role: "task-worker",
      createdAt: "2026-12-04T10:01:00.000Z",
    };
    const coordEvents = [
      {
        kind: "user_message" as const,
        text: "You are this project's coordinator. Read repository files and use get_board for Board facts.\n\nThis is your briefing. Acknowledge it briefly.",
      },
    ];
    const historyHtml = renderToStaticMarkup(
      <HistoryView
        sessions={[
          deriveSessionViewModel(coordSession, coordEvents),
          deriveSessionViewModel(workerSession, []),
        ]}
        runs={[]}
        timelines={new Map([[coordSession.id, coordEvents]])}
        coordinatorSessionId={coordSession.id}
        workItemSessionIds={new Set([workerSession.id])}
      />,
    );
    expect(historyHtml).toContain("Coordinator &amp; Task sessions (2)");
    expect(historyHtml).toContain(`${STRINGS.settings.legacySessionsTitle} (0)`);
    expect(historyHtml).toContain(STRINGS.settings.noLegacySessions);
    expect(historyHtml).toContain(STRINGS.settings.historyEventSystemBriefing);
    expect(historyHtml).toContain('data-history-event-kind="system_briefing"');
    expect(historyHtml).not.toContain(">user message<");

    // 2. Single Verify 409 message in L2SampleRail (no duplicate .board-verify-note + .board-verify-error)
    const conflictSample = boardSampleSceneSchema.parse({
      version: 1,
      featureId: "server-auth",
      id: "auth-check",
      text: "Requests without token get 401",
      layer: { code: "fact", text: "Fact", borderStyle: "solid" },
      status: {
        code: "passed_unfalsified",
        text: "Passed (unfalsified)",
        symbol: "✓",
        borderStyle: "dashed",
      },
      reasons: [],
      boundBy: "apps/server/test/http.test.ts :: rejects missing token",
      failureMessage: null,
      source: { code: "not_found", text: "Source unavailable" },
      history: [],
      intents: [],
      verifyIntent: {
        code: "verify_sample",
        params: { featureId: "server-auth", sampleId: "auth-check" },
        enabled: false,
        disabledReason: "Board tests are already running",
      },
    });
    const l2ConflictVm = buildL2RailViewModel(conflictSample, null, undefined, {
      verifyError: "Board tests are already running.",
    });
    const l2ConflictHtml = renderToStaticMarkup(
      <L2SampleRail rail={l2ConflictVm} onDispatchIntent={() => {}} />,
    );
    expect(l2ConflictHtml).toContain('class="inline-error board-verify-error"');
    expect(l2ConflictHtml).toContain("Board tests are already running.");
    expect(l2ConflictHtml).not.toContain('class="board-verify-note"');

    // 3. No self "Open Task" button on task_created card inside the already-open TaskPanel
    const task1 = workItemSchema.parse({
      id: "task-1",
      projectId: "proj-1",
      number: 1,
      title: "Add clamp helper",
      brief: "Add clamp helper and unit tests",
      profileId: "default:codex",
      branch: "ygg/task-1",
      targetBranch: "main",
      baseSha: "a".repeat(40),
      state: "working",
      dependsOn: [],
      featureIds: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T10:00:00.000Z",
      updatedAt: "2026-12-04T10:01:00.000Z",
    });
    const taskCreatedCard = conversationEntrySchema.parse({
      id: "card-created-1",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-04T10:00:01.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-1",
        taskNumber: 1,
        title: "Add clamp helper",
        overlappingWorkItemIds: [],
      },
    }) as ConversationCardEntry;

    const workItemsById = new Map([[task1.id, task1]]);
    expect(deriveCardActions(taskCreatedCard, workItemsById)).toEqual({
      kind: "task_created",
      isSettled: false,
      canInspect: true,
    });
    expect(
      deriveCardActions(taskCreatedCard, workItemsById, { openTaskId: task1.id }),
    ).toEqual({
      kind: "task_created",
      isSettled: false,
      canInspect: false,
    });

    // In Conversation stream: Open Task button IS offered
    const conversationCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={taskCreatedCard}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(conversationCardHtml).toContain(STRINGS.cards.inspectTask);

    // Inside Task #1's already-open TaskPanel: Open Task button is NOT offered for Task #1
    const panelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={task1}
        detail={{
          revision: 1,
          workItem: task1,
          messages: [],
          cards: [taskCreatedCard],
          diff: null,
        }}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[task1]}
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
    expect(panelHtml).toContain("Add clamp helper");
    expect(panelHtml).not.toContain(`>${STRINGS.cards.inspectTask}<`);
  });

  it("renders a quiet Coordinator origin label on conversation cards without a Task and omits it on Task cards", () => {
    const task1 = workItemSchema.parse({
      id: "task-1",
      projectId: "records",
      number: 1,
      title: "Add clamp helper",
      brief: "Add clamp helper",
      profileId: "default:codex",
      sessionId: "sess-w1",
      branch: "ygg/task-1",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-07T04:00:00.000Z",
      updatedAt: "2026-12-07T04:00:00.000Z",
      state: "working",
    });
    const workItemsById = new Map([[task1.id, task1]]);

    const coordinatorQuestionCard = conversationEntrySchema.parse({
      id: "card-coord-q",
      projectId: "records",
      seq: 10,
      createdAt: "2026-12-07T04:01:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-coord",
        text: "Should we keep the legacy export?",
        resolution: null,
      },
    }) as ConversationCardEntry;

    const taskQuestionCard = conversationEntrySchema.parse({
      id: "card-task-q",
      projectId: "records",
      seq: 11,
      createdAt: "2026-12-07T04:02:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-w1",
        workItemId: "task-1",
        text: "Which rounding mode should clamp use?",
        resolution: null,
      },
    }) as ConversationCardEntry;

    const coordHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={coordinatorQuestionCard}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(coordHtml).toContain('data-card-origin="coordinator"');
    expect(coordHtml).toContain('class="m8-origin-label"');
    expect(coordHtml).toContain(">Coordinator<");
    expect(coordHtml).not.toContain('class="m8-task-chip"');

    const taskHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={taskQuestionCard}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(taskHtml).not.toContain('data-card-origin="coordinator"');
    expect(taskHtml).toContain('class="m8-task-chip"');
    expect(taskHtml).toContain(">#1<");

    setUiLocale("zh");
    try {
      const zhCoordHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={coordinatorQuestionCard}
          workItemsById={workItemsById}
          callbacks={noopCallbacks}
        />,
      );
      expect(zhCoordHtml).toContain('data-card-origin="coordinator"');
      expect(zhCoordHtml).toContain(">主 Agent<");
    } finally {
      setUiLocale("en");
    }
  });

  it("q1: preserves line breaks in conversation question text without HTML injection", () => {
    const multilineText =
      "Which option should we take?\nA) Keep <b>legacy</b> export\nB) Remove it\nC) Deprecate first";
    const entry = conversationEntrySchema.parse({
      id: "card-coord-multiline",
      projectId: "records",
      seq: 12,
      createdAt: "2026-12-07T04:05:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-coord",
        text: multilineText,
        resolution: null,
      },
    }) as ConversationCardEntry;

    const html = renderToStaticMarkup(
      <ConversationCardView
        entry={entry}
        workItemsById={new Map()}
        callbacks={noopCallbacks}
      />,
    );

    expect(html).toContain('class="m8-card-main-text m8-question-text"');
    expect(html).toContain(
      "Which option should we take?\nA) Keep &lt;b&gt;legacy&lt;/b&gt; export\nB) Remove it\nC) Deprecate first",
    );
    expect(html).not.toContain("<b>legacy</b>");

    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(shellCss).toMatch(/\.m8-question-text\s*\{[^}]*white-space:\s*pre-line;/su);
  });

  it("q3: shows Replaced by your message (EN/ZH) for cancelled coordinator questions while cancelled worker questions keep Cancelled", () => {
    const task1 = workItemSchema.parse({
      id: "task-1",
      projectId: "records",
      number: 1,
      title: "Add clamp helper",
      brief: "Add clamp helper",
      profileId: "default:codex",
      sessionId: "sess-w1",
      branch: "ygg/task-1",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-07T04:00:00.000Z",
      updatedAt: "2026-12-07T04:00:00.000Z",
      state: "working",
    });
    const workItemsById = new Map([[task1.id, task1]]);

    const cancelledCoordinatorEntry = conversationEntrySchema.parse({
      id: "card-coord-superseded",
      projectId: "records",
      seq: 20,
      createdAt: "2026-12-07T04:10:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-coord",
        text: "Should I open a new task?",
        resolution: {
          status: "cancelled",
          resolvedAt: "2026-12-07T04:11:00.000Z",
        },
      },
    }) as ConversationCardEntry;

    const cancelledWorkerEntry = conversationEntrySchema.parse({
      id: "card-worker-cancelled",
      projectId: "records",
      seq: 21,
      createdAt: "2026-12-07T04:12:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-w1",
        workItemId: "task-1",
        text: "Should I update the fixture?",
        resolution: {
          status: "cancelled",
          resolvedAt: "2026-12-07T04:13:00.000Z",
        },
      },
    }) as ConversationCardEntry;

    const answeredCoordinatorEntry = conversationEntrySchema.parse({
      id: "card-coord-answered",
      projectId: "records",
      seq: 22,
      createdAt: "2026-12-07T04:14:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-coord",
        text: "Proceed with option A?",
        resolution: {
          status: "answered",
          messageId: "msg-1",
          resolvedAt: "2026-12-07T04:15:00.000Z",
        },
      },
    }) as ConversationCardEntry;

    const coordCard = cancelledCoordinatorEntry.card as Extract<
      ConversationCardEntry["card"],
      { kind: "question" }
    >;
    const workerCard = cancelledWorkerEntry.card as Extract<
      ConversationCardEntry["card"],
      { kind: "question" }
    >;
    const answeredCard = answeredCoordinatorEntry.card as Extract<
      ConversationCardEntry["card"],
      { kind: "question" }
    >;

    expect(isSupersededCoordinatorQuestion(coordCard)).toBe(true);
    expect(isSupersededCoordinatorQuestion(workerCard)).toBe(false);
    expect(isSupersededCoordinatorQuestion(answeredCard)).toBe(false);

    setUiLocale("en");
    expect(getQuestionResolutionLabel(coordCard)).toBe("Replaced by your message");
    expect(getQuestionResolutionLabel(workerCard)).toBe("Cancelled");
    expect(getQuestionResolutionLabel(answeredCard)).toBe("Answered");

    const enCoordHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cancelledCoordinatorEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(enCoordHtml).toContain('data-question-resolution="superseded"');
    expect(enCoordHtml).toContain(">Replaced by your message<");
    expect(enCoordHtml).not.toContain(">Cancelled<");

    const enWorkerHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={cancelledWorkerEntry}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(enWorkerHtml).toContain('data-question-resolution="cancelled"');
    expect(enWorkerHtml).toContain(">Cancelled<");
    expect(enWorkerHtml).not.toContain("Replaced by your message");

    const enTaskPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={task1}
        detail={{
          revision: 1,
          workItem: task1,
          messages: [],
          cards: [cancelledWorkerEntry],
          diff: null,
        }}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[task1]}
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
    expect(enTaskPanelHtml).toContain('data-question-resolution="cancelled"');
    expect(enTaskPanelHtml).toContain(">Cancelled<");
    expect(enTaskPanelHtml).not.toContain("Replaced by your message");

    setUiLocale("zh");
    try {
      expect(getQuestionResolutionLabel(coordCard)).toBe("已由你的消息替代");
      expect(getQuestionResolutionLabel(workerCard)).toBe("已取消");
      expect(getQuestionResolutionLabel(answeredCard)).toBe("已回复");

      const zhCoordHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={cancelledCoordinatorEntry}
          workItemsById={workItemsById}
          callbacks={noopCallbacks}
        />,
      );
      expect(zhCoordHtml).toContain('data-question-resolution="superseded"');
      expect(zhCoordHtml).toContain(">已由你的消息替代<");
      expect(zhCoordHtml).not.toContain(">已取消<");

      const zhWorkerHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={cancelledWorkerEntry}
          workItemsById={workItemsById}
          callbacks={noopCallbacks}
        />,
      );
      expect(zhWorkerHtml).toContain('data-question-resolution="cancelled"');
      expect(zhWorkerHtml).toContain(">已取消<");
      expect(zhWorkerHtml).not.toContain("已由你的消息替代");
    } finally {
      setUiLocale("en");
    }
  });

  it("q4 (SC2): a coordinator question card in the conversation still follows the UI locale", () => {
    const questionEntry = conversationEntrySchema.parse({
      id: "entry-coord-q-locale",
      projectId: "proj-1",
      seq: 201,
      createdAt: "2026-12-07T02:00:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "sess-coord",
        text: "Should we keep the legacy CSV column names?",
        resolution: null,
      },
    }) as ConversationCardEntry;

    setUiLocale("en");
    const enHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={questionEntry}
        workItemsById={new Map()}
        callbacks={noopCallbacks}
      />,
    );
    expect(enHtml).toContain('data-card-origin="coordinator">Coordinator<');
    expect(enHtml).toContain('placeholder="Type your answer…"');
    expect(enHtml).toContain(">Answer<");
    expect(enHtml).not.toContain(">协调者<");
    expect(enHtml).not.toContain(">主 Agent<");
    expect(enHtml).not.toContain(">回复<");

    setUiLocale("zh");
    try {
      const zhHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={questionEntry}
          workItemsById={new Map()}
          callbacks={noopCallbacks}
        />,
      );
      expect(zhHtml).toContain('data-card-origin="coordinator">主 Agent<');
      expect(zhHtml).toContain('placeholder="输入你的回复…"');
      expect(zhHtml).toContain(">回复<");
      expect(zhHtml).not.toContain(">协调者<");
      expect(zhHtml).not.toContain(">Answer<");
      expect(zhHtml).not.toContain('placeholder="Type your answer…"');
    } finally {
      setUiLocale("en");
    }
  });

  it("q6 (SC3): closed and interrupted restart coordinators render localized not-running status and next-message hint without raw English detail in ZH, keep composer enabled, and leave idle/running/error unchanged", () => {
    const restartDetail =
      "The coordinator is not running. Your next message starts a new session.";
    const project = {
      id: "proj-1",
      name: "yggdrasill",
      path: "/repo",
      addedAt: "2026-12-07T00:00:00.000Z",
    };

    const renderHeader = (coordinator: {
      profileId: string;
      sessionId: string | null;
      status: "idle" | "running" | "closed" | "interrupted" | "error";
      detail?: string;
      quotaError?: { model: string; hint: string; code?: "choose_another_model" };
    }) =>
      renderToStaticMarkup(
        <MiddleHeader
          project={project}
          coordinator={coordinator}
          coordinatorProfileName="Claude Code · default"
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={true}
        />,
      );

    const renderConversation = (coordinator: {
      profileId: string;
      sessionId: string | null;
      status: "idle" | "running" | "closed" | "interrupted" | "error";
      detail?: string;
      quotaError?: { model: string; hint: string; code?: "choose_another_model" };
    }) =>
      renderToStaticMarkup(
        <ConversationView
          conversation={{ projectId: project.id, coordinator }}
          entries={[]}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          profiles={[]}
          agents={[]}
          composerAnchors={[]}
          coordinatorBusy={false}
          coordinatorError={null}
          onSelectCoordinator={async () => {}}
          onOpenAgentSettings={() => {}}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {
            throw new Error("unused");
          }}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCallbacks}
        />,
      );

    const closedCoordinator = {
      profileId: "default:claude",
      sessionId: "sess-closed-1",
      status: "closed" as const,
      detail: restartDetail,
    };
    const interruptedCoordinator = {
      profileId: "default:claude",
      sessionId: "sess-int-1",
      status: "interrupted" as const,
      detail: restartDetail,
    };
    const idleCoordinator = {
      profileId: "default:claude",
      sessionId: "sess-idle-1",
      status: "idle" as const,
    };
    const runningCoordinator = {
      profileId: "default:claude",
      sessionId: "sess-run-1",
      status: "running" as const,
    };
    const errorCoordinator = {
      profileId: "default:claude",
      sessionId: "sess-err-1",
      status: "error" as const,
      detail: "Quota exhausted",
      quotaError: {
        model: "claude-opus-5-5",
        hint: "Choose another model in the profile",
        code: "choose_another_model" as const,
      },
    };

    // Pure helper checks
    expect(describeCoordinatorInactiveState(idleCoordinator, "en")).toBeNull();
    expect(describeCoordinatorInactiveState(runningCoordinator, "en")).toBeNull();
    expect(describeCoordinatorInactiveState(errorCoordinator, "en")).toBeNull();
    expect(describeCoordinatorInactiveState(closedCoordinator, "en")).toMatchObject({
      status: "closed",
      tone: "muted",
      headerStatus: "Not running",
      conversationNotice: "Your next message starts the coordinator.",
    });
    expect(describeCoordinatorInactiveState(closedCoordinator, "zh")).toMatchObject({
      status: "closed",
      tone: "muted",
      headerStatus: "未运行",
      conversationNotice: "下一条消息会启动主 Agent。",
    });
    expect(describeCoordinatorInactiveState(interruptedCoordinator, "en")).toMatchObject({
      status: "interrupted",
      tone: "warning",
      headerStatus: "Not running",
    });
    expect(describeCoordinatorInactiveState(interruptedCoordinator, "zh")).toMatchObject({
      status: "interrupted",
      tone: "warning",
      headerStatus: "未运行",
    });

    // EN renders
    setUiLocale("en");
    const enClosedHeader = renderHeader(closedCoordinator);
    const enClosedConv = renderConversation(closedCoordinator);
    expect(enClosedHeader).toContain('data-coordinator-status="closed"');
    expect(enClosedHeader).toContain('data-tone="muted"');
    expect(enClosedHeader).not.toContain('data-tone="positive"');
    expect(enClosedHeader).toContain(">Not running<");
    expect(enClosedConv).toContain("m8-coordinator-inactive-note");
    expect(enClosedConv).toContain("Your next message starts the coordinator.");
    expect(enClosedConv).toMatch(/<textarea[^>]*class="prompt-input"/u);
    expect(enClosedConv).not.toMatch(/<textarea[^>]*disabled/u);

    const enInterruptedHeader = renderHeader(interruptedCoordinator);
    const enInterruptedConv = renderConversation(interruptedCoordinator);
    expect(enInterruptedHeader).toContain('data-coordinator-status="interrupted"');
    expect(enInterruptedHeader).toContain('data-tone="warning"');
    expect(enInterruptedHeader).toContain(">Not running<");
    expect(enInterruptedConv).toContain("m8-coordinator-inactive-note");
    expect(enInterruptedConv).toContain("Your next message starts the coordinator.");
    expect(enInterruptedConv).not.toMatch(/<textarea[^>]*disabled/u);

    // idle / running / error renders unchanged
    const enIdleHeader = renderHeader(idleCoordinator);
    const enIdleConv = renderConversation(idleCoordinator);
    expect(enIdleHeader).toContain('data-tone="positive"');
    expect(enIdleHeader).not.toContain("m8-coordinator-pill-status");
    expect(enIdleHeader).not.toContain("Not running");
    expect(enIdleConv).not.toContain("m8-coordinator-inactive-note");

    const enRunningHeader = renderHeader(runningCoordinator);
    const enRunningConv = renderConversation(runningCoordinator);
    expect(enRunningHeader).toContain('data-tone="active"');
    expect(enRunningHeader).not.toContain("m8-coordinator-pill-status");
    expect(enRunningHeader).not.toContain("Not running");
    expect(enRunningConv).not.toContain("m8-coordinator-inactive-note");

    const enErrorHeader = renderHeader(errorCoordinator);
    const enErrorConv = renderConversation(errorCoordinator);
    expect(enErrorHeader).toContain('data-tone="danger"');
    expect(enErrorHeader).toContain(">Error</span>");
    expect(enErrorConv).toContain("m8-quota-error-banner");
    expect(enErrorConv).not.toContain("m8-coordinator-inactive-note");

    // ZH renders: localized not-running status & next-message line, composer enabled, NO raw English detail
    setUiLocale("zh");
    try {
      const zhClosedHeader = renderHeader(closedCoordinator);
      const zhClosedConv = renderConversation(closedCoordinator);
      expect(zhClosedHeader).toContain('data-coordinator-status="closed"');
      expect(zhClosedHeader).toContain('data-tone="muted"');
      expect(zhClosedHeader).not.toContain('data-tone="positive"');
      expect(zhClosedHeader).toContain(">未运行<");
      expect(zhClosedHeader).not.toContain(restartDetail);
      expect(zhClosedHeader).not.toContain("The coordinator is not running");
      expect(zhClosedConv).toContain("m8-coordinator-inactive-note");
      expect(zhClosedConv).toContain("下一条消息会启动主 Agent。");
      expect(zhClosedConv).not.toContain(restartDetail);
      expect(zhClosedConv).not.toContain("The coordinator is not running");
      expect(zhClosedConv).toMatch(/<textarea[^>]*class="prompt-input"/u);
      expect(zhClosedConv).not.toMatch(/<textarea[^>]*disabled/u);

      const zhInterruptedHeader = renderHeader(interruptedCoordinator);
      const zhInterruptedConv = renderConversation(interruptedCoordinator);
      expect(zhInterruptedHeader).toContain('data-tone="warning"');
      expect(zhInterruptedHeader).toContain(">未运行<");
      expect(zhInterruptedHeader).not.toContain(restartDetail);
      expect(zhInterruptedConv).toContain("m8-coordinator-inactive-note");
      expect(zhInterruptedConv).toContain("下一条消息会启动主 Agent。");
      expect(zhInterruptedConv).not.toContain(restartDetail);
      expect(zhInterruptedConv).not.toMatch(/<textarea[^>]*disabled/u);

      const zhIdleHeader = renderHeader(idleCoordinator);
      const zhIdleConv = renderConversation(idleCoordinator);
      expect(zhIdleHeader).toContain('data-tone="positive"');
      expect(zhIdleHeader).not.toContain("未运行");
      expect(zhIdleConv).not.toContain("m8-coordinator-inactive-note");
    } finally {
      setUiLocale("en");
    }
  });
});
