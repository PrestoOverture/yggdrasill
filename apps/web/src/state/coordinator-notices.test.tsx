import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  CoordinatorConfigurationChange, Profile, ProfileCheckResult, ProjectConversation, ProjectCoordinator,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createHttpM8Client, type M8Client } from "../api/m8-client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { AgentSettingsPanel } from "../views/AgentSettingsPanel.js";
import { CoordinatorAskButton } from "../views/BoardTruth.js";
import { ConfirmChangedCoordinator, CoordinatorConfirmContext } from "../views/ConfirmChangedCoordinator.js";
import { ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { CoordinatorNotice, type CoordinatorNoticeProps } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { createProfileChecksController, deriveAgentSettingsViewModel, type ProfileChecksState } from "./agent-settings.js";
import { createCoordinatorRequestStore } from "./board-truth.js";
import type { AgentCatalogEntry } from "./catalog.js";
import {
  createCoordinatorConfirmStore, formatConfigurationChanges, watchChangedCoordinator, type CoordinatorConfirmStore,
} from "./coordinator-confirm.js";
import { buildCoordinatorTrouble, createCoordinatorStartStore } from "./coordinator-trouble.js";
import { formatLimitTime } from "./m8-coordinator.js";

beforeEach(() => setUiLocale("en"));
afterEach(() => setUiLocale("en"));

const LOCALES: UiLocale[] = ["en", "zh"];
const code = "coordinator_configuration_changed" as const;
const address: CoordinatorConfigurationChange = { kind: "address", name: "ANTHROPIC_BASE_URL", change: "changed" };
const proxy: CoordinatorConfigurationChange = { kind: "proxy", name: "HTTPS_PROXY", change: "added" };
const two = [address, proxy];
const listed = {
  en: "What changed: service address (ANTHROPIC_BASE_URL), new proxy (HTTPS_PROXY).",
  zh: "改动：服务地址（ANTHROPIC_BASE_URL）、新增代理（HTTPS_PROXY）。",
};
const refusal = () => new ApiClientError(409, "Coordinator configuration changed", code, two);

function conversation(coordinator: Partial<ProjectCoordinator>, waiting: string[] = []): ProjectConversation {
  return {
    projectId: "p", waitingMessageIds: waiting,
    coordinator: { profileId: "default:claude", sessionId: null, status: "closed", ...coordinator },
  };
}

function render(node: ReactNode, { store = createCoordinatorConfirmStore(async () => {}), coordinator, locale = "en" }:
  { store?: CoordinatorConfirmStore; coordinator?: ProjectCoordinator | null; locale?: UiLocale } = {}) {
  setUiLocale(locale);
  return renderToStaticMarkup(
    <CoordinatorConfirmContext.Provider value={{ store, projectId: "p", profileName: "Claude Code", coordinator }}>
      {node}
    </CoordinatorConfirmContext.Provider>,
  ).replaceAll("&#x27;", "'");
}

function notice(value: ProjectConversation, options: Parameters<typeof render>[1] = {}, props: Partial<CoordinatorNoticeProps> = {}) {
  return render(
    <CoordinatorNotice
      conversation={value} placement="rail" store={createCoordinatorStartStore(async () => {})} locale={options.locale ?? "en"}
      onOpenAgentSettings={() => {}} focusTarget="textarea" {...props}
    />, { coordinator: value.coordinator, ...options },
  );
}

describe("the list of changes", () => {
  test("names each kind, and whether it is new or gone", () => {
    const all: CoordinatorConfigurationChange[] = [
      { kind: "agent" }, { kind: "command" }, { kind: "account", name: "KEY", change: "removed" },
    ];
    expect(formatConfigurationChanges(all, "en")).toBe("What changed: agent, command, key or account (KEY) removed.");
    expect(formatConfigurationChanges(all, "zh")).toBe("改动：Agent、启动命令、移除密钥或账号（KEY）。");
    const setting = [{ kind: "setting", name: "PLAIN", change: "added" }] as const;
    expect(formatConfigurationChanges(setting, "en")).toBe("What changed: new setting (PLAIN).");
    expect(formatConfigurationChanges(setting, "zh")).toBe("改动：新增设置（PLAIN）。");
  });

  test("shows three and counts the rest", () => {
    const many = [...two, { kind: "command" as const }, { kind: "setting" as const, name: "A", change: "added" as const },
      { kind: "setting" as const, name: "B", change: "added" as const }];
    expect(formatConfigurationChanges(many, "en"))
      .toBe("What changed: service address (ANTHROPIC_BASE_URL), new proxy (HTTPS_PROXY), command and 2 more.");
    expect(formatConfigurationChanges(many, "zh"))
      .toBe("改动：服务地址（ANTHROPIC_BASE_URL）、新增代理（HTTPS_PROXY）、启动命令，另有 2 项。");
    expect(formatConfigurationChanges(many.slice(0, 3), "en")).not.toContain("more");
    for (const none of [undefined, []]) expect(formatConfigurationChanges(none, "en")).toBeNull();
  });
});

describe("what changed next to the confirmation", () => {
  for (const locale of LOCALES) {
    test(`a refused message names it next to Confirm and send, until it is confirmed (${locale})`, async () => {
      const text = getStrings(locale).coordinatorTrouble;
      const store = createCoordinatorConfirmStore(async () => {});
      const draw = (coordinator?: ProjectCoordinator | null) =>
        render(<ConfirmChangedCoordinator requestKey="composer" repeat={() => {}} />, { store, locale, coordinator });
      const client = watchChangedCoordinator<Pick<
        M8Client, "sendConversationMessage" | "answerQuestionCard" | "reassignWorkItem" | "startCoordinator"
      >>({
        sendConversationMessage: async () => { throw refusal(); },
        answerQuestionCard: async () => { throw new ApiClientError(502, "Unreachable"); },
        reassignWorkItem: async () => { throw refusal(); },
        startCoordinator: async () => { throw refusal(); },
      }, store.refused);
      await expect(client.answerQuestionCard("p", "card", { text: "a" })).rejects.toThrow("Unreachable");
      expect(draw()).not.toContain("data-coordinator-changes");
      await expect(client.sendConversationMessage("p", { text: "a" })).rejects.toMatchObject({ code });
      expect(draw()).toContain(listed[locale]);
      expect(draw()).toContain(text.confirmAndSend);
      expect(store.changes("other")).toBeUndefined();
      // The conversation follows later edits, so its own list counts while it reports the change.
      const { coordinator } = conversation({ errorCode: code, configurationChanges: [proxy] });
      expect(draw(coordinator)).toContain(formatConfigurationChanges([proxy], locale)!);
      expect(draw(coordinator)).not.toContain("ANTHROPIC_BASE_URL");
      // One without a list was confirmed before the update.
      const old = draw(conversation({ errorCode: code }).coordinator);
      expect(old).toContain(text.confirmSend("Claude Code"));
      expect(old).not.toContain("data-coordinator-changes");
      await store.run("p", "composer", () => {});
      expect(store.changes("p")).toBeUndefined();
    });

    test(`the notice names it next to Confirm and start, on the Board and in the conversation (${locale})`, () => {
      const text = getStrings(locale).coordinatorTrouble;
      const changed = { errorCode: code, configurationChanges: two };
      for (const [coordinator, placement] of [
        [{ status: "closed", ...changed }, "note"], [{ status: "interrupted", ...changed }, "rail"],
        [{ status: "error", detail: "Server wording", ...changed }, "banner"], [{ status: "error", ...changed }, "rail"],
      ] as const) {
        const html = notice(conversation(coordinator, ["m"]), { locale }, { placement });
        expect(html).toContain(listed[locale]);
        expect(html).toContain(text.confirmAndStart);
      }
      const old = notice(conversation({ errorCode: code }, ["m"]), { locale });
      expect(old).toContain(text.confirmAndStart);
      expect(old).not.toContain("data-coordinator-changes");
    });

    test(`a refused start names it (${locale})`, async () => {
      const starts = createCoordinatorStartStore(async () => { throw refusal(); });
      const store = createCoordinatorConfirmStore(async () => {});
      const value = conversation({}, ["m"]);
      await starts.start("p", buildCoordinatorTrouble(value)!.signature);
      store.refused("p", two);
      expect(notice(value, { store, locale }, { store: starts })).toContain(listed[locale]);
    });

    test(`a refused request on the Board names it (${locale})`, async () => {
      const store = createCoordinatorConfirmStore(async () => {});
      const asks = createCoordinatorRequestStore(async projectId => {
        store.refused(projectId, two);
        throw refusal();
      });
      await asks.request("p", "k", "Set up the checks");
      const html = render(
        <CoordinatorAskButton ask={{ store: asks, projectId: "p", onOpenAgentSettings: () => {} }}
          requestKey="k" message="Set up the checks" label="Ask" locale={locale} />, { store, locale },
      );
      expect(html).toContain(listed[locale]);
    });
  }

  test("the client keeps the list of a refusal and drops one it can't read", async () => {
    const originalFetch = globalThis.fetch;
    const answer = (changes: unknown) => {
      globalThis.fetch = (async () => Response.json({ error: "Changed", code, changes }, { status: 409 })) as unknown as typeof fetch;
    };
    try {
      const client = createHttpM8Client("token");
      answer(two);
      await expect(client.sendConversationMessage("p", { text: "a" })).rejects.toMatchObject({ code, changes: two });
      await expect(client.startCoordinator("p")).rejects.toMatchObject({ code, changes: two });
      answer([{ kind: "address", name: "A", change: "changed", value: "https://x" }]);
      const error = await client.sendConversationMessage("p", { text: "a" }).catch(reason => reason as ApiClientError);
      expect(error).toMatchObject({ code });
      expect((error as ApiClientError).changes).toBeUndefined();
    } finally { globalThis.fetch = originalFetch; }
  });
});

describe("while a confirmation is needed", () => {
  const callbacks = {} as CardActionCallbacks;
  const view = (value: ProjectConversation, locale: UiLocale, store?: CoordinatorConfirmStore) => render(
    <ConversationView
      conversation={value} entries={[]} nextBeforeSeq={null} loadingHistory={false} workItems={[]} boardScene={null}
      profiles={[]} agents={[]} composerAnchors={[]} coordinatorBusy={false} coordinatorError={null}
      onSelectCoordinator={async () => {}} onOpenProfilesSettings={() => {}} onLoadEarlier={async () => {}}
      onSendMessage={async () => {}} onRemoveAnchor={() => {}} onOpenBoardAnchor={() => {}} cardCallbacks={callbacks}
    />, { coordinator: value.coordinator, locale, store },
  ) + render(
    <MiddleHeader
      project={{ id: "p", name: "p", path: "/p", addedAt: "2026-12-04T00:00:00.000Z" }} coordinator={value.coordinator}
      mode="chat" onChangeMode={() => {}} onOpenCoordinatorSettings={() => {}} isDemoMode={false}
      rightPanelOpen={false} onToggleRightPanel={() => {}} canToggleRightPanel={false}
    />, { locale },
  );

  for (const locale of LOCALES) {
    test(`nothing says that the next message starts the coordinator (${locale})`, () => {
      const { coordinator, coordinatorTrouble } = getStrings(locale);
      const promises = [coordinator.nextMessageStartsHint, coordinator.interruptedNextMessageHint];
      for (const status of ["closed", "interrupted"] as const) {
        expect(view(conversation({ status }), locale)).toContain(promises[0]!);
        for (const waiting of [[], ["m"]]) {
          const html = view(conversation({ status, errorCode: code, configurationChanges: two }, waiting), locale);
          for (const promise of promises) expect(html).not.toContain(promise);
          expect(html).toContain(listed[locale]);
          expect(html.includes(coordinatorTrouble.nextMessageConfirms)).toBe(!waiting.length);
        }
      }
    });
  }

  test("a refused draft says it once", () => {
    const store = createCoordinatorConfirmStore(async () => {});
    store.offer("p");
    expect(view(conversation({ errorCode: code, configurationChanges: two }), "en", store)).not.toContain("data-coordinator-changes");
  });
});

describe("the quota notice", () => {
  const quota = { model: "opus", hint: "Pick another", code: "choose_another_model" as const, since: "2026-12-26T10:00:20.000Z" };

  test("gives times to the minute, a reset rounded up, and the date on another day", () => {
    const nowMs = Date.parse("2026-12-26T09:00:00.000Z");
    const time = (iso: string, reset: boolean, locale: UiLocale) => formatLimitTime(iso, { reset, locale, nowMs, timeZone: "UTC" });
    expect(time("2026-12-26T14:20:01.000Z", true, "en")).toBe("14:21");
    expect(time("2026-12-26T14:20:00.000Z", true, "zh")).toBe("14:20");
    expect(time("2026-12-26T14:20:59.000Z", false, "en")).toBe("14:20");
    expect(time("2026-12-28T14:20:00.000Z", true, "en")).toBe("Dec 28, 14:20");
    expect(time("2026-12-28T14:20:00.000Z", true, "zh")).toBe("12月28日 14:20");
    expect(time("soon", true, "en")).toBeNull();
  });

  for (const locale of LOCALES) {
    test(`says when the limit resets, or else since when it stands (${locale})`, () => {
      const text = getStrings(locale).coordinator;
      const resetsAt = new Date(Date.now() + 90_000).toISOString();
      const resets = formatLimitTime(resetsAt, { reset: true, locale })!;
      const known = conversation({ status: "error", quotaError: { ...quota, resetsAt } }, ["m"]);
      const html = notice(known, { locale }, { placement: "banner" });
      expect(html).toContain(`${text.quotaResetsLabel} <time dateTime="${resetsAt}">${resets}</time>`);
      expect(html).not.toContain(text.quotaSinceLabel);
      const header = render(
        <MiddleHeader project={{ id: "p", name: "p", path: "/p", addedAt: "2026-12-04T00:00:00.000Z" }} coordinator={known.coordinator}
          mode="chat" onChangeMode={() => {}} onOpenCoordinatorSettings={() => {}} isDemoMode={false}
          rightPanelOpen={false} onToggleRightPanel={() => {}} canToggleRightPanel={false} />, { locale },
      );
      expect(header).toContain(`${text.quotaExhaustedTitle} · ${text.quotaResetsLabel} ${resets}`);

      const unknown = notice(conversation({ status: "error", quotaError: quota }), { locale }, { placement: "banner" });
      expect(unknown).toContain(`${text.quotaSinceLabel} <time dateTime="${quota.since}">${formatLimitTime(quota.since, { locale })}</time>`);
      expect(unknown).not.toContain(text.quotaResetsLabel);
      // The time stays next to a changed profile.
      const changed = notice(conversation({ status: "error", quotaError: { ...quota, resetsAt }, errorCode: code, configurationChanges: two }, ["m"]), { locale });
      expect(changed).toContain(resets);
      expect(changed).toContain(listed[locale]);
    });
  }
});

describe("agents whose check failed", () => {
  const checkedAt = "2026-12-26T10:00:00.000Z";
  const ids = ["claude", "codex", "gemini", "kimi", "qwen"];
  const agents: AgentCatalogEntry[] = ids.map(id => ({ id, name: id.toUpperCase(), command: id, available: true, mcpSupported: true }));
  const profiles: Profile[] = ids.map(id => ({ id: `default:${id}`, name: `${id} · default`, agentId: id, env: [] }));
  const result = (id: string, extra: Partial<ProfileCheckResult> = {}): ProfileCheckResult =>
    ({ profileId: `default:${id}`, auth: "unknown", mcp: false, checkedAt, ...extra });
  const incomplete = "Could not complete the isolated profile check";
  const derive = (checks: ProfileCheckResult[], errors: Record<string, string> = {}, checking: string[] = [], locale: UiLocale = "en") =>
    deriveAgentSettingsViewModel({
      profiles, agents, checksByProfileId: new Map(checks.map(check => [check.profileId, check])),
      errorsByProfileId: new Map(Object.entries(errors)), checkingProfileIds: new Set(checking), locale,
    });
  const good = (id: string) => result(id, { auth: "authenticated", mcp: true });

  for (const locale of LOCALES) {
    test(`Claude Code and Codex stay selectable as unverified, the others are listed (${locale})`, () => {
      const reasons = getStrings(locale).agents.unverifiedReasons;
      const model = derive(
        [result("claude", { error: incomplete }), result("gemini", { error: "Profile check timed out" }), good("qwen")],
        { "default:claude": incomplete, "default:codex": "No answer", "default:gemini": "Profile check timed out", "default:kimi": "No answer" },
        [], locale,
      );
      expect(model.eligibleCoordinators.map(entry => entry.profile.id)).toEqual(["default:claude", "default:codex", "default:qwen"]);
      expect(model.coordinatorOptions.every(option => option.selectable)).toBeTrue();
      expect(model.entriesByProfileId.get("default:claude")).toMatchObject({ status: "unverified", unverifiedReason: { text: reasons.incomplete } });
      expect(model.entriesByProfileId.get("default:codex")).toMatchObject({ status: "unverified", unverifiedReason: { text: reasons.failed("No answer") } });
      expect(model.couldNotCheck.map(entry => [entry.profile.id, entry.couldNotCheck?.text])).toEqual([
        ["default:gemini", reasons.timeout], ["default:kimi", reasons.failed("No answer")],
      ]);
    });
  }

  test("a failed model discovery makes a signed-in Claude Code unverified, and one that needs a login stays unselectable", () => {
    const signedIn = derive([result("claude", { auth: "authenticated", mcp: true, error: incomplete })]);
    expect(signedIn.entriesByProfileId.get("default:claude")).toMatchObject({ status: "unverified", coordinatorEligible: true });
    const signedOut = derive([result("claude", { auth: "unauthenticated", loginHint: "claude login" })], { "default:claude": "No answer" });
    expect(signedOut.eligibleCoordinators).toEqual([]);
    expect(signedOut.needsLogin.map(entry => entry.profile.id)).toEqual(["default:claude"]);
  });

  test("a check that worked is never listed, whatever it says about MCP", () => {
    const model = derive([result("gemini"), result("kimi", { mcp: true, error: "Profile check timed out" }), good("qwen")]);
    expect(model.couldNotCheck).toEqual([]);
    expect(model.eligibleCoordinators.map(entry => entry.profile.id)).toEqual(["default:kimi", "default:qwen"]);
  });

  test("Recheck keeps the row while it runs, and a check that works moves the agent to its place", async () => {
    const states: ProfileChecksState[] = [];
    let release = (_: ProfileCheckResult) => {};
    let calls = 0;
    const controller = createProfileChecksController({
      listProfileChecks: async () => ["claude", "codex", "gemini", "qwen"].map(id => good(id)),
      checkProfile: async () => {
        calls += 1;
        if (calls === 1) throw new Error("No answer");
        return new Promise(resolve => { release = resolve; });
      },
      now: () => Date.parse(checkedAt),
      onStateChange: state => states.push(state),
    });
    const now = () => {
      const { checksByProfileId, checkingProfileIds, errorsByProfileId } = states.at(-1)!;
      return deriveAgentSettingsViewModel({ profiles, agents, checksByProfileId, checkingProfileIds, errorsByProfileId, locale: "en" });
    };
    await controller.openPage(profiles, agents);
    expect(now().couldNotCheck.map(entry => entry.profile.id)).toEqual(["default:kimi"]);
    const recheck = controller.recheckProfile("default:kimi");
    expect(now().couldNotCheck.map(entry => [entry.profile.id, entry.checking])).toEqual([["default:kimi", true]]);
    expect(now().entriesByProfileId.get("default:kimi")?.checkError).toBeUndefined();
    release(good("kimi"));
    await recheck;
    expect(calls).toBe(2);
    expect(now().couldNotCheck).toEqual([]);
    expect(now().eligibleCoordinators.map(entry => entry.profile.id)).toContain("default:kimi");
  });

  for (const locale of LOCALES) {
    test(`the page shows them in the demo (${locale})`, async () => {
      setUiLocale(locale);
      const text = getStrings(locale).agents;
      const runtime = createM8StubRuntime({ agents: "unchecked" });
      const catalog = (await runtime.api.listAgents()).data;
      const panel = renderToStaticMarkup(
        <AgentSettingsPanel
          project={null} projectSettings={null} conversation={null} catalogLoading={false} initialScope="app"
          profiles={(await runtime.api.listProfiles()).data} agents={catalog} initialProfileChecks={runtime.initialProfileChecks}
          initialAppSettings={{ orchestration: { coordinator: { profileId: "default:claude" } } }}
          onCheckProfile={runtime.api.checkProfile} pendingProviderChange={null} onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}} onUpdateProjectSettings={async () => {}} onOpenProfilesTab={() => {}}
        />,
      ).replaceAll("&#x27;", "'");
      expect(panel).toContain(`>${text.statusUnverified}</span>`);
      expect(panel).toContain(`>${text.unverifiedReasons.incomplete}</span>`);
      expect(panel).toContain('<option value="default:claude" selected="">');
      const group = panel.slice(panel.indexOf('data-agent-group="could-not-check"'));
      expect(group).toContain(text.couldNotCheckSummary(1));
      expect(group).toContain("OpenCode");
      expect(group).toContain(text.unverifiedReasons.timeout);
      expect(group).toContain(`>${text.recheck}</button>`);

      await expect(runtime.api.checkProfile("default:kimi")).rejects.toThrow("did not answer");
      expect((await runtime.api.checkProfile("default:kimi")).error).toBeUndefined();
      expect(await runtime.api.checkProfile("default:claude")).toMatchObject({ auth: "authenticated", mcp: true });
    });
  }
});

