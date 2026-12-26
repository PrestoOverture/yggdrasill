import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, ProjectCoordinator, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { formatLimitTime } from "./m8-coordinator.js";
import { buildConversationTimeline } from "./m8-legibility.js";
import { getWorkItemStatusMeta, groupWorkItemsForSidebar } from "./m8-tasks.js";
import { reviewLimitText } from "./review-limit.js";

const LOCALES: UiLocale[] = ["en", "zh"];
const at = new Date();
at.setHours(14, 20, 0, 0);
const resetsAt = at.toISOString();
const label = { en: "Review waits for the usage limit, until 14:20", zh: "审查等额度恢复，14:20 后继续" };
const brief = { en: "Review waits until 14:20", zh: "14:20 后审查" };
const limited: ProjectCoordinator = {
  profileId: "default:claude", sessionId: "s", status: "error", detail: "quota",
  quotaError: { model: "opus", hint: "Choose another model.", code: "choose_another_model", resetsAt },
};
const callbacks: CardActionCallbacks = {
  onOpenTask: () => {}, onResolveApproval: async () => {}, onAnswerQuestion: async () => {}, onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }), onRunHostCheckTask: async () => {}, onRebaseRetestTask: async () => {},
  onCancelTask: async () => {}, onDiscardTask: async () => {},
};
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

afterEach(() => setUiLocale("en"));

async function demo() {
  const runtime = createM8StubRuntime({ coordinator: "quota-reset" });
  const response = await runtime.api.getBoardScene("records");
  if (response.status !== "ok") throw new Error("demo scene missing");
  const { workItems } = await runtime.m8.listWorkItems("records");
  const history = await runtime.m8.getConversation("records");
  return { scene: response.scene as BoardScene, workItems, history, task: workItems.find(item => item.number === 24)! };
}
const blocked = (item: WorkItem) =>
  ({ ...item, blockedBy: { kind: "coordinator_approval", cardId: "card" } }) as WorkItem;
const refused = (item: WorkItem) =>
  ({ ...item, landRefusal: { kind: "git_operation", candidateSha: item.candidateSha, reason: "A rebase is running" } }) as WorkItem;

