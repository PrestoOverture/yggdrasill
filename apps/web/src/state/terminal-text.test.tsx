import { afterEach, describe, expect, test } from "bun:test";
import type { ConversationCardEntry, WorkItem, WorkItemCheck, WorkItemHostCheck } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS_EN, STRINGS_ZH, setUiLocale } from "../i18n/strings.js";
import { CheckDetailsCard, FalsificationEvidence } from "../views/CheckEvidence.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { CollapsibleCommand } from "../views/M8DecisionControls.js";
import { MarkdownText, UserMessageText } from "../views/MarkdownText.js";
import { MoveFeatureDialog } from "../views/MoveFeatureDialog.js";
import { L1FeatureRail, L2SampleRail } from "../views/BoardView.js";
import { WorkerTimelineItem } from "../views/TaskPanel.js";
import { localizeBoardDisabledReason } from "./board-m8.js";
import { buildL1RailViewModel, buildL2RailViewModel, buildMoveSlotOptions } from "./board-scene.js";
import { formatTaskFailureOneLine } from "./m8-legibility.js";
import { formatWorkItemEffectiveModeTitle, getWorkItemEffectiveMode } from "./m8-tasks.js";
import { singleCommand, stripCheckOutput, stripControlCodes } from "./terminal-text.js";
import { formatModeNote, type TimelineItem } from "./viewModels.js";

const ESC = "\u001b";
const COLOURED = `${ESC}[1m${ESC}[31m✗ lookup${ESC}[39m${ESC}[22m\n  ${ESC}[38;5;208mexpected${ESC}[0m arr[0m\r\n${ESC}]8;;https://example.com${ESC}\\link${ESC}]8;;${ESC}\\\tdone\u0007`;
const PLAIN = "✗ lookup\n  expected arr[0m\nlink\tdone";
const LONG = Array.from({ length: 40 }, (_, i) => `echo step-${i + 1}`).join("\n");
const noop = () => {};
const callbacks: CardActionCallbacks = {
  onOpenTask: noop,
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};
const visible = (html: string) => html.replace(/<[^>]*>/g, "\u0001").replace(/\u0001+/g, "|");
function expectClean(html: string) {
  expect(html).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  expect(html).not.toContain("[31m");
  expect(html).not.toContain("[39m");
}

afterEach(() => setUiLocale("en"));

