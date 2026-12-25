import { afterEach, describe, expect, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProjectConversation, SendConversationMessageRequest } from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { CoordinatorAskButton } from "../views/BoardTruth.js";
import {
  ConfirmChangedCoordinator,
  CoordinatorConfirmContext,
} from "../views/ConfirmChangedCoordinator.js";
import { CoordinatorNotice } from "../views/CoordinatorNotice.js";
import { createBoardM8IntentHandlersFromClient, dispatchBoardM8Intent } from "./board-m8.js";
import { createCoordinatorRequestStore } from "./board-truth.js";
import {
  confirmSameCoordinator,
  createCoordinatorConfirmStore,
  formatNotConfirmed,
  type CoordinatorConfirmStore,
} from "./coordinator-confirm.js";
import { buildCoordinatorTrouble, createCoordinatorStartStore } from "./coordinator-trouble.js";
import type { ComposerAnchorChip } from "./m8-anchors.js";
import {
  applyComposerSubmitResult,
  executeComposerSubmit,
  updateComposerDraft,
  type ComposerDraftState,
} from "./m8-cards.js";

afterEach(() => setUiLocale("en"));

const LOCALES: UiLocale[] = ["en", "zh"];
const changed = () => new ApiClientError(409, "Coordinator configuration changed", "coordinator_configuration_changed");
const REFUSED = { code: "coordinator_configuration_changed" };
const gate = () => {
  let release = () => {};
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

/** A server that refuses the coordinator until it is selected again. */
function changedServer() {
  const log: string[] = [];
  const server = {
    log,
    confirmed: false,
    confirmError: null as Error | null,
    sendError: null as Error | null,
    confirm: async () => {
      log.push("confirm");
      if (server.confirmError) throw server.confirmError;
      server.confirmed = true;
    },
    send: async (text: string, anchors: readonly ComposerAnchorChip[] = []) => {
      if (!server.confirmed) throw changed();
      if (server.sendError) throw server.sendError;
      log.push(`send ${text} [${anchors.map(anchor => anchor.featureId).join()}]`);
    },
  };
  return server;
}

const ANCHORS: ComposerAnchorChip[] = [{ featureId: "export", featureTitle: "Export", boardRev: 3, label: "Export" }];
const IDLE: ComposerDraftState = { draft: "", sendError: null, pendingYesNudge: null, pendingClosedTaskOffer: null };

/** The composer as the view drives it. */
function composerOf(server: ReturnType<typeof changedServer>, draft: string) {
  const composer = {
    state: updateComposerDraft(IDLE, draft),
    async submit() {
      composer.state = applyComposerSubmitResult(composer.state, await executeComposerSubmit({
        text: composer.state.draft.trim(),
        entries: [],
        workItems: [],
        anchors: ANCHORS,
        onSendMessage: (text, anchors) => server.send(text, anchors),
      }));
    },
  };
  return composer;
}

describe("Confirm and send in the composer", () => {
  test("a refused message keeps its draft, and editing it confirms nothing", async () => {
    const server = changedServer();
    const composer = composerOf(server, "add CSV import");
    await composer.submit();
    expect(composer.state.draft).toBe("add CSV import");
    expect(composer.state.sendError).toBeNull();
    expect(composer.state.changedRefusal).toEqual({ text: "add CSV import", bypassYesGuard: false });
    composer.state = updateComposerDraft(composer.state, "add CSV import too");
    expect(composer.state.changedRefusal).toBeDefined();
    await composer.submit();
    expect(composer.state.draft).toBe("add CSV import too");
    expect(server.log).toEqual([]);
  });

  test("one click confirms once and sends once, with the anchors; a double click too", async () => {
    const server = changedServer();
    const wait = gate();
    const store = createCoordinatorConfirmStore(async () => { await wait.promise; await server.confirm(); });
    const composer = composerOf(server, "add CSV import");
    await composer.submit();
    const first = store.run("p", "composer", composer.submit);
    const second = store.run("p", "composer", composer.submit);
    expect(await second).toBe("busy");
    wait.release();
    expect(await first).toBe("done");
    expect(server.log).toEqual(["confirm", "send add CSV import [export]"]);
    expect(composer.state.draft).toBe("");
    expect(composer.state.changedRefusal).toBeUndefined();
  });

  test("a failed confirmation sends nothing, keeps the draft and says why", async () => {
    const server = changedServer();
    server.confirmError = new ApiClientError(409, "Sign in to Claude Code first");
    const store = createCoordinatorConfirmStore(server.confirm);
    const composer = composerOf(server, "add CSV import");
    await composer.submit();
    expect(await store.run("p", "composer", composer.submit)).toBe("not_confirmed");
    expect(store.get("p", "composer")).toEqual({ status: "not_confirmed", reason: "Sign in to Claude Code first" });
    expect(server.log).toEqual(["confirm"]);
    expect(composer.state.draft).toBe("add CSV import");
    expect(composer.state.changedRefusal).toBeDefined();
    const html = render(<ConfirmChangedCoordinator requestKey="composer" repeat={composer.submit} />, store);
    expect(html).toContain("Not confirmed: Sign in to Claude Code first");
    store.clear("p", "composer");
    expect(store.get("p", "composer")).toBeUndefined();
  });

  test("a send that fails after confirming keeps the draft, and a retry only sends", async () => {
    const server = changedServer();
    server.sendError = new ApiClientError(500, "Disk full");
    const store = createCoordinatorConfirmStore(server.confirm);
    const composer = composerOf(server, "add CSV import");
    await composer.submit();
    await store.run("p", "composer", composer.submit);
    expect(composer.state).toMatchObject({ draft: "add CSV import", sendError: "Disk full" });
    expect(composer.state.changedRefusal).toBeUndefined();
    server.sendError = null;
    await composer.submit();
    expect(server.log).toEqual(["confirm", "send add CSV import [export]"]);
  });

  test("places that confirm at the same time share one confirmation", async () => {
    const server = changedServer();
    const store = createCoordinatorConfirmStore(server.confirm);
    await Promise.all([store.run("p", "composer", () => server.send("a")), store.run("p", "answer:q", () => server.send("b"))]);
    expect(server.log.filter(line => line === "confirm")).toHaveLength(1);
    expect(server.log).toHaveLength(3);
  });
});

function render(node: ReactNode, store: CoordinatorConfirmStore, locale: UiLocale = "en") {
  setUiLocale(locale);
  return renderToStaticMarkup(
    <CoordinatorConfirmContext.Provider value={{ store, projectId: "p", profileName: "Claude Code" }}>
      {node}
    </CoordinatorConfirmContext.Provider>,
  ).replaceAll("&#x27;", "'");
}

const noop = () => createCoordinatorConfirmStore(async () => {});

describe("what the person reads", () => {
  for (const locale of LOCALES) {
    test(`one sentence that names the profile, and the buttons (${locale})`, () => {
      const text = getStrings(locale).coordinatorTrouble;
      const html = render(
        <ConfirmChangedCoordinator requestKey="composer" repeat={() => {}} onOpenAgentSettings={() => {}} />,
        noop(), locale,
      );
      expect(html).toContain(text.confirmSend("Claude Code"));
      expect(html).toContain(text.confirmAndSend);
      expect(html).toContain(getStrings(locale).agents.openAgentSettings);
    });

    test(`a busy coordinator is said in the person's language (${locale})`, () => {
      const text = getStrings(locale).coordinatorTrouble;
      expect(formatNotConfirmed("Coordinator is busy", locale)).toBe(text.notConfirmed(text.busy));
    });
  }
});

describe("the request button on the Board", () => {
  test("a refused request offers to confirm, and repeats its original text once", async () => {
    const server = changedServer();
    const asks = createCoordinatorRequestStore(async (_project, text) => server.send(text));
    const store = createCoordinatorConfirmStore(server.confirm);
    await asks.request("p", "checks:missing", "Set up the checks");
    const state = asks.get("p", "checks:missing");
    expect(state).toMatchObject({ status: "failed", changedText: "Set up the checks" });
    // The problem's wording changed meanwhile; what was refused is what goes out.
    const button = () => render(
      <CoordinatorAskButton
        ask={{ store: asks, projectId: "p", onOpenAgentSettings: () => {} }}
        requestKey="checks:missing" message="Newer wording" label="Ask" locale="en"
      />, store,
    );
    expect(button()).toContain("Confirm and send");
    expect(button()).not.toContain("Coordinator configuration changed");
    const repeat = () => asks.request("p", "checks:missing", (state as { changedText: string }).changedText);
    await Promise.all([store.run("p", "ask:checks:missing", repeat), store.run("p", "ask:checks:missing", repeat)]);
    expect(server.log).toEqual(["confirm", "send Set up the checks []"]);
    expect(button()).toContain(getStrings("en").boardTruth.sent);
  });

  test("another failure stays as it was", async () => {
    const asks = createCoordinatorRequestStore(async () => { throw new ApiClientError(502, "Unreachable"); });
    await asks.request("p", "k", "text");
    expect(asks.get("p", "k")).not.toHaveProperty("changedText");
  });
});

function conversation(extra: Partial<NonNullable<ProjectConversation["coordinator"]>>, waiting = ["m"]): ProjectConversation {
  return {
    projectId: "p",
    waitingMessageIds: waiting,
    coordinator: { profileId: "default:claude", sessionId: null, status: "error", ...extra },
  };
}

describe("the coordinator notice", () => {
  const wake = { errorCode: "coordinator_configuration_changed" as const, detail: "Server wording" };
  const notice = (value: ProjectConversation, locale: UiLocale = "en") => render(
    <CoordinatorNotice
      conversation={value} placement="rail" locale={locale}
      store={createCoordinatorStartStore(async () => {})}
      onOpenAgentSettings={() => {}} focusTarget="textarea"
    />, noop(), locale,
  );

  for (const locale of LOCALES) {
    test(`offers Confirm and start instead of Try again while messages wait (${locale})`, () => {
      const text = getStrings(locale).coordinatorTrouble;
      const html = notice(conversation(wake), locale);
      expect(html).toContain(text.confirmSend("Claude Code"));
      expect(html).toContain(text.confirmAndStart);
      expect(html).not.toContain(text.tryAgain);
      expect(html).not.toContain("Server wording");
      const empty = notice(conversation(wake, []), locale);
      expect(empty).toContain(text.profileChanged("Claude Code"));
      expect(empty).not.toContain(text.confirmAndStart);
    });
  }

  for (const locale of LOCALES) {
    test(`only counts while a refused draft offers Confirm and send (${locale})`, () => {
      const text = getStrings(locale).coordinatorTrouble;
      for (const status of ["closed", "error"] as const) {
        const store = noop();
        const value = conversation({ ...wake, status });
        const draw = () => render(
          <CoordinatorNotice
            conversation={value} placement="rail" locale={locale}
            store={createCoordinatorStartStore(async () => {})}
            onOpenAgentSettings={() => {}} focusTarget="textarea"
          />, store, locale,
        );
        const release = store.offer("p");
        const counting = draw();
        expect(counting).toContain(text.waiting(1));
        expect(counting).not.toContain("<button");
        expect(counting).not.toContain(text.confirmSend("Claude Code"));
        expect(counting).not.toContain("Server wording");
        release();
        expect(draw()).toContain(text.confirmAndStart);
      }
    });
  }

  // The server says it in every state that isn't running, whatever else is wrong.
  test("offers Confirm and start when closed, interrupted, over quota or after another error", () => {
    const quotaError = { model: "opus", hint: "Pick another", code: "choose_another_model" as const };
    const code = wake.errorCode;
    for (const extra of [
      { status: "closed" as const, errorCode: code },
      { status: "interrupted" as const, errorCode: code },
      { errorCode: code, quotaError },
      { errorCode: code, detail: "An earlier failure" },
    ]) {
      const html = notice(conversation(extra));
      expect(html).toContain("Confirm and start");
      expect(html).not.toContain("Try again");
      expect(html).not.toContain("Start now");
    }
  });

  test("a refusal on screen goes once the profile edit is undone", async () => {
    const store = createCoordinatorStartStore(async () => { throw new Error("Disk full"); });
    const edited = conversation({ status: "closed", errorCode: wake.errorCode });
    await store.start("p", buildCoordinatorTrouble(edited)!.signature);
    const draw = (value: ProjectConversation) => render(
      <CoordinatorNotice
        conversation={value} placement="rail" locale="en" store={store}
        onOpenAgentSettings={() => {}} focusTarget="textarea"
      />, noop(),
    );
    expect(draw(edited)).toContain("Not started: Disk full");
    const undone = draw(conversation({ status: "closed" }));
    expect(undone).not.toContain("Not started");
    expect(undone).toContain("Start now");
  });

  test("a start refused for the change turns into Confirm and start, which starts once", async () => {
    const server = changedServer();
    let starts = 0;
    const startStore = createCoordinatorStartStore(async () => {
      if (!server.confirmed) throw changed();
      starts += 1;
    });
    const store = createCoordinatorConfirmStore(server.confirm);
    const value = conversation({ status: "closed" });
    await startStore.start("p", buildCoordinatorTrouble(value)!.signature);
    const html = render(
      <CoordinatorNotice
        conversation={value} placement="rail" locale="en" store={startStore}
        onOpenAgentSettings={() => {}} focusTarget="textarea"
      />, store,
    );
    expect(html).toContain("Confirm and start");
    expect(html).not.toContain("Not started");
    const repeat = () => startStore.start("p", () => "after");
    await Promise.all([store.run("p", "notice", repeat), store.run("p", "notice", repeat)]);
    expect([server.log, starts]).toEqual([["confirm"], 1]);
  });

  test("a start that fails after confirming is tied to the conversation as it is then", async () => {
    const startStore = createCoordinatorStartStore(async () => { throw new Error("Disk full"); });
    await startStore.start("p", () => "after");
    expect(startStore.get("p")).toMatchObject({ status: "refused", signature: "after" });
  });
});

describe("answers and redirects", () => {
  async function refusedDemo() {
    const runtime = createM8StubRuntime({ coordinator: "changed" });
    const store = createCoordinatorConfirmStore(async () => {
      await confirmSameCoordinator(runtime.m8, (await runtime.m8.getProjectSettings("records")).settings);
    });
    const entries = async () => (await runtime.m8.getConversation("records")).entries;
    return { runtime, store, entries };
  }

  test("an answer on the Board says why, and confirming sends it once", async () => {
    const { runtime, store, entries } = await refusedDemo();
    const handlers = createBoardM8IntentHandlersFromClient(runtime.m8, { onOpenTask: () => {} });
    let result: Awaited<ReturnType<typeof dispatchBoardM8Intent>> | undefined;
    const answer = async () => {
      result = await dispatchBoardM8Intent({
        projectId: "records",
        intent: { code: "answer_question", enabled: true, params: { cardId: "coordinator-question-pending" } } as never,
        handlers,
        answerText: "Yes, UTC",
      });
    };
    await answer();
    expect(result).toMatchObject({ ok: false, coordinatorChanged: true });
    const before = (await entries()).length;
    await Promise.all([store.run("records", "answer:q", answer), store.run("records", "answer:q", answer)]);
    expect(result).toMatchObject({ ok: true });
    expect((await entries()).length).toBe(before + 1);
  });

  test("a redirect to the coordinator is refused and then sent once", async () => {
    const { runtime, store, entries } = await refusedDemo();
    await runtime.m8.sendConversationMessage("records", { text: "#4 keep the header", anchors: [] });
    const card = (await entries()).filter(entry => entry.kind === "card" && entry.card.kind === "task_routed").at(-1)!;
    const workItemId = card.kind === "card" && card.card.kind === "task_routed" ? card.card.workItemId : "";
    const redirect = () => runtime.m8.reassignWorkItem("records", workItemId, { routeCardId: card.id, target: "coordinator" });
    await expect(redirect()).rejects.toMatchObject(REFUSED);
    await Promise.all([store.run("records", "redirect:c", redirect), store.run("records", "redirect:c", redirect)]);
    expect((await entries()).find(entry => entry.id === card.id)).toMatchObject({ card: { reassignedTo: "coordinator" } });
  });
});

describe("confirming", () => {
  const select = () => {
    const sent: unknown[] = [];
    const client = {
      selectCoordinator: async (_id: string, payload: SendConversationMessageRequest | unknown) => {
        sent.push(payload);
        return { status: "ok" as const, data: {} as never };
      },
    };
    return { sent, client };
  };

  test("selects the saved choice and pins no model it did not have", async () => {
    const { sent, client } = select();
    const choice = (coordinator: { profileId: string; model?: string }) =>
      ({ projectId: "p", coordinatorProfileId: coordinator.profileId, agents: { orchestration: { coordinator, workers: [] } } });
    await confirmSameCoordinator(client, choice({ profileId: "a" }));
    await confirmSameCoordinator(client, choice({ profileId: "a", model: "opus" }));
    await confirmSameCoordinator(client, { projectId: "p", coordinatorProfileId: "b" });
    expect(sent).toEqual([{ profileId: "a" }, { profileId: "a", model: "opus" }, { profileId: "b" }]);
  });

  for (const option of ["changed", "changed-wake", "changed-busy"] as const) {
    test(`the demo's ${option} state`, async () => {
      const { m8 } = createM8StubRuntime({ coordinator: option });
      const trouble = buildCoordinatorTrouble((await m8.getConversation("records")).conversation)!;
      // Said from the start, without a refused attempt first.
      expect(trouble.changed).toBe(true);
      expect(trouble.waiting).toBe(1);
      await expect(m8.sendConversationMessage("records", { text: "hello", anchors: [] }))
        .rejects.toMatchObject(REFUSED);
      const confirm = async () =>
        confirmSameCoordinator(m8, (await m8.getProjectSettings("records")).settings);
      if (option === "changed-busy") return expect(confirm()).rejects.toThrow("Coordinator is busy");
      await confirm();
      await m8.sendConversationMessage("records", { text: "hello", anchors: [] });
    });
  }
});
