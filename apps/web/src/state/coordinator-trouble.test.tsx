import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, ProjectConversation, ProjectCoordinator } from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import type { DemoBoardOptions } from "../api/m8-stub-board.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { L0AttentionRail } from "../views/BoardView.js";
import { CoordinatorAskButton } from "../views/BoardTruth.js";
import { CoordinatorNotice, type CoordinatorNoticeProps } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { buildL0RailViewModel } from "./board-scene.js";
import { createCoordinatorRequestStore } from "./board-truth.js";
import {
  buildCoordinatorTrouble,
  createCoordinatorStartStore,
  formatStartRefusal,
  heldMessageIds,
} from "./coordinator-trouble.js";
import { applyCoordinatorStart, createInitialM8ProjectState } from "./m8-store.js";

afterEach(() => setUiLocale("en"));

const LOCALES: UiLocale[] = ["en", "zh"];
const REASON = "Could not start the coordinator: unknown model";

function conversation(
  coordinator: Partial<ProjectCoordinator>,
  waiting: string[] = [],
): ProjectConversation {
  return {
    projectId: "records",
    waitingMessageIds: waiting,
    coordinator: { profileId: "default:claude", sessionId: null, status: "error", ...coordinator },
  };
}

function notice(value: ProjectConversation, props: Partial<CoordinatorNoticeProps> = {}) {
  return renderToStaticMarkup(
    <CoordinatorNotice
      conversation={value}
      placement="rail"
      store={createCoordinatorStartStore(async () => {})}
      onOpenAgentSettings={() => {}}
      focusTarget="textarea"
      {...props}
    />,
  ).replaceAll("&#x27;", "'");
}