describe("Terminal control codes (SC1)", () => {
  test("sequences and control characters go; text, tabs and line breaks stay", () => {
    expect(stripControlCodes(COLOURED)).toBe(PLAIN);
    expect(stripControlCodes("\u009b32mok\u009b0m")).toBe("ok");
    expect(stripControlCodes(`${ESC}[2K${ESC}[1Gdone${ESC}(B${ESC}7${ESC}8`)).toBe("done");
    expect(stripControlCodes("10%\r20%\r\nend")).toBe("10%\n20%\nend");
    expect(stripControlCodes(`cut ${ESC}[3`)).toBe("cut ");
    expect(stripControlCodes(`title ${ESC}]0;never closed\nnext`)).toBe("title \nnext");
  });

  test("brackets without an escape character are ordinary text", () => {
    for (const text of ["type [32m] here", "arr[0m", "[32mgreen[39m", "中文 [1m] é 👩‍💻"]) {
      expect(stripControlCodes(text)).toBe(text);
    }
  });

  test("check output also loses codes whose escape character was dropped, but only in pairs", () => {
    expect(stripCheckOutput("[31m- 3[39m\n[2mexpect([22m[31mx[39m)")).toBe("- 3\nexpect(x)");
    expect(stripCheckOutput("[1;31mboth[0m arr[0m")).toBe("both arr[0m");
    expect(stripCheckOutput("expected '[32m]' to be 1")).toBe("expected '[32m]' to be 1");
    expect(stripCheckOutput("arr[0m before [32m]")).toBe("arr[0m before [32m]");
    // Where the escape character survived, bare brackets are the test's own text.
    expect(stripCheckOutput(`type [32m] ${ESC}[31mred${ESC}[0m`)).toBe("type [32m] red");
    expect(stripCheckOutput(COLOURED)).toBe(PLAIN);
  });

  test("Thread: tool call, output, thought, notice, error and messages", () => {
    const items: TimelineItem[] = [
      { kind: "tool_call", key: "a", toolCallId: "a", title: `${ESC}[31mbun test${ESC}[39m`, status: "failed", output: COLOURED, locations: [`${ESC}[31ma.ts`] },
      { kind: "agent_thought", key: "b", messageId: "b", text: COLOURED },
      { kind: "status_notice", key: "c", status: "error", detail: COLOURED },
      { kind: "error", key: "d", message: COLOURED },
      { kind: "agent_message", key: "e", messageId: "e", text: COLOURED, final: true },
      { kind: "user_message", key: "f", text: COLOURED },
      { kind: "plan", key: "g", entries: [{ content: COLOURED, priority: "medium", status: "pending" }] },
      { kind: "subagent", key: "h", title: COLOURED, description: COLOURED, items: [] },
    ];
    for (const item of items) {
      const html = renderToStaticMarkup(<WorkerTimelineItem item={item} />);
      expectClean(html);
      expect(html).toContain(item.kind === "tool_call" ? "bun test" : "lookup");
    }
    expect(renderToStaticMarkup(<WorkerTimelineItem item={items[0]!} />)).toContain(`<pre>${PLAIN}</pre>`);
    expect(renderToStaticMarkup(<UserMessageText text="type [32m] or arr[0m" />)).toBe("type [32m] or arr[0m");
    expect(renderToStaticMarkup(<MarkdownText text="arr[0m and [32m]" />)).toContain("arr[0m and [32m]");
  });

  test("Checks: output, command and falsification reason; failure cards and task rows", () => {
    const check = {
      outcome: "failed", candidateSha: "b".repeat(40), command: `${ESC}[31mbun test${ESC}[39m`, cwd: ".",
      timeoutSec: 900, exitCode: 1, finishedAt: "2026-12-03T09:00:00.000Z", detail: COLOURED, failureKind: "tests",
    } as WorkItemCheck;
    const html = renderToStaticMarkup(<CheckDetailsCard check={check} boundary="confined" />);
    expectClean(html);
    expect(html).toContain(`<pre class="board-failure-box">${PLAIN}</pre>`);
    const host = { ...check, boundary: "host", detail: COLOURED } as WorkItemHostCheck;
    expectClean(renderToStaticMarkup(<CheckDetailsCard check={host} boundary="host" />));
    expectClean(renderToStaticMarkup(
      <FalsificationEvidence falsification={{
        outcome: "error", reason: COLOURED, finishedAt: "2026-12-03T10:06:00.000Z",
        counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 }, cases: [],
      }} />,
    ));
    const entry = {
      kind: "card", id: "c1", projectId: "records", seq: 1, createdAt: "2026-12-03T09:00:00.000Z",
      card: { kind: "task_failed", workItemId: "t1", taskNumber: 1, detail: COLOURED },
    } as unknown as ConversationCardEntry;
    const card = renderToStaticMarkup(
      <ConversationCardView entry={entry} workItemsById={new Map()} callbacks={callbacks} />,
    );
    expectClean(card);
    expect(card).toContain("lookup");
    expect(formatTaskFailureOneLine({
      item: { state: "failed", checks: check, detail: "Integration checks failed." } as unknown as WorkItem,
    })).toBe("✗ lookup");
  });

  test("Board: the failure message of a sample", async () => {
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardSampleScene("records", "edit", "reject-stale-rev");
    if (res.status !== "ok") throw new Error("no sample");
    const html = renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel({ ...res.sample, failureMessage: "[31mred[39m\nline" }, null)}
        onDispatchIntent={noop}
      />,
    );
    expect(html).toContain('<pre class="board-failure-box">red\nline</pre>');
  });
});

