import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as protocol from "@ygg/protocol";
import {
  COORDINATOR_CONFIGURATION_CHANGED,
  isCleanCheck,
  type BoardSampleScene,
  type CheckSkips,
  type ConversationEntry,
  type ProjectConversation,
  type WorkItem,
} from "@ygg/protocol";
import { ApiClientError, createApiClient } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { parseDemoBoardOptions } from "../api/m8-stub-board.js";
import { getStrings, setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildHudViewModel,
  buildL1RailViewModel,
  buildL2GroupTestsViewModel,
  buildL2RailViewModel,
  buildTrunkNodeViewModel,
  formatBoardTally,
  formatSampleGroupCounts,
  formatSampleGroupDescription,
  layoutBoardScene,
  resolveSampleMetadata,
} from "./board.js";
import {
  BOARD_DRAFT_REQUEST_KEY,
  buildUnboundTestsView,
  createCoordinatorRequestStore,
  resolveBoardDraftButtonState,
} from "./board-truth.js";
import { createDraftStore } from "./draft-store.js";
import { buildConversationMessagePayload } from "./m8-anchors.js";
import { deriveCardActions } from "./m8-cards.js";
import {
  buildCheckSkipsViewModel,
  buildFalsificationViewModel,
  canRunHostCheckForWorkItem,
  formatCleanPartialCheckSummary,
  getInitialLandConfirmation,
  getLandConfirmationFromResponse,
  isCleanPartialCheck,
} from "./m8-checks.js";
import { buildLiveBarViewModel, deriveTaskRowViewModel } from "./m8-legibility.js";
import { getWorkItemActions, getWorkItemStatusMeta } from "./m8-tasks.js";
import { BoardM8ReadyCard } from "../views/BoardM8Cards.js";
import { BoardShareMenu } from "../views/BoardTruth.js";
import { BoardNotFoundState, BranchRail, L1FeatureRail, L2SampleRail } from "../views/BoardView.js";
import {
  CheckDetailsCard,
  CheckStatusPill,
  FalsificationEvidence,
  LandConfirmationBox,
} from "../views/CheckEvidence.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";

const noop = () => {};
const noopAsync = async () => {};

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += needle.length;
  }
  return count;
}

