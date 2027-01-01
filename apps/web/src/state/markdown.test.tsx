import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentEvent,
  ConversationCardEntry,
  ConversationEntry,
  SessionInfo,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS_EN, STRINGS_ZH, setUiLocale } from "../i18n/strings.js";
import { deriveCardSupersedingMaps } from "./m8-cards.js";
import {
  MARKDOWN_COPY_FEEDBACK_MS,
  MAX_MARKDOWN_LENGTH,
  copyMarkdownSource,
  createCopyMarkdownController,
  decodeBasicHtmlEntities,
  evaluateMarkdownUrl,
  isExternalHostname,
  parseMarkdownDocument,
  parseUserInlineNodes,
  parseUserMessageSegments,
  type MarkdownCopyState,
} from "./markdown.js";
import { buildReviewVerdictViewModel } from "./m8-checks.js";
import { ReviewVerdictLine } from "../views/CheckEvidence.js";
import { deriveSessionViewModel } from "./viewModels.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
} from "../views/ConversationCardView.js";
import { ConversationView } from "../views/ConversationView.js";
import { HistoryView } from "../views/HistoryView.js";
import {
  CopyMarkdownButtonView,
  InlineMarkdownText,
  MarkdownText,
  UserMessageText,
} from "../views/MarkdownText.js";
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

describe("Markdown URL policy", () => {
  it("allows absolute http, https, and mailto URLs with external-looking hosts", () => {
    expect(evaluateMarkdownUrl("https://example.com/docs?a=1&b=2#top")).toEqual({
      href: "https://example.com/docs?a=1&b=2#top",
      host: "example.com",
    });
    expect(evaluateMarkdownUrl("http://docs.example.org:8080/guide")).toEqual({
      href: "http://docs.example.org:8080/guide",
      host: "docs.example.org:8080",
    });
    expect(evaluateMarkdownUrl("https://x.example/p")).toEqual({
      href: "https://x.example/p",
      host: "x.example",
    });
    expect(evaluateMarkdownUrl("https://example.com/q?a=1&amp;b=2")).toEqual({
      href: "https://example.com/q?a=1&b=2",
      host: "example.com",
    });
    expect(evaluateMarkdownUrl("mailto:team@example.com")).toEqual({
      href: "mailto:team@example.com",
      host: "example.com",
    });
    expect(evaluateMarkdownUrl("mailto:alice+tag@sub.example.org?subject=Hi")).toEqual({
      href: "mailto:alice+tag@sub.example.org?subject=Hi",
      host: "sub.example.org",
    });
  });

  it("rejects unsafe schemes, obfuscations, relative URLs, and protocol-relative URLs", () => {
    const rejected = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "JAVASCRIPT:void(0)",
      "&#106;avascript:alert(1)",
      "&#x6a;avascript:alert(1)",
      "&#106avascript:alert(1)",
      "java&#x73;cript:alert(1)",
      "java&#x09;script:alert(1)",
      "javascript&colon;alert(1)",
      "  javascript:alert(1)",
      "\tjavascript:alert(1)",
      "\njavascript:alert(1)",
      "\x01javascript:alert(1)",
      "\x00https://example.com",
      "https://example.com/\x07bad",
      "  https://example.com",
      "data:text/html,<script>alert(1)</script>",
      "DATA:text/plain,hello",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "file://localhost/etc/hosts",
      "/api/sessions",
      "./local.md",
      "../secret.txt",
      "relative/path",
      "#section",
      "?query=1",
      "//example.com/path",
      "//localhost:4317/api",
      "https:example.com",
    ];

    for (const url of rejected) {
      expect(evaluateMarkdownUrl(url)).toBeNull();
    }
  });

  it("rejects localhost, loopback, IP literals, private/link-local ranges, single-label, *.local, and credentials", () => {
    const rejected = [
      "http://localhost",
      "http://localhost:4317/api",
      "https://localhost./path",
      "https://app.localhost/path",
      "http://127.0.0.1",
      "http://127.0.0.1:4317",
      "http://127.0.0.2/",
      "http://[::1]",
      "http://[::1]:4317/",
      "http://[::ffff:127.0.0.1]/",
      "http://10.0.0.1/",
      "http://10.255.255.254/admin",
      "http://192.168.1.1/",
      "http://172.16.0.1/",
      "http://172.31.255.254/",
      "http://169.254.169.254/latest/meta-data/",
      "http://8.8.8.8/",
      "http://1.1.1.1/",
      "http://0.0.0.0/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://0177.0.0.1/",
      "http://[2606:4700:4700::1111]/",
      "https://intranet/dashboard",
      "http://server:8080/status",
      "http://printer.local",
      "https://my-mac.local./api",
      "https://sub.device.local/info",
      "https://user:pass@example.com/path",
      "https://user@example.com/path",
      "https://@example.com/path",
      "https://user&#x3a;pass&#x40;example.com/path",
      "mailto:admin@localhost",
      "mailto:admin@127.0.0.1",
      "mailto:admin@printer.local",
      "mailto:admin@intranet",
      "mailto:",
      "mailto://example.com",
    ];

    for (const url of rejected) {
      expect(evaluateMarkdownUrl(url)).toBeNull();
    }
    expect(isExternalHostname("example.com")).toBe(true);
    expect(isExternalHostname("127.0.0.1")).toBe(false);
    expect(isExternalHostname("foo.local")).toBe(false);
  });

  it("renders allowed links with target, rel, and host title, and keeps disallowed links inert", () => {
    const md = [
      "[Docs](https://docs.example.com/guide)",
      "[Email](mailto:team@example.org)",
      "[XSS](javascript:alert(1))",
      "[EntityXSS](&#106;avascript:alert(1))",
      "[Local](http://127.0.0.1:4317/api)",
      "[Creds](https://user:pass@example.com/secret)",
      "[Rel](/api/sessions)",
    ].join(" | ");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain(
      '<a href="https://docs.example.com/guide" target="_blank" rel="noopener noreferrer" title="docs.example.com" class="md-link">Docs</a>',
    );
    expect(html).toContain(
      '<a href="mailto:team@example.org" target="_blank" rel="noopener noreferrer" title="example.org" class="md-link">Email</a>',
    );
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("127.0.0.1");
    expect(html).not.toContain("user:pass");
    expect(html).not.toContain('href="/api/sessions"');
    expect(html).toContain(">XSS<");
    expect(html).toContain(">EntityXSS<");
    expect(html).toContain(">Local<");
    expect(html).toContain(">Creds<");
    expect(html).toContain(">Rel<");
  });
});