describe("Long commands in the Task thread (SC2)", () => {
  const call = (title: string): TimelineItem => ({
    kind: "tool_call", key: "a", toolCallId: "a", title, toolKind: "execute", status: "completed",
  });

  test("forty lines start as two, with the count and the approval cards' toggle", () => {
    for (const [locale, strings] of [["en", STRINGS_EN], ["zh", STRINGS_ZH]] as const) {
      setUiLocale(locale);
      const html = renderToStaticMarkup(<WorkerTimelineItem item={call(LONG)} />);
      expect(html).toContain("echo step-1\necho step-2…");
      expect(html).not.toContain("echo step-3");
      expect(html).toContain(strings.legibility.decisionsTray.hiddenLines(38));
      expect(html).toContain(strings.legibility.decisionsTray.showFullCommand);
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('data-command-expand="true"');
    }
  });

  test("open, it shows everything and offers to close", () => {
    const html = renderToStaticMarkup(<CollapsibleCommand commandText={LONG} initialExpanded />);
    expect(html).toContain("echo step-40");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain(STRINGS_EN.legibility.decisionsTray.hideFullCommand);
  });

  test("a short command has no toggle", () => {
    const html = renderToStaticMarkup(<WorkerTimelineItem item={call("bun test")} />);
    expect(html).toContain("bun test");
    expect(html).not.toContain("data-command-expand");
  });

  test("a message that is only a command collapses too; prose with a code block doesn't", () => {
    expect(singleCommand(`\`\`\`bash\n${LONG}\n\`\`\``)).toBe(LONG);
    expect(singleCommand("`bun test`")).toBe("bun test");
    expect(singleCommand(`Run this:\n\`\`\`bash\n${LONG}\n\`\`\``)).toBeNull();
    expect(singleCommand("```json\n{}\n```")).toBeNull();
    expect(singleCommand("```sh\na\n```\ntext\n```sh\nb\n```")).toBeNull();
    const message = (text: string): TimelineItem => ({ kind: "agent_message", key: "m", messageId: "m", text, final: true });
    const html = renderToStaticMarkup(<WorkerTimelineItem item={message(`\`\`\`bash\n${LONG}\n\`\`\``)} />);
    expect(html).toContain("data-command-expand");
    expect(html).not.toContain("echo step-3\n");
    expect(renderToStaticMarkup(<WorkerTimelineItem item={message(`Run:\n\`\`\`bash\n${LONG}\n\`\`\``)} />))
      .not.toContain("data-command-expand");
  });
});

describe("Ask mode (SC3)", () => {
  test("the mode note and the header name it without an adapter id", () => {
    const note = { code: "effective_mode", mode: "default" };
    expect(formatModeNote(note, STRINGS_EN)).toBe("Effective mode: Ask");
    expect(formatModeNote(note, STRINGS_ZH)).toBe("有效模式：询问");
    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const mode = getWorkItemEffectiveMode({ effectiveMode: { id: "default", name: "Manual" } } as WorkItem)!;
      expect(mode.label).toBe(locale === "en" ? "Ask" : "询问");
      expect(formatWorkItemEffectiveModeTitle(mode)).not.toContain("(default)");
      const bare = getWorkItemEffectiveMode({ effectiveMode: { id: "default", name: "default" } } as WorkItem)!;
      expect(formatWorkItemEffectiveModeTitle(bare)).not.toContain("default");
    }
  });
});

