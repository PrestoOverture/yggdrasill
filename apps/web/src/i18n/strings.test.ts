import { afterEach, describe, expect, it } from "bun:test";
import {
  STRINGS,
  STRINGS_EN,
  STRINGS_ZH,
  getStrings,
  getUiLocale,
  parseUiLocale,
  setUiLocale,
} from "./strings.js";

function collectLeafStrings(value: unknown, path = ""): Array<{ path: string; text: string }> {
  if (typeof value === "string") {
    return [{ path, text: value }];
  }
  if (typeof value === "function") {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectLeafStrings(item, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) =>
      collectLeafStrings(entry, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe("i18n strings (EN + ZH)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  it("uses Merge / 合并 across all person-visible strings with no Land / 落地 text", () => {
    const enLeaves = collectLeafStrings(STRINGS_EN);
    const zhLeaves = collectLeafStrings(STRINGS_ZH);

    expect(enLeaves.length).toBeGreaterThan(100);
    expect(zhLeaves.length).toBe(enLeaves.length);

    for (const { path, text } of enLeaves) {
      expect(/\bland(ed|ing)?\b/i.test(text), `EN string at ${path} still contains Land: ${text}`).toBe(
        false,
      );
    }

    for (const { path, text } of zhLeaves) {
      expect(
        /落地|\bland(ed|ing)?\b/i.test(text),
        `ZH string at ${path} still contains Land/落地: ${text}`,
      ).toBe(false);
    }

    const dynamicChecks: Array<[string, string]> = [
      ["en.acceptance.failing(2)", STRINGS_EN.acceptance.failing(2)],
      ["en.acceptance.failing(0)", STRINGS_EN.acceptance.failing(0)],
      ["en.acceptance.confirm", STRINGS_EN.acceptance.confirm(2)],
      ["en.acceptance.confirm(0)", STRINGS_EN.acceptance.confirm(0)],
      ["en.acceptance.concern", STRINGS_EN.acceptance.concern(3, 1)],
      ["en.acceptance.concern(0)", STRINGS_EN.acceptance.concern(3, 0)],
      ["en.acceptance.setupCommand", STRINGS_EN.acceptance.setupCommand(1)],
      ["en.acceptance.removeCommand", STRINGS_EN.acceptance.removeCommand(1)],
      ["en.acceptance.removeMount", STRINGS_EN.acceptance.removeMount(1)],
      ["en.conversation.closedTaskReason(landed)", STRINGS_EN.conversation.closedTaskReason(8, "landed")],
      ["en.conversation.closedTaskReason(landing)", STRINGS_EN.conversation.closedTaskReason(8, "landing")],
      ["en.cards.landedSummary", STRINGS_EN.cards.landedSummary("main")],
      ["en.task.checksPartialBody", STRINGS_EN.task.checksPartialBody(3)],
      ["en.task.landBaseBehindWarning", STRINGS_EN.task.landBaseBehindWarning(2)],
      ["en.task.landNotReadyNote(landed)", STRINGS_EN.task.landNotReadyNote("landed")],
      ["en.task.landNotReadyNote(landing)", STRINGS_EN.task.landNotReadyNote("landing")],
      ["en.task.landUnreviewedConfirmBody", STRINGS_EN.task.landUnreviewedConfirmBody("abc1234")],
      ["en.task.landPartialChecksConfirmBody", STRINGS_EN.task.landPartialChecksConfirmBody(2, "abc1234")],
      ["en.checks.hostPassedWaivesPartial", STRINGS_EN.checks.hostPassedWaivesPartial("abc1234")],
      ["zh.acceptance.failing(2)", STRINGS_ZH.acceptance.failing(2)],
      ["zh.acceptance.failing(0)", STRINGS_ZH.acceptance.failing(0)],
      ["zh.acceptance.confirm", STRINGS_ZH.acceptance.confirm(2)],
      ["zh.acceptance.confirm(0)", STRINGS_ZH.acceptance.confirm(0)],
      ["zh.acceptance.concern", STRINGS_ZH.acceptance.concern(3, 1)],
      ["zh.acceptance.concern(0)", STRINGS_ZH.acceptance.concern(3, 0)],
      ["zh.acceptance.setupCommand", STRINGS_ZH.acceptance.setupCommand(1)],
      ["zh.acceptance.removeCommand", STRINGS_ZH.acceptance.removeCommand(1)],
      ["zh.acceptance.removeMount", STRINGS_ZH.acceptance.removeMount(1)],
      ["zh.conversation.closedTaskReason(landed)", STRINGS_ZH.conversation.closedTaskReason(8, "landed")],
      ["zh.cards.landedSummary", STRINGS_ZH.cards.landedSummary("main")],
      ["zh.task.checksPartialBody", STRINGS_ZH.task.checksPartialBody(3)],
      ["zh.task.landBaseBehindWarning", STRINGS_ZH.task.landBaseBehindWarning(2)],
      ["zh.task.landNotReadyNote(landed)", STRINGS_ZH.task.landNotReadyNote("landed")],
      ["zh.task.landUnreviewedConfirmBody", STRINGS_ZH.task.landUnreviewedConfirmBody("abc1234")],
      ["zh.task.landPartialChecksConfirmBody", STRINGS_ZH.task.landPartialChecksConfirmBody(2, "abc1234")],
      ["zh.checks.hostPassedWaivesPartial", STRINGS_ZH.checks.hostPassedWaivesPartial("abc1234")],
      ["en.coordinatorActivity.usingTool", STRINGS_EN.coordinatorActivity.usingTool(STRINGS_EN.toolKinds.execute)],
      ["en.legibility.attempt", STRINGS_EN.legibility.attempt(2)],
      ["en.legibility.mergeConflict.retrying", STRINGS_EN.legibility.mergeConflict.retrying("bun.lock")],
      ["en.legibility.liveCounts.ready", STRINGS_EN.legibility.liveCounts.ready(1)],
      ["en.legibility.decisionsTray.heading", STRINGS_EN.legibility.decisionsTray.heading(3)],
      ["en.legibility.decisionsTray.hiddenLines", STRINGS_EN.legibility.decisionsTray.hiddenLines(4)],
      ["en.legibility.decisionsTray.qaLine", STRINGS_EN.legibility.decisionsTray.qaLine("Run?", "Yes")],
      ["zh.coordinatorActivity.usingTool", STRINGS_ZH.coordinatorActivity.usingTool(STRINGS_ZH.toolKinds.execute)],
      ["zh.legibility.attempt", STRINGS_ZH.legibility.attempt(2)],
      ["zh.legibility.mergeConflict.retrying", STRINGS_ZH.legibility.mergeConflict.retrying("bun.lock")],
      ["zh.legibility.liveCounts.ready", STRINGS_ZH.legibility.liveCounts.ready(1)],
      ["zh.legibility.decisionsTray.heading", STRINGS_ZH.legibility.decisionsTray.heading(3)],
      ["zh.legibility.decisionsTray.hiddenLines", STRINGS_ZH.legibility.decisionsTray.hiddenLines(4)],
      ["zh.legibility.decisionsTray.qaLine", STRINGS_ZH.legibility.decisionsTray.qaLine("运行吗？", "是的")],
      ["en.cards.landRefusal.localChangesTracked", STRINGS_EN.cards.landRefusal.localChangesTracked("a.ts")],
      ["en.cards.landRefusal.localChangesUntracked", STRINGS_EN.cards.landRefusal.localChangesUntracked("a.ts")],
      ["en.cards.landRefusal.ignoredOverlap", STRINGS_EN.cards.landRefusal.ignoredOverlap("a.ts")],
      ["en.cards.landRefusal.wrongBranch", STRINGS_EN.cards.landRefusal.wrongBranch("feat", "main")],
      ["en.cards.landRefusal.wrongBranchDetached", STRINGS_EN.cards.landRefusal.wrongBranchDetached("main")],
      ["en.cards.landRefusal.hiddenIndex", STRINGS_EN.cards.landRefusal.hiddenIndex("a.ts")],
      ["en.cards.landRefusal.conflicts", STRINGS_EN.cards.landRefusal.conflicts("a.ts")],
      ["en.cards.landRefusal.recoveryNeeded", STRINGS_EN.cards.landRefusal.recoveryNeeded("a.ts")],
      ["en.coordinatorActivity.acceptanceCheckingBaselineMany", STRINGS_EN.coordinatorActivity.acceptanceCheckingBaselineMany(2)],
      ["en.coordinatorActivity.acceptanceCheckingRevisionMany", STRINGS_EN.coordinatorActivity.acceptanceCheckingRevisionMany(2)],
      ["en.coordinatorActivity.acceptanceCheckingMixedMany", STRINGS_EN.coordinatorActivity.acceptanceCheckingMixedMany(2)],
      ["zh.cards.landRefusal.localChangesTracked", STRINGS_ZH.cards.landRefusal.localChangesTracked("a.ts")],
      ["zh.cards.landRefusal.localChangesUntracked", STRINGS_ZH.cards.landRefusal.localChangesUntracked("a.ts")],
      ["zh.cards.landRefusal.ignoredOverlap", STRINGS_ZH.cards.landRefusal.ignoredOverlap("a.ts")],
      ["zh.cards.landRefusal.wrongBranch", STRINGS_ZH.cards.landRefusal.wrongBranch("feat", "main")],
      ["zh.cards.landRefusal.wrongBranchDetached", STRINGS_ZH.cards.landRefusal.wrongBranchDetached("main")],
      ["zh.cards.landRefusal.hiddenIndex", STRINGS_ZH.cards.landRefusal.hiddenIndex("a.ts")],
      ["zh.cards.landRefusal.conflicts", STRINGS_ZH.cards.landRefusal.conflicts("a.ts")],
      ["zh.cards.landRefusal.recoveryNeeded", STRINGS_ZH.cards.landRefusal.recoveryNeeded("a.ts")],
      ["zh.coordinatorActivity.acceptanceCheckingBaselineMany", STRINGS_ZH.coordinatorActivity.acceptanceCheckingBaselineMany(2)],
      ["zh.coordinatorActivity.acceptanceCheckingRevisionMany", STRINGS_ZH.coordinatorActivity.acceptanceCheckingRevisionMany(2)],
      ["zh.coordinatorActivity.acceptanceCheckingMixedMany", STRINGS_ZH.coordinatorActivity.acceptanceCheckingMixedMany(2)],
    ];

    for (const [label, text] of dynamicChecks) {
      expect(/落地|\bland(ed|ing)?\b/i.test(text), `${label} still contains Land/落地: ${text}`).toBe(
        false,
      );
    }

    expect(STRINGS_EN.cards.landButton).toBe("Merge");
    expect(STRINGS_EN.cards.kinds.task_ready).toBe("Ready to merge");
    expect(STRINGS_EN.cards.kinds.task_landed).toBe("Merged");
    expect(STRINGS_EN.task.status.landing).toBe("Merging");
    expect(STRINGS_EN.task.status.landed).toBe("Merged");
    expect(STRINGS_EN.task.tabs.land).toBe("Merge");

    expect(STRINGS_ZH.cards.landButton).toBe("合并");
    expect(STRINGS_ZH.cards.kinds.task_ready).toBe("可以合并");
    expect(STRINGS_ZH.cards.kinds.task_landed).toBe("已合并");
    expect(STRINGS_ZH.task.status.landing).toBe("正在合并");
    expect(STRINGS_ZH.task.status.landed).toBe("已合并");
    expect(STRINGS_EN.legibility.decisionsTray.showFullCommand).toBe("Show full command");
    expect(STRINGS_EN.legibility.decisionsTray.hideFullCommand).toBe("Hide");
    expect("expandCommand" in STRINGS_EN.legibility.decisionsTray).toBe(false);
    expect(STRINGS_ZH.legibility.decisionsTray.showFullCommand).toBe("展开完整命令");
    expect(STRINGS_ZH.legibility.decisionsTray.hideFullCommand).toBe("收起");
    expect("expandCommand" in STRINGS_ZH.legibility.decisionsTray).toBe(false);
  });

  it("describes immediate worker autonomy switching in EN and ZH without stale next-prompt copy", () => {
    const enNote = STRINGS_EN.settings.workerAutonomyTimingNote;
    const zhNote = STRINGS_ZH.settings.workerAutonomyTimingNote;

    // EN: one short sentence covering immediate effect, running Tasks, Claude/Codex, Autonomous + allow once, Ask + next command
    expect(enNote).toContain("Applies immediately");
    expect(enNote).toContain("running Tasks");
    expect(enNote).toContain("Claude and Codex");
    expect(enNote).toContain("Autonomous");
    expect(enNote).toContain("allow once");
    expect(enNote).toContain("Ask");
    expect(enNote).toContain("next command");
    expect(enNote.toLowerCase()).not.toContain("next prompt");
    expect(enNote.toLowerCase()).not.toContain("in-flight turn");
    expect(enNote.split(".").filter(part => part.trim().length > 0)).toHaveLength(1);

    // ZH: one short sentence with the same meaning using Settings terms (自主 / 询问)
    expect(zhNote).toContain("立即生效");
    expect(zhNote).toContain("运行中的任务");
    expect(zhNote).toContain("Claude");
    expect(zhNote).toContain("Codex");
    expect(zhNote).toContain(STRINGS_ZH.settings.workerAutonomyAutonomousLabel);
    expect(zhNote).toContain("允许一次");
    expect(zhNote).toContain(STRINGS_ZH.settings.workerAutonomyAskLabel);
    expect(zhNote).toContain("下一条命令");
    expect(zhNote).not.toContain("下一轮指令");
    expect(zhNote).not.toContain("进行中的回合");
    expect(zhNote.split("。").filter(part => part.trim().length > 0)).toHaveLength(1);
  });

  it("uses one consistent ZH coordinator term (主 Agent) with no 协调器 mix across person-visible strings", () => {
    const zhLeaves = collectLeafStrings(STRINGS_ZH);
    for (const { path, text } of zhLeaves) {
      expect(text.includes("协调器"), `ZH string at ${path} still contains 协调器: ${text}`).toBe(
        false,
      );
    }

    expect(STRINGS_ZH.coordinatorActivity.idle).toBe("主 Agent 空闲");
    expect(STRINGS_ZH.legibility.coordinatorOrigin).toBe("主 Agent");
    expect(STRINGS_ZH.conversation.coordinatorLabel).toBe("主 Agent");
    expect(STRINGS_ZH.conversation.composerPlaceholder).toContain("主 Agent");
  });

  it("uses one consistent ZH pending-approval term (需要审批) across Task row, tray, card, and panel", () => {
    const zhLeaves = collectLeafStrings(STRINGS_ZH);
    for (const { path, text } of zhLeaves) {
      expect(text.includes("需要批准"), `ZH string at ${path} still contains 需要批准: ${text}`).toBe(
        false,
      );
    }

    expect(STRINGS_ZH.cards.kinds.approval).toBe("需要审批");
    expect(STRINGS_ZH.task.status.needsApproval).toBe("需要审批");
    expect(STRINGS_ZH.legibility.states.needsApproval).toBe("需要审批");
    expect(STRINGS_ZH.approvalContext.reviewTaskWaiting(24)).toBe("#24 的审查正在等这项审批");
    expect(STRINGS_ZH.approvalContext.reviewWaitingForApproval).toBe("审查在等你审批");
    expect(STRINGS_ZH.approvalContext.showApproval).toBe("查看审批");
    expect(STRINGS_ZH.approvalContext.reviewTaskWaiting(24)).not.toContain("批准");
    expect(STRINGS_ZH.approvalContext.reviewWaitingForApproval).not.toContain("批准");
    expect(STRINGS_EN.legibility.startedAt("20:31:36")).toBe("Started 20:31:36");
    expect(STRINGS_ZH.legibility.startedAt("20:31:36")).toBe("开始于 20:31:36");
  });

  it("switches live STRINGS proxy between EN and ZH locales", () => {
    expect(getUiLocale()).toBe("en");
    expect(STRINGS.cards.landButton).toBe("Merge");
    expect(parseUiLocale("zh-CN")).toBe("zh");
    expect(parseUiLocale("zh")).toBe("zh");
    expect(parseUiLocale("en-US")).toBe("en");

    setUiLocale("zh");
    expect(getUiLocale()).toBe("zh");
    expect(STRINGS.cards.landButton).toBe("合并");
    expect(STRINGS.cards.kinds.task_ready).toBe("可以合并");
    expect(getStrings("en").cards.landButton).toBe("Merge");
    expect(getStrings("zh").cards.landButton).toBe("合并");
  });
});