describe("MarkdownText rendering", () => {
  it("renders raw HTML payloads as visible escaped text and emits no dangerous elements", () => {
    const md = [
      "<script>alert(1)</script>",
      "",
      "Inline <img src=x onerror=alert(1)> payload.",
      "",
      '<iframe src="https://evil.example"></iframe>',
      "",
      '<a href="javascript:alert(1)">raw anchor</a>',
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<iframe\b/i);
    expect(html).not.toMatch(/<a\b/i);
    expect(html).not.toMatch(/<[^>]+\bonerror\s*=/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;iframe src=&quot;https://evil.example&quot;&gt;&lt;/iframe&gt;");
  });

  it("renders images as inert [Image: alt] text with no <img> element", () => {
    const html = renderToStaticMarkup(
      <MarkdownText text={"![a](https://x.example/p.png) and ![](https://x.example/b.png)"} />,
    );

    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toContain("x.example");
    expect(html).toContain("[Image: a]");
    expect(html).toContain("[Image]");
  });

  it("renders GFM tables inside a horizontal scroll wrapper with cell alignment", () => {
    const md = [
      "| Name | Count | Notes |",
      "| :--- | :---: | ---: |",
      "| `Array<T>` | 3 | a & b |",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain('<div class="md-table-wrap"><table class="md-table">');
    expect(html).toContain('<th style="text-align:left">Name</th>');
    expect(html).toContain('<th style="text-align:center">Count</th>');
    expect(html).toContain('<th style="text-align:right">Notes</th>');
    expect(html).toContain('<code class="md-codespan">Array&lt;T&gt;</code>');
    expect(html).toContain("a &amp; b");
    expect(html).not.toContain("&amp;lt;");
    expect(html).not.toContain("&amp;amp;");
  });

  it("renders fenced code, inline code, and prose without double-escaping generics or ampersands", () => {
    const md = [
      'Prose with Array<T> and a & b plus "quotes".',
      "",
      "Inline `Array<T> & a` and literal `&lt;div&gt;`.",
      "",
      "```ts",
      'const items: Array<T> = a & b ? "x" : \'y\';',
      "```",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain("Prose with Array&lt;T&gt; and a &amp; b plus &quot;quotes&quot;.");
    expect(html).toContain('<code class="md-codespan">Array&lt;T&gt; &amp; a</code>');
    expect(html).toContain('<code class="md-codespan">&amp;lt;div&amp;gt;</code>');
    expect(html).toContain('<div class="md-code-lang">ts</div>');
    expect(html).toContain(
      '<pre class="md-pre"><code>const items: Array&lt;T&gt; = a &amp; b ? &quot;x&quot; : &#x27;y&#x27;;</code></pre>',
    );
  });

  it("renders read-only GFM task lists and properly nested lists", () => {
    const md = [
      "- [x] Done task",
      "- [ ] Open task",
      "  1. First nested step",
      "  2. Second nested step",
      "     - Deep bullet",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain(
      '<li class="md-task-item"><input type="checkbox" class="md-task-checkbox" disabled="" readOnly="" checked=""/>Done task</li>',
    );
    expect(html).toContain(
      '<li class="md-task-item"><input type="checkbox" class="md-task-checkbox" disabled="" readOnly=""/>Open task<ol class="md-list"><li>First nested step</li><li>Second nested step<ul class="md-list"><li>Deep bullet</li></ul></li></ol></li>',
    );

    const looseHtml = renderToStaticMarkup(
      <MarkdownText text={"- [x] Loose done\n\n  Second paragraph\n\n- [ ] Loose open"} />,
    );
    expect(looseHtml).toContain(
      '<input type="checkbox" class="md-task-checkbox" disabled="" readOnly="" checked=""/>Loose done',
    );
    expect(looseHtml).toContain("<p class=\"md-p\">Second paragraph</p>");
    expect(looseHtml).toContain(
      '<input type="checkbox" class="md-task-checkbox" disabled="" readOnly=""/>Loose open',
    );
  });

  it("supports headings, emphasis, strikethrough, blockquotes, horizontal rules, and autolinks", () => {
    const md = [
      "# Heading 1",
      "## Heading 2",
      "### Heading 3",
      "",
      "**bold** *italic* ~~gone~~",
      "",
      "> Quoted note",
      "",
      "---",
      "",
      "See https://example.com/status",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain('<h1 class="md-heading md-h1">Heading 1</h1>');
    expect(html).toContain('<h2 class="md-heading md-h2">Heading 2</h2>');
    expect(html).toContain('<h3 class="md-heading md-h3">Heading 3</h3>');
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<del>gone</del>");
    expect(html).toContain('<blockquote class="md-blockquote"><p class="md-p">Quoted note</p></blockquote>');
    expect(html).toContain('<hr class="md-hr"/>');
    expect(html).toContain(
      '<a href="https://example.com/status" target="_blank" rel="noopener noreferrer" title="example.com" class="md-link">https://example.com/status</a>',
    );
  });

  it("resets white-space on the markdown root and enables horizontal scroll for code and tables in styles.css", () => {
    const css = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    expect(css).toMatch(/\.md-root\s*\{[^}]*white-space:\s*normal;/);
    expect(css).toMatch(/\.md-pre\s*\{[^}]*white-space:\s*pre;[^}]*overflow-x:\s*auto;/);
    expect(css).toMatch(/\.md-table-wrap\s*\{[^}]*overflow-x:\s*auto;/);
  });
});

describe("Markdown streaming and ceiling behavior", () => {
  it("renders every streaming prefix without throwing, keeps links inert while streaming, and matches one-shot on completion", () => {
    const chunks = [
      "## Summary\n\nCheck [the ",
      "docs](https://example.com/gu",
      "ide) and `Array<T>`.\n\n```",
      "ts\nconst x: Array<T> = a",
      " & b;\n```\n\n| Col A | Col B |\n| :",
      "--- | --- |\n| 1 | 2 |\n\nNote <img src=x on",
      "error=alert(1)> end.",
    ];

    let accumulated = "";
    for (const chunk of chunks) {
      accumulated += chunk;
      const streamingHtml = renderToStaticMarkup(
        <MarkdownText text={accumulated} streaming={true} />,
      );
      expect(streamingHtml).not.toMatch(/<a\b/i);
      expect(streamingHtml).not.toContain("href=");
      expect(streamingHtml).not.toMatch(/<img\b/i);
    }

    const fullReply = chunks.join("");
    const completedFromStream = renderToStaticMarkup(
      <MarkdownText text={accumulated} streaming={false} />,
    );
    const oneShot = renderToStaticMarkup(<MarkdownText text={fullReply} />);

    expect(completedFromStream).toBe(oneShot);
    expect(completedFromStream).toContain(
      '<a href="https://example.com/guide" target="_blank" rel="noopener noreferrer" title="example.com" class="md-link">the docs</a>',
    );
    expect(completedFromStream).toContain("<table");
    expect(completedFromStream).toContain("<pre class=\"md-pre\"><code>const x: Array&lt;T&gt; = a &amp; b;</code></pre>");
  });

  it("handles 64 KiB pathological inputs within a bounded time and falls back to verbatim plain text above 65,536 code units", () => {
    const pathologicalInputs = [
      ("[".repeat(32_768) + "]".repeat(32_768)).slice(0, MAX_MARKDOWN_LENGTH),
      ("*a ".repeat(22_000)).slice(0, MAX_MARKDOWN_LENGTH),
      ("[a](".repeat(16_384)).slice(0, MAX_MARKDOWN_LENGTH),
      ("> ".repeat(30_000) + "hi").slice(0, MAX_MARKDOWN_LENGTH),
    ];

    const start = performance.now();
    for (const input of pathologicalInputs) {
      expect(input.length).toBeLessThanOrEqual(MAX_MARKDOWN_LENGTH);
      const html = renderToStaticMarkup(<MarkdownText text={input} />);
      expect(html.length).toBeGreaterThan(0);
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(1000);

    const exactBoundary = "**bold** " + "a".repeat(MAX_MARKDOWN_LENGTH - "**bold** ".length);
    expect(exactBoundary.length).toBe(MAX_MARKDOWN_LENGTH);
    expect(parseMarkdownDocument(exactBoundary).kind).toBe("blocks");
    expect(renderToStaticMarkup(<MarkdownText text={exactBoundary} />)).toContain("<strong>bold</strong>");

    const overCeiling = "**bold** [link](https://example.com) " + "a".repeat(MAX_MARKDOWN_LENGTH);
    expect(overCeiling.length).toBeGreaterThan(MAX_MARKDOWN_LENGTH);
    expect(parseMarkdownDocument(overCeiling)).toEqual({ kind: "plain", text: overCeiling });
    const overHtml = renderToStaticMarkup(<MarkdownText text={overCeiling} />);
    expect(overHtml).toContain("md-plain");
    expect(overHtml).toContain("**bold** [link](https://example.com)");
    expect(overHtml).not.toContain("<strong>");
    expect(overHtml).not.toMatch(/<a\b/i);
  });
});

describe("Rendered vs literal web surfaces", () => {
  it("renders markdown for coordinator replies and keeps person messages literal in ConversationView", async () => {
    const stub = createM8StubRuntime();
    const { conversation } = await stub.m8.getConversation("records");

    const entries: ConversationEntry[] = [
      {
        id: "user-1",
        projectId: conversation.projectId,
        seq: 1,
        createdAt: "2026-12-07T10:00:00.000Z",
        kind: "message",
        message: {
          role: "user",
          text: "**user literal** [not a link](https://example.com)",
          anchors: [],
        },
      },
      {
        id: "coord-complete",
        projectId: conversation.projectId,
        seq: 2,
        createdAt: "2026-12-07T10:01:00.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "sess-1",
          status: "complete",
          text: "**coordinator bold** and [guide](https://example.com/guide)",
        },
      },
      {
        id: "coord-streaming",
        projectId: conversation.projectId,
        seq: 3,
        createdAt: "2026-12-07T10:02:00.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "sess-1",
          status: "streaming",
          text: "**streaming bold** [pending](https://example.com/pending)",
        },
      },
      {
        id: "coord-interrupted",
        projectId: conversation.projectId,
        seq: 4,
        createdAt: "2026-12-07T10:03:00.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "sess-1",
          status: "interrupted",
          text: "**interrupted bold** [partial](https://example.com/partial)",
        },
      },
    ];

    const html = renderToStaticMarkup(
      <ConversationView
        conversation={conversation}
        entries={entries}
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

    // Person message stays literal
    expect(html).toContain(
      '<div class="msg-text">**user literal** [not a link](https://example.com)</div>',
    );
    // Completed coordinator reply renders markdown + active external link
    expect(html).toContain("<strong>coordinator bold</strong>");
    expect(html).toContain(
      '<a href="https://example.com/guide" target="_blank" rel="noopener noreferrer" title="example.com" class="md-link">guide</a>',
    );
    // Streaming coordinator reply renders markdown, keeps link inert, and places caret outside .md-root
    expect(html).toContain("<strong>streaming bold</strong>");
    expect(html).not.toContain('href="https://example.com/pending"');
    expect(html).toMatch(/<\/div><span class="stream-caret"/);
    // Interrupted coordinator reply preserves formatting while keeping links inert
    expect(html).toContain("<strong>interrupted bold</strong>");
    expect(html).not.toContain('href="https://example.com/partial"');
  });

  it("renders markdown for brief, coordinator task messages, worker and subagent replies, while keeping user messages and thoughts literal in TaskPanel", async () => {
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const baseItem = workItems[0]!;
    const item: WorkItem = {
      ...baseItem,
      brief: "**Brief bold** with `Array<T>` and [spec](https://example.com/spec)",
    };

    const detail: WorkItemDetailResponse = {
      revision: 1,
      workItem: item,
      messages: [
        {
          id: "tm-coord",
          workItemId: item.id,
          source: "coordinator",
          text: "**Coordinator task msg** with [docs](https://example.com/task)",
          createdAt: "2026-12-07T10:00:00.000Z",
          delivery: "delivered",
        },
        {
          id: "tm-user",
          workItemId: item.id,
          source: "user",
          text: "**User task literal** [no link](https://example.com/user)",
          createdAt: "2026-12-07T10:01:00.000Z",
          delivery: "delivered",
        },
      ],
      cards: [],
      diff: null,
    };

    const workerEvents: AgentEvent[] = [
      { kind: "user_message", text: "**Worker prompt literal**" },
      { kind: "agent_thought", messageId: "th-1", text: "**Thought stays literal**" },
      {
        kind: "agent_message",
        messageId: "m-1",
        text: "**Worker reply** and [ref](https://example.com/worker)",
        final: true,
      },
      {
        kind: "agent_message",
        messageId: "m-2",
        text: "**Worker streaming** [wait](https://example.com/wait)",
        final: false,
      },
      { kind: "subagent", subagentId: "sub-1", title: "Helper", state: "idle" },
      {
        kind: "agent_message",
        subagentId: "sub-1",
        messageId: "sub-m-1",
        text: "**Subagent reply**",
        final: true,
      },
      {
        kind: "agent_thought",
        subagentId: "sub-1",
        messageId: "sub-th-1",
        text: "**Subagent thought literal**",
      },
    ];

    const html = renderToStaticMarkup(
      <TaskPanel
        workItem={item}
        detail={detail}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents}
        workItems={[item]}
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

    // Rendered markdown surfaces
    expect(html).toContain("<strong>Brief bold</strong>");
    expect(html).toContain('<code class="md-codespan">Array&lt;T&gt;</code>');
    expect(html).toContain('href="https://example.com/spec"');
    expect(html).toContain("<strong>Coordinator task msg</strong>");
    expect(html).toContain('href="https://example.com/task"');
    expect(html).toContain("<strong>Worker reply</strong>");
    expect(html).toContain('href="https://example.com/worker"');
    expect(html).toContain("<strong>Worker streaming</strong>");
    expect(html).not.toContain('href="https://example.com/wait"');
    expect(html).toContain("<strong>Subagent reply</strong>");

    // Literal surfaces
    expect(html).toContain(
      '<div class="msg-text">**User task literal** [no link](https://example.com/user)</div>',
    );
    expect(html).toContain('<div class="thought-text">**Thought stays literal**</div>');
    expect(html).toContain('<div class="thought-text">**Subagent thought literal**</div>');
  });

  it("renders safe markdown in question cards without raw HTML or copy controls", () => {
    const entry: ConversationCardEntry = {
      id: "card-q-md",
      projectId: "records",
      seq: 10,
      createdAt: "2026-12-07T10:05:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-1",
        text: "**Use bold** with `inline-code` and [docs](https://example.com) <script>x</script>",
        resolution: null,
      },
    };

    const html = renderToStaticMarkup(
      <ConversationCardView
        entry={entry}
        workItemsById={new Map()}
        cardSuperseding={deriveCardSupersedingMaps([entry])}
        callbacks={noopCallbacks}
      />,
    );

    expect(html).toContain("<strong>Use bold</strong>");
    expect(html).toContain('<code class="md-codespan">inline-code</code>');
    expect(html).toContain('href="https://example.com/"');
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("**Use bold**");
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toContain("md-copy-btn");
  });
});

function countCopyButtons(html: string): number {
  return (html.match(/class="md-copy-btn"/g) ?? []).length;
}

describe("Copy Markdown control (21.2)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  it("renders the Copy control on completed coordinator replies only, not while streaming or on person messages", async () => {
    const stub = createM8StubRuntime();
    const { conversation } = await stub.m8.getConversation("records");

    const entries: ConversationEntry[] = [
      {
        id: "user-1",
        projectId: conversation.projectId,
        seq: 1,
        createdAt: "2026-12-07T10:00:00.000Z",
        kind: "message",
        message: {
          role: "user",
          text: "**person prompt** [x](https://x.example)",
          anchors: [],
        },
      },
      {
        id: "coord-complete",
        projectId: conversation.projectId,
        seq: 2,
        createdAt: "2026-12-07T10:01:00.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "sess-1",
          status: "complete",
          text: "**done reply**",
        },
      },
      {
        id: "coord-streaming",
        projectId: conversation.projectId,
        seq: 3,
        createdAt: "2026-12-07T10:02:00.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "sess-1",
          status: "streaming",
          text: "**still streaming**",
        },
      },
    ];

    const html = renderToStaticMarkup(
      <ConversationView
        conversation={conversation}
        entries={entries}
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

    // Exactly 1 copy button: only for coord-complete (not user-1, not coord-streaming).
    // Placed inside the message header beside the timestamp so it never covers message text.
    expect(countCopyButtons(html)).toBe(1);
    expect(html).toContain('aria-label="Copy Markdown"');
    expect(html).toContain(">Copy</button>");
    const coordHeaderMatch = html.match(
      /<div class="m8-msg-header">[\s\S]*?<div class="m8-msg-header-actions">[\s\S]*?class="md-copy-btn"[\s\S]*?class="m8-card-time"[\s\S]*?<\/div><\/div>/,
    );
    expect(coordHeaderMatch).not.toBeNull();
    const coordBodyMatch = html.match(
      /class="msg msg-agent m8-msg-coordinator[\s\S]*?<div class="msg-text">([\s\S]*?)<\/div><\/div>/,
    );
    expect(coordBodyMatch?.[1] ?? "").not.toContain("md-copy-btn");
  });

  it("renders the Copy control on Task brief, coordinator Task messages, and completed worker/subagent replies, not while streaming or on user messages and thoughts", async () => {
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const baseItem = workItems[0]!;
    const item: WorkItem = {
      ...baseItem,
      brief: "**Brief** with [spec](https://x.example)",
    };

    const detail: WorkItemDetailResponse = {
      revision: 1,
      workItem: item,
      messages: [
        {
          id: "tm-coord",
          workItemId: item.id,
          source: "coordinator",
          text: "**Coordinator instruction**",
          createdAt: "2026-12-07T10:00:00.000Z",
          delivery: "delivered",
        },
        {
          id: "tm-user",
          workItemId: item.id,
          source: "user",
          text: "**Person note**",
          createdAt: "2026-12-07T10:01:00.000Z",
          delivery: "delivered",
        },
      ],
      cards: [],
      diff: null,
    };

    const workerEvents: AgentEvent[] = [
      { kind: "user_message", text: "**Worker user prompt**" },
      { kind: "agent_thought", messageId: "th-1", text: "**Worker thought**" },
      { kind: "agent_message", messageId: "m-done", text: "**Worker done**", final: true },
      { kind: "agent_message", messageId: "m-stream", text: "**Worker streaming**", final: false },
      { kind: "subagent", subagentId: "sub-1", title: "Helper", state: "running" },
      {
        kind: "agent_message",
        subagentId: "sub-1",
        messageId: "sub-done",
        text: "**Subagent done**",
        final: true,
      },
      {
        kind: "agent_message",
        subagentId: "sub-1",
        messageId: "sub-stream",
        text: "**Subagent streaming**",
        final: false,
      },
      {
        kind: "agent_thought",
        subagentId: "sub-1",
        messageId: "sub-th-1",
        text: "**Subagent thought**",
      },
    ];

    const html = renderToStaticMarkup(
      <TaskPanel
        workItem={item}
        detail={detail}
        detailLoading={false}
        detailError={null}
        workerEvents={workerEvents}
        workItems={[item]}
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

    // Exactly 4 copy buttons: brief + coordinator task msg + completed worker reply + completed subagent reply.
    // Excluded: user task msg, worker user_message, worker/subagent thoughts, streaming worker & subagent replies.
    expect(countCopyButtons(html)).toBe(4);
  });

  it("never renders the Copy control on History views", () => {
    const session: SessionInfo = {
      id: "hist-1",
      projectId: "records",
      profileId: "default:claude",
      agentId: "claude",
      title: "Historical session",
      cwd: "/tmp/repo",
      status: "closed",
      createdAt: "2026-12-07T09:00:00.000Z",
    };
    const events: AgentEvent[] = [
      { kind: "user_message", text: "**History prompt**" },
      { kind: "agent_message", messageId: "hm-1", text: "**History reply** [a](https://x.example)", final: true },
    ];
    const vm = deriveSessionViewModel(session, events);
    const html = renderToStaticMarkup(
      <HistoryView
        sessions={[vm]}
        runs={[]}
        timelines={new Map([[session.id, events]])}
      />,
    );

    expect(html).toContain("**History reply** [a](https://x.example)");
    expect(html).not.toContain("md-copy-btn");
  });

  it("renders the Copy control above the 64 KiB plain-text ceiling when complete, and hides it while streaming", () => {
    const overCeiling = "**bold** [a](https://x.example) " + "x".repeat(MAX_MARKDOWN_LENGTH);
    expect(overCeiling.length).toBeGreaterThan(MAX_MARKDOWN_LENGTH);

    const completeHtml = renderToStaticMarkup(<MarkdownText text={overCeiling} />);
    expect(completeHtml).toContain("md-plain");
    expect(countCopyButtons(completeHtml)).toBe(1);

    const streamingHtml = renderToStaticMarkup(<MarkdownText text={overCeiling} streaming={true} />);
    expect(streamingHtml).toContain("md-plain");
    expect(countCopyButtons(streamingHtml)).toBe(0);
  });

  it("copies exact markdown source via navigator.clipboard.writeText and handles rejection or missing clipboard without throwing", async () => {
    const exactSource = [
      "## Task brief",
      "",
      "Use **bold** with [a](https://x.example) and a table:",
      "",
      "| Col 1 | Col 2 |",
      "| :--- | ---: |",
      "| `Array<T>` | 42 |",
    ].join("\n");

    const written: string[] = [];
    const states: MarkdownCopyState[] = [];
    const scheduled: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];

    const controller = createCopyMarkdownController({
      getText: () => exactSource,
      onStateChange: state => states.push(state),
      clipboard: {
        writeText: async text => {
          written.push(text);
        },
      },
      setTimer: (fn, ms) => {
        const entry = { fn, ms, cleared: false };
        scheduled.push(entry);
        return entry;
      },
      clearTimer: id => {
        (id as { cleared: boolean }).cleared = true;
      },
    });

    const ok = await controller.copy();
    expect(ok).toBe(true);
    expect(written).toEqual([exactSource]);
    expect(states).toEqual(["copied"]);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.ms).toBe(MARKDOWN_COPY_FEEDBACK_MS);

    // Timer resets feedback back to idle
    scheduled[0]!.fn();
    expect(states).toEqual(["copied", "idle"]);

    // Above 64 KiB ceiling copies the exact source verbatim as well
    const hugeSource = "**huge**\n" + "z".repeat(MAX_MARKDOWN_LENGTH + 50);
    const hugeWritten: string[] = [];
    const hugeOk = await copyMarkdownSource(hugeSource, {
      clipboard: {
        writeText: async text => {
          hugeWritten.push(text);
        },
      },
    });
    expect(hugeOk).toBe(true);
    expect(hugeWritten).toEqual([hugeSource]);

    // Rejected clipboard shows failure state without throwing
    const rejectedStates: MarkdownCopyState[] = [];
    const rejectedScheduled: Array<() => void> = [];
    const rejectedController = createCopyMarkdownController({
      getText: () => exactSource,
      onStateChange: state => rejectedStates.push(state),
      clipboard: {
        writeText: () => Promise.reject(new Error("Clipboard permission denied")),
      },
      setTimer: fn => {
        rejectedScheduled.push(fn);
        return fn;
      },
      clearTimer: () => {},
    });

    const rejectedOk = await rejectedController.copy();
    expect(rejectedOk).toBe(false);
    expect(rejectedStates).toEqual(["failed"]);
    rejectedScheduled[0]!();
    expect(rejectedStates).toEqual(["failed", "idle"]);

    // Missing clipboard shows failure state without throwing
    const missingStates: MarkdownCopyState[] = [];
    const missingController = createCopyMarkdownController({
      getText: () => exactSource,
      onStateChange: state => missingStates.push(state),
      clipboard: null,
      setTimer: () => 1,
      clearTimer: () => {},
    });

    const missingOk = await missingController.copy();
    expect(missingOk).toBe(false);
    expect(missingStates).toEqual(["failed"]);

    // Graceful fallback succeeds when clipboard is unavailable or rejects
    const fallbackWritten: string[] = [];
    const fallbackOk = await copyMarkdownSource(exactSource, {
      clipboard: {
        writeText: () => Promise.reject(new Error("Blocked")),
      },
      fallbackCopy: text => {
        fallbackWritten.push(text);
        return true;
      },
    });
    expect(fallbackOk).toBe(true);
    expect(fallbackWritten).toEqual([exactSource]);

    // Throwing fallback never crashes
    const brokenFallbackOk = await copyMarkdownSource(exactSource, {
      clipboard: null,
      fallbackCopy: () => {
        throw new Error("execCommand failed");
      },
    });
    expect(brokenFallbackOk).toBe(false);

    // Default navigator.clipboard lookup works when clipboard option is omitted
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
      const navWritten: string[] = [];
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          clipboard: {
            writeText: async (text: string) => {
              navWritten.push(text);
            },
          },
        },
      });
      expect(await copyMarkdownSource(exactSource)).toBe(true);
      expect(navWritten).toEqual([exactSource]);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "navigator", originalDescriptor);
      } else {
        delete (globalThis as { navigator?: unknown }).navigator;
      }
    }
  });

  it("exposes EN and ZH labels, accessible names, and hover/focus non-shifting CSS rules", () => {
    expect(STRINGS_EN.markdown).toEqual({
      copyLabel: "Copy",
      copyAriaLabel: "Copy Markdown",
      copiedLabel: "Copied",
      copyFailedLabel: "Copy failed",
    });
    expect(STRINGS_ZH.markdown).toEqual({
      copyLabel: "复制",
      copyAriaLabel: "复制 Markdown",
      copiedLabel: "已复制",
      copyFailedLabel: "复制失败",
    });

    setUiLocale("en");
    const enIdle = renderToStaticMarkup(<CopyMarkdownButtonView copyState="idle" onClick={() => {}} />);
    const enCopied = renderToStaticMarkup(
      <CopyMarkdownButtonView copyState="copied" onClick={() => {}} />,
    );
    const enFailed = renderToStaticMarkup(
      <CopyMarkdownButtonView copyState="failed" onClick={() => {}} />,
    );
    expect(enIdle).toContain('aria-label="Copy Markdown"');
    expect(enIdle).toContain(">Copy</button>");
    expect(enCopied).toContain('data-copy-state="copied"');
    expect(enCopied).toContain(">Copied</button>");
    expect(enFailed).toContain('data-copy-state="failed"');
    expect(enFailed).toContain(">Copy failed</button>");

    setUiLocale("zh");
    const zhMarkdown = renderToStaticMarkup(<MarkdownText text="**你好**" />);
    const zhCopied = renderToStaticMarkup(
      <CopyMarkdownButtonView copyState="copied" onClick={() => {}} />,
    );
    const zhFailed = renderToStaticMarkup(
      <CopyMarkdownButtonView copyState="failed" onClick={() => {}} />,
    );
    expect(zhMarkdown).toContain('aria-label="复制 Markdown"');
    expect(zhMarkdown).toContain(">复制</button>");
    expect(zhCopied).toContain('data-copy-state="copied"');
    expect(zhCopied).toContain(">已复制</button>");
    expect(zhFailed).toContain('data-copy-state="failed"');
    expect(zhFailed).toContain(">复制失败</button>");

    const css = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(css).toMatch(/\.md-copy-btn\s*\{[^}]*position:\s*absolute;[^}]*opacity:\s*0;/);
    expect(css).toContain(".md-root:hover .md-copy-btn");
    expect(css).toContain(".md-root:focus-within .md-copy-btn");
    expect(css).toContain(".m8-msg-coordinator:hover .md-copy-btn");
    expect(css).toContain(".m8-msg-coordinator:focus-within .md-copy-btn");
    expect(css).toContain(".md-copy-btn:focus-visible");
    expect(shellCss).toMatch(/\.m8-msg-header\s+\.md-copy-btn\s*\{[^}]*position:\s*static;/);
  });

  it("renders triple-backtick fenced code blocks in user messages safely while keeping ordinary prose literal and allowing wide pre blocks to scroll", () => {
    expect(parseUserMessageSegments("**plain** [no link](https://example.com)")).toBeNull();

    const fencedText = [
      "Check this wide snippet:",
      "```ts",
      `const x = "${"Z".repeat(200)}"; // <script>alert(1)</script>`,
      "```",
      "And **keep asterisks literal**.",
    ].join("\n");

    const segments = parseUserMessageSegments(fencedText);
    expect(segments).toEqual([
      { kind: "text", text: "Check this wide snippet:" },
      { kind: "code", lang: "ts", text: `const x = "${"Z".repeat(200)}"; // <script>alert(1)</script>` },
      { kind: "text", text: "And **keep asterisks literal**." },
    ]);

    const html = renderToStaticMarkup(<UserMessageText text={fencedText} />);
    expect(html).toContain('<div class="md-code-block" data-lang="ts">');
    expect(html).toContain('<div class="md-code-lang">ts</div>');
    expect(html).toContain('<pre class="md-pre"><code>');
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain("And **keep asterisks literal**.");
    expect(html).not.toContain("<strong>");

    const stylesCss = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(stylesCss).toMatch(/\.msg-text\s+pre\s*\{[^}]*max-width:\s*100%;[^}]*overflow-x:\s*auto;/su);
    expect(shellCss).toMatch(/\.m8-task-msg\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/su);
  });

  it("renders inline code spans in user messages like agent messages while keeping plain prose, Shift+Enter newlines, and HTML-like text literal", () => {
    // Plain text without balanced backticks returns null and renders verbatim
    expect(parseUserInlineNodes("Plain text with **bold** and [link](https://example.com)")).toBeNull();
    expect(parseUserInlineNodes("Unclosed ` backtick stays literal")).toBeNull();
    expect(renderToStaticMarkup(<UserMessageText text={"Line 1\nLine 2 **bold**"} />)).toBe(
      "Line 1\nLine 2 **bold**",
    );

    // Inline code only (no fenced block): renders <code class="md-codespan"> without backticks and preserves newlines
    const inlineOnly = "Call `myHelperFn()` on line 1\nand `<b>not html</b>` plus **literal** <script>alert(1)</script>.";
    expect(parseUserInlineNodes(inlineOnly)).toEqual([
      { kind: "text", text: "Call " },
      { kind: "codespan", text: "myHelperFn()" },
      { kind: "text", text: " on line 1\nand " },
      { kind: "codespan", text: "<b>not html</b>" },
      { kind: "text", text: " plus **literal** <script>alert(1)</script>." },
    ]);

    const inlineHtml = renderToStaticMarkup(<UserMessageText text={inlineOnly} />);
    expect(inlineHtml).toContain('<code class="md-codespan">myHelperFn()</code>');
    expect(inlineHtml).toContain('<code class="md-codespan">&lt;b&gt;not html&lt;/b&gt;</code>');
    expect(inlineHtml).toContain("on line 1\nand ");
    expect(inlineHtml).toContain("plus **literal** &lt;script&gt;alert(1)&lt;/script&gt;.");
    expect(inlineHtml).not.toContain("`myHelperFn()`");
    expect(inlineHtml).not.toContain("<strong>");
    expect(inlineHtml).not.toMatch(/<script\b/i);
    expect(inlineHtml).not.toMatch(/<b\b/i);
    expect(inlineHtml).not.toContain("md-root");

    // Multi-backtick span preserves inner backtick
    const multiHtml = renderToStaticMarkup(
      <UserMessageText text={"Wrap ``a ` b`` cleanly"} />,
    );
    expect(multiHtml).toContain('<code class="md-codespan">a ` b</code>');

    // Combined fenced code block + inline code span in surrounding prose
    const combined = [
      "Inspect `myHelperFn()` before editing:",
      "```ts",
      `export const x = "${"a".repeat(200)}";`,
      "```",
      "Keep `renderCode()` safe and **literal** <img src=x onerror=alert(1)>.",
    ].join("\n");
    const combinedHtml = renderToStaticMarkup(<UserMessageText text={combined} />);
    expect(combinedHtml).toContain('<code class="md-codespan">myHelperFn()</code>');
    expect(combinedHtml).toContain('<code class="md-codespan">renderCode()</code>');
    expect(combinedHtml).toContain('<div class="md-code-block" data-lang="ts">');
    expect(combinedHtml).toContain('<pre class="md-pre"><code>');
    expect(combinedHtml).not.toContain("`myHelperFn()`");
    expect(combinedHtml).not.toContain("`renderCode()`");
    expect(combinedHtml).toContain("**literal** &lt;img src=x onerror=alert(1)&gt;.");
    expect(combinedHtml).not.toContain("<strong>");
    expect(combinedHtml).not.toMatch(/<img\b/i);
  });
});