describe("the coordinator notice", () => {
  for (const locale of LOCALES) {
    test(`an error with and without a waiting message (${locale})`, () => {
      setUiLocale(locale);
      const text = getStrings(locale).coordinatorTrouble;
      const settings = getStrings(locale).agents.openAgentSettings;
      const waiting = notice(conversation({ detail: REASON }, ["a"]), { locale });
      for (const part of [text.notRunningTitle, REASON, text.waiting(1), text.tryAgain, settings]) {
        expect(waiting).toContain(part);
      }
      const empty = notice(conversation({ detail: REASON }), { locale });
      expect(empty).toContain(REASON);
      expect(empty).toContain(settings);
      expect(empty).not.toContain(text.tryAgain);
      expect(empty).not.toContain(text.waiting(0));
    });

    test(`a coordinator that isn't running with a waiting message (${locale})`, () => {
      setUiLocale(locale);
      const text = getStrings(locale).coordinatorTrouble;
      for (const status of ["closed", "interrupted"] as const) {
        const html = notice(conversation({ status }, ["a", "b"]), { locale });
        expect(html).toContain(text.waiting(2));
        expect(html).toContain(text.startNow);
        // The next-message note stays when nothing waits.
        expect(notice(conversation({ status }), { locale, children: <p>next message</p> })).toBe("<p>next message</p>");
      }
    });

    test(`the quota banner offers a retry only while a message waits (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const quotaError = { model: "opus", hint: "Pick another", code: "choose_another_model" as const };
      const html = notice(conversation({ quotaError }, ["a"]), { locale });
      expect(html).toContain(strings.coordinator.quotaExhaustedTitle);
      expect(html).toContain(strings.coordinator.manageProfiles);
      expect(html).toContain(strings.coordinatorTrouble.tryAgain);
      expect(notice(conversation({ quotaError }), { locale })).not.toContain(strings.coordinatorTrouble.tryAgain);
    });

    test(`the header says the error in words (${locale})`, () => {
      setUiLocale(locale);
      const html = renderToStaticMarkup(
        <MiddleHeader
          project={{ id: "records", name: "records", path: "/r", addedAt: "2026-12-04T00:00:00.000Z" }}
          coordinator={conversation({ detail: REASON }).coordinator}
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(html).toContain(`>${getStrings(locale).coordinatorTrouble.errorStatus}</span>`);
      expect(html).toContain(`— ${REASON}`);
    });
  }

  test("each kind has one place in the conversation", () => {
    const error = conversation({ detail: REASON }, ["a"]);
    const waiting = conversation({ status: "closed" }, ["a"]);
    expect(notice(error, { placement: "banner" })).toContain("Try again");
    expect(notice(error, { placement: "note" })).toBe("");
    expect(notice(waiting, { placement: "note" })).toContain("Start now");
    expect(notice(waiting, { placement: "banner" })).toBe("");
  });

  test("messages wait for a moment while it runs, and that says nothing", () => {
    for (const status of ["idle", "running", "awaiting_approval"] as const) {
      const value = conversation({ status }, ["a"]);
      expect(buildCoordinatorTrouble(value)).toBeNull();
      expect(heldMessageIds(value).size).toBe(0);
    }
  });

  test("while it starts, the messages are still held and only the Board's rail says so", () => {
    const value = conversation({ status: "starting" }, ["a"]);
    expect(buildCoordinatorTrouble(value)).toBeNull();
    expect([...heldMessageIds(value)]).toEqual(["a"]);
    for (const locale of LOCALES) {
      setUiLocale(locale);
      expect(notice(value, { locale })).toContain(getStrings(locale).coordinatorActivity.starting);
    }
    expect(notice(value, { placement: "banner" })).toBe("");
    expect(notice(value, { placement: "note" })).toBe("");
    expect(notice(value, { disconnected: true })).toBe("");
  });
});

describe("starting again", () => {
  test("a double click sends one request and the button is disabled while it runs", async () => {
    let calls = 0;
    let release = () => {};
    const store = createCoordinatorStartStore(() => {
      calls += 1;
      return new Promise<void>(resolve => { release = resolve; });
    });
    const value = conversation({ detail: REASON }, ["a"]);
    const signature = buildCoordinatorTrouble(value)!.signature;
    const first = store.start("records", signature);
    await store.start("records", signature);
    expect(calls).toBe(1);
    const html = notice(value, { store });
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Starting…");
    release();
    await first;
    expect(store.get("records")).toBeUndefined();
  });

  for (const locale of LOCALES) {
    test(`a refused start is said in the notice with the way to the settings (${locale})`, async () => {
      setUiLocale(locale);
      const store = createCoordinatorStartStore(async () => {
        throw new ApiClientError(409, "Coordinator configuration changed", "coordinator_configuration_changed");
      });
      const value = conversation({ status: "closed" }, ["a"]);
      await store.start("records", buildCoordinatorTrouble(value)!.signature);
      const text = getStrings(locale).coordinatorTrouble;
      const html = notice(value, { store, locale });
      expect(html).toContain(text.notStarted(text.configurationChanged));
      expect(html).toContain(getStrings(locale).agents.openAgentSettings);
      // The refusal was about that state; a different one starts clean.
      expect(notice(conversation({ status: "closed", sessionId: "s2" }, ["a"]), { store, locale }))
        .not.toContain(text.configurationChanged);
    });
  }

  test("other failures show the server's error, and an already started coordinator shows nothing", async () => {
    expect(formatStartRefusal({ message: "Disk full" }, "en")).toBe("Not started: Disk full");
    const store = createCoordinatorStartStore(async () => {
      throw new ApiClientError(409, "The coordinator is already starting or active", "coordinator_active");
    });
    await store.start("records", "x");
    expect(store.get("records")).toBeUndefined();
  });

  // Right after Stop the server may still count the start that is ending.
  test("an already active answer leaves a button that works", async () => {
    let calls = 0;
    const store = createCoordinatorStartStore(async () => {
      calls += 1;
      if (calls === 1) throw new ApiClientError(409, "Active", "coordinator_active");
    });
    const value = conversation({ status: "closed" }, ["a"]);
    await store.start("records", buildCoordinatorTrouble(value)!.signature);
    const html = notice(value, { store });
    expect(html).toContain("Start now");
    expect(html).not.toContain("aria-disabled");
    await store.start("records", buildCoordinatorTrouble(value)!.signature);
    expect(calls).toBe(2);
  });

  test("an older answer does not replace a newer live state", () => {
    const state = { ...createInitialM8ProjectState("records"), conversationMetaRev: 5 };
    const value = conversation({ status: "starting" });
    expect(applyCoordinatorStart(state, { revision: 4, conversation: value })).toBe(state);
    expect(applyCoordinatorStart(state, { revision: 6, conversation: value }).conversation).toBe(value);
  });
});

async function demo(options: DemoBoardOptions) {
  const runtime = createM8StubRuntime(options);
  const read = async () => (await runtime.m8.getConversation("records")).conversation;
  const scene = async () => {
    const result = await runtime.api.getBoardScene("records");
    if (result.status !== "ok") throw new Error("demo scene missing");
    return result.scene as BoardScene;
  };
  return { runtime, read, scene };
}

const settled = () => new Promise(resolve => setTimeout(resolve, 1300));

describe("the Board", () => {
  for (const locale of LOCALES) {
    test(`L0 shows the conversation's notice (${locale})`, async () => {
      setUiLocale(locale);
      const { read, scene } = await demo({ coordinator: "error" });
      const value = await read();
      const boardScene = await scene();
      const html = renderToStaticMarkup(
        <L0AttentionRail
          rail={buildL0RailViewModel(boardScene)}
          truth={{
            scene: boardScene,
            health: null,
            unbound: null,
            activeFact: null,
            showProjectProblems: false,
            onSelectFact: () => {},
            coordinatorNotice: (
              <CoordinatorNotice
                conversation={value}
                placement="rail"
                store={createCoordinatorStartStore(async () => {})}
                onOpenAgentSettings={() => {}}
                focusTarget=".board-rail-title"
                locale={locale}
              />
            ),
          }}
          onDispatchIntent={() => {}}
        />,
      );
      expect(html).toContain('data-coordinator-trouble="error"');
      expect(html).toContain(getStrings(locale).coordinatorTrouble.tryAgain);
    });

    test(`a request whose message still waits doesn't look answered (${locale})`, async () => {
      setUiLocale(locale);
      const { runtime, read } = await demo({ coordinator: "error" });
      const store = createCoordinatorRequestStore(async (projectId, message) =>
        (await runtime.m8.sendConversationMessage(projectId, { text: message, anchors: [], route: "coordinator" })).id);
      await store.request("records", "k", "Fix the checks");
      const text = getStrings(locale).boardTruth;
      const button = (value: ProjectConversation) => renderToStaticMarkup(
        <CoordinatorAskButton
          ask={{ store, projectId: "records", onOpenAgentSettings: () => {}, waitingIds: heldMessageIds(value) }}
          requestKey="k"
          message="Fix the checks"
          label="Ask"
          locale={locale}
        />,
      );
      const value = await read();
      expect(value.waitingMessageIds).toHaveLength(2);
      expect(button(value)).toContain(text.waitingForCoordinator);
      expect(button(value)).not.toContain(text.sent);
      expect(button({ ...value, waitingMessageIds: [] })).toContain(text.sent);
    });
  }
});

