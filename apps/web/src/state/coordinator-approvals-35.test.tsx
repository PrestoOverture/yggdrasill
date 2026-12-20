import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentEvent,
  BoardM8Decision,
  BoardScene,
  ConversationCardEntry,
  FalsificationSummary,
  PendingDecisionEntry,
  SessionInfo,
  WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { BoardM8DecisionCard, type BoardM8DispatchFn } from "../views/BoardM8Cards.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ApprovalDecisionPanel } from "../views/M8DecisionControls.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { jumpToApprovalCard } from "../views/approval-jump.js";
import {
  isApprovalJumpReady,
  l1RailContainsDecision,
  planApprovalNavigation,
} from "./approval-navigation.js";
import {
  buildL0AttentionEntries,
  dispatchBoardM8Intent,
  executeBoardDecisionOptionClick,
  executeBoardDecisionReviewTaskClick,
  type BoardM8IntentHandlers,
} from "./board-m8.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { buildFalsificationViewModel } from "./m8-checks.js";
import { buildDecisionsTrayViewModel, deriveTaskRowViewModel } from "./m8-legibility.js";
import { getWorkItemEffectiveMode, getWorkItemStatusMeta } from "./m8-tasks.js";
import {
  classifyEffectiveModeId,
  deriveSessionViewModel,
  formatModeNote,
  formatStatusDetailWithModeNote,
} from "./viewModels.js";

const CARD_ID = "approval-review-24";
const PURPOSE = "Re-run Task #24's tests in a separate worktree before finishing its review";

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

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
}

async function loadDemo() {
  const runtime = createM8StubRuntime();
  const sceneResult = await runtime.api.getBoardScene("records");
  if (sceneResult.status !== "ok") throw new Error("demo scene missing");
  const { workItems } = await runtime.m8.listWorkItems("records");
  return { runtime, scene: sceneResult.scene as BoardScene, workItems };
}

function coordinatorDecision(scene: BoardScene) {
  const decision = scene.m8!.decisions.find(d => d.cardId === CARD_ID);
  if (!decision || decision.kind !== "approval") throw new Error("coordinator approval missing");
  return decision;
}

afterEach(() => {
  setUiLocale("en");
});

