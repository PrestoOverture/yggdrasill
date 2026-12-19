import { afterEach, describe, expect, test } from "bun:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentEvent,
  BoardIntent,
  BoardM8Decision,
  BoardScene,
  ConversationCardEntry,
  FalsificationSummary,
  PendingDecisionEntry,
  SessionInfo,
  WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { BoardM8DecisionCard, type BoardM8DispatchFn } from "../views/BoardM8Cards.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ApprovalDecisionPanel } from "../views/M8DecisionControls.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { buildL0AttentionEntries, dispatchBoardM8Intent, type BoardM8IntentHandlers } from "./board-m8.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { buildFalsificationViewModel } from "./m8-checks.js";
import { buildDecisionsTrayViewModel, deriveTaskRowViewModel } from "./m8-legibility.js";
import { getWorkItemStatusMeta } from "./m8-tasks.js";
import { deriveSessionViewModel, formatModeNote } from "./viewModels.js";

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

/**
 * Calls a function component once with stub hooks so its returned element tree can be inspected and
 * its handlers called without a DOM. State setters are no-ops; effects don't run.
 */
function callWithStubHooks<P>(component: (props: P) => React.ReactNode, props: P): React.ReactNode {
  const internals = (React as unknown as {
    __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown };
  }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const previous = internals.H;
  internals.H = {
    useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useId: () => ":stub:",
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useRef: (current: unknown) => ({ current }),
  };
  try {
    return component(props);
  } finally {
    internals.H = previous;
  }
}

function findElements(node: React.ReactNode, match: (el: React.ReactElement) => boolean): React.ReactElement[] {
  const found: React.ReactElement[] = [];
  const visit = (value: React.ReactNode) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!React.isValidElement(value)) return;
    if (match(value)) found.push(value);
    visit((value.props as { children?: React.ReactNode }).children);
  };
  visit(node);
  return found;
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
    expect(zhText).toContain("#24 的审查正在等这项批准");
    expect(zhText).toContain("允许一次");
  });

  test("clicking an option sends the existing resolve_approval intent; the review line opens the Task", async () => {
    const { scene } = await loadDemo();
    const decision = coordinatorDecision(scene);
    const sent: unknown[] = [];
    const onDispatchM8: BoardM8DispatchFn = async ({ intent }) => {
      sent.push(intent);
      return { ok: true, kind: "resolved" };
    };
    const tree = callWithStubHooks(BoardM8DecisionCard, {
      decision,
      features: [],
      mutationBusy: false,
      showUnscoped: true,
      onDispatchIntent: (() => {}) as (intent: BoardIntent) => void,
      onDispatchM8,
    });
    const [panel] = findElements(tree, el => el.type === ApprovalDecisionPanel);
    const panelProps = panel!.props as React.ComponentProps<typeof ApprovalDecisionPanel>;
    expect(panelProps.purpose).toBe(PURPOSE);
    expect(panelProps.touchesCheckout).toBe(true);
    await panelProps.onSelectOption("allow");
    await Promise.resolve();
    expect(sent).toEqual([decision.options.find(o => o.optionId === "allow")!.intent]);
    expect(sent[0]).toMatchObject({ code: "resolve_approval", params: { cardId: CARD_ID, optionId: "allow" } });

    const [reviewLine] = findElements(
      tree,
      el => (el.props as { className?: string }).className === "board-m8-review-task-line",
    );
    (reviewLine!.props as { onClick: () => void }).onClick();
    expect(sent[1]).toEqual(decision.reviewTask!.openIntent);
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

  test("ZH mode note on the thread status line and session detail", () => {
    expect(formatModeNote(modeEvent.kind === "status" ? modeEvent.modeNote : undefined, STRINGS_ZH)).toBe(
      "有效模式：自主（bypassPermissions）",
    );
    expect(formatModeNote({ code: "effective_mode", mode: "default" }, STRINGS_EN)).toBe("Effective mode: Ask (default)");
    expect(formatModeNote({ code: "effective_mode", mode: "custom-mode" }, STRINGS_ZH)).toBe("有效模式：custom-mode");

    setUiLocale("zh");
    const vm = deriveSessionViewModel(session, [modeEvent]);
    const notice = vm.items.find(item => item.kind === "status_notice");
    expect(notice && notice.kind === "status_notice" ? notice.detail : null).toBe("有效模式：自主（bypassPermissions）");
    expect(vm.statusDetail).toBe("有效模式：自主（bypassPermissions）");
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
