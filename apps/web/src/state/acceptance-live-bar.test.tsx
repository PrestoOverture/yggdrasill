import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  projectConversationResponseSchema,
  projectConversationSchema,
  type ProjectConversation,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import {
  buildLiveBarViewModel,
  CLOCK_TICK_LIVE_FAST_MS,
  CLOCK_TICK_LIVE_SLOW_MS,
  resolveTaskRowClockIntervalMs,
} from "./m8-legibility.js";
import {
  applyConversationSnapshot,
  applyM8Frame,
  createInitialM8ProjectState,
} from "./m8-store.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";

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

const IDLE_COORDINATOR: ProjectConversation["coordinator"] = {
  profileId: "default:claude",
  sessionId: "coord-1",
  status: "idle",
};

const CLOSED_COORDINATOR: ProjectConversation["coordinator"] = {
  profileId: "default:claude",
  sessionId: null,
  status: "closed",
};

afterEach(() => {
  setUiLocale("en");
});

describe("Coordinator live bar acceptance checks", () => {
  it("shows a quiet baseline or revision acceptance line even when no coordinator turn or Task is active, and hides when empty", () => {
    const startIso = "2026-12-19T10:00:00.000Z";
    const twoMinutesLater = Date.parse("2026-12-19T10:02:00.000Z");

    // Empty / omitted acceptanceChecks with idle coordinator and 0 Tasks -> hidden
    const emptyBar = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: [],
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
    });
    expect(emptyBar.visible).toBe(false);
    expect(emptyBar.acceptanceCheck).toBeNull();
    expect(renderToStaticMarkup(<ConversationLiveBar liveBar={emptyBar} />)).toBe("");

    // Single baseline check with ended coordinator turn (closed) and 0 Tasks -> visible in EN & ZH
    const baselineChecks: NonNullable<ProjectConversation["acceptanceChecks"]> = [
      { packageId: "pkg-1", phase: "baseline", since: startIso },
    ];
    const enBaselineBar = buildLiveBarViewModel({
      coordinator: CLOSED_COORDINATOR,
      acceptanceChecks: baselineChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
      strings: STRINGS_EN,
    });
    expect(enBaselineBar.visible).toBe(true);
    expect(enBaselineBar.canStop).toBe(false);
    expect(enBaselineBar.activityText).toBeNull();
    expect(enBaselineBar.acceptanceCheck?.phase).toBe("baseline");
    expect(enBaselineBar.acceptanceCheck?.count).toBe(1);
    expect(enBaselineBar.acceptanceCheck?.text).toBe(
      "Checking hidden acceptance tests on main · 2m",
    );

    const enHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={enBaselineBar} />);
    expect(enHtml).toContain('data-has-acceptance-checks="true"');
    expect(enHtml).toContain('data-acceptance-phase="baseline"');
    expect(enHtml).toContain('data-acceptance-checks-count="1"');
    expect(enHtml).toContain("Checking hidden acceptance tests on main · 2m");

    setUiLocale("zh");
    const zhBaselineBar = buildLiveBarViewModel({
      coordinator: CLOSED_COORDINATOR,
      acceptanceChecks: baselineChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
      strings: STRINGS_ZH,
    });
    expect(zhBaselineBar.acceptanceCheck?.text).toBe("正在 main 上跑隐藏验收测试 · 2 分钟");
    const zhHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={zhBaselineBar} />);
    expect(zhHtml).toContain("正在 main 上跑隐藏验收测试 · 2 分钟");
    setUiLocale("en");

    // Revision phase in EN & ZH
    const revisionChecks: NonNullable<ProjectConversation["acceptanceChecks"]> = [
      { packageId: "pkg-2", phase: "revision", since: startIso },
    ];
    const enRevisionBar = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: revisionChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: Date.parse("2026-12-19T10:00:45.000Z"),
      strings: STRINGS_EN,
    });
    expect(enRevisionBar.visible).toBe(true);
    expect(enRevisionBar.acceptanceCheck?.text).toBe("Checking a revised acceptance package · 45s");

    const zhRevisionBar = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: revisionChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: Date.parse("2026-12-19T10:00:45.000Z"),
      strings: STRINGS_ZH,
    });
    expect(zhRevisionBar.acceptanceCheck?.text).toBe("正在检查修订后的隐藏验收测试 · 45 秒");

    // Multiple acceptance checks -> shows count and tracks earliest `since`
    const multiChecks: NonNullable<ProjectConversation["acceptanceChecks"]> = [
      { packageId: "pkg-newer", phase: "baseline", since: "2026-12-19T10:01:30.000Z" },
      { packageId: "pkg-older", phase: "baseline", since: startIso },
    ];
    const multiEn = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: multiChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
      strings: STRINGS_EN,
    });
    expect(multiEn.acceptanceCheck?.count).toBe(2);
    expect(multiEn.acceptanceCheck?.since).toBe(startIso);
    expect(multiEn.acceptanceCheck?.text).toBe("Checking 2 hidden acceptance packages on main · 2m");

    const multiZh = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: multiChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
      strings: STRINGS_ZH,
    });
    expect(multiZh.acceptanceCheck?.text).toBe("正在 main 上跑 2 套隐藏验收测试 · 2 分钟");

    // Mixed baseline + revision count
    const mixedChecks: NonNullable<ProjectConversation["acceptanceChecks"]> = [
      { packageId: "pkg-a", phase: "baseline", since: startIso },
      { packageId: "pkg-b", phase: "revision", since: "2026-12-19T10:01:00.000Z" },
    ];
    const mixedEn = buildLiveBarViewModel({
      coordinator: IDLE_COORDINATOR,
      acceptanceChecks: mixedChecks,
      workItems: [],
      pendingDecisions: [],
      nowMs: twoMinutesLater,
      strings: STRINGS_EN,
    });
    expect(mixedEn.acceptanceCheck?.phase).toBe("mixed");
    expect(mixedEn.acceptanceCheck?.text).toBe("Checking 2 hidden acceptance packages · 2m");

    // Elapsed time ticks via shared clock even with 0 Tasks
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [],
        acceptanceChecks: baselineChecks,
        nowMs: Date.parse("2026-12-19T10:00:20.000Z"),
      }),
    ).toBe(CLOCK_TICK_LIVE_FAST_MS);
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [],
        acceptanceChecks: baselineChecks,
        nowMs: twoMinutesLater,
      }),
    ).toBe(CLOCK_TICK_LIVE_SLOW_MS);
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [],
        acceptanceChecks: [],
        nowMs: twoMinutesLater,
      }),
    ).toBeNull();

    // Disconnected stops animation while preserving the last-known check line
    const disconnectedBar = buildLiveBarViewModel({
      coordinator: CLOSED_COORDINATOR,
      acceptanceChecks: baselineChecks,
      workItems: [],
      pendingDecisions: [],
      disconnected: true,
      nowMs: twoMinutesLater,
      strings: STRINGS_EN,
    });
    const disconnectedHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={disconnectedBar} />);
    expect(disconnectedHtml).toContain('data-animated="false"');
    expect(disconnectedHtml).toContain("Checking hidden acceptance tests on main · 2m");
  });

  it("updates live bar acceptance checks from WS m8_conversation frames (start -> revision -> clear)", () => {
    const startIso = "2026-12-19T10:00:00.000Z";
    const nowMs = Date.parse("2026-12-19T10:03:00.000Z");

    let state = createInitialM8ProjectState("proj-1");
    state = applyConversationSnapshot(
      state,
      projectConversationResponseSchema.parse({
        revision: 1,
        conversation: {
          projectId: "proj-1",
          coordinator: IDLE_COORDINATOR,
        },
        entries: [],
        nextBeforeSeq: null,
        pendingDecisions: [],
      }),
    );

    const beforeWs = buildLiveBarViewModel({
      coordinator: state.conversation?.coordinator ?? null,
      acceptanceChecks: state.conversation?.acceptanceChecks,
      workItems: state.workItems,
      pendingDecisions: state.pendingDecisions,
      nowMs,
    });
    expect(beforeWs.visible).toBe(false);

    // WS frame starts a baseline acceptance check
    state = applyM8Frame(state, {
      type: "m8_conversation",
      revision: 2,
      conversation: projectConversationSchema.parse({
        projectId: "proj-1",
        coordinator: IDLE_COORDINATOR,
        acceptanceChecks: [{ packageId: "pkg-1", phase: "baseline", since: startIso }],
      }),
    });
    const afterStart = buildLiveBarViewModel({
      coordinator: state.conversation?.coordinator ?? null,
      acceptanceChecks: state.conversation?.acceptanceChecks,
      workItems: state.workItems,
      pendingDecisions: state.pendingDecisions,
      nowMs,
    });
    expect(afterStart.visible).toBe(true);
    expect(afterStart.acceptanceCheck?.text).toBe("Checking hidden acceptance tests on main · 3m");

    // WS frame replaces with a revision check
    state = applyM8Frame(state, {
      type: "m8_conversation",
      revision: 3,
      conversation: projectConversationSchema.parse({
        projectId: "proj-1",
        coordinator: CLOSED_COORDINATOR,
        acceptanceChecks: [{ packageId: "pkg-1", phase: "revision", since: startIso }],
      }),
    });
    const afterRevision = buildLiveBarViewModel({
      coordinator: state.conversation?.coordinator ?? null,
      acceptanceChecks: state.conversation?.acceptanceChecks,
      workItems: state.workItems,
      pendingDecisions: state.pendingDecisions,
      nowMs,
    });
    expect(afterRevision.visible).toBe(true);
    expect(afterRevision.acceptanceCheck?.text).toBe("Checking a revised acceptance package · 3m");

    // WS frame clears acceptanceChecks when done
    state = applyM8Frame(state, {
      type: "m8_conversation",
      revision: 4,
      conversation: projectConversationSchema.parse({
        projectId: "proj-1",
        coordinator: CLOSED_COORDINATOR,
        acceptanceChecks: [],
      }),
    });
    const afterClear = buildLiveBarViewModel({
      coordinator: state.conversation?.coordinator ?? null,
      acceptanceChecks: state.conversation?.acceptanceChecks,
      workItems: state.workItems,
      pendingDecisions: state.pendingDecisions,
      nowMs,
    });
    expect(afterClear.visible).toBe(false);
    expect(afterClear.acceptanceCheck).toBeNull();
  });

  it("demo stub includes a running baseline acceptance check that stays visible in ConversationView before and after Stop", async () => {
    const stub = createM8StubRuntime();
    const conv = await stub.m8.getConversation("records");
    expect(conv.conversation.acceptanceChecks).toHaveLength(1);
    expect(conv.conversation.acceptanceChecks?.[0]?.phase).toBe("baseline");

    const { workItems } = await stub.m8.listWorkItems("records");
    const enHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        pendingDecisions={conv.pendingDecisions}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={workItems}
        boardScene={null}
        composerAnchors={[]}
        isDemoMode={true}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(enHtml).toContain("Checking hidden acceptance tests on main · 2m");

    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        pendingDecisions={conv.pendingDecisions}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={workItems}
        boardScene={null}
        composerAnchors={[]}
        isDemoMode={true}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(zhHtml).toContain("正在 main 上跑隐藏验收测试 · 2 分钟");
    setUiLocale("en");

    // Stopping the coordinator turn keeps the baseline acceptance check running
    const turnId = conv.conversation.coordinator?.activeTurnId!;
    const stopRes = await stub.m8.stopCoordinatorTurn("records", { turnId });
    expect(stopRes.runningAcceptanceChecks).toBe(1);
    const afterStop = await stub.m8.getConversation("records");
    expect(afterStop.conversation.coordinator?.status).toBe("closed");
    expect(afterStop.conversation.acceptanceChecks).toHaveLength(1);
  });
});