describe("35.2 SC1: coordinator approvals in the Board attention rail", () => {
  test("the demo approval renders with Coordinator origin, purpose, checkout warning, options and the review line (EN + ZH)", async () => {
    const { scene } = await loadDemo();
    const decision = coordinatorDecision(scene);
    expect(decision.task).toBeUndefined();
    expect(decision.purpose).toBe(PURPOSE);
    expect(decision.touchesCheckout).toBe(true);
    expect(decision.reviewTask?.number).toBe(24);

    const entries = buildL0AttentionEntries(scene, "en");
    expect(entries.some(e => e.kind === "decision" && e.decision.cardId === CARD_ID)).toBe(true);

    const html = renderToStaticMarkup(
      <L0AttentionRail rail={buildL0RailViewModel(scene)} onDispatchIntent={() => {}} />,
    );
    const card = html.slice(html.indexOf(`data-card-id="${CARD_ID}"`));
    const cardHtml = card.slice(0, card.indexOf("</article>"));
    const text = visibleText(cardHtml);
    expect(cardHtml).toContain('data-card-origin="coordinator"');
    expect(text).toContain(STRINGS_EN.board.m8.titles.coordinator);
    expect(text).toContain(PURPOSE);
    expect(text).toContain(STRINGS_EN.approvalContext.touchesCheckout);
    expect(text).toContain("Review of #24 is waiting for this approval");
    expect(cardHtml).toContain('data-review-task="task-24"');
    expect(text).toContain("Allow once");
    expect(text).toContain("Reject once");
    // The purpose sits above the command.
    expect(cardHtml.indexOf("data-approval-purpose")).toBeLessThan(cardHtml.indexOf("m8-approval-command-pre"));
    // "Don't ask again" keeps its existing secondary + confirm rule: it is never a primary inline button.
    expect(cardHtml).not.toMatch(/btn-primary[^>]*>[^<]*Always allow/);

    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <L0AttentionRail rail={buildL0RailViewModel(scene)} onDispatchIntent={() => {}} />,
    );
    const zhCard = zhHtml.slice(zhHtml.indexOf(`data-card-id="${CARD_ID}"`));
    const zhText = visibleText(zhCard.slice(0, zhCard.indexOf("</article>")));
    expect(zhText).toContain(STRINGS_ZH.board.m8.titles.coordinator);
    expect(zhText).toContain(STRINGS_ZH.approvalContext.touchesCheckout);
    expect(zhText).toContain("#24 的审查正在等这项审批");
    expect(zhText).not.toContain("批准");
    expect(zhText).toContain("允许一次");
  });

  test("clicking an option sends the existing resolve_approval intent; the review line opens the Task", async () => {
    const { scene } = await loadDemo();
    const decision = coordinatorDecision(scene);
    const sent: unknown[] = [];
    const dispatch: BoardM8DispatchFn = async ({ intent }) => {
      sent.push(intent);
      return { ok: true, kind: "resolved" };
    };

    const optionRes = await executeBoardDecisionOptionClick({
      decision,
      optionId: "allow",
      disabled: false,
      dispatch,
    });
    expect(optionRes).toEqual({ dispatched: true, error: null });
    expect(sent[0]).toEqual(decision.options.find(o => o.optionId === "allow")!.intent);
    expect(sent[0]).toMatchObject({ code: "resolve_approval", params: { cardId: CARD_ID, optionId: "allow" } });

    const reviewRes = await executeBoardDecisionReviewTaskClick({
      decision,
      disabled: false,
      dispatch,
    });
    expect(reviewRes).toEqual({ dispatched: true, error: null });
    expect(sent[1]).toEqual(decision.reviewTask!.openIntent);

    // Guard rails: disabled or unknown option does not dispatch; dispatch error surfaces cleanly.
    expect(
      await executeBoardDecisionOptionClick({ decision, optionId: "allow", disabled: true, dispatch }),
    ).toEqual({ dispatched: false, error: null });
    expect(
      await executeBoardDecisionOptionClick({ decision, optionId: "missing", disabled: false, dispatch }),
    ).toEqual({ dispatched: false, error: null });
    expect(
      await executeBoardDecisionReviewTaskClick({ decision, disabled: true, dispatch }),
    ).toEqual({ dispatched: false, error: null });
    expect(
      await executeBoardDecisionOptionClick({
        decision,
        optionId: "allow",
        dispatch: async () => ({ ok: false, error: "Card already resolved" }),
      }),
    ).toEqual({ dispatched: true, error: "Card already resolved" });
    expect(sent).toHaveLength(2);
  });

  test("the intent resolves the card through the existing endpoint and clears the blocked review in the demo", async () => {
    const { runtime, scene } = await loadDemo();
    const decision = coordinatorDecision(scene);
    const calls: unknown[][] = [];
    const handlers = {
      resolveApproval: async (...args: unknown[]) => {
        calls.push(args);
        await runtime.m8.resolveApprovalCard(args[0] as string, args[1] as string, { optionId: args[2] as string });
      },
    } as unknown as BoardM8IntentHandlers;
    const res = await dispatchBoardM8Intent({
      projectId: "records",
      intent: decision.options.find(o => o.optionId === "allow")!.intent,
      handlers,
    });
    expect(res).toEqual({ ok: true, kind: "resolved" });
    expect(calls).toEqual([["records", CARD_ID, "allow"]]);
    const { workItems } = await runtime.m8.listWorkItems("records");
    const task24 = workItems.find(item => item.id === "task-24")!;
    expect(task24.state).toBe("reviewing");
    expect("blockedBy" in task24).toBe(false);
    const after = await runtime.api.getBoardScene("records");
    if (after.status !== "ok") throw new Error("scene");
    expect(after.scene.m8!.decisions.some(d => d.cardId === CARD_ID)).toBe(false);
  });

  test("without reviewTask there is no review line", () => {
    const decision: BoardM8Decision = {
      cardId: "plain",
      featureIds: [],
      text: "Coordinator · ls",
      kind: "approval",
      title: "ls",
      options: [
        {
          optionId: "allow",
          name: "Allow once",
          kind: "allow_once",
          intent: { code: "resolve_approval", params: { cardId: "plain", optionId: "allow" }, enabled: true, disabledReason: null },
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={decision}
        features={[]}
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onDispatchM8={async () => ({ ok: true, kind: "resolved" })}
      />,
    );
    expect(html).not.toContain("board-m8-review-task-line");
    expect(html).not.toContain("m8-approval-context");
    expect(html).toContain('data-card-origin="coordinator"');
  });
});

describe("35.2 SC2: a Reviewing Task blocked by a coordinator approval says so", () => {
  test("row, Task panel header and Board rail item read the waiting text and link to the card (EN + ZH)", async () => {
    const { scene, workItems } = await loadDemo();
    const task24 = workItems.find(item => item.id === "task-24")!;
    expect(task24.state === "reviewing" && task24.blockedBy).toEqual({ kind: "coordinator_approval", cardId: CARD_ID });

    for (const [locale, strings] of [["en", STRINGS_EN], ["zh", STRINGS_ZH]] as const) {
      setUiLocale(locale);
      const waiting = strings.approvalContext.reviewWaitingForApproval;

      const row = deriveTaskRowViewModel({
        workItemId: task24.id,
        taskNumber: task24.number,
        item: task24,
        lifecycleCards: [],
        strings,
      });
      expect(row.statusLabel).toBe(waiting);
      expect(row.tone).toBe("needs_you");
      expect(row.reviewBlockedByCardId).toBe(CARD_ID);
      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={task24}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(visibleText(rowHtml)).toContain(waiting);
      expect(rowHtml).toContain(`data-review-blocked-by="${CARD_ID}"`);

      expect(getWorkItemStatusMeta(task24).label).toBe(waiting);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task24}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
      const header = panelHtml.slice(0, panelHtml.indexOf("</header>"));
      expect(visibleText(header)).toContain(waiting);
      expect(header).toContain(`data-review-blocked-by="${CARD_ID}"`);

      const l1 = buildL1RailViewModel(scene, "lookup")!;
      const working = l1.workingTasks.find(entry => entry.task.workItemId === "task-24")!;
      expect(working.blockedBy).toEqual({ kind: "coordinator_approval", cardId: CARD_ID });
      expect(working.executing).toBe(false);
      const l1Html = renderToStaticMarkup(
        <L1FeatureRail rail={l1} mutationBusy={false} onDispatchIntent={() => {}} onJumpToSession={() => {}} />,
      );
      expect(l1Html).toContain(`data-review-blocked-by="${CARD_ID}"`);
      expect(visibleText(l1Html)).toContain(waiting);
    }
  });

  test("without blockedBy the Reviewing Task is unchanged", async () => {
    const { workItems } = await loadDemo();
    const task24 = workItems.find(item => item.id === "task-24")! as Extract<WorkItem, { state: "reviewing" }>;
    const { blockedBy: _blockedBy, ...plain } = task24;
    const row = deriveTaskRowViewModel({
      workItemId: plain.id,
      taskNumber: plain.number,
      item: plain,
      lifecycleCards: [],
      strings: STRINGS_EN,
    });
    expect(row.statusLabel).toBe(STRINGS_EN.legibility.states.reviewing);
    expect(row.reviewBlockedByCardId).toBeNull();
    expect(getWorkItemStatusMeta(plain).label).toBe(STRINGS_EN.task.status.reviewing);
    const rowHtml = renderToStaticMarkup(
      <ConversationTaskRow
        row={row}
        workItem={plain}
        disconnected={false}
        landBusy={false}
        landConfirmation={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
      />,
    );
    expect(rowHtml).not.toContain("data-review-blocked-by");
    expect(rowHtml).not.toContain(STRINGS_EN.approvalContext.reviewWaitingForApproval);
  });
});

describe("35.2 SC3: purpose line and checkout warning on approval cards", () => {
  const baseCard: ConversationCardEntry = {
    id: "card-purpose",
    projectId: "records",
    seq: 1,
    createdAt: "2026-12-19T00:00:00.000Z",
    kind: "card",
    card: {
      kind: "approval",
      sessionId: "coordinator-1",
      requestId: "req-1",
      title: "git worktree add ../tmp ygg/task-1",
      purpose: "Check out Task #1 to run its tests",
      touchesCheckout: true,
      toolKind: "execute",
      options: [
        { optionId: "allow", name: "Allow once", kind: "allow_once" },
        { optionId: "deny", name: "Reject once", kind: "reject_once" },
      ],
      resolution: null,
    },
  };
  const plainCard: ConversationCardEntry = {
    ...baseCard,
    id: "card-plain",
    card: { ...(baseCard.card as Extract<ConversationCardEntry["card"], { kind: "approval" }>), purpose: undefined, touchesCheckout: undefined },
  };

  function renderAll(entry: ConversationCardEntry) {
    const tray = buildDecisionsTrayViewModel({ pendingDecisions: [entry as PendingDecisionEntry], workItems: [] });
    return {
      tray: renderToStaticMarkup(
        <PendingDecisionsTray tray={tray} disconnected={false} onResolveApproval={async () => {}} onAnswerQuestion={async () => {}} />,
      ),
      conversation: renderToStaticMarkup(
        <ConversationCardView entry={entry} workItemsById={new Map()} callbacks={noopCallbacks} />,
      ),
    };
  }

  test("tray and conversation cards show the purpose above the command and the warning (EN + ZH)", () => {
    for (const [locale, strings] of [["en", STRINGS_EN], ["zh", STRINGS_ZH]] as const) {
      setUiLocale(locale);
      for (const html of Object.values(renderAll(baseCard))) {
        expect(html).toContain("Check out Task #1 to run its tests");
        expect(html).toContain(strings.approvalContext.touchesCheckout);
        expect(html.indexOf("data-approval-purpose")).toBeLessThan(html.indexOf("m8-approval-command-pre"));
      }
    }
  });

  test("the Task panel's approval card shows them too", async () => {
    const { runtime, workItems } = await loadDemo();
    const task = workItems.find(item => item.id === "task-3")!;
    const taskCard: ConversationCardEntry = {
      ...baseCard,
      id: "card-task-purpose",
      card: { ...(baseCard.card as Extract<ConversationCardEntry["card"], { kind: "approval" }>), workItemId: task.id, sessionId: "worker-3" },
    };
    const detail = await runtime.m8.getWorkItemDetail("records", task.id);
    const html = renderToStaticMarkup(
      <TaskPanel
        workItem={task}
        detail={{ ...detail, cards: [taskCard] }}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={workItems}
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
    expect(html).toContain("Check out Task #1 to run its tests");
    expect(html).toContain(STRINGS_EN.approvalContext.touchesCheckout);
  });

  test("nothing extra without the fields, or when the purpose only repeats the command", () => {
    for (const html of Object.values(renderAll(plainCard))) {
      expect(html).not.toContain("m8-approval-context");
      expect(html).not.toContain(STRINGS_EN.approvalContext.touchesCheckout);
    }
    const repeated = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText="bun test"
        purpose="  bun   test "
        options={[{ optionId: "allow", name: "Allow once", kind: "allow_once" }]}
        busy={false}
        onSelectOption={() => {}}
      />,
    );
    expect(repeated).not.toContain("m8-approval-context");
  });
});

describe("35.2 SC4: coded notices are localized with an English fallback", () => {
  const session: SessionInfo = {
    id: "worker-1",
    projectId: "records",
    profileId: "default:claude",
    agentId: "claude",
    title: "Worker",
    cwd: "/tmp",
    status: "idle",
    createdAt: "2026-12-19T00:00:00.000Z",
  };
  const modeEvent: AgentEvent = {
    kind: "status",
    status: "idle",
    detail: 'Effective agent mode is "bypassPermissions".',
    modeNote: { code: "effective_mode", mode: "bypassPermissions" },
  };

  test("ZH mode note on the thread status line and session detail, including default STRINGS proxy and compound notices", () => {
    expect(formatModeNote(modeEvent.kind === "status" ? modeEvent.modeNote : undefined, STRINGS_ZH)).toBe(
      "有效模式：自主（bypassPermissions）",
    );
    expect(formatModeNote({ code: "effective_mode", mode: "default" }, STRINGS_EN)).toBe("Effective mode: Ask (default)");
    expect(formatModeNote({ code: "effective_mode", mode: "custom-mode" }, STRINGS_ZH)).toBe("有效模式：custom-mode");

    // Default STRINGS proxy in ZH must still emit fullwidth parentheses (never ASCII parens).
    setUiLocale("zh");
    expect(formatModeNote({ code: "effective_mode", mode: "bypassPermissions" })).toBe(
      "有效模式：自主（bypassPermissions）",
    );
    expect(formatModeNote({ code: "effective_mode", mode: "bypassPermissions" }, STRINGS)).toBe(
      "有效模式：自主（bypassPermissions）",
    );
    expect(formatModeNote({ code: "effective_mode", mode: "default" }, STRINGS)).toBe(
      "有效模式：询问（default）",
    );

    const vm = deriveSessionViewModel(session, [modeEvent]);
    const notice = vm.items.find(item => item.kind === "status_notice");
    expect(notice && notice.kind === "status_notice" ? notice.detail : null).toBe("有效模式：自主（bypassPermissions）");
    expect(vm.statusDetail).toBe("有效模式：自主（bypassPermissions）");

    // Compound context-loss + mode note keeps both parts in ZH and EN.
    const compoundEvent: AgentEvent = {
      kind: "status",
      status: "idle",
      detail: 'Context could not be restored. Effective agent mode is "bypassPermissions".',
      modeNote: { code: "effective_mode", mode: "bypassPermissions" },
    };
    const zhCompoundVm = deriveSessionViewModel(session, [compoundEvent]);
    const zhCompoundNotice = zhCompoundVm.items.find(item => item.kind === "status_notice");
    expect(zhCompoundNotice && zhCompoundNotice.kind === "status_notice" ? zhCompoundNotice.detail : null).toBe(
      "Context could not be restored. 有效模式：自主（bypassPermissions）",
    );
    expect(zhCompoundVm.statusDetail).toBe(
      "Context could not be restored. 有效模式：自主（bypassPermissions）",
    );

    setUiLocale("en");
    const enCompoundVm = deriveSessionViewModel(session, [compoundEvent]);
    const enCompoundNotice = enCompoundVm.items.find(item => item.kind === "status_notice");
    expect(enCompoundNotice && enCompoundNotice.kind === "status_notice" ? enCompoundNotice.detail : null).toBe(
      "Context could not be restored. Effective mode: Autonomous (bypassPermissions)",
    );
    expect(enCompoundVm.statusDetail).toBe(
      "Context could not be restored. Effective mode: Autonomous (bypassPermissions)",
    );
    expect(
      formatStatusDetailWithModeNote(
        'context not restored. Effective agent mode is "default".',
        { code: "effective_mode", mode: "default" },
        STRINGS_ZH,
      ),
    ).toBe("context not restored. 有效模式：询问（default）");

    // Shared mode-ID map matches Task effectiveMode classification.
    for (const [id, expected] of [
      ["bypassPermissions", "autonomous"],
      ["agent-full-access", "autonomous"],
      ["default", "ask"],
      ["workspace-write", "ask"],
      ["read-only", "ask"],
      ["plan", "ask"],
      ["custom-mode", null],
    ] as const) {
      expect(classifyEffectiveModeId(id)).toBe(expected);
      const modeMeta = getWorkItemEffectiveMode({
        effectiveMode: { id, name: id },
      } as unknown as WorkItem);
      expect(modeMeta?.autonomy ?? null).toBe(expected);
    }
  });

  test("an unknown code keeps the server's English detail", () => {
    setUiLocale("zh");
    const unknown = { ...modeEvent, modeNote: { code: "something_new", mode: "x" } } as unknown as AgentEvent;
    const vm = deriveSessionViewModel(session, [unknown]);
    const notice = vm.items.find(item => item.kind === "status_notice");
    expect(notice && notice.kind === "status_notice" ? notice.detail : null).toBe('Effective agent mode is "bypassPermissions".');
  });

  test("falsification skip is localized by reasonCode; otherwise the reason stays as written", () => {
    const skipped: FalsificationSummary = {
      outcome: "skipped",
      reason: "Automatic falsification is disabled",
      reasonCode: "auto_falsify_disabled",
      counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
      finishedAt: "2026-12-19T00:00:00.000Z",
      cases: [],
    };
    setUiLocale("zh");
    expect(buildFalsificationViewModel(skipped)?.reason).toBe("自动证伪检查已关闭");
    setUiLocale("en");
    expect(buildFalsificationViewModel(skipped)?.reason).toBe("Automatic falsification is disabled");
    setUiLocale("zh");
    const { reasonCode: _code, ...uncoded } = skipped;
    expect(buildFalsificationViewModel({ ...uncoded, reason: "Some other reason" })?.reason).toBe("Some other reason");
  });
});

describe("35.2 review fixes: approval navigation planner and DOM jump helper", () => {
  test("Board planner covers L0, L1 (with/without card), L2 (with/without card), branch, and open Task panel", async () => {
    const { scene } = await loadDemo();
    // In demo, `lookup` L1 rail contains approval-review-24; another feature (e.g. `export-csv` or non-matching) does not.
    expect(l1RailContainsDecision(scene, "lookup", CARD_ID)).toBe(true);
    const otherFeature = scene.rail.features.find(
      f => f.featureId !== "lookup" && !l1RailContainsDecision(scene, f.featureId, CARD_ID),
    );
    expect(otherFeature).toBeDefined();

    // Board L0 + open Task panel: closes Task panel, stays at L0.
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        boardNav: { level: "L0" },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: null,
      expandTray: false,
      focusCardId: CARD_ID,
    });

    // Board L1 on feature containing card + open Task panel: closes Task panel, stays at L1.
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        boardNav: { level: "L1", featureId: "lookup" },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: null,
      expandTray: false,
      focusCardId: CARD_ID,
    });

    // Board L1 on feature WITHOUT card: zooms out to L0 (where every decision appears).
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: false,
        rightPanelIsDrawer: false,
        boardNav: { level: "L1", featureId: otherFeature!.featureId },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: false,
      boardTargetNav: { level: "L0" },
      expandTray: false,
      focusCardId: CARD_ID,
    });

    // Board L2 on feature containing card + open Task panel: closes panel and zooms to L1 for that feature.
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        boardNav: { level: "L2", featureId: "lookup", sampleId: "exact" },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: { level: "L1", featureId: "lookup" },
      expandTray: false,
      focusCardId: CARD_ID,
    });

    // Board L2 on feature WITHOUT card: zooms out to L0.
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        boardNav: { level: "L2", featureId: otherFeature!.featureId, sampleId: "s1" },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: { level: "L0" },
      expandTray: false,
      focusCardId: CARD_ID,
    });

    // Board branch rail: zooms out to L0.
    expect(
      planApprovalNavigation({
        mode: "board",
        cardId: CARD_ID,
        rightPanelOpen: false,
        rightPanelIsDrawer: false,
        boardNav: { level: "branch", branchId: "records" },
        boardScene: scene,
      }),
    ).toEqual({
      closeRightPanel: false,
      boardTargetNav: { level: "L0" },
      expandTray: false,
      focusCardId: CARD_ID,
    });
  });

  test("Chat planner expands collapsed tray and closes narrow drawer while keeping wide docked panel", async () => {
    const { runtime, workItems } = await loadDemo();
    const { entries } = await runtime.m8.getConversation("records");
    const pending = entries.filter(
      (e): e is PendingDecisionEntry =>
        e.kind === "card" &&
        ((e.card.kind === "approval" && e.card.resolution === null) ||
          (e.card.kind === "question" && e.card.resolution === null)),
    );
    const tray = buildDecisionsTrayViewModel({ pendingDecisions: pending, workItems });
    expect(tray.primary).not.toBeNull();
    expect(tray.rest.some(item => item.entry.id === CARD_ID)).toBe(true);

    // Wide Chat with collapsed tray: expands tray, keeps docked right panel open.
    expect(
      planApprovalNavigation({
        mode: "chat",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        tray,
      }),
    ).toEqual({
      closeRightPanel: false,
      boardTargetNav: null,
      expandTray: true,
      focusCardId: CARD_ID,
    });

    // Narrow Chat drawer with collapsed tray: closes drawer AND expands tray.
    expect(
      planApprovalNavigation({
        mode: "chat",
        cardId: CARD_ID,
        rightPanelOpen: true,
        rightPanelIsDrawer: true,
        tray,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: null,
      expandTray: true,
      focusCardId: CARD_ID,
    });

    // Narrow Chat drawer when target is already primary in tray: closes drawer, no need to expand tray.
    const primaryId = tray.primary!.entry.id;
    expect(
      planApprovalNavigation({
        mode: "chat",
        cardId: primaryId,
        rightPanelOpen: true,
        rightPanelIsDrawer: true,
        tray,
      }),
    ).toEqual({
      closeRightPanel: true,
      boardTargetNav: null,
      expandTray: false,
      focusCardId: primaryId,
    });

    // Readiness checks gate DOM focus until state changes commit.
    expect(
      isApprovalJumpReady({
        mode: "board",
        rightPanelOpen: true,
        rightPanelIsDrawer: false,
        activeBoardNav: { level: "L2", featureId: "lookup", sampleId: "exact" },
        expectedBoardNav: { level: "L1", featureId: "lookup" },
        closeRightPanel: true,
        expandTray: false,
        trayShowAll: false,
      }),
    ).toBe(false);
    expect(
      isApprovalJumpReady({
        mode: "board",
        rightPanelOpen: false,
        rightPanelIsDrawer: false,
        activeBoardNav: { level: "L1", featureId: "lookup" },
        expectedBoardNav: { level: "L1", featureId: "lookup" },
        closeRightPanel: true,
        expandTray: false,
        trayShowAll: false,
      }),
    ).toBe(true);
    expect(
      isApprovalJumpReady({
        mode: "chat",
        rightPanelOpen: true,
        rightPanelIsDrawer: true,
        activeBoardNav: { level: "L0" },
        expectedBoardNav: null,
        closeRightPanel: true,
        expandTray: true,
        trayShowAll: false,
      }),
    ).toBe(false);
    expect(
      isApprovalJumpReady({
        mode: "chat",
        rightPanelOpen: false,
        rightPanelIsDrawer: false,
        activeBoardNav: { level: "L0" },
        expectedBoardNav: null,
        closeRightPanel: true,
        expandTray: true,
        trayShowAll: true,
      }),
    ).toBe(true);
  });

  test("jumpToApprovalCard scrolls and focuses the card using a fake DOM node", () => {
    const events: string[] = [];
    const fakeButton = {
      focus: (opts?: FocusOptions) => events.push(`btn.focus:${JSON.stringify(opts)}`),
    };
    const fakeCard = {
      scrollIntoView: (opts?: ScrollIntoViewOptions) => events.push(`scroll:${JSON.stringify(opts)}`),
      focus: (opts?: FocusOptions) => events.push(`card.focus:${JSON.stringify(opts)}`),
      querySelector: (selector: string) => (selector === "button:not([disabled])" ? fakeButton : null),
    };
    const queriedSelectors: string[] = [];
    const fakeRoot = {
      querySelector: (selector: string) => {
        queriedSelectors.push(selector);
        return selector === `[data-tray-decision="${CARD_ID}"]` ? fakeCard : null;
      },
    } as unknown as ParentNode;

    expect(jumpToApprovalCard(CARD_ID, fakeRoot)).toBe(true);
    expect(queriedSelectors).toEqual([
      `.board-m8-decision-card[data-card-id="${CARD_ID}"]`,
      `[data-tray-decision="${CARD_ID}"]`,
    ]);
    expect(events).toEqual([
      'scroll:{"behavior":"smooth","block":"center"}',
      'btn.focus:{"preventScroll":true}',
    ]);

    // Falls back to focusing the card itself when no enabled button is inside.
    events.length = 0;
    const noBtnCard = {
      scrollIntoView: () => events.push("scroll"),
      focus: (opts?: FocusOptions) => events.push(`card.focus:${JSON.stringify(opts)}`),
      querySelector: () => null,
    };
    const fallbackRoot = {
      querySelector: (selector: string) => (selector === `[id="m8-card-${CARD_ID}"]` ? noBtnCard : null),
    } as unknown as ParentNode;
    expect(jumpToApprovalCard(CARD_ID, fallbackRoot)).toBe(true);
    expect(events).toEqual(["scroll", 'card.focus:{"preventScroll":true}']);

    // Returns false when no card is rendered.
    const emptyRoot = { querySelector: () => null } as unknown as ParentNode;
    expect(jumpToApprovalCard(CARD_ID, emptyRoot)).toBe(false);
  });
});