describe("a review that waits for the usage limit", () => {
  test("has a text only for a quota error with a reset time, with the banner's time", () => {
    for (const locale of LOCALES) {
      expect(reviewLimitText(limited, { locale })).toBe(label[locale]);
      expect(reviewLimitText(limited, { locale, brief: true })).toBe(brief[locale]);
      const later = new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString();
      expect(reviewLimitText({ ...limited, quotaError: { ...limited.quotaError!, resetsAt: later } }, { locale }))
        .toContain(formatLimitTime(later, { reset: true, locale })!);
    }
    const { resetsAt: _resetsAt, ...unknown } = limited.quotaError!;
    for (const other of [null, undefined, { ...limited, quotaError: undefined }, { ...limited, quotaError: unknown }, { ...limited, status: "closed" as const }]) {
      expect(reviewLimitText(other)).toBeNull();
    }
  });

  test("the status comes after an approval and a refused merge, and only for a Task in review", async () => {
    const { task, workItems } = await demo();
    const meta = (item: WorkItem) => getWorkItemStatusMeta(item, { reviewLimit: label.en });
    const strings = getStrings("en");
    expect(task.state).toBe("reviewing");
    expect(meta(task)).toEqual({ label: label.en, tone: "neutral" });
    expect(meta({ ...task, pendingMerge: { clickedAt: resetsAt } } as WorkItem).label).toBe(label.en);
    expect(meta(blocked(task)).label).toBe(strings.approvalContext.reviewWaitingForApproval);
    expect(meta(refused(task)).label).toBe(strings.task.status.reviewingMergeRefused);
    expect(getWorkItemStatusMeta(task, { reviewLimit: null }).label).toBe(strings.task.status.reviewing);
    for (const item of workItems.filter(({ state }) => state !== "reviewing")) {
      expect(meta(item)).toEqual(getWorkItemStatusMeta(item));
    }
  });

  for (const locale of LOCALES) {
    test(`the Task panel, sidebar and conversation say so without an animation (${locale})`, async () => {
      setUiLocale(locale);
      const { task, workItems, history } = await demo();
      const reviewLimit = reviewLimitText(limited, { brief: true });
      const panel = renderToStaticMarkup(
        <TaskPanel workItem={task} detail={null} detailLoading={false} detailError={null} workerEvents={[]} onBoardMode={false} workItems={workItems} profiles={[]} reviewLimit={reviewLimit} activeTab="thread"
          onChangeTab={() => {}} onClose={() => {}} onSendMessage={async () => {}} onCancel={async () => {}} onDiscard={async () => {}}
          onRebaseRetest={async () => {}} onLand={async () => ({ status: "accepted" })} cardCallbacks={callbacks}
          connectionStatus="Connected" isDemoMode messageDraft="" onChangeMessageDraft={() => {}} />);
      expect(text(panel)).toContain(brief[locale]);

      const sidebar = renderToStaticMarkup(
        <SidebarContent projects={[]} selectedProjectId="records" taskGroups={groupWorkItemsForSidebar(workItems)} reviewLimit={reviewLimit}
          selectedTaskId={null} selectedFilePath={null} onSelectProject={() => {}} onOpenAddProject={() => {}} onSelectTask={() => {}}
          onSelectFile={() => {}} onOpenSettings={() => {}} onCollapse={() => {}} connectionStatus="Connected" isDemoMode files={[]} />);
      expect(text(sidebar).split(brief[locale])).toHaveLength(3);

      const row = (item: WorkItem) => {
        const found = buildConversationTimeline({
          entries: history.entries, workItems: [item], pendingDecisions: [], reviewLimit, strings: getStrings(locale),
        }).flatMap(entry => entry.kind === "task_row" && entry.row.workItemId === item.id ? [entry.row] : [])[0];
        if (!found) throw new Error("no Task row");
        return found;
      };
      expect(row(task)).toMatchObject({ statusLabel: brief[locale], tone: "queued", animated: false });
      expect(row({ ...task, pendingMerge: { clickedAt: resetsAt } } as WorkItem).statusLabel).toBe(brief[locale]);
      expect(row(blocked(task)).statusLabel).toBe(getStrings(locale).approvalContext.reviewWaitingForApproval);
      expect(row(refused(task))).toMatchObject({ statusLabel: getStrings(locale).legibility.states.reviewingMergeRefused, animated: false });
      const html = renderToStaticMarkup(
        <ConversationTaskRow row={row(task)} workItem={task} disconnected={false} landBusy={false} landConfirmation={null}
          onOpenTask={() => {}} onLandClick={() => {}} onConfirmLand={() => {}} onCancelLand={() => {}} />);
      expect(html).toContain('data-task-animated="false"');
      expect(text(html)).toContain(brief[locale]);
    });

    test(`the Board says so with and without a feature (${locale})`, async () => {
      setUiLocale(locale);
      const { scene, workItems } = await demo();
      const workItemsById = new Map(workItems.map(item => [item.id, item]));
      const reviewLimit = reviewLimitText(limited, { locale });
      // The scene can be a moment older than the coordinator's error.
      for (const entry of scene.m8!.withoutFeature!) entry.executing = true;
      const shared = {
        workItemsById, reviewLimit, onDispatchIntent: () => {}, onDispatchM8: async () => ({ ok: false as const, error: "" }), mutationBusy: false,
      };
      const l0 = renderToStaticMarkup(
        <L0AttentionRail rail={buildL0RailViewModel(scene)} truth={{ scene } as never} {...shared} />);
      const loose = l0.slice(l0.indexOf('data-without-feature="limit-1"')).split("</li>")[0]!;
      expect(text(loose)).toContain(label[locale]);
      expect(loose).toContain('data-executing="false"');
      expect(loose).not.toContain("board-m8-state-pill");
      expect(text(loose)).not.toContain(getStrings(locale).waiting.notRunning);

      const l1 = renderToStaticMarkup(
        <L1FeatureRail rail={buildL1RailViewModel(scene, "lookup")!} onJumpToSession={() => {}} {...shared} />);
      expect(text(l1)).toContain(label[locale]);
      expect(l1.split('data-review-limit="true"')).toHaveLength(2);
    });
  }
});