describe("existing-project 4.2: tallies, Passed wording, sample groups, and tree reachability (EN + ZH)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  test("parses board=groups and skips demo URL options", () => {
    expect(parseDemoBoardOptions(new URLSearchParams("board=groups&skips=all"))).toEqual({
      board: "groups",
      skips: "all",
    });
    expect(parseDemoBoardOptions(new URLSearchParams("skips=clean"))).toEqual({ skips: "clean" });
    expect(parseDemoBoardOptions(new URLSearchParams("skips=invalid&board=bad"))).toEqual({});
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`feature line shows state then tally without repeating server numbers, and Passed has no unverified noise (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups" });
      const res = await stub.api.getBoardScene("records");
      expect(res.status).toBe("ok");
      if (res.status !== "ok") return;
      const scene = res.scene;

      // Overview HUD includes the tally (passed + failed + skipped + withoutTest) and no "Unverified" / "未验证".
      const hud = buildHudViewModel(scene, "all");
      expect(hud.tally).toContain(locale === "zh" ? "项通过" : "passed");
      expect(hud.tally).toContain(locale === "zh" ? "项跳过" : "skipped");
      expect(hud.tally).toContain(locale === "zh" ? "1 项没有测试" : "1 without a test");
      expect(hud.primaryFilters.some(p => p.key === "verified")).toBe(false);

      // Trunk, branch nodes, and feature nodes read "Passed" / "通过" (never "unverified" / "未验证").
      const trunk = buildTrunkNodeViewModel(scene, "all", "tabulate");
      const branches = buildBranchNodeViewModels(scene, "all");
      const features = buildFeatureNodeViewModels(scene, "all");
      expect(trunk.ariaLabel).not.toContain(locale === "zh" ? "未验证" : "unverified");
      for (const b of branches) {
        expect(b.ariaLabel).not.toContain(locale === "zh" ? "未验证" : "unverified");
        expect(b.statusLine).not.toContain(locale === "zh" ? "未验证" : "unverified");
      }
      // Branch with tests counts tests passed and skipped (never mixing samples and tests).
      const parseBranch = branches.find(b => b.branchId === "parse")!;
      expect(parseBranch.statusLine).toBe(
        locale === "zh"
          ? "2 个功能 · 1 个没测 · 196 项通过 · 3 项跳过"
          : "2 features · 1 untested · 196 passed · 3 skipped",
      );
      expect(parseBranch.statusLine).not.toContain(locale === "zh" ? "样例通过" : "samples passed");

      for (const f of features) {
        const line1 = f.visibleLines[0]!;
        if (line1.kind === "title_status" && line1.status.token.code === "passed_unfalsified") {
          expect(line1.status.accessibleLabel).toBe(locale === "zh" ? "通过" : "Passed");
          expect(f.nodeMarks.evidenceMark.label).toBe(locale === "zh" ? "通过" : "Passed");
          expect(f.ariaLabel).not.toContain(locale === "zh" ? "未验证" : "unverified");
        }
      }

      // Branch rail: feature line shows state + tally, without repeating the server's tally line.
      const branchRail = buildBranchRailViewModel(scene, "parse")!;
      const branchHtml = renderToStaticMarkup(
        <BranchRail rail={branchRail} onDispatchIntent={noop} />,
      );
      const passedTally = locale === "zh" ? "98 项通过 · 3 项跳过" : "98 passed · 3 skipped";
      const withoutTestTally =
        locale === "zh" ? "1 项没有测试 · 98 项通过" : "1 without a test · 98 passed";
      expect(branchHtml).toContain(passedTally);
      expect(countOccurrences(branchHtml, passedTally)).toBe(1);
      expect(branchHtml).toContain(withoutTestTally);
      expect(countOccurrences(branchHtml, withoutTestTally)).toBe(1);
      expect(branchHtml).not.toContain(locale === "zh" ? "未验证" : "unverified");

      // L1 feature rail: feature head badge reads "Passed" / "通过" + tally; missing proof said ONCE in detail.
      const l1 = buildL1RailViewModel(scene, "input-headers")!;
      expect(l1.header.tally).toBe(passedTally);
      const l1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={l1}
          mutationBusy={false}
          onDispatchIntent={noop}
          onJumpToSession={noop}
        />,
      );
      expect(l1Html).toContain(locale === "zh" ? ">通过<" : ">Passed<");
      expect(l1Html).toContain(passedTally);
      const missingProofPhrase =
        locale === "zh" ? "无独立验收证明" : "without independent acceptance proof";
      expect(countOccurrences(l1Html, missingProofPhrase)).toBe(1);

      // L1 group sample shows its text, counts, and on failure the first failing test.
      const wideL1 = buildL1RailViewModel(scene, "wide-chars")!;
      const failingSample = wideL1.samples.items.find(s => s.id === "wc-emoji")!;
      expect(failingSample.testsLine).toBe(
        locale === "zh" ? "12 项测试中 1 项失败 · 1 项跳过" : "1 of 12 tests failed · 1 skipped",
      );
      expect(failingSample.summary).toContain("test_wide_emoji_align");

      const tooltipMeta = resolveSampleMetadata(scene, "wide-chars", "wc-emoji", locale)!;
      expect(tooltipMeta.testsLine).toBe(failingSample.testsLine);
      expect(tooltipMeta.detailLine).toContain("test_wide_emoji_align");

      // L2 detail for a group sample shows file, class/suite, prefix, failed/skipped/passed counts,
      // failure message, and localized disabled Verify reason.
      const sampleRes = await stub.api.getBoardSampleScene("records", "wide-chars", "wc-emoji");
      expect(sampleRes.status).toBe("ok");
      if (sampleRes.status !== "ok") return;
      const l2 = buildL2RailViewModel(sampleRes.sample, scene);
      expect(l2.groupDescription).toBe(
        locale === "zh"
          ? "test/test_wide.py · 类 TestWideChars · 前缀 test_wide_"
          : "test/test_wide.py · class TestWideChars · prefix test_wide_",
      );
      const l2Html = renderToStaticMarkup(
        <L2SampleRail rail={l2} onDispatchIntent={noop} />,
      );
      expect(l2Html).toContain(l2.groupDescription!);
      expect(l2Html).toContain(locale === "zh" ? "1 项失败" : "1 failed");
      expect(l2Html).toContain(locale === "zh" ? "1 项跳过" : "1 skipped");
      expect(l2Html).toContain(locale === "zh" ? "10 项通过" : "10 passed");
      expect(l2Html).toContain("test_wide_emoji_align");
      // Failed count appears before skipped, and skipped before passed.
      expect(l2Html.indexOf('data-group-count="failed"')).toBeLessThan(
        l2Html.indexOf('data-group-count="skipped"'),
      );
      expect(l2Html.indexOf('data-group-count="skipped"')).toBeLessThan(
        l2Html.indexOf('data-group-count="passed"'),
      );

      // Passed group sample L2: badge says Passed/通过, missing proof said once.
      const passedSampleRes = await stub.api.getBoardSampleScene("records", "input-headers", "in-missing");
      expect(passedSampleRes.status).toBe("ok");
      if (passedSampleRes.status !== "ok") return;
      const passedL2 = buildL2RailViewModel(passedSampleRes.sample, scene);
      const passedL2Html = renderToStaticMarkup(
        <L2SampleRail rail={passedL2} onDispatchIntent={noop} />,
      );
      expect(passedL2Html).toContain(locale === "zh" ? ">通过<" : ">Passed<");
      expect(passedL2Html).toContain('data-board-note="unverified"');
      expect(passedL2Html).not.toContain(locale === "zh" ? "未找到测试源码" : "Source not found");
    });
  }

  test("8 features with 6 samples each keep all 4 branches inside 1440x900 viewport", async () => {
    setUiLocale("en");
    const stub = createM8StubRuntime({ board: "groups" });
    const res = await stub.api.getBoardScene("records");
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    const scene = res.scene;

    expect(scene.map.branches).toHaveLength(4);
    expect(scene.map.features).toHaveLength(8);
    for (const f of scene.map.features) {
      expect(f.samples).toHaveLength(6);
    }

    // At 1440x900 with 220px sidebar => ~1220px board container, 880px map pane, ~700px map height.
    const layout = layoutBoardScene(scene, 1220, "L0", "all", { mapClientWidthPx: 880 });
    expect(layout.branches).toHaveLength(4);
    expect(layout.canvas.heightPx).toBeLessThan(700);
    for (const branch of layout.branches) {
      expect(branch.pxRect.top).toBeGreaterThanOrEqual(0);
      expect(branch.pxRect.top + branch.pxRect.height).toBeLessThan(700);
    }
  });

  test("group formatting helpers cover file, suite/class, prefix, and count combinations", () => {
    expect(formatSampleGroupDescription({ file: "test/test_no_wcwidth.py" }, "en")).toBe(
      "All tests in test/test_no_wcwidth.py",
    );
    expect(formatSampleGroupDescription({ file: "test/test_no_wcwidth.py" }, "zh")).toBe(
      "test/test_no_wcwidth.py 中的全部测试",
    );
    expect(
      formatSampleGroupDescription({ file: "test/grid.test.ts", suite: "Grid > borders", prefix: "renders_" }, "en"),
    ).toBe("test/grid.test.ts · suite Grid > borders · prefix renders_");
    expect(
      formatSampleGroupDescription({ file: "test/grid.test.ts", suite: "Grid > borders", prefix: "renders_" }, "zh"),
    ).toBe("test/grid.test.ts · 套件 Grid > borders · 前缀 renders_");
    expect(formatSampleGroupCounts({ passed: 38, failed: 0, skipped: 4 }, "en")).toBe(
      "38 passed · 4 skipped",
    );
    expect(formatSampleGroupCounts({ passed: 38, failed: 0, skipped: 4 }, "zh")).toBe(
      "38 项通过 · 4 项跳过",
    );
    expect(formatBoardTally({ tests: { passed: 98, failed: 0, skipped: 3 } }, "zh")).toBe(
      "98 项通过 · 3 项跳过",
    );
    expect(formatBoardTally({ tests: { passed: 98, failed: 0, skipped: 0 }, withoutTest: 1 }, "zh")).toBe(
      "1 项没有测试 · 98 项通过",
    );
  });
});

describe("existing-project 4.3: clean checks, skips by name, and hidden off/skipped falsification (EN + ZH)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`clean check with known skips reads as passed, is not orange, asks nothing at Merge, and hides off falsification (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups", skips: "all" });
      const list = await stub.m8.listWorkItems("records");
      const cleanTask = list.workItems.find(item => item.id === "task-31")!;
      expect(cleanTask.state).toBe("ready");
      if (cleanTask.state !== "ready") return;

      // Single shared rule from @ygg/protocol.
      expect(isCleanCheck(cleanTask.checks)).toBe(true);
      expect(isCleanPartialCheck(cleanTask.checks)).toBe(true);

      // Not orange in status meta, sidebar row, or actions; no Merge confirmation; no host check prompt.
      const meta = getWorkItemStatusMeta(cleanTask);
      expect(meta.tone).toBe("positive");
      expect(meta.sublabel).toBeUndefined();
      const row = deriveTaskRowViewModel({
        workItemId: cleanTask.id,
        taskNumber: cleanTask.number,
        item: cleanTask,
        lifecycleCards: [],
        nowMs: Date.now(),
      });
      expect(row.hasWarningMark).toBe(false);
      const actions = getWorkItemActions(cleanTask);
      expect(actions.needsPartialChecksConfirm).toBe(false);
      expect(canRunHostCheckForWorkItem(cleanTask)).toBe(false);
      expect(
        getInitialLandConfirmation(
          cleanTask.checks,
          cleanTask.candidateSha,
          cleanTask.diffFlags,
          cleanTask.hostCheck,
          cleanTask.state,
          cleanTask.acceptance,
          cleanTask.targetBranch,
        ),
      ).toBeNull();

      // Conversation Ready card also treats clean check as non-partial.
      const conv = await stub.m8.getConversation("records");
      const cleanCard = conv.entries.find(
        e => e.kind === "card" && e.card.kind === "task_ready" && e.card.workItemId === "task-31",
      )!;
      expect(cleanCard.kind).toBe("card");
      if (cleanCard.kind === "card") {
        const cardActions = deriveCardActions(
          cleanCard,
          new Map(list.workItems.map(item => [item.id, item])),
        );
        expect(cardActions.kind).toBe("task_ready");
        if (cardActions.kind === "task_ready") {
          expect(cardActions.needsPartialChecksConfirm).toBe(false);
          expect(cardActions.canRunHostCheck).toBe(false);
        }
      }

      // Demo landWorkItem accepts 1-click Merge without confirmPartialChecks.
      const landRes = await stub.m8.landWorkItem("records", "task-31", {
        candidateSha: cleanTask.candidateSha,
      });
      expect(landRes.status).toBe("accepted");

      // Checks tab & CheckStatusPill read as passed ("检查通过 · 531 通过 · 31 跳过（与 master 相同）"),
      // data-outcome="passed" (not orange), known skips collapsible on demand, and NO falsification section!
      const expectedPassedLine =
        locale === "zh"
          ? "检查通过 · 531 通过 · 31 跳过（与 master 相同）"
          : "Checks passed · 531 passed · 31 skipped (same as master)";
      expect(cleanTask.checks.outcome).toBe("partial");
      if (cleanTask.checks.outcome !== "partial") return;
      expect(
        formatCleanPartialCheckSummary(cleanTask.checks.counts, cleanTask.targetBranch, locale),
      ).toBe(expectedPassedLine);

      const pillHtml = renderToStaticMarkup(
        <CheckStatusPill checks={cleanTask.checks} targetBranch={cleanTask.targetBranch} locale={locale} />,
      );
      expect(pillHtml).toContain('data-outcome="passed"');
      expect(pillHtml).not.toContain('data-outcome="partial"');
      expect(pillHtml).toContain(expectedPassedLine);

      const cardHtml = renderToStaticMarkup(
        <CheckDetailsCard
          check={cleanTask.checks}
          boundary="confined"
          targetBranch={cleanTask.targetBranch}
          locale={locale}
        />,
      );
      expect(cardHtml).toContain('data-outcome="passed"');
      expect(cardHtml).not.toContain('data-outcome="partial"');
      expect(cardHtml).toContain(expectedPassedLine);
      expect(cardHtml).toContain("<details");
      expect(cardHtml).toContain("test_pandas_dataframe");

      // Automatic falsification off/skipped renders nothing at all.
      expect(buildFalsificationViewModel(cleanTask.falsification)).toBeNull();
      expect(
        renderToStaticMarkup(<FalsificationEvidence falsification={cleanTask.falsification} />),
      ).toBe("");

      // Board Ready card also reads as passed, not orange, and asks no confirmation.
      const boardStub = createM8StubRuntime({ board: "groups", skips: "all" });
      const sceneRes = await boardStub.api.getBoardScene("records");
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status === "ok") {
        const readyClean = sceneRes.scene.m8!.ready.find(r => r.workItemId === "task-31")!;
        expect(readyClean.requiredConfirmations).toEqual([]);
        const readyHtml = renderToStaticMarkup(
          <BoardM8ReadyCard
            item={readyClean}
            liveWorkItem={cleanTask}
            features={[]}
            boardLocale={locale}
            mutationBusy={false}
            onDispatchIntent={noop}
            onDispatchM8={async () => ({ ok: true, kind: "merged" })}
          />,
        );
        expect(readyHtml).toContain('data-checks-code="passed"');
        expect(readyHtml).toContain(expectedPassedLine);
      }
    });

    test(`new skips show by name first, then '另有 31 项与 master 相同' on demand, in Checks tab and Merge confirmation (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups", skips: "all" });
      const list = await stub.m8.listWorkItems("records");
      const newSkipTask = list.workItems.find(item => item.id === "task-32")!;
      expect(newSkipTask.state).toBe("ready");
      if (newSkipTask.state !== "ready") return;

      expect(isCleanCheck(newSkipTask.checks)).toBe(false);
      expect(getWorkItemStatusMeta(newSkipTask).tone).toBe("warning");
      expect(getWorkItemActions(newSkipTask).needsPartialChecksConfirm).toBe(true);

      // Checks tab renders new skips first, then collapsible known skips, and hides skipped falsification.
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={newSkipTask}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={list.workItems}
          activeTab="checks"
          onChangeTab={noop}
          onBoardMode={false}
          onClose={noop}
          onSendMessage={noopAsync}
          onCancel={noopAsync}
          onDiscard={noopAsync}
          onRebaseRetest={noopAsync}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={{
            onOpenTask: noop,
            onResolveApproval: noopAsync,
            onAnswerQuestion: noopAsync,
            onReassignRoute: noopAsync,
            onLandTask: async () => ({ status: "accepted" }),
            onRunHostCheckTask: noopAsync,
            onRebaseRetestTask: noopAsync,
            onCancelTask: noopAsync,
            onDiscardTask: noopAsync,
          }}
        />,
      );
      expect(panelHtml).toContain("test_columns_with_spaces");
      expect(panelHtml).toContain("TestWideChars :: test_cjk_wrap_column");
      const moreKnownText =
        locale === "zh" ? "另有 31 项与 master 相同" : "31 more same as master";
      expect(panelHtml).toContain(moreKnownText);
      expect(panelHtml.indexOf("test_columns_with_spaces")).toBeLessThan(
        panelHtml.indexOf(moreKnownText),
      );
      expect(panelHtml).not.toContain("m8-falsification-block");

      // Merge confirmation shows new skips by name first + collapsible known skips.
      const confirm = getInitialLandConfirmation(
        newSkipTask.checks,
        newSkipTask.candidateSha,
        newSkipTask.diffFlags,
        newSkipTask.hostCheck,
        newSkipTask.state,
        newSkipTask.acceptance,
        newSkipTask.targetBranch,
      )!;
      expect(confirm.kind).toBe("partial");
      const confirmHtml = renderToStaticMarkup(
        <LandConfirmationBox
          confirmation={confirm}
          busy={false}
          locale={locale}
          onConfirm={noop}
          onCancel={noop}
        />,
      );
      expect(confirmHtml).toContain("test_columns_with_spaces");
      expect(confirmHtml).toContain("TestWideChars :: test_cjk_wrap_column");
      expect(confirmHtml).toContain(moreKnownText);
      expect(confirmHtml.indexOf("test_columns_with_spaces")).toBeLessThan(
        confirmHtml.indexOf(moreKnownText),
      );

      // Server 409 confirmation also carries skips into LandConfirmationBox.
      const landRes = await stub.m8.landWorkItem("records", "task-32", {
        candidateSha: newSkipTask.candidateSha,
      });
      expect(landRes.status).toBe("confirmation_required");
      if (landRes.status === "confirmation_required") {
        const fromServer = getLandConfirmationFromResponse(
          landRes.confirmation,
          newSkipTask.candidateSha,
          newSkipTask,
        );
        expect(fromServer.kind).toBe("partial");
        if (fromServer.kind === "partial") {
          expect(fromServer.skips?.comparison.state).toBe("compared");
        }
      }
    });

    test(`uncompared skips explain every comparison problem in plain words (${locale})`, () => {
      setUiLocale(locale);
      const reasons = [
        "nothing_passed",
        "unnamed",
        "target_failed",
        "target_timed_out",
        "target_unnamed",
      ] as const;

      for (const reason of reasons) {
        const skips: CheckSkips = {
          tests: [{ file: "test/test_a.py", name: "test_opt", count: 2 }],
          omitted: 3,
          comparison: { state: "not_compared", reason },
        };
        const vm = buildCheckSkipsViewModel(skips, "master", locale)!;
        expect(vm.state).toBe("not_compared");
        if (vm.state === "not_compared") {
          expect(vm.reasonText.length).toBeGreaterThan(10);
          if (reason !== "nothing_passed") {
            expect(vm.reasonText).toContain("master");
          }
          expect(vm.omittedLabel).toBe(locale === "zh" ? "另有 3 项未列出" : "and 3 more not listed");
        }
      }
    });
  }

  test("new Chinese strings for 4.2 and 4.3 never contain 说", () => {
    const samples = [
      STRINGS_ZH.boardStatus.passedUnfalsified,
      STRINGS_ZH.board.counts.passed_unfalsified,
      STRINGS_ZH.board.tally({ withoutTest: 1, failed: 2, passed: 98, skipped: 3 }),
      STRINGS_ZH.board.sampleGroup.heading,
      STRINGS_ZH.board.sampleGroup.allTestsInFile("test/a.py"),
      STRINGS_ZH.board.sampleGroup.classLabel("TestA"),
      STRINGS_ZH.board.sampleGroup.suiteLabel("SuiteA"),
      STRINGS_ZH.board.sampleGroup.prefixLabel("test_"),
      STRINGS_ZH.board.sampleGroup.failedOfTotal(1, 42),
      STRINGS_ZH.board.sampleGroup.allPassed(42),
      STRINGS_ZH.board.sampleGroup.allSkipped(4),
      STRINGS_ZH.board.sampleGroup.passedAndSkipped(38, 4),
      STRINGS_ZH.board.sampleGroup.unverifiedHint,
      STRINGS_ZH.board.disabledReasons.groupNoProof,
      STRINGS_ZH.checks.skips.cleanPassed(531, 31, "master"),
      STRINGS_ZH.checks.skips.newHeading(2),
      STRINGS_ZH.checks.skips.moreSameAsBranch(31, "master"),
      STRINGS_ZH.checks.skips.knownListToggle(31, "master"),
      STRINGS_ZH.checks.skips.uncomparedListHeading(5),
      STRINGS_ZH.checks.skips.omitted(12),
      STRINGS_ZH.checks.skips.changes.newly_skipped,
      STRINGS_ZH.checks.skips.changes.missing,
      STRINGS_ZH.checks.skips.changes.added,
      STRINGS_ZH.checks.skips.notComparedReasons.nothing_passed(),
      STRINGS_ZH.checks.skips.notComparedReasons.unnamed("master"),
      STRINGS_ZH.checks.skips.notComparedReasons.target_failed("master"),
      STRINGS_ZH.checks.skips.notComparedReasons.target_timed_out("master"),
      STRINGS_ZH.checks.skips.notComparedReasons.target_unnamed("master"),
      STRINGS_ZH.checks.skips.readyPartialNewSkips(2),
      STRINGS_ZH.checks.skips.readyPartialNotCompared("master"),
      STRINGS_ZH.checks.skips.readyPartialNothingPassed,
      STRINGS_ZH.board.m8.confirm.confirmPartialChecks(33, 2),
    ];
    for (const text of samples) {
      expect(text.includes("说"), `ZH copy contains 说: ${text}`).toBe(false);
    }
  });
});

describe("existing-project 4.1 & 4.4: drafting and binding through conversation, live bar with Stop, and groupTests (EN + ZH)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  test("removes old draft schemas, client function, state/board-draft.ts, draft banner CSS, and old demo options", () => {
    expect("draftBoardRequestSchema" in protocol).toBe(false);
    expect("draftBoardResponseSchema" in protocol).toBe(false);
    expect("draftBoardErrorSchema" in protocol).toBe(false);

    const api = createApiClient("tok");
    expect("draftBoard" in api).toBe(false);
    expect(existsSync(resolve(import.meta.dir, "./board-draft.ts"))).toBe(false);

    const css = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    expect(css).not.toContain(".board-draft-status");

    for (const key of [
      "draftAgain",
      "draftFailedTitle",
      "draftQuotaTitle",
      "draftStatusOpenInHistory",
      "draftStatusLabels",
    ]) {
      expect(key in STRINGS_EN.board.empty).toBe(false);
      expect(key in STRINGS_ZH.board.empty).toBe(false);
    }
    expect("draftNeedsMcp" in STRINGS_EN.serverMessages).toBe(false);
    expect("draftNeedsMcp" in STRINGS_ZH.serverMessages).toBe(false);

    expect(parseDemoBoardOptions(new URLSearchParams("draft=running"))).toEqual({ draft: "running" });
    expect(parseDemoBoardOptions(new URLSearchParams("draft=stopped"))).toEqual({ draft: "stopped" });
    expect(parseDemoBoardOptions(new URLSearchParams("draft=quota"))).toEqual({});
    expect(parseDemoBoardOptions(new URLSearchParams("draft=unavailable"))).toEqual({});
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`draft_board and bind_tests send one short line with intent and no instructions, without touching composer draft (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const draftStore = createDraftStore(undefined);
      draftStore.setText("records", "Half-written composer note");

      const sentPayloads: unknown[] = [];
      const store = createCoordinatorRequestStore(async (_projectId, text, options) => {
        const payload = buildConversationMessagePayload(text, options?.anchors ?? [], {
          route: "coordinator",
          ...(options?.intent ? { intent: options.intent } : {}),
        });
        sentPayloads.push(payload);
        return `msg-${sentPayloads.length}`;
      });

      // Draft the board: one short line + intent "draft_board", no instructions.
      const draftText = strings.board.empty.draftMessage;
      expect(draftText.includes("\n")).toBe(false);
      await store.request("records", BOARD_DRAFT_REQUEST_KEY, draftText, {
        intent: "draft_board",
        allowRepeat: true,
      });

      // Ask the coordinator to bind: one short line + intent "bind_tests" + optional feature anchor.
      const unboundView = buildUnboundTestsView(
        [
          { file: "test/export.test.ts", name: "quotes commas" },
          { file: "test/export.test.ts", name: "keeps column order" },
        ],
        "CSV export",
        locale,
        {
          featureId: "csv",
          boardRev: 5,
          featureTitle: "CSV export",
          label: "CSV export",
        },
      )!;
      expect(unboundView.intent).toBe("bind_tests");
      expect(unboundView.message.includes("\n")).toBe(false);
      expect(unboundView.message).not.toContain("quotes commas");
      await store.request("records", unboundView.requestKey, unboundView.message, {
        intent: unboundView.intent,
        anchors: unboundView.anchors,
      });

      expect(sentPayloads).toEqual([
        { text: draftText, intent: "draft_board", route: "coordinator" },
        {
          text: unboundView.message,
          intent: "bind_tests",
          anchors: [{ featureId: "csv", boardRev: 5 }],
          route: "coordinator",
        },
      ]);
      // Composer draft stays completely untouched.
      expect(draftStore.get("records").text).toBe("Half-written composer note");
    });

    test(`same send path handles coordinator changed, disconnected, usage limit, queue, running, and Stop (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);

      // 1. Coordinator changed keeps intent + anchors on changedRequest so confirming resends identically.
      const changedStore = createCoordinatorRequestStore(async () => {
        throw new ApiClientError(
          409,
          "Coordinator profile changed",
          COORDINATOR_CONFIGURATION_CHANGED,
        );
      });
      const changedState = await changedStore.request(
        "records",
        BOARD_DRAFT_REQUEST_KEY,
        strings.board.empty.draftMessage,
        { intent: "draft_board", allowRepeat: true },
      );
      expect(changedState).toMatchObject({
        status: "failed",
        changedText: strings.board.empty.draftMessage,
        changedOptions: { intent: "draft_board" },
      });

      // 2. Disconnected network error uses composer's formatSendError message.
      const offlineStore = createCoordinatorRequestStore(async () => {
        throw new TypeError("Failed to fetch");
      });
      const offlineState = await offlineStore.request(
        "records",
        BOARD_DRAFT_REQUEST_KEY,
        strings.board.empty.draftMessage,
        { intent: "draft_board", allowRepeat: true, connectionStatus: "Reconnecting" },
      );
      expect(offlineState).toMatchObject({
        status: "failed",
        message: strings.conversation.sendFailedUnreachable,
      });

      // 3. Button states: sending -> queued -> running -> waiting (usage limit) -> idle after Stop.
      const draftEntry: Extract<ConversationEntry, { kind: "message" }> & {
        message: Extract<Extract<ConversationEntry, { kind: "message" }>["message"], { role: "user" }>;
      } = {
        id: "msg-draft-1",
        projectId: "empty-repo",
        seq: 1,
        createdAt: "2027-01-02T09:00:00.000Z",
        kind: "message",
        message: {
          role: "user",
          text: strings.board.empty.draftMessage,
          intent: "draft_board",
          anchors: [],
        },
      };
      const sendingState = resolveBoardDraftButtonState({
        conversation: null,
        entries: [],
        requestState: { status: "sending" },
        locale,
      });
      expect(sendingState).toMatchObject({
        phase: "sending",
        busy: true,
        label: strings.board.empty.draftSendingButton,
      });

      const queuedState = resolveBoardDraftButtonState({
        conversation: {
          coordinator: {
            profileId: "default:claude",
            sessionId: "coord-1",
            status: "running",
            activeTurnId: "turn-other",
          },
          waitingMessageIds: ["msg-draft-1"],
        },
        entries: [draftEntry],
        locale,
      });
      expect(queuedState).toMatchObject({
        phase: "queued",
        busy: true,
        label: strings.board.empty.draftQueuedButton,
      });

      const runningConv: ProjectConversation = {
        projectId: "empty-repo",
        coordinator: {
          profileId: "default:claude",
          sessionId: "coord-1",
          status: "running",
          activeTurnId: "turn-draft-1",
          activity: {
            kind: "tool",
            toolKind: "search",
            turnStartedAt: "2027-01-02T09:00:00.000Z",
            lastStep: { kind: "looked", at: "2027-01-02T09:00:10.000Z" },
          },
        },
      };
      const runningState = resolveBoardDraftButtonState({
        conversation: runningConv,
        entries: [draftEntry],
        locale,
      });
      expect(runningState).toMatchObject({
        phase: "running",
        busy: true,
        label: strings.board.empty.draftRunningButton,
      });

      // Empty Board shows busy button and NO draft banner; shared live bar shows activity + Stop.
      const emptyRunningHtml = renderToStaticMarkup(
        <BoardNotFoundState
          project={{ id: "empty-repo", name: "tabulate", path: "/tmp/tabulate", addedAt: "2027-01-02T08:00:00.000Z" }}
          draftState={runningState}
          onDraftBoard={noop}
          onRefresh={noop}
        />,
      );
      expect(emptyRunningHtml).toContain(strings.board.empty.draftRunningButton);
      expect(emptyRunningHtml).toContain('disabled=""');
      expect(emptyRunningHtml).not.toContain("board-draft-status");

      const liveBarVm = buildLiveBarViewModel({
        coordinator: runningConv.coordinator,
        workItems: [],
        pendingDecisions: [],
        coordinatorOnly: true,
        nowMs: Date.parse("2027-01-02T09:00:25.000Z"),
        strings,
      });
      expect(liveBarVm.visible).toBe(true);
      expect(liveBarVm.canStop).toBe(true);
      expect(liveBarVm.activeTurnId).toBe("turn-draft-1");
      const liveBarHtml = renderToStaticMarkup(
        <ConversationLiveBar liveBar={liveBarVm} onStop={noop} />,
      );
      expect(liveBarHtml).toContain('data-action="stop-coordinator"');
      expect(liveBarHtml).toContain(strings.conversation.stop);

      // Usage limit: message waits in waitingMessageIds -> button says waiting.
      const quotaWaitingState = resolveBoardDraftButtonState({
        conversation: {
          coordinator: {
            profileId: "default:claude",
            sessionId: null,
            status: "error",
            detail: "quota",
            quotaError: {
              model: "claude-opus-4-6",
              hint: "Choose another model.",
              code: "choose_another_model",
              since: "2027-01-02T09:00:00.000Z",
            },
          },
          waitingMessageIds: ["msg-draft-1"],
        },
        entries: [draftEntry],
        locale,
      });
      expect(quotaWaitingState).toMatchObject({
        phase: "waiting",
        busy: true,
        label: strings.board.empty.draftWaitingButton,
      });

      // Stopped draft: message is marked stopped and coordinator is closed -> button usable again.
      const stoppedState = resolveBoardDraftButtonState({
        conversation: {
          coordinator: {
            profileId: "default:claude",
            sessionId: null,
            status: "closed",
          },
          waitingMessageIds: [],
        },
        entries: [
          {
            ...draftEntry,
            message: { ...draftEntry.message, stopped: true },
          },
        ],
        locale,
      });
      expect(stoppedState).toMatchObject({
        phase: "idle",
        busy: false,
        label: strings.board.empty.draftBoard,
      });

      // Filled Board keeps Draft board in the ⋯ menu, reflecting running/disabled states.
      const menuHtml = renderToStaticMarkup(
        <BoardShareMenu
          draft={{
            label: runningState.label,
            disabled: true,
            busy: true,
            onTrigger: noop,
          }}
          locale={locale}
          initialOpen={true}
        />,
      );
      expect(menuHtml).toContain('data-board-menu="trigger"');
      expect(menuHtml).toContain('data-board-action="draft"');
      expect(menuHtml).toContain(strings.board.empty.draftRunningButton);
    });

    test(`group sample detail lists failed and skipped groupTests first, passed on demand, and 'and N more' (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const stub = createM8StubRuntime({ board: "groups" });
      const sceneRes = await stub.api.getBoardScene("records");
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") return;

      // Demo stub sample wc-emoji: 1 failed, 1 skipped, 10 passed.
      const sampleRes = await stub.api.getBoardSampleScene("records", "wide-chars", "wc-emoji");
      expect(sampleRes.status).toBe("ok");
      if (sampleRes.status !== "ok") return;
      expect(sampleRes.sample.groupTests?.items).toHaveLength(12);
      expect(sampleRes.sample.groupTests?.remaining).toBe(0);

      const l2 = buildL2RailViewModel(sampleRes.sample, sceneRes.scene);
      expect(l2.groupTests?.attention.map(t => `${t.status}:${t.name}`)).toEqual([
        "failed:TestWideChars > test_wide_emoji_align",
        "skipped:TestWideChars > test_wide_zwj_sequence",
      ]);
      expect(l2.groupTests?.passed).toHaveLength(10);
      expect(l2.groupTests?.passedTotal).toBe(10);

      const html = renderToStaticMarkup(<L2SampleRail rail={l2} onDispatchIntent={noop} />);
      expect(html).toContain('data-board-group-tests="true"');
      expect(html).toContain("TestWideChars &gt; test_wide_emoji_align");
      expect(html).toContain("TestWideChars &gt; test_wide_zwj_sequence");
      // Failed appears before skipped, and both appear before the collapsed passed <details>.
      expect(html.indexOf("test_wide_emoji_align")).toBeLessThan(html.indexOf("test_wide_zwj_sequence"));
      expect(html.indexOf("test_wide_zwj_sequence")).toBeLessThan(html.indexOf('data-group-tests="passed"'));
      expect(html).toContain(strings.board.sampleGroup.passedTestsToggle(10));
      expect(html).toContain("TestWideChars &gt; test_wide_cjk_width");

      // Large group with remaining omitted passed tests ("and 23 more" / "另有 23 项").
      const largeSample: BoardSampleScene = {
        ...sampleRes.sample,
        tests: { passed: 120, failed: 1, skipped: 2 },
        groupTests: {
          items: [
            { name: "TestBig > test_fail_1", status: "failed" },
            { name: "TestBig > test_skip_1", status: "skipped" },
            { name: "TestBig > test_skip_2", status: "skipped" },
            ...Array.from({ length: 97 }, (_, idx) => ({
              name: `TestBig > test_pass_${idx + 1}`,
              status: "passed" as const,
            })),
          ],
          remaining: 23,
        },
      };
      const largeL2 = buildL2RailViewModel(largeSample, sceneRes.scene);
      expect(largeL2.groupTests?.passedTotal).toBe(120);
      expect(largeL2.groupTests?.remainingInPassed).toBe(true);
      const largeHtml = renderToStaticMarkup(<L2SampleRail rail={largeL2} onDispatchIntent={noop} />);
      expect(largeHtml).toContain(strings.board.sampleGroup.passedTestsToggle(120));
      expect(largeHtml).toContain(strings.board.sampleGroup.moreTests(23));

      // Group where cap was reached inside attention items (passed.length === 0, remaining > 0).
      const overflowAttention = buildL2GroupTestsViewModel({
        items: Array.from({ length: 100 }, (_, idx) => ({
          name: `test_skip_${idx + 1}`,
          status: "skipped" as const,
        })),
        remaining: 15,
      })!;
      expect(overflowAttention.remainingInPassed).toBe(false);
      expect(overflowAttention.passed).toHaveLength(0);
      const overflowHtml = renderToStaticMarkup(
        <L2SampleRail
          rail={{ ...largeL2, groupTests: overflowAttention }}
          onDispatchIntent={noop}
        />,
      );
      expect(overflowHtml).not.toContain('data-group-tests="passed"');
      expect(overflowHtml).toContain(strings.board.sampleGroup.moreTests(15));
    });
  }

  test("demo stub drafts empty-repo through conversation, stops cleanly, and binds unbound tests", async () => {
    setUiLocale("zh");
    const stub = createM8StubRuntime({ empty: "ready" });
    expect((await stub.api.getBoardScene("empty-repo")).status).toBe("not_found");

    // Start drafting via conversation message with intent "draft_board".
    const sent = await stub.m8.sendConversationMessage("empty-repo", {
      text: STRINGS_ZH.board.empty.draftMessage,
      intent: "draft_board",
      route: "coordinator",
    });
    expect(sent.message.role).toBe("user");
    if (sent.message.role === "user") {
      expect(sent.message.intent).toBe("draft_board");
    }

    const runningConv = await stub.m8.getConversation("empty-repo");
    expect(runningConv.conversation.coordinator?.status).toBe("running");
    expect(runningConv.conversation.coordinator?.activeTurnId).toBeTruthy();

    // Stop cancels the progressive draft turn cleanly.
    const stopRes = await stub.m8.stopCoordinatorTurn("empty-repo", {
      turnId: runningConv.conversation.coordinator!.activeTurnId!,
    });
    expect(stopRes.turnId).toBe(runningConv.conversation.coordinator!.activeTurnId!);
    const afterStop = await stub.m8.getConversation("empty-repo");
    expect(afterStop.conversation.coordinator?.status).toBe("closed");
    const stoppedEntry = afterStop.entries.find(e => e.id === sent.id);
    expect(
      stoppedEntry?.kind === "message" && stoppedEntry.message.role === "user"
        ? stoppedEntry.message.stopped
        : false,
    ).toBe(true);

    // Preset draft=running starts with 2 branches and active coordinator.
    const midStub = createM8StubRuntime({ draft: "running" });
    const midScene = await midStub.api.getBoardScene("empty-repo");
    expect(midScene.status).toBe("ok");
    if (midScene.status === "ok") {
      expect(midScene.scene.map.branches).toHaveLength(2);
    }

    // bind_tests clears feature unbound tests on the demo Board.
    const bindStub = createM8StubRuntime();
    const beforeBind = await bindStub.api.getBoardScene("records");
    expect(beforeBind.status).toBe("ok");
    if (beforeBind.status === "ok") {
      const lookupBefore = beforeBind.scene.rail.features.find(f => f.featureId === "lookup");
      expect(lookupBefore?.unboundTests?.length).toBeGreaterThan(0);
    }
    await bindStub.m8.sendConversationMessage("records", {
      text: STRINGS_ZH.boardTruth.bindMessage("Search by record ID"),
      intent: "bind_tests",
      anchors: [{ featureId: "lookup", boardRev: 4 }],
      route: "coordinator",
    });
    const afterBind = await bindStub.api.getBoardScene("records");
    expect(afterBind.status).toBe("ok");
    if (afterBind.status === "ok") {
      const lookupAfter = afterBind.scene.rail.features.find(f => f.featureId === "lookup");
      expect(lookupAfter?.unboundTests ?? []).toHaveLength(0);
    }
  });

  test("new Chinese strings for 4.1 and 4.4 use 主 Agent and never contain 说", () => {
    const zhSamples = [
      STRINGS_ZH.board.empty.draftBoard,
      STRINGS_ZH.board.empty.draftMessage,
      STRINGS_ZH.board.empty.draftSendingButton,
      STRINGS_ZH.board.empty.draftWaitingButton,
      STRINGS_ZH.board.empty.draftQueuedButton,
      STRINGS_ZH.board.empty.draftRunningButton,
      STRINGS_ZH.boardTruth.bindMessage("CSV 导出"),
      STRINGS_ZH.boardTruth.bindProjectMessage,
      STRINGS_ZH.board.sampleGroup.failedLabel,
      STRINGS_ZH.board.sampleGroup.skippedLabel,
      STRINGS_ZH.board.sampleGroup.passedTestsToggle(12),
      STRINGS_ZH.board.sampleGroup.moreTests(23),
    ];
    for (const text of zhSamples) {
      expect(text.includes("说"), `ZH copy contains 说: ${text}`).toBe(false);
    }
    expect(STRINGS_ZH.board.empty.draftWaitingButton).toContain("主 Agent");
    expect(STRINGS_ZH.board.empty.draftQueuedButton).toContain("主 Agent");
  });
});
