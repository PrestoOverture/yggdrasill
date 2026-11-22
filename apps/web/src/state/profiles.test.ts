import { describe, expect, test } from "bun:test";
import type { PublicProfile } from "@ygg/protocol";
import {
  ANTHROPIC_BASE_URL_PLACEHOLDER,
  ANTHROPIC_COMPATIBLE_EXAMPLES,
  SECRET_MASK,
  applyAnthropicCompatibleTemplate,
  buildCreateProfilePayload,
  buildUpdateProfilePayload,
  createEmptyProfileDraft,
  createEnvRow,
  isDefaultProfile,
  profileToDraft,
  setProfileEnvRowSecret,
  setProfileEnvRowValue,
  validateProfileDraft,
} from "./profiles.js";

describe("profile form <-> API payload and secret handling", () => {
  const savedProfile: PublicProfile = {
    id: "prof-deepseek",
    name: "Claude Code · DeepSeek",
    agentId: "claude",
    model: "deepseek-chat",
    env: [
      { key: "ANTHROPIC_BASE_URL", value: "https://api.deepseek.com/anthropic", secret: false },
      { key: "ANTHROPIC_AUTH_TOKEN", value: "••••", secret: true, hasValue: true },
      { key: "OPTIONAL_KEY", value: "••••", secret: true, hasValue: false },
    ],
  };

  test("profile drafts can set, preserve, and clear a default mode", () => {
    const empty = createEmptyProfileDraft("claude");
    expect(buildCreateProfilePayload(empty).defaultMode).toBeUndefined();
    expect(buildCreateProfilePayload({ ...empty, defaultMode: " plan " }).defaultMode).toBe("plan");

    const profile = { ...savedProfile, defaultMode: "plan" };
    const draft = profileToDraft(profile);
    expect(draft.defaultMode).toBe("plan");
    expect(buildUpdateProfilePayload(draft, profile).defaultMode).toBe("plan");
    expect(buildUpdateProfilePayload({ ...draft, defaultMode: "" }, profile).defaultMode).toBe("");
  });

  test("profileToDraft never echoes masked secret value and preserves hasStoredValue flag", () => {
    const draft = profileToDraft(savedProfile);
    expect(draft.name).toBe("Claude Code · DeepSeek");
    expect(draft.agentId).toBe("claude");
    expect(draft.model).toBe("deepseek-chat");
    expect(draft.env).toHaveLength(3);

    expect(draft.env[0]).toMatchObject({
      key: "ANTHROPIC_BASE_URL",
      value: "https://api.deepseek.com/anthropic",
      secret: false,
      hasStoredValue: false,
    });
    expect(draft.env[1]).toMatchObject({
      key: "ANTHROPIC_AUTH_TOKEN",
      value: "",
      secret: true,
      hasStoredValue: true,
      userEditedValue: false,
    });
    expect(draft.env[2]).toMatchObject({
      key: "OPTIONAL_KEY",
      value: "",
      secret: true,
      hasStoredValue: false,
      userEditedValue: false,
    });
  });

  test("editing a profile without retyping a secret omits its value so server keeps the stored secret", () => {
    let draft = profileToDraft(savedProfile);
    // Edit profile name and non-secret base URL, without touching secret rows
    draft = {
      ...draft,
      name: "Claude Code · DeepSeek v2",
    };
    draft = setProfileEnvRowValue(draft, draft.env[0]!.rowId, "https://api.deepseek.com/v2");

    const payload = buildUpdateProfilePayload(draft, savedProfile);
    expect(payload.name).toBe("Claude Code · DeepSeek v2");
    expect(payload.env).toEqual([
      { key: "ANTHROPIC_BASE_URL", secret: false, value: "https://api.deepseek.com/v2" },
      { key: "ANTHROPIC_AUTH_TOKEN", secret: true },
      { key: "OPTIONAL_KEY", secret: true },
    ]);

    // Explicitly verify secret rows have no `value` property at all
    const authRow = payload.env!.find(row => row.key === "ANTHROPIC_AUTH_TOKEN")!;
    expect("value" in authRow).toBe(false);
  });

  test("retyping a secret includes only the user-typed value and never sends the mask", () => {
    let draft = profileToDraft(savedProfile);
    const secretRowId = draft.env[1]!.rowId;

    // Even if someone pastes the mask literally, it is not sent as a secret value
    const maskedDraft = setProfileEnvRowValue(draft, secretRowId, SECRET_MASK);
    const maskedPayload = buildUpdateProfilePayload(maskedDraft, savedProfile);
    expect(maskedPayload.env![1]).toEqual({ key: "ANTHROPIC_AUTH_TOKEN", secret: true });
    expect("value" in maskedPayload.env![1]!).toBe(false);

    // Typing a real new value sends it
    draft = setProfileEnvRowValue(draft, secretRowId, "sk-new-secret-value");
    const updatedPayload = buildUpdateProfilePayload(draft, savedProfile);
    expect(updatedPayload.env![1]).toEqual({
      key: "ANTHROPIC_AUTH_TOKEN",
      secret: true,
      value: "sk-new-secret-value",
    });
  });

  test("creating a profile never includes a secret value the user did not type", () => {
    let draft = createEmptyProfileDraft("claude");
    draft = {
      ...draft,
      name: "Custom Claude",
      env: [
        createEnvRow("r1", { key: "BASE_URL", value: "https://example.test", secret: false }),
        createEnvRow("r2", { key: "API_TOKEN", value: "", secret: true }),
      ],
    };

    const payload = buildCreateProfilePayload(draft);
    expect(payload).toEqual({
      name: "Custom Claude",
      agentId: "claude",
      env: [
        { key: "BASE_URL", secret: false, value: "https://example.test" },
        { key: "API_TOKEN", secret: true },
      ],
    });
    expect("value" in payload.env[1]!).toBe(false);

    // Toggling secret on an untouched empty row still omits value
    const toggled = setProfileEnvRowSecret(
      { ...draft, env: [createEnvRow("r3", { key: "TOKEN", value: "", secret: false })] },
      "r3",
      true,
    );
    expect(buildCreateProfilePayload(toggled).env).toEqual([{ key: "TOKEN", secret: true }]);
  });

  test("Anthropic-compatible template pre-fills claude + env rows without hard-coding tokens", () => {
    const base = createEmptyProfileDraft("codex");
    const applied = applyAnthropicCompatibleTemplate(base, () => "tpl-row");

    expect(applied.agentId).toBe("claude");
    const baseUrlRow = applied.env.find(r => r.key === "ANTHROPIC_BASE_URL");
    const tokenRow = applied.env.find(r => r.key === "ANTHROPIC_AUTH_TOKEN");

    expect(baseUrlRow).toBeDefined();
    expect(baseUrlRow?.secret).toBe(false);
    expect(baseUrlRow?.value).toBe("");
    expect(baseUrlRow?.placeholder).toBe(ANTHROPIC_BASE_URL_PLACEHOLDER);

    expect(tokenRow).toBeDefined();
    expect(tokenRow?.secret).toBe(true);
    expect(tokenRow?.value).toBe("");
    expect(tokenRow?.userEditedValue).toBe(false);

    // Payload before user types token must omit ANTHROPIC_AUTH_TOKEN value
    const payload = buildCreateProfilePayload({ ...applied, name: "Anthropic Compatible" });
    const serializedToken = payload.env.find(r => r.key === "ANTHROPIC_AUTH_TOKEN");
    expect(serializedToken).toEqual({ key: "ANTHROPIC_AUTH_TOKEN", secret: true });
    expect("value" in serializedToken!).toBe(false);

    // Example providers list covers DeepSeek, Kimi, GLM (Z.ai), MiniMax, Qwen (DashScope)
    // and their example base URLs appear directly in the placeholder text
    const labels = ANTHROPIC_COMPATIBLE_EXAMPLES.map(e => e.label);
    expect(labels).toEqual(["DeepSeek", "Kimi", "GLM (Z.ai)", "MiniMax", "Qwen (DashScope)"]);
    for (const example of ANTHROPIC_COMPATIBLE_EXAMPLES) {
      expect(example.baseUrl.startsWith("https://")).toBe(true);
      expect(ANTHROPIC_BASE_URL_PLACEHOLDER).toContain(example.label);
      expect(ANTHROPIC_BASE_URL_PLACEHOLDER).toContain(example.baseUrl);
    }
  });

  test("validates profile drafts and identifies default read-only profiles", () => {
    const agents = [
      { id: "claude", name: "Claude Code", available: true },
      { id: "gemini", name: "Gemini CLI", available: false, reason: "not on PATH" },
    ];

    expect(isDefaultProfile("default:claude")).toBe(true);
    expect(isDefaultProfile("prof-123")).toBe(false);

    const invalid = {
      name: "  ",
      agentId: "gemini",
      model: "",
      defaultMode: "",
      env: [
        createEnvRow("r1", { key: "", value: "x", secret: false }),
        createEnvRow("r2", { key: "BAD=KEY", value: "y", secret: false }),
        createEnvRow("r3", { key: "DUP", value: "1", secret: false }),
        createEnvRow("r4", { key: "DUP", value: "2", secret: true }),
      ],
    };
    const errors = validateProfileDraft(invalid, agents);
    expect(errors.length).toBeGreaterThanOrEqual(5);
    expect(errors.some(e => e.includes("name"))).toBe(true);
    expect(errors.some(e => e.includes("not on PATH"))).toBe(true);
    expect(errors.some(e => e.includes("missing a key"))).toBe(true);
    expect(errors.some(e => e.includes('"="'))).toBe(true);
    expect(errors.some(e => e.includes("Duplicate"))).toBe(true);

    const valid = {
      name: "Valid Claude",
      agentId: "claude",
      model: "claude-sonnet",
      defaultMode: "",
      env: [createEnvRow("r1", { key: "FOO", value: "bar", secret: false })],
    };
    expect(validateProfileDraft(valid, agents)).toEqual([]);
  });
});
