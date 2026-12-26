import { afterEach, describe, expect, test } from "bun:test";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConversationEntry, ConversationMessage, Profile, ProfileCheckResult, ProjectConversation, ProjectCoordinator } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { CoordinatorConfirmContext } from "../views/ConfirmChangedCoordinator.js";
import { ConversationView } from "../views/ConversationView.js";
import { CoordinatorNotice, startFromNotice } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { ModelCombobox } from "../views/ModelCombobox.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import {
  deriveModelComboboxOptions, formatCoordinatorHeaderLabel, readCachedModelDisplayNames, writeCachedModelDisplayNames,
} from "./agent-settings.js";
import { createCoordinatorConfirmStore } from "./coordinator-confirm.js";
import { createCoordinatorStartStore } from "./coordinator-trouble.js";
import { restoreFocus } from "./focus.js";
import { executeStopCoordinatorTurn } from "./m8-cards.js";
import { buildConversationTimeline, type LiveBarViewModel } from "./m8-legibility.js";
import { createRepeatClickHandlers } from "./repeat-click.js";

afterEach(() => setUiLocale("en"));

const LOCALES: UiLocale[] = ["en", "zh"];
const code = "coordinator_configuration_changed" as const;
const project = { id: "p", name: "p", path: "/p", addedAt: "2026-12-27T10:00:00.000Z" };

const conversation = (coordinator: Partial<ProjectCoordinator>, waiting: string[] = []): ProjectConversation => ({
  projectId: "p", waitingMessageIds: waiting,
  coordinator: { profileId: "default:claude", sessionId: null, status: "error", ...coordinator },
});
const markup = (node: ReactNode) => renderToStaticMarkup(node).replaceAll("&#x27;", "'");

function transcript(messages: ConversationMessage[], locale: UiLocale = "en") {
  setUiLocale(locale);
  const entries: ConversationEntry[] = messages.map((message, index) => ({
    id: `e${index + 1}`, projectId: "p", seq: index + 1, createdAt: "2026-12-27T10:00:00.000Z", kind: "message", message,
  }));
  return markup(
    <ConversationView
      conversation={conversation({ status: "idle" })} entries={entries} nextBeforeSeq={null} loadingHistory={false} workItems={[]}
      boardScene={null} composerAnchors={[]} onLoadEarlier={async () => {}} onSendMessage={async () => {}} onRemoveAnchor={() => {}}
      onOpenBoardAnchor={() => {}} cardCallbacks={{} as CardActionCallbacks}
    />,
  );
}

