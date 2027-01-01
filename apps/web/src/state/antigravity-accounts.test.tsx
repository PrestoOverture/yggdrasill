import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  profileSignInErrorCodeSchema,
  profileSignInFailureSchema,
  type Profile,
  type ProfileCheckResult,
  type ProfileSignIn,
  type Project,
  type ProjectSettings,
  type PublicProfile,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import {
  STRINGS_EN,
  STRINGS_ZH,
  getStrings,
  setUiLocale,
  type UiLocale,
} from "../i18n/strings.js";
import {
  deriveAgentSettingsViewModel,
  executeAppAgentSettingsSave,
  executeProjectAgentSettingsSave,
  findInstalledProfileIds,
  getAgentProfileStatusLabel,
} from "./agent-settings.js";
import {
  createAntigravitySignInController,
  formatAccountModelSummary,
  formatSignInExpiry,
  isSafeGoogleSignInUrl,
  localizeSignInError,
  localizeSignInFailureReason,
  type AccountSignInEntryState,
  type AntigravityAccountsState,
  type AntigravitySignInApi,
} from "./antigravity-accounts.js";
import type { AgentCatalogEntry } from "./catalog.js";
import { AgentSettingsPanel } from "../views/AgentSettingsPanel.js";

const SAMPLE_PROJECT: Project = {
  id: "records",
  name: "Records",
  path: "/workspace/records",
  addedAt: "2026-12-01T00:00:00.000Z",
};

const SAMPLE_AGENTS: readonly AgentCatalogEntry[] = [
  {
    id: "claude",
    name: "Claude Code",
    command: "claude",
    available: true,
    mcpSupported: true,
    autonomousWorkerEligible: true,
  },
  {
    id: "antigravity",
    name: "Antigravity",
    command: "agy",
    available: true,
    mcpSupported: true,
    autonomousWorkerEligible: true,
  },
  {
    id: "qwen",
    name: "Qwen Code",
    command: "qwen",
    available: true,
    mcpSupported: true,
    autonomousWorkerEligible: false,
  },
];

const BUILTIN_AG: Profile = {
  id: "default:antigravity",
  name: "Antigravity · default",
  agentId: "antigravity",
  env: [],
};

const WORK_ACCOUNT: Profile = {
  id: "prof:ag-work",
  name: "Antigravity · Work",
  agentId: "antigravity",
  env: [],
  ownSignIn: true,
  signedIn: true,
};

const PERSONAL_ACCOUNT: Profile = {
  id: "prof:ag-personal",
  name: "Antigravity · Personal",
  agentId: "antigravity",
  env: [],
  ownSignIn: true,
  signedIn: false,
};

const SIGN_IN_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SIGN_IN_UUID_2 = "22222222-2222-4222-8222-222222222222";
const VALID_GOOGLE_URL =
  "https://accounts.google.com/o/oauth2/auth?client_id=test&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=secret-state-token";
const FUTURE_EXPIRY = new Date(Date.now() + 14 * 60_000).toISOString();