describe("Markdown table <br> and pre-escaped HTML entities", () => {
  it("renders bare <br> tags inside table cells as line breaks without literal tags while keeping inline code and attribute-bearing tags safe", () => {
    const md = [
      "| Column<br>Header | Details |",
      "| --- | --- |",
      "| a<br>b | c<br/>d<br />e<BR>f |",
      "| **bold<br>break** | literal `<br>` and <br onclick=alert(1)> |",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    expect(html).toContain("Column<br/>Header");
    expect(html).toContain("<td>a<br/>b</td>");
    expect(html).toContain("<td>c<br/>d<br/>e<br/>f</td>");
    expect(html).toContain("<strong>bold<br/>break</strong>");
    expect(html).toContain('<code class="md-codespan">&lt;br&gt;</code>');
    expect(html).toContain("&lt;br onclick=alert(1)&gt;");
    expect(html).not.toMatch(/<br\s+onclick/i);
    expect(html).not.toContain("&lt;br&gt;Header");
    expect(html).not.toContain("a&lt;br&gt;b");
  });

  it("decodes pre-escaped HTML entities once in Markdown and review summaries without allowing raw HTML injection", () => {
    const md = [
      "Todo &lt;id&gt; not found in &quot;backlog&quot; &amp; archive.",
      "",
      "| Error | Raw |",
      "| --- | --- |",
      "| Todo &lt;id&gt; not found | &amp;lt;stay-escaped&amp;gt; |",
      "",
      "&lt;script&gt;alert(1)&lt;/script&gt;",
      "",
      "<script>alert(2)</script>",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} />);

    // Renders once-escaped in HTML (browser displays `Todo <id> not found`, never `&lt;id&gt;`)
    expect(html).toContain(
      "Todo &lt;id&gt; not found in &quot;backlog&quot; &amp; archive.",
    );
    expect(html).toContain("<td>Todo &lt;id&gt; not found</td>");
    expect(html).not.toContain("Todo &amp;lt;id&amp;gt;");
    // Double-escaped entity decodes only once
    expect(html).toContain("<td>&amp;lt;stay-escaped&amp;gt;</td>");
    // Script tags (both pre-escaped and raw) never render as executable HTML
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");

    // Review verdict summary decodes `Todo &lt;id&gt; not found` once and stays safe
    const verdict = buildReviewVerdictViewModel({
      outcome: "concern",
      summary: "Returns 404 Todo &lt;id&gt; not found; check &lt;script&gt;x&lt;/script&gt;.",
    });
    expect(verdict?.summary).toBe("Returns 404 Todo <id> not found; check <script>x</script>.");
    const verdictHtml = renderToStaticMarkup(<ReviewVerdictLine verdict={verdict!} />);
    expect(verdictHtml).toContain("Todo &lt;id&gt; not found");
    expect(verdictHtml).not.toContain("&amp;lt;id&amp;gt;");
    expect(verdictHtml).not.toMatch(/<script\b/i);

    // Direct helper check: single-pass decoding never double-decodes
    expect(decodeBasicHtmlEntities("Todo &lt;id&gt; not found")).toBe("Todo <id> not found");
    expect(decodeBasicHtmlEntities("&amp;lt;id&amp;gt;")).toBe("&lt;id&gt;");
  });
});