describe("marks in the transcript", () => {
  const person = (text: string, stopped?: true): ConversationMessage => ({ role: "user", text, anchors: [], ...(stopped && { stopped }) });
  const reply = (text: string, failure?: true): ConversationMessage =>
    ({ role: "coordinator", text, sessionId: "s", status: "complete", ...(failure && { failure }) });

  for (const [locale, sentence] of [["en", "Stopped, won't be answered"], ["zh", "已停止，不会再回答"]] as const) {
    test(`only a stopped message says that it won't be answered (${locale})`, () => {
      const html = transcript([person("First", true), person("Second")], locale);
      expect(html.split(sentence)).toHaveLength(2);
      expect(html.indexOf(sentence)).toBeGreaterThan(html.indexOf("First"));
      expect(html.indexOf(sentence)).toBeLessThan(html.indexOf("Second"));
    });
  }

  test("a failure is one plain line without the look or actions of a reply", () => {
    const html = transcript([reply("API Error: **400**\n\nrejected", true)]);
    expect(html).toContain("m8-failure-line");
    expect(html).toContain("API Error: **400** rejected</");
    for (const part of ["m8-msg-coordinator", "md-copy-btn", "<strong>400", `>${getStrings("en").conversation.coordinatorLabel}<`]) {
      expect(html).not.toContain(part);
    }
  });

  test("a stopped answer to a question says it in its own line", () => {
    setUiLocale("en");
    const base = { projectId: "p", createdAt: "2026-12-27T10:00:00.000Z" };
    const items = buildConversationTimeline({
      workItems: [],
      entries: [
        { ...base, id: "q", seq: 1, kind: "card", card: { kind: "question", sessionId: "s", text: "Which format?",
          resolution: { status: "answered", messageId: "a", resolvedAt: base.createdAt } } },
        { ...base, id: "a", seq: 2, kind: "message", message: { ...person("CSV", true), questionCardId: "q" } as ConversationMessage },
      ],
    });
    expect(items).toMatchObject([{ kind: "qa_line", answerText: "CSV", stopped: true }]);
  });

  test("a half answer keeps the look of a reply", () => {
    const html = transcript([reply("The export has **three**")]);
    expect(html).toContain("m8-msg-coordinator");
    expect(html).toContain("<strong>three</strong>");
    expect(html).not.toContain("m8-failure-line");
  });

  test("the demo shows both marks, and its Stop marks the message it ends", async () => {
    const failed = createM8StubRuntime({ coordinator: "error-reply" });
    const { entries } = await failed.m8.getConversation("records");
    expect(entries.at(-1)).toMatchObject({ message: { role: "coordinator", failure: true } });

    const slow = createM8StubRuntime({ coordinator: "waiting-slow" });
    await slow.m8.startCoordinator("records");
    const before = await slow.m8.getConversation("records");
    await slow.m8.stopCoordinatorTurn("records", { turnId: before.conversation.coordinator!.activeTurnId! });
    const after = (await slow.m8.getConversation("records")).entries;
    expect(after.flatMap(({ id, ...entry }) => entry.kind === "message" && entry.message.role === "user" && entry.message.stopped ? [id] : []))
      .toEqual(before.conversation.waitingMessageIds!);
  });
});

describe("the reason in the header and the notice", () => {
  const header = (coordinator: ProjectCoordinator | null) => markup(
    <MiddleHeader
      project={project} coordinator={coordinator} coordinatorProfileName="Claude Code · default" mode="chat" onChangeMode={() => {}}
      onOpenCoordinatorSettings={() => {}} isDemoMode={false} rightPanelOpen={false} onToggleRightPanel={() => {}} canToggleRightPanel={false}
    />,
  );
  function both(value: ProjectConversation, locale: UiLocale) {
    setUiLocale(locale);
    const store = createCoordinatorConfirmStore(async () => {});
    const within = (node: ReactElement) => (
      <CoordinatorConfirmContext.Provider value={{ store, projectId: "p", profileName: "Claude Code", coordinator: value.coordinator }}>
        {node}
      </CoordinatorConfirmContext.Provider>
    );
    return [
      markup(within(<MiddleHeader
        project={project} coordinator={value.coordinator} mode="chat" onChangeMode={() => {}} onOpenCoordinatorSettings={() => {}}
        isDemoMode={false} rightPanelOpen={false} onToggleRightPanel={() => {}} canToggleRightPanel={false}
      />)),
      markup(within(<CoordinatorNotice
        conversation={value} placement="rail" store={createCoordinatorStartStore(async () => {})} onOpenAgentSettings={() => {}}
        focusTarget="textarea" locale={locale}
      />)),
    ];
  }

  for (const locale of LOCALES) {
    const { coordinatorTrouble, coordinator } = getStrings(locale);
    test(`a failed turn gives the same reason in both (${locale})`, () => {
      for (const html of both(conversation({ detail: "API Error: 400 rejected" }, ["m"]), locale)) expect(html).toContain("API Error: 400 rejected");
    });

    test(`a changed profile gives the same sentence in both, and never the older error (${locale})`, () => {
      const sentence = coordinatorTrouble.profileChanged("Claude Code");
      const quotaError = { model: "opus", hint: "", code: "choose_another_model" as const };
      for (const waiting of [["m"], []]) {
        for (const extra of [{ detail: "API Error: 400 rejected" }, { detail: "quota", quotaError }, { status: "closed" as const }]) {
          if (extra.status && !waiting.length) continue; // The composer's note says it then.
          for (const html of both(conversation({ ...extra, errorCode: code }, waiting), locale)) {
            expect(html).toContain(sentence);
            expect(html).not.toContain("API Error");
          }
        }
      }
      expect(header(conversation({ detail: "quota", quotaError }).coordinator)).toContain(coordinator.quotaExhaustedTitle);
    });
  }
});