const AG_CHECK_MODELS: ProfileCheckResult["models"] = [
  { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  { id: "gemini-4-neon-high", name: "Gemini Neon (High)" },
];

function makeChecks(): ProfileCheckResult[] {
  const checkedAt = new Date().toISOString();
  return [
    {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      models: [{ id: "claude-opus-4-6", name: "Claude Opus 4.6" }],
      checkedAt,
    },
    {
      profileId: "default:antigravity",
      auth: "authenticated",
      mcp: true,
      models: AG_CHECK_MODELS,
      checkedAt,
    },
    {
      profileId: "prof:ag-work",
      auth: "authenticated",
      mcp: true,
      models: AG_CHECK_MODELS,
      checkedAt,
    },
    {
      profileId: "default:qwen",
      auth: "unauthenticated",
      loginHint: "qwen auth login",
      mcp: true,
      checkedAt,
    },
  ];
}

function makeFakeApi(overrides: Partial<AntigravitySignInApi> = {}): AntigravitySignInApi {
  return {
    getProfileSignIn: async () => ({ state: "idle" }),
    startProfileSignIn: async () => ({
      state: "waiting",
      signInId: SIGN_IN_UUID_1,
      expiresAt: FUTURE_EXPIRY,
      url: VALID_GOOGLE_URL,
    }),
    answerProfileSignIn: async (_id, payload) => ({
      state: "succeeded",
      signInId: payload.signInId,
    }),
    cancelProfileSignIn: async () => {},
    signOutProfile: async () => {},
    deleteProfile: async () => {},
    ...overrides,
  };
}

function decodeHtml(html: string): string {
  return html
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}

afterEach(() => {
  setUiLocale("en");
});

describe("Antigravity accounts in Settings -> Agents (SC9)", () => {
  it("validates Google sign-in URLs strictly and rejects unsafe links", () => {
    expect(isSafeGoogleSignInUrl(VALID_GOOGLE_URL)).toBe(true);
    expect(isSafeGoogleSignInUrl("https://accounts.google.com/signin")).toBe(true);
    expect(isSafeGoogleSignInUrl("http://accounts.google.com/o/oauth2/auth")).toBe(false);
    expect(isSafeGoogleSignInUrl("https://accounts.google.com.evil.example/auth")).toBe(false);
    expect(isSafeGoogleSignInUrl("https://evil.example/?next=https://accounts.google.com/")).toBe(
      false,
    );
    expect(isSafeGoogleSignInUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeGoogleSignInUrl("")).toBe(false);
    expect(isSafeGoogleSignInUrl(null)).toBe(false);
  });

  it("localizes every protocol error code and failure reason in EN and ZH without '说', using 主 Agent and 执行 Agent", () => {
    for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
      for (const code of profileSignInErrorCodeSchema.options) {
        const text = localizeSignInError(new ApiClientError(409, "raw server text", code), locale);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toContain("raw server text");
        expect(text).not.toContain(VALID_GOOGLE_URL);
        if (locale === "zh") {
          expect(text).not.toContain("说");
        }
      }
      for (const reason of profileSignInFailureSchema.options) {
        const text = localizeSignInFailureReason(reason, locale);
        expect(text.length).toBeGreaterThan(0);
        if (locale === "zh") {
          expect(text).not.toContain("说");
        }
      }
    }

    // ZH terminology checks across all antigravityAccounts strings
    const zhAccountStrings = STRINGS_ZH.agents.antigravityAccounts;
    expect(zhAccountStrings.signedOutReason).toContain("主 Agent");
    expect(zhAccountStrings.signedOutReason).toContain("执行 Agent");
    expect(zhAccountStrings.errors.not_signed_in).toContain("主 Agent");
    expect(zhAccountStrings.errors.not_signed_in).toContain("执行 Agent");

    const allZhTexts: string[] = [
      zhAccountStrings.sectionHeading,
      zhAccountStrings.addAccountButton,
      zhAccountStrings.addAccountNameLabel,
      zhAccountStrings.addAccountNamePlaceholder,
      zhAccountStrings.addAccountSubmit,
      zhAccountStrings.addAccountAdding,
      zhAccountStrings.addAccountNameRequired,
      zhAccountStrings.addAccountFailed,
      zhAccountStrings.builtInNote,
      zhAccountStrings.signedOutStatus,
      zhAccountStrings.signedOutReason,
      zhAccountStrings.optionSignedOut("工作"),
      zhAccountStrings.signInButton,
      zhAccountStrings.signingInButton,
      zhAccountStrings.signOutButton,
      zhAccountStrings.signingOutButton,
      zhAccountStrings.deleteButton,
      zhAccountStrings.deletingButton,
      zhAccountStrings.cancelButton,
      zhAccountStrings.confirmSignOutPrompt("工作"),
      zhAccountStrings.confirmDeletePrompt("工作"),
      zhAccountStrings.stepsAriaLabel("工作"),
      zhAccountStrings.step1Label,
      zhAccountStrings.openGoogleLink,
      zhAccountStrings.stepStarting,
      zhAccountStrings.step2Label,
      zhAccountStrings.codePlaceholder,
      zhAccountStrings.codeAriaLabel,
      zhAccountStrings.submitCodeButton,
      zhAccountStrings.verifyingLabel,
      zhAccountStrings.step3DoneTitle,
      zhAccountStrings.step3ModelsLabel("Gemini Neon"),
      zhAccountStrings.step3LoadingModels,
      zhAccountStrings.dismissDoneButton,
      zhAccountStrings.expiresInMinutes(14),
      zhAccountStrings.expiresSoon,
      zhAccountStrings.invalidLinkError,
      ...Object.values(zhAccountStrings.failures),
      ...Object.values(zhAccountStrings.errors),
    ];
    for (const text of allZhTexts) {
      expect(text, `ZH text must not contain 说: ${text}`).not.toContain("说");
    }

    expect(getAgentProfileStatusLabel("signed_out", "en")).toBe("Signed out");
    expect(getAgentProfileStatusLabel("signed_out", "zh")).toBe("未登录");
    expect(formatAccountModelSummary({ models: AG_CHECK_MODELS })).toBe(
      "Orchestrator (Neon), Gemini Neon (High)",
    );
    expect(formatSignInExpiry(new Date(Date.now() + 10 * 60_000).toISOString(), Date.now(), "en")).toBe(
      "Expires in 10 min",
    );
    expect(formatSignInExpiry(new Date(Date.now() + 30_000).toISOString(), Date.now(), "zh")).toBe(
      "1 分钟内过期",
    );
  });

  it("keeps signed-out accounts unselectable, out of Needs login, and skips auto-checking them", () => {
    const profiles: readonly Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      BUILTIN_AG,
      WORK_ACCOUNT,
      PERSONAL_ACCOUNT,
      { id: "default:qwen", name: "Qwen Code · default", agentId: "qwen", env: [] },
    ];
    const checksMap = new Map(makeChecks().map(c => [c.profileId, c]));

    const vm = deriveAgentSettingsViewModel({
      profiles,
      agents: SAMPLE_AGENTS,
      checksByProfileId: checksMap,
    });

    // Signed-in account is selectable as both coordinator and worker
    expect(vm.eligibleCoordinators.map(e => e.profile.id)).toContain("prof:ag-work");
    expect(vm.eligibleWorkers.map(e => e.profile.id)).toContain("prof:ag-work");

    // Signed-out account cannot be chosen as coordinator or worker
    expect(vm.eligibleCoordinators.map(e => e.profile.id)).not.toContain("prof:ag-personal");
    expect(vm.eligibleWorkers.map(e => e.profile.id)).not.toContain("prof:ag-personal");

    // Signed-out account stays out of the collapsed Needs login section (only Qwen is there)
    expect(vm.needsLogin.map(e => e.profile.id)).toEqual(["default:qwen"]);
    expect(vm.entriesByProfileId.get("prof:ag-personal")?.status).toBe("signed_out");

    // Appears as a disabled option in coordinator and worker selects explaining why
    const coordOpt = vm.coordinatorOptions.find(o => o.entry.profile.id === "prof:ag-personal");
    const workerOpt = vm.workerOptions.find(o => o.entry.profile.id === "prof:ag-personal");
    expect(coordOpt?.selectable).toBe(false);
    expect(coordOpt?.signedOut).toBe(true);
    expect(workerOpt?.selectable).toBe(false);
    expect(workerOpt?.signedOut).toBe(true);

    // Auto-check skips signed-out ownSignIn accounts
    const installedForChecks = findInstalledProfileIds(profiles, SAMPLE_AGENTS);
    expect(installedForChecks).toContain("prof:ag-work");
    expect(installedForChecks).not.toContain("prof:ag-personal");
  });

  it("renders built-in note, signed-in/signed-out entries, steps with safe link, done models, failures, and confirmations in EN and ZH", () => {
    const profiles: readonly Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      BUILTIN_AG,
      WORK_ACCOUNT,
      PERSONAL_ACCOUNT,
    ];
    const checks = makeChecks();
    const projectSettings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "prof:ag-work",
      agents: {
        orchestration: {
          coordinator: { profileId: "prof:ag-work", model: "gemini-4-neon-high" },
          workers: [{ profileId: "prof:ag-work", model: "gemini-pro-orchestrator-neon" }],
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };

    for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
      setUiLocale(locale);
      const s = getStrings(locale).agents.antigravityAccounts;

      // 1. Default view: built-in entry, signed-in account, signed-out account
      const baseHtml = renderToStaticMarkup(
        <AgentSettingsPanel
          project={SAMPLE_PROJECT}
          projectSettings={projectSettings}
          conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
          profiles={profiles}
          agents={SAMPLE_AGENTS}
          catalogLoading={false}
          initialProfileChecks={checks}
          pendingProviderChange={null}
          onSelectCoordinator={async () => "updated"}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
          antigravitySignInApi={makeFakeApi()}
          onAddAntigravityAccount={async name => ({
            id: "prof:new",
            name,
            agentId: "antigravity",
            env: [],
            ownSignIn: true,
            signedIn: false,
          })}
        />,
      );

      const baseText = decodeHtml(baseHtml);
      expect(baseText).toContain(s.sectionHeading);
      expect(baseText).toContain(s.addAccountButton);
      expect(baseText).toContain(s.builtInNote);
      expect(baseText).toContain("Antigravity · Work");
      expect(baseText).toContain("Antigravity · Personal");
      expect(baseText).toContain(s.signedOutReason);
      expect(baseText).toContain(s.signInButton);
      expect(baseText).toContain(s.signOutButton);
      expect(baseText).toContain(s.deleteButton);
      expect(baseText).toContain(s.optionSignedOut("Antigravity · Personal"));
      // Built-in entry has no sign-out or sign-in button
      const builtInMatch = baseHtml.match(
        /<li[^>]*data-antigravity-entry="builtin"[^>]*>([\s\S]*?)<\/li>/,
      );
      expect(decodeHtml(builtInMatch?.[1] ?? "")).toContain(s.builtInNote);
      expect(builtInMatch?.[1]).not.toContain('data-action="sign-out"');
      expect(builtInMatch?.[1]).not.toContain('data-action="sign-in"');

      // 2. Waiting sign-in steps with safe link attributes and code field + Cancel
      const waitingMap = new Map<string, AccountSignInEntryState>([
        [
          "prof:ag-personal",
          {
            signIn: {
              state: "waiting",
              signInId: SIGN_IN_UUID_1,
              expiresAt: FUTURE_EXPIRY,
              url: VALID_GOOGLE_URL,
            },
            busy: null,
            error: null,
            errorCode: null,
            confirmAction: null,
            justSucceeded: false,
          },
        ],
        [
          "prof:ag-work",
          {
            signIn: { state: "idle" },
            busy: null,
            error: null,
            errorCode: null,
            confirmAction: "sign_out",
            justSucceeded: false,
          },
        ],
      ]);

      const stepsHtml = renderToStaticMarkup(
        <AgentSettingsPanel
          project={SAMPLE_PROJECT}
          projectSettings={projectSettings}
          conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
          profiles={profiles}
          agents={SAMPLE_AGENTS}
          catalogLoading={false}
          initialProfileChecks={checks}
          initialAntigravitySignIns={waitingMap}
          pendingProviderChange={null}
          onSelectCoordinator={async () => "updated"}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
          antigravitySignInApi={makeFakeApi()}
        />,
      );

      const stepsText = decodeHtml(stepsHtml);
      expect(stepsText).toContain(s.step1Label);
      expect(stepsText).toContain(s.openGoogleLink);
      expect(stepsHtml).toContain('target="_blank"');
      expect(stepsHtml).toContain('rel="noopener noreferrer"');
      expect(stepsText).toContain(s.step2Label);
      expect(stepsText).toContain(s.cancelButton);
      expect(stepsText).toContain(s.confirmSignOutPrompt("Antigravity · Work"));

      // 3. Step 3 Done with models + Failed reason
      const doneAndFailMap = new Map<string, AccountSignInEntryState>([
        [
          "prof:ag-work",
          {
            signIn: { state: "succeeded", signInId: SIGN_IN_UUID_1 },
            busy: null,
            error: null,
            errorCode: null,
            confirmAction: null,
            justSucceeded: true,
          },
        ],
        [
          "prof:ag-personal",
          {
            signIn: {
              state: "failed",
              signInId: SIGN_IN_UUID_2,
              reason: "expired",
              error: "expired",
            },
            busy: null,
            error: null,
            errorCode: null,
            confirmAction: null,
            justSucceeded: false,
          },
        ],
      ]);

      const doneHtml = renderToStaticMarkup(
        <AgentSettingsPanel
          project={SAMPLE_PROJECT}
          projectSettings={projectSettings}
          conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
          profiles={profiles}
          agents={SAMPLE_AGENTS}
          catalogLoading={false}
          initialProfileChecks={checks}
          initialAntigravitySignIns={doneAndFailMap}
          pendingProviderChange={null}
          onSelectCoordinator={async () => "updated"}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
          antigravitySignInApi={makeFakeApi()}
        />,
      );

      const doneText = decodeHtml(doneHtml);
      expect(doneText).toContain(s.step3DoneTitle);
      expect(doneText).toContain("Orchestrator (Neon), Gemini Neon (High)");
      expect(doneText).toContain(s.failures.expired);
    }
  });

  it("recovers a running sign-in after a reload / dialog reopen and polls until completion", async () => {
    let pollCount = 0;
    const refreshedProfileIds: string[] = [];
    const states: AntigravityAccountsState[] = [];

    const api = makeFakeApi({
      getProfileSignIn: async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            state: "waiting",
            signInId: SIGN_IN_UUID_1,
            expiresAt: FUTURE_EXPIRY,
            url: VALID_GOOGLE_URL,
          };
        }
        return { state: "succeeded", signInId: SIGN_IN_UUID_1 };
      },
    });

    const controller = createAntigravitySignInController({
      api,
      pollIntervalMs: 50,
      onStateChange: next => states.push(next),
      onRefreshAfterAuthChange: profileId => {
        refreshedProfileIds.push(profileId);
      },
    });

    // Opening Settings probes GET once and finds the running sign-in from before reload
    await controller.syncProfiles([BUILTIN_AG, PERSONAL_ACCOUNT]);
    expect(pollCount).toBe(1);
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.signIn).toEqual({
      state: "waiting",
      signInId: SIGN_IN_UUID_1,
      expiresAt: FUTURE_EXPIRY,
      url: VALID_GOOGLE_URL,
    });

    // Wait for poll timer to pick up the transition to succeeded
    await new Promise(resolve => setTimeout(resolve, 90));
    expect(pollCount).toBeGreaterThanOrEqual(2);
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.signIn).toEqual({
      state: "succeeded",
      signInId: SIGN_IN_UUID_1,
    });
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.justSucceeded).toBe(true);
    expect(refreshedProfileIds).toEqual(["prof:ag-personal"]);

    controller.dispose();
  });

  it("handles a wrong code and a second try that succeeds and refreshes profiles and checks", async () => {
    let attempt = 0;
    let refreshed = 0;

    const api = makeFakeApi({
      startProfileSignIn: async () => {
        attempt += 1;
        return {
          state: "waiting",
          signInId: attempt === 1 ? SIGN_IN_UUID_1 : SIGN_IN_UUID_2,
          expiresAt: FUTURE_EXPIRY,
          url: VALID_GOOGLE_URL,
        };
      },
      answerProfileSignIn: async (_id, payload) => {
        if (payload.code === "wrong") {
          return {
            state: "failed",
            signInId: payload.signInId,
            reason: "code_rejected",
            error: "Antigravity refused the code. Start the sign-in again.",
          };
        }
        return { state: "succeeded", signInId: payload.signInId };
      },
    });

    const controller = createAntigravitySignInController({
      api,
      pollIntervalMs: 10_000,
      onStateChange: () => {},
      onRefreshAfterAuthChange: () => {
        refreshed += 1;
      },
    });

    // First try: wrong code -> failed with code_rejected
    await controller.startSignIn("prof:ag-personal");
    const first = await controller.submitCode("prof:ag-personal", "wrong");
    expect(first.status).toBe("failed");
    const afterFirst = controller.getState().byProfileId.get("prof:ag-personal");
    expect(afterFirst?.signIn).toMatchObject({ state: "failed", reason: "code_rejected" });
    expect(refreshed).toBe(0);

    // Second try: start again -> valid code -> succeeded + refresh
    await controller.startSignIn("prof:ag-personal");
    const second = await controller.submitCode("prof:ag-personal", "4/good-code");
    expect(second.status).toBe("succeeded");
    const afterSecond = controller.getState().byProfileId.get("prof:ag-personal");
    expect(afterSecond?.signIn).toEqual({ state: "succeeded", signInId: SIGN_IN_UUID_2 });
    expect(afterSecond?.justSucceeded).toBe(true);
    expect(refreshed).toBe(1);

    controller.dispose();
  });

  it("keeps the sign-in waiting on 400 sign_in_code_invalid and allows pasting the right code without restarting", async () => {
    const submittedCodes: string[] = [];
    const api = makeFakeApi({
      answerProfileSignIn: async (_id, payload) => {
        submittedCodes.push(payload.code);
        if (payload.code === "not a valid url") {
          throw new ApiClientError(
            400,
            "Paste the code from Google's page, or the address of that page",
            "sign_in_code_invalid",
          );
        }
        return { state: "succeeded", signInId: payload.signInId };
      },
    });

    const controller = createAntigravitySignInController({
      api,
      pollIntervalMs: 10_000,
      onStateChange: () => {},
    });

    await controller.startSignIn("prof:ag-personal");
    const invalidOutcome = await controller.submitCode("prof:ag-personal", "not a valid url");
    expect(invalidOutcome.status).toBe("invalid_code");

    const stillWaiting = controller.getState().byProfileId.get("prof:ag-personal");
    expect(stillWaiting?.signIn).toEqual({
      state: "waiting",
      signInId: SIGN_IN_UUID_1,
      expiresAt: FUTURE_EXPIRY,
      url: VALID_GOOGLE_URL,
    });
    expect(stillWaiting?.errorCode).toBe("sign_in_code_invalid");
    expect(stillWaiting?.error).toBe(STRINGS_EN.agents.antigravityAccounts.errors.sign_in_code_invalid);
    // Error never echoes the pasted text
    expect(stillWaiting?.error).not.toContain("not a valid url");

    // Same sign-in continues and succeeds on next paste
    const okOutcome = await controller.submitCode("prof:ag-personal", "4/real-code");
    expect(okOutcome.status).toBe("succeeded");
    expect(submittedCodes).toEqual(["not a valid url", "4/real-code"]);

    controller.dispose();
  });

  it("transitions to expired via polling and allows restarting sign-in", async () => {
    let expired = false;
    const api = makeFakeApi({
      getProfileSignIn: async () =>
        expired
          ? {
              state: "failed",
              signInId: SIGN_IN_UUID_1,
              reason: "expired",
              error: "The sign-in expired. Start it again.",
            }
          : {
              state: "waiting",
              signInId: SIGN_IN_UUID_1,
              expiresAt: FUTURE_EXPIRY,
              url: VALID_GOOGLE_URL,
            },
    });

    const controller = createAntigravitySignInController({
      api,
      pollIntervalMs: 10_000,
      onStateChange: () => {},
    });

    await controller.startSignIn("prof:ag-personal");
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.signIn.state).toBe("waiting");

    expired = true;
    await controller.pollNow("prof:ag-personal");
    const entry = controller.getState().byProfileId.get("prof:ag-personal");
    expect(entry?.signIn).toMatchObject({ state: "failed", reason: "expired" });

    controller.dispose();
  });

  it("cancels an active sign-in cleanly and ignores an in-flight start that settles after cancel", async () => {
    let cancelCalls = 0;
    let resolveStart!: (value: ProfileSignIn) => void;
    const api = makeFakeApi({
      startProfileSignIn: () =>
        new Promise<ProfileSignIn>(resolve => {
          resolveStart = resolve;
        }),
      cancelProfileSignIn: async () => {
        cancelCalls += 1;
      },
    });

    const controller = createAntigravitySignInController({
      api,
      pollIntervalMs: 10_000,
      onStateChange: () => {},
    });

    const startPromise = controller.startSignIn("prof:ag-personal");
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.busy).toBe("starting");

    const cancelled = await controller.cancelSignIn("prof:ag-personal");
    expect(cancelled).toBe(true);
    expect(cancelCalls).toBe(1);
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.signIn).toEqual({
      state: "idle",
    });

    // Late start resolution must not resurrect the cancelled flow
    resolveStart({
      state: "waiting",
      signInId: SIGN_IN_UUID_1,
      expiresAt: FUTURE_EXPIRY,
      url: VALID_GOOGLE_URL,
    });
    await startPromise;
    expect(controller.getState().byProfileId.get("prof:ag-personal")?.signIn).toEqual({
      state: "idle",
    });

    controller.dispose();
  });

  it("refuses sign-out when the account is in use (409 profile_in_use) and keeps it signed in", async () => {
    let refreshed = 0;
    const api = makeFakeApi({
      signOutProfile: async () => {
        throw new ApiClientError(409, "This account is in use by a working session", "profile_in_use");
      },
    });

    const controller = createAntigravitySignInController({
      api,
      getLocale: () => "zh",
      onStateChange: () => {},
      onRefreshAfterAuthChange: () => {
        refreshed += 1;
      },
    });

    controller.requestConfirm("prof:ag-work", "sign_out");
    expect(controller.getState().byProfileId.get("prof:ag-work")?.confirmAction).toBe("sign_out");

    const outcome = await controller.confirmSignOut("prof:ag-work");
    expect(outcome.ok).toBe(false);
    const entry = controller.getState().byProfileId.get("prof:ag-work");
    expect(entry?.confirmAction).toBeNull();
    expect(entry?.errorCode).toBe("profile_in_use");
    expect(entry?.error).toBe(STRINGS_ZH.agents.antigravityAccounts.errors.profile_in_use);
    expect(refreshed).toBe(0);

    controller.dispose();
  });

  it("rejects unsafe links from the server and never writes link or code to browser storage", async () => {
    const writes: Array<{ key: string; value: string }> = [];
    const origLocalStorage = globalThis.localStorage;
    const origSessionStorage = globalThis.sessionStorage;
    const spyStorage = {
      length: 0,
      clear: () => {},
      key: () => null,
      getItem: () => null,
      removeItem: () => {},
      setItem: (key: string, value: string) => {
        writes.push({ key, value });
      },
    } as Storage;

    Object.defineProperty(globalThis, "localStorage", { value: spyStorage, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: spyStorage, configurable: true });

    try {
      const secretCode = "4/super-secret-oauth-code-999";
      const stub = createM8StubRuntime();
      const controller = createAntigravitySignInController({
        api: {
          getProfileSignIn: id => stub.api.getProfileSignIn(id),
          startProfileSignIn: id => stub.api.startProfileSignIn(id),
          answerProfileSignIn: (id, payload) => stub.api.answerProfileSignIn(id, payload),
          cancelProfileSignIn: id => stub.api.cancelProfileSignIn(id),
          signOutProfile: id => stub.api.signOutProfile(id),
          deleteProfile: id => stub.api.deleteProfile(id),
        },
        pollIntervalMs: 10_000,
        onStateChange: () => {},
      });

      const started = await controller.startSignIn("prof:ag-personal");
      expect(started.ok).toBe(true);
      const link = started.ok && started.signIn.state === "waiting" ? started.signIn.url : "";
      expect(link.startsWith("https://accounts.google.com/")).toBe(true);

      const submitted = await controller.submitCode("prof:ag-personal", secretCode);
      expect(submitted.status).toBe("succeeded");

      // Nothing written to storage contains link or code
      const serializedWrites = JSON.stringify(writes);
      expect(serializedWrites).not.toContain(link);
      expect(serializedWrites).not.toContain(secretCode);
      expect(serializedWrites).not.toContain("accounts.google.com");

      controller.dispose();

      // Also verify unsafe URL is refused by controller
      const badController = createAntigravitySignInController({
        api: makeFakeApi({
          startProfileSignIn: async () => ({
            state: "waiting",
            signInId: SIGN_IN_UUID_1,
            expiresAt: FUTURE_EXPIRY,
            url: "https://evil.example/oauth",
          }),
        }),
        onStateChange: () => {},
      });
      const badStart = await badController.startSignIn("prof:ag-personal");
      expect(badStart.ok).toBe(false);
      expect(badController.getState().byProfileId.get("prof:ag-personal")?.signIn.state).toBe(
        "idle",
      );
      expect(badController.getState().byProfileId.get("prof:ag-personal")?.error).toBe(
        STRINGS_EN.agents.antigravityAccounts.invalidLinkError,
      );
      badController.dispose();
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        value: origLocalStorage,
        configurable: true,
      });
      Object.defineProperty(globalThis, "sessionStorage", {
        value: origSessionStorage,
        configurable: true,
      });
    }
  });

  it("demo stub exercises add account, wrong code, invalid paste, callback URL sign-in, coordinator/worker selection, 409 not_signed_in, sign-out, and refused working sign-out", async () => {
    const stub = createM8StubRuntime();

    // 1. Demo ships with built-in, signed-in (working), and signed-out accounts
    const initialProfiles = (await stub.api.listProfiles()).data;
    const builtIn = initialProfiles.find(p => p.id === "default:antigravity");
    const work = initialProfiles.find(p => p.id === "prof:ag-work");
    const personal = initialProfiles.find(p => p.id === "prof:ag-personal");
    expect(builtIn?.ownSignIn).toBeUndefined();
    expect(builtIn?.signedIn).toBeUndefined();
    expect(work?.ownSignIn).toBe(true);
    expect(work?.signedIn).toBe(true);
    expect(personal?.ownSignIn).toBe(true);
    expect(personal?.signedIn).toBe(false);

    // 2. Selecting signed-out account gives 409 not_signed_in (and localizes cleanly in EN/ZH)
    await expect(
      stub.m8.selectCoordinator("records", { profileId: "prof:ag-personal" }),
    ).rejects.toMatchObject({ status: 409, code: "not_signed_in" });

    const appSaveRefused = await executeAppAgentSettingsSave({
      draft: {
        coordinatorProfileId: "prof:ag-personal",
        coordinatorModel: "",
        workers: [],
        workersTouched: false,
      },
      updateAgentSettings: payload => stub.api.updateAgentSettings(payload),
      locale: "zh",
    });
    expect(appSaveRefused).toEqual({
      ok: false,
      error: STRINGS_ZH.agents.antigravityAccounts.errors.not_signed_in,
    });

    const projectSaveRefused = await executeProjectAgentSettingsSave({
      currentSettings: (await stub.m8.getProjectSettings("records")).settings,
      currentConversation: (await stub.m8.getConversation("records")).conversation,
      draft: {
        coordinatorProfileId: "default:claude",
        coordinatorModel: "claude-opus-4-6",
        workers: [{ rowId: "r1", profileId: "prof:ag-personal", model: "" }],
        workersTouched: true,
      },
      onSelectCoordinator: async () => "updated",
      onUpdateProjectSettings: async payload => {
        await stub.m8.updateProjectSettings("records", payload);
      },
      locale: "en",
    });
    expect(projectSaveRefused).toEqual({
      status: "error",
      error: STRINGS_EN.agents.antigravityAccounts.errors.not_signed_in,
    });

    // 3. Refused sign-out and delete on working account
    await expect(stub.api.signOutProfile("prof:ag-work")).rejects.toMatchObject({
      status: 409,
      code: "profile_in_use",
    });
    await expect(stub.api.deleteProfile("prof:ag-work")).rejects.toMatchObject({
      status: 409,
      code: "profile_in_use",
    });

    // 4. Add a new account -> signed out
    const created: Profile | PublicProfile = await stub.api.createProfile({
      name: "Antigravity · Lab",
      agentId: "antigravity",
      env: [],
      ownSignIn: true,
    });
    expect(created.ownSignIn).toBe(true);
    expect(created.signedIn).toBe(false);

    // 5. Start sign-in -> wrong code fails with code_rejected
    const firstSignIn = await stub.api.startProfileSignIn(created.id);
    expect(firstSignIn.state).toBe("waiting");
    if (firstSignIn.state !== "waiting") throw new Error("expected waiting");
    expect(isSafeGoogleSignInUrl(firstSignIn.url)).toBe(true);

    const rejected = await stub.api.answerProfileSignIn(created.id, {
      signInId: firstSignIn.signInId,
      code: "wrong",
    });
    expect(rejected).toMatchObject({ state: "failed", reason: "code_rejected" });

    // 6. Start again -> invalid paste gives 400 sign_in_code_invalid and keeps sign-in waiting
    const secondSignIn = await stub.api.startProfileSignIn(created.id);
    expect(secondSignIn.state).toBe("waiting");
    if (secondSignIn.state !== "waiting") throw new Error("expected waiting");
    const linkState = new URL(secondSignIn.url).searchParams.get("state")!;

    await expect(
      stub.api.answerProfileSignIn(created.id, {
        signInId: secondSignIn.signInId,
        code: "https://antigravity.google/oauth-callback?code=ok&state=wrong-state",
      }),
    ).rejects.toMatchObject({ status: 400, code: "sign_in_code_invalid" });
    expect((await stub.api.getProfileSignIn(created.id)).state).toBe("waiting");

    // 7. Paste valid callback URL -> succeeds, profiles & checks update with models
    const succeeded = await stub.api.answerProfileSignIn(created.id, {
      signInId: secondSignIn.signInId,
      code: `https://antigravity.google/oauth-callback?code=ok123&state=${encodeURIComponent(linkState)}`,
    });
    expect(succeeded).toEqual({ state: "succeeded", signInId: secondSignIn.signInId });

    const updatedProfile = (await stub.api.listProfiles()).data.find(p => p.id === created.id);
    expect(updatedProfile?.signedIn).toBe(true);
    const updatedCheck = (await stub.api.listProfileChecks()).find(c => c.profileId === created.id);
    expect(updatedCheck?.auth).toBe("authenticated");
    expect((updatedCheck?.models?.length ?? 0)).toBeGreaterThan(0);

    // 8. Now selectable as coordinator and worker in App defaults and project settings
    const savedApp = await stub.api.updateAgentSettings({
      orchestration: {
        coordinator: { profileId: created.id, model: "gemini-4-neon-high" },
        workers: [{ profileId: "prof:ag-work", model: "gemini-pro-orchestrator-neon" }],
      },
    });
    expect(savedApp.settings.orchestration.coordinator?.profileId).toBe(created.id);
    expect(savedApp.settings.orchestration.workers?.[0]?.profileId).toBe("prof:ag-work");

    // 9. Sign out of non-working account succeeds and clears check
    await stub.api.signOutProfile(created.id);
    expect((await stub.api.listProfiles()).data.find(p => p.id === created.id)?.signedIn).toBe(
      false,
    );
    expect((await stub.api.listProfileChecks()).find(c => c.profileId === created.id)).toBeUndefined();

    // 10. Delete non-working account succeeds
    await stub.api.deleteProfile(created.id);
    expect((await stub.api.listProfiles()).data.find(p => p.id === created.id)).toBeUndefined();
  });
});