describe("Markdown emphasis beside Chinese punctuation (keep-up-with-the-person 2.10)", () => {
  it("renders bold, italic, bold+italic, and strikethrough bordering Chinese punctuation in both directions", () => {
    const cases: Array<[string, string, string]> = [
      // Quoted button name from trial o (punctuation inside, CJK word immediately outside)
      ["**「导出全部 CSV」**按钮", "<strong>「导出全部 CSV」</strong>按钮", "**"],
      ["点击**「导出全部 CSV」**按钮", "点击<strong>「导出全部 CSV」</strong>按钮", "**"],
      ["按钮**「导出全部 CSV」**", "按钮<strong>「导出全部 CSV」</strong>", "**"],
      ["点击**「导出全部 CSV」**，继续", "点击<strong>「导出全部 CSV」</strong>，继续", "**"],
      ["并显示**「导出全部 CSV」**按钮）。", "并显示<strong>「导出全部 CSV」</strong>按钮）。", "**"],
      // Other CJK brackets, quotes, and full-width punctuation
      ["中文**（括号）**说明", "中文<strong>（括号）</strong>说明", "**"],
      ["中文**【标签】**说明", "中文<strong>【标签】</strong>说明", "**"],
      ["中文**《账本指南》**目录", "中文<strong>《账本指南》</strong>目录", "**"],
      ["中文**“引用内容”**说明", "中文<strong>“引用内容”</strong>说明", "**"],
      ["中文**‘单引号’**说明", "中文<strong>‘单引号’</strong>说明", "**"],
      ["**导出：**直接下载", "<strong>导出：</strong>直接下载", "**"],
      ["说明：**导出**", "说明：<strong>导出</strong>", "**"],
      ["（**加粗**）", "（<strong>加粗</strong>）", "**"],
      // ASCII punctuation inside emphasis adjacent to CJK text
      ["调用**foo()**方法", "调用<strong>foo()</strong>方法", "**"],
      // Italic
      ["*「导出全部 CSV」*按钮", "<em>「导出全部 CSV」</em>按钮", "*"],
      ["点击*「导出全部 CSV」*按钮", "点击<em>「导出全部 CSV」</em>按钮", "*"],
      ["*注意：*不要跳过", "<em>注意：</em>不要跳过", "*"],
      ["测试*（斜体）*说明", "测试<em>（斜体）</em>说明", "*"],
      // Bold + italic
      ["***「重点」***提示", "<em><strong>「重点」</strong></em>提示", "*"],
      // Strikethrough
      ["~~「导出全部 CSV」~~按钮", "<del>「导出全部 CSV」</del>按钮", "~~"],
      ["点击~~「导出全部 CSV」~~按钮", "点击<del>「导出全部 CSV」</del>按钮", "~~"],
      ["测试~~（旧功能）~~说明", "测试<del>（旧功能）</del>说明", "~~"],
      ["~~旧版：~~已移除", "<del>旧版：</del>已移除", "~~"],
      ["停用~~bar()~~方法", "停用<del>bar()</del>方法", "~~"],
    ];

    for (const [input, expectedHtml, rawMarker] of cases) {
      const html = renderToStaticMarkup(<MarkdownText text={input} showCopy={false} />);
      expect(html, `failed for input: ${input}`).toContain(expectedHtml);
      expect(html, `leaked marker for input: ${input}`).not.toContain(rawMarker);

      // InlineMarkdownText (used in collapsed Q/A lines) uses the same parser
      const inlineHtml = renderToStaticMarkup(<InlineMarkdownText text={input} />);
      expect(inlineHtml, `inline failed for input: ${input}`).toContain(expectedHtml);
      expect(inlineHtml, `inline leaked marker for input: ${input}`).not.toContain(rawMarker);
    }
  });

  it("keeps code spans, links, raw HTML sanitising, and non-emphasis syntax untouched", () => {
    const md = [
      "代码：`**「导出全部 CSV」**按钮` 与 `*「斜体」*` 与 `~~「删除」~~`。",
      "",
      "链接：[**「导出全部 CSV」**按钮](https://example.com/csv) 与 [**「本地」**链接](http://127.0.0.1:4317/local)。",
      "",
      "转义：\\*\\*「导出全部 CSV」\\*\\*按钮，变量 `foo_bar_baz` 与普通 foo_bar_baz，算式 2 * 3 * 4。",
      "",
      "未闭合：**「导出全部 CSV」 与 ~~「未闭合。",
      "",
      "HTML：**「<script>alert(1)</script>」**按钮。",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={md} showCopy={false} />);

    // Code spans keep literal delimiters untouched
    expect(html).toContain('<code class="md-codespan">**「导出全部 CSV」**按钮</code>');
    expect(html).toContain('<code class="md-codespan">*「斜体」*</code>');
    expect(html).toContain('<code class="md-codespan">~~「删除」~~</code>');

    // External links render bold CJK text inside safe <a>, local links stay inert
    expect(html).toContain(
      '<a href="https://example.com/csv" target="_blank" rel="noopener noreferrer" title="example.com" class="md-link"><strong>「导出全部 CSV」</strong>按钮</a>',
    );
    expect(html).toContain('<span class="md-link-inert"><strong>「本地」</strong>链接</span>');
    expect(html).not.toContain("127.0.0.1");

    // Escapes, intraword underscores, multiplication, and unbalanced markers stay literal
    expect(html).toContain("**「导出全部 CSV」**按钮，变量");
    expect(html).toContain("foo_bar_baz");
    expect(html).toContain("2 * 3 * 4");
    expect(html).toContain("未闭合：**「导出全部 CSV」 与 ~~「未闭合。");

    // Raw HTML inside CJK emphasis stays escaped text with zero executable tags
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain("<strong>「&lt;script&gt;alert(1)&lt;/script&gt;」</strong>按钮");

    // Person-authored messages stay literal (not parsed as Markdown emphasis)
    const userHtml = renderToStaticMarkup(<UserMessageText text="**「导出全部 CSV」**按钮" />);
    expect(userHtml).toBe("**「导出全部 CSV」**按钮");
  });

  it("renders CJK punctuation emphasis inside tables, lists, headings, and TaskPanel briefs", async () => {
    const tableAndList = [
      "### **「导出」**功能说明",
      "",
      "| 入口 | 状态 |",
      "| --- | --- |",
      "| **「导出全部 CSV」**按钮 | ~~（旧接口）~~已替换 |",
      "",
      "- 点击*「按月导出」*按钮保存文件",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownText text={tableAndList} showCopy={false} />);
    expect(html).toContain('<h3 class="md-heading md-h3"><strong>「导出」</strong>功能说明</h3>');
    expect(html).toContain("<td><strong>「导出全部 CSV」</strong>按钮</td>");
    expect(html).toContain("<td><del>（旧接口）</del>已替换</td>");
    expect(html).toContain("<li>点击<em>「按月导出」</em>按钮保存文件</li>");

    // TaskPanel brief also uses the shared parser
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const item: WorkItem = {
      ...workItems[0]!,
      brief: "调整**「导出全部 CSV」**按钮并移除~~「旧导出」~~入口。",
    };
    const panelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={item}
        detail={{ revision: 1, workItem: item, messages: [], cards: [], diff: null }}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[item]}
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
    expect(panelHtml).toContain("调整<strong>「导出全部 CSV」</strong>按钮并移除<del>「旧导出」</del>入口。");
  });
});