describe("demo states", () => {
  const read = async (runtime: ReturnType<typeof createM8StubRuntime>) => (await runtime.m8.getConversation("records")).conversation;

  test("a changed profile lists two or five changes, or none for an older project", async () => {
    for (const [coordinator, count] of [["changed", 2], ["changed-wake", 5], ["changed-busy", undefined], ["changed-empty", 2]] as const) {
      const runtime = createM8StubRuntime({ coordinator });
      const value = await read(runtime);
      expect(value.coordinator?.errorCode).toBe(code);
      expect(value.coordinator?.configurationChanges?.length).toBe(count);
      expect(value.waitingMessageIds?.length).toBe(coordinator === "changed-empty" ? 0 : 1);
      const error = await runtime.m8.sendConversationMessage("records", { text: "hello", anchors: [] }).catch(reason => reason);
      expect(error).toMatchObject({ code });
      expect(error.changes?.length).toBe(count);
    }
  });

  test("a limit with a reset time ends by itself, and the message still waits", async () => {
    jest.useFakeTimers();
    try {
      const runtime = createM8StubRuntime({ coordinator: "quota-reset" });
      const frames: string[] = [];
      runtime.connect(frame => frames.push(frame.type), () => {});
      expect(buildCoordinatorTrouble(await read(runtime))).toMatchObject({ kind: "quota", waiting: 1, quota: { resetsAt: expect.any(String) } });
      jest.advanceTimersByTime(60_000);
      expect(buildCoordinatorTrouble(await read(runtime))).toMatchObject({ kind: "waiting", waiting: 1 });
      expect(frames).toContain("m8_conversation");
    } finally { jest.useRealTimers(); }
  });
});