describe("demo states", () => {
  test("a refused model fails again until another one is selected, then one start delivers once", async () => {
    const { runtime, read } = await demo({ coordinator: "error" });
    expect((await runtime.m8.startCoordinator("records")).conversation.coordinator?.status).toBe("starting");
    await settled();
    expect((await read()).coordinator?.status).toBe("error");

    await runtime.m8.selectCoordinator("records", { profileId: "default:claude", model: "claude-sonnet-4-6" });
    expect(buildCoordinatorTrouble(await read())).toMatchObject({ kind: "waiting", waiting: 1 });
    const count = async () => (await runtime.m8.getConversation("records")).entries.length;
    const before = await count();
    await runtime.m8.startCoordinator("records");
    await settled();
    expect((await read()).waitingMessageIds).toEqual([]);
    expect(await count()).toBe(before + 1);
    await expect(runtime.m8.startCoordinator("records")).rejects.toMatchObject({ code: "coordinator_active" });
  }, 10_000);

  test("a quota error with nothing waiting takes a new message as waiting", async () => {
    const { runtime, read } = await demo({ coordinator: "quota-empty" });
    expect(buildCoordinatorTrouble(await read())).toMatchObject({ kind: "quota", waiting: 0 });
    await runtime.m8.sendConversationMessage("records", { text: "hello", anchors: [] });
    expect(buildCoordinatorTrouble(await read())).toMatchObject({ kind: "quota", waiting: 1 });
  });

  test("a slow start can be stopped, which drops the message for good", async () => {
    const { runtime, read } = await demo({ coordinator: "waiting-slow" });
    await runtime.m8.startCoordinator("records");
    const turnId = (await read()).coordinator!.activeTurnId!;
    await runtime.m8.stopCoordinatorTurn("records", { turnId });
    expect(await read()).toMatchObject({ coordinator: { status: "closed" } });
    expect((await read()).waitingMessageIds ?? []).toEqual([]);
  });

  test("each URL state is the one it names", async () => {
    const kinds = { error: "error", "error-empty": "error", quota: "quota", "quota-empty": "quota",
      waiting: "waiting", "waiting-slow": "waiting", changed: "waiting" } as const;
    for (const [option, kind] of Object.entries(kinds)) {
      const { read } = await demo({ coordinator: option as keyof typeof kinds });
      expect(buildCoordinatorTrouble(await read())?.kind).toBe(kind);
    }
    const { runtime } = await demo({ coordinator: "changed" });
    await expect(runtime.m8.startCoordinator("records")).rejects.toMatchObject({ code: "coordinator_configuration_changed" });
  });
});