describe("model names", () => {
  const profile: Profile = { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] };
  const check = (extra: Partial<ProfileCheckResult>): ProfileCheckResult =>
    ({ profileId: profile.id, auth: "authenticated", mcp: true, checkedAt: "2026-12-27T10:00:00.000Z", ...extra });
  const opus = { id: "claude-opus-5-6", name: "Opus 5.6" };
  const sonnet = { id: "claude-sonnet-5-6", name: "Sonnet 5.6" };
  function storage() {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
  }
  const label = (model: string, cachedModelNames: ReturnType<typeof readCachedModelDisplayNames>, checks: ProfileCheckResult[] = []) =>
    formatCoordinatorHeaderLabel({
      choice: { profileId: profile.id, model }, profiles: [profile], agents: [{ id: "claude", name: "Claude Code" }],
      checksByProfileId: new Map(checks.map(item => [item.profileId, item])), cachedModelNames,
    });

  test("the header has the name right after a reload, for exactly the model this browser has seen", () => {
    const kept = storage();
    writeCachedModelDisplayNames([check({ models: [opus] })], kept);
    const names = readCachedModelDisplayNames(kept);
    expect(label(opus.id, names)).toBe("Claude Code · Opus 5.6");
    expect(label("claude-opus-5", names)).toBe("Claude Code · claude-opus-5");
    expect(label(opus.id, { "default:codex": { [opus.id]: "Other" } })).toBe(`Claude Code · ${opus.id}`);
    expect(label(opus.id, names, [check({ models: [{ ...opus, name: "Opus 5.6 (new)" }] })])).toBe("Claude Code · Opus 5.6 (new)");
  });

  test("a later check that lists other models keeps the names seen before", () => {
    const kept = storage();
    writeCachedModelDisplayNames([check({ models: [opus] })], kept);
    writeCachedModelDisplayNames([check({ models: [sonnet] })], kept);
    expect(readCachedModelDisplayNames(kept)[profile.id]).toEqual({ [opus.id]: opus.name, [sonnet.id]: sonnet.name });
  });

  for (const [locale, known, unknown] of [
    ["en", "Agent default (Opus 5.6)", "Agent default"], ["zh", "Agent 默认（Opus 5.6）", "Agent 默认"],
  ] as const) {
    test(`the agent default names its model where the check told it (${locale})`, () => {
      setUiLocale(locale);
      const box = (result: ProfileCheckResult) => markup(
        <ModelCombobox ariaLabel="Model" value="" options={deriveModelComboboxOptions({ check: result, profile })} defaultOpen onChange={() => {}} />,
      );
      const html = box(check({ models: [opus], currentModel: opus.id }));
      expect(html).toContain(`placeholder="${known}"`);
      expect(html).toContain(`>${known}</span>`);
      const plain = box(check({ models: [{ id: "default", name: "Default" }, opus], currentModel: "default" }));
      expect(plain).toContain(`placeholder="${unknown}"`);
      expect(plain).toContain(`>${unknown}</span>`);
    });
  }
});

/** A page with these elements. Like a browser, it doesn't focus one that is gone or disabled. */
function page(selectors: string[]) {
  const doc = { body: {}, activeElement: null as unknown, querySelector: (selector: string) => elements.get(selector) ?? null };
  const element = (usable = true) => {
    const self = { isConnected: true, focus() { if (usable && self.isConnected) doc.activeElement = self; } };
    return self;
  };
  const elements = new Map(selectors.map(selector => [selector, element()]));
  doc.activeElement = doc.body;
  return {
    doc: doc as unknown as Document, elements, element,
    focused: () => doc.activeElement,
    lose: () => { doc.activeElement = doc.body; },
  };
}

/** The first element of a rendered tree that matches. */
function find(node: ReactNode, matches: (props: Record<string, unknown>) => boolean): Record<string, any> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, matches);
      if (found) return found;
    }
    return;
  }
  const props = (node as ReactElement<Record<string, unknown>> | null)?.props;
  if (!props) return;
  return matches(props) ? props : find(props.children as ReactNode, matches);
}