describe("Known server messages and leftover English (SC4)", () => {
  const NO_BASE = "No first-parent base for this feature. Provide a base commit";

  test("the missing base commit is Chinese in the sample rail, unknown messages stay", async () => {
    expect(localizeBoardDisabledReason(NO_BASE, "en")).toBe(NO_BASE);
    expect(localizeBoardDisabledReason(NO_BASE, "zh")).toMatch(/^[^A-Za-z]+$/);
    expect(localizeBoardDisabledReason("Something else", "zh")).toBe("Something else");

    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardSampleScene("records", "summary", "header-fields");
    if (res.status !== "ok") throw new Error("no sample");
    const sample = {
      ...res.sample, runningVerify: undefined,
      verifyIntent: { code: "verify_sample" as const, params: { featureId: "summary", sampleId: "header-fields" }, enabled: true, disabledReason: null },
    };
    setUiLocale("zh");
    const render = (verifyError: string) => renderToStaticMarkup(
      <L2SampleRail
        rail={buildL2RailViewModel(sample as typeof res.sample, null, undefined, { verifyError })}
        onVerifySample={noop} onDispatchIntent={noop}
      />,
    );
    expect(render(NO_BASE)).not.toContain("first-parent");
    expect(render(NO_BASE)).toContain(localizeBoardDisabledReason(NO_BASE, "zh")!);
    expect(render("Something else")).toContain("Something else");
  });

  test("the Move dialog speaks the interface language and names each place once", async () => {
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("no scene");
    const { scene } = res;
    const names = [...scene.map.features.map(f => f.name), ...scene.rail.branches.map(b => b.name), ...scene.rail.features.map(f => f.title)]
      .sort((a, b) => b.length - a.length);
    const dialog = () => renderToStaticMarkup(
      <MoveFeatureDialog scene={scene} featureId="lookup" busy={false} onConfirmMove={async () => {}} onClose={noop} />,
    );
    setUiLocale("zh");
    let zh = dialog();
    for (const name of names) zh = zh.replaceAll(name, "");
    expect(visible(zh)).not.toMatch(/[A-Za-z]{2,}/);
    for (const [, label] of zh.matchAll(/(?:aria-label|title)="([^"]*)"/g)) {
      expect(label).not.toMatch(/[A-Za-z]{2,}/);
    }
    expect(zh).not.toContain("说");
    setUiLocale("en");
    const en = visible(dialog());
    expect(en).not.toMatch(/Current\|Current|Swap\|Swap|Next\|Next|Gap\|Empty/);
    expect(buildMoveSlotOptions(scene, "lookup").options.find(o => o.kind === "next")!.label).toBe("Next place");
  });

  test("a feature without samples mentions it once, in the interface language", async () => {
    const stub = createM8StubRuntime();
    const res = await stub.api.getBoardScene("records");
    if (res.status !== "ok") throw new Error("no scene");
    const scene = structuredClone(res.scene);
    const feature = scene.rail.features[0]!;
    feature.samples = { ...feature.samples, count: 0, visibleCount: 0, items: [] };
    feature.primaryReason = { code: "no_samples", text: "No samples yet." };
    feature.statusSentence = "No samples yet.";
    for (const [locale, own] of [["zh", STRINGS_ZH], ["en", STRINGS_EN]] as const) {
      setUiLocale(locale);
      const html = renderToStaticMarkup(
        <L1FeatureRail rail={buildL1RailViewModel(scene, feature.featureId)!} mutationBusy={false} onDispatchIntent={noop} onJumpToSession={noop} />,
      );
      expect(html).not.toContain("No samples yet");
      expect(html).not.toContain("暂无样例");
      expect(html.split(own.board.railEmpty.noSamples)).toHaveLength(2);
    }
  });
});

describe("Demo states", () => {
  test("Task #9 has a failed check with colour codes and a forty-line command", async () => {
    const stub = createM8StubRuntime();
    const item = (await stub.m8.listWorkItems("records")).workItems.find(w => w.id === "task-9")!;
    const detail = item.checks?.outcome === "failed" ? item.checks.detail! : "";
    expect(detail).toContain(`${ESC}[31m`);
    expect(stripCheckOutput(detail)).toContain('expect(ids[0]).toBe("R-101")');
    const timeline = await stub.api.getSessionEvents("worker-9");
    const command = timeline.flatMap(({ event }) => event.kind === "tool_call" ? [event.title] : [])[0]!;
    expect(command.split("\n")).toHaveLength(40);
  });
});