describe("focus", () => {
  test("Stop hands the focus to the composer before the server answers, and a second click keeps it there", async () => {
    const steps: string[] = [];
    const stopping = executeStopCoordinatorTurn({
      turnId: "t", focusComposer: () => void steps.push("focus"),
      onStopTurn: async turnId => { steps.push("stop"); return { turnId, workingTaskNumbers: [], runningAcceptanceChecks: 0 }; },
    });
    expect(steps[0]).toBe("focus");
    await stopping;
    expect(steps).toEqual(["focus", "stop"]);

    const liveBar = { visible: true, canStop: true, activeTurnId: "t", activityText: "Thinking…" } as LiveBarViewModel;
    const stops: string[] = [];
    const button = (stopping: boolean) =>
      find(ConversationLiveBar({ liveBar, stopping, onStop: id => void stops.push(id) }), props => props["data-action"] === "stop-coordinator")!;
    // A disabled button would let the press take the focus away from the composer.
    expect(button(true).disabled).toBeUndefined();
    expect(button(true)["aria-disabled"]).toBe(true);
    let kept = false;
    button(true).onMouseDown({ preventDefault: () => { kept = true; } });
    expect(kept).toBeTrue();
    button(true).onClick();
    expect(stops).toEqual([]);
    button(false).onClick();
    expect(stops).toEqual(["t"]);
  });

  test("closing the settings returns to the opener, or to the coordinator pill if the opener is gone", () => {
    const { doc, elements, element, focused, lose } = page([".m8-coordinator-pill", "#later"]);
    const opener = element();
    restoreFocus(opener, [".m8-coordinator-pill"], doc);
    expect(focused()).toBe(opener);
    opener.isConnected = false;
    lose();
    restoreFocus(opener, ["#gone", ".m8-coordinator-pill", "#later"], doc);
    expect(focused()).toBe(elements.get(".m8-coordinator-pill")!);
    // An opener that is there but can't take the focus, and a page where nothing had it.
    for (const unusable of [element(false), null]) {
      lose();
      restoreFocus(unusable, [".m8-coordinator-pill"], doc);
      expect(focused()).toBe(elements.get(".m8-coordinator-pill")!);
    }
  });

  test("each click on a notice button leaves the focus in the composer, and only one starts", () => {
    const { doc, elements, focused, lose } = page(["textarea"]);
    let starts = 0;
    startFromNotice("textarea", false, () => { starts += 1; }, doc);
    expect(focused()).toBe(elements.get("textarea")!);
    lose();
    startFromNotice("textarea", true, () => { starts += 1; }, doc);
    expect(focused()).toBe(elements.get("textarea")!);
    expect(starts).toBe(1);
  });

  test("the second press and click of a double click do nothing on what took the button's place", () => {
    const { onClickCapture, onMouseDownCapture } = createRepeatClickHandlers();
    const send = (handler: typeof onClickCapture, name: string, timeStamp: number, detail: number) => {
      const control = { name };
      const held: string[] = [];
      handler({
        detail, clientX: 10, clientY: 10, timeStamp, target: targets.get(name) ?? targets.set(name, { closest: () => control }).get(name) as any,
        preventDefault: () => void held.push("default"), stopPropagation: () => void held.push("propagation"),
      });
      return held;
    };
    const targets = new Map<string, unknown>();
    const both = ["default", "propagation"];
    expect(send(onMouseDownCapture, "Start now", 0, 1)).toEqual([]);
    expect(send(onClickCapture, "Start now", 60, 1)).toEqual([]);
    expect(send(onMouseDownCapture, "Allow", 200, 2)).toEqual(both);
    expect(send(onClickCapture, "Allow", 260, 2)).toEqual(both);
    // The press must not count as the first click of its own pair.
    expect(send(onMouseDownCapture, "Allow", 1500, 1)).toEqual([]);
    expect(send(onClickCapture, "Allow", 1560, 1)).toEqual([]);
    // Selecting a word in the same text still works.
    expect(send(onMouseDownCapture, "Allow", 1700, 2)).toEqual([]);
  });
});
