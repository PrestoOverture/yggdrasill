import type {
  CreateProfileRequest,
  Profile,
  PublicProfile,
  UpdateProfileRequest,
} from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type { AgentCatalogEntry } from "./catalog.js";

export const SECRET_MASK = "••••";

export type ProviderEndpointExample = {
  id: string;
  label: string;
  baseUrl: string;
  modelHint: string;
};

export const ANTHROPIC_COMPATIBLE_EXAMPLES: readonly ProviderEndpointExample[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/anthropic",
    modelHint: "deepseek-chat",
  },
  {
    id: "kimi",
    label: "Kimi",
    baseUrl: "https://api.kimi.com/coding/",
    modelHint: "kimi-for-coding",
  },
  {
    id: "glm",
    label: "GLM (Z.ai)",
    baseUrl: "https://api.z.ai/api/anthropic",
    modelHint: "glm-4.7",
  },
  {
    id: "minimax",
    label: "MiniMax",
    baseUrl: "https://api.minimax.io/anthropic",
    modelHint: "MiniMax-M2.1",
  },
  {
    id: "qwen",
    label: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/apps/anthropic",
    modelHint: "qwen3-coder-plus",
  },
];

export const ANTHROPIC_BASE_URL_PLACEHOLDER = ANTHROPIC_COMPATIBLE_EXAMPLES.map(
  example => `${example.label}: ${example.baseUrl}`,
).join(" | ");

export type ProfileEnvDraft = {
  rowId: string;
  key: string;
  value: string;
  secret: boolean;
  hasStoredValue: boolean;
  userEditedValue: boolean;
  placeholder?: string;
};

export type ProfileFormDraft = {
  id?: string;
  name: string;
  agentId: string;
  model: string;
  defaultMode: string;
  env: readonly ProfileEnvDraft[];
};

export function isDefaultProfile(profileId: string): boolean {
  return profileId.startsWith("default:");
}

export function formatProfileListName(
  profile: Pick<Profile | PublicProfile, "id" | "name">,
  locale?: UiLocale,
): string {
  if (!isDefaultProfile(profile.id)) return profile.name;
  const s = getStrings(locale);
  if (/\s*·\s*default$/i.test(profile.name)) {
    const suffix = s.profiles.defaultBadge === "Default" ? "default" : s.profiles.defaultBadge;
    return profile.name.replace(/\s*·\s*default$/i, ` · ${suffix}`);
  }
  return profile.name;
}

export function createEnvRow(
  rowId: string,
  partial: Partial<Omit<ProfileEnvDraft, "rowId">> = {},
): ProfileEnvDraft {
  return {
    rowId,
    key: partial.key ?? "",
    value: partial.value ?? "",
    secret: partial.secret ?? false,
    hasStoredValue: partial.hasStoredValue ?? false,
    userEditedValue: partial.userEditedValue ?? false,
    ...(partial.placeholder !== undefined ? { placeholder: partial.placeholder } : {}),
  };
}

export function createEmptyProfileDraft(defaultAgentId = ""): ProfileFormDraft {
  return {
    name: "",
    agentId: defaultAgentId,
    model: "",
    defaultMode: "",
    env: [],
  };
}

export function profileToDraft(profile: Profile | PublicProfile): ProfileFormDraft {
  return {
    id: profile.id,
    name: profile.name,
    agentId: profile.agentId,
    model: profile.model ?? "",
    defaultMode: profile.defaultMode ?? "",
    env: profile.env.map((entry, index) => {
      if (entry.secret) {
        const hasStored =
          entry.hasValue !== undefined
            ? entry.hasValue
            : Boolean(entry.value && entry.value !== SECRET_MASK);
        return {
          rowId: `row-${index}-${entry.key}`,
          key: entry.key,
          value: "",
          secret: true,
          hasStoredValue: hasStored,
          userEditedValue: false,
        };
      }
      return {
        rowId: `row-${index}-${entry.key}`,
        key: entry.key,
        value: entry.value ?? "",
        secret: false,
        hasStoredValue: false,
        userEditedValue: false,
        ...(entry.key === "ANTHROPIC_BASE_URL"
          ? { placeholder: ANTHROPIC_BASE_URL_PLACEHOLDER }
          : {}),
      };
    }),
  };
}

/**
 * Applies the "Anthropic-compatible endpoint" quick template for the Claude agent.
 * Only pre-fills keys and placeholders — never hard-codes any secret or token.
 */
export function applyAnthropicCompatibleTemplate(
  draft: ProfileFormDraft,
  nextRowId: () => string = () => `tpl-${Math.random().toString(36).slice(2, 8)}`,
  locale?: UiLocale,
): ProfileFormDraft {
  const tokenPlaceholder = getStrings(locale).profiles.envApiTokenPlaceholder;
  const existingKeys = new Set(draft.env.map(row => row.key.trim()));
  const nextEnv: ProfileEnvDraft[] = draft.env.map(row => {
    if (row.key.trim() === "ANTHROPIC_BASE_URL") {
      return {
        ...row,
        secret: false,
        placeholder: ANTHROPIC_BASE_URL_PLACEHOLDER,
      };
    }
    if (row.key.trim() === "ANTHROPIC_AUTH_TOKEN") {
      return {
        ...row,
        secret: true,
        value: "",
        userEditedValue: false,
        placeholder: tokenPlaceholder,
      };
    }
    return row;
  });

  if (!existingKeys.has("ANTHROPIC_BASE_URL")) {
    nextEnv.push(
      createEnvRow(nextRowId(), {
        key: "ANTHROPIC_BASE_URL",
        value: "",
        secret: false,
        placeholder: ANTHROPIC_BASE_URL_PLACEHOLDER,
      }),
    );
  }

  if (!existingKeys.has("ANTHROPIC_AUTH_TOKEN")) {
    nextEnv.push(
      createEnvRow(nextRowId(), {
        key: "ANTHROPIC_AUTH_TOKEN",
        value: "",
        secret: true,
        hasStoredValue: false,
        userEditedValue: false,
        placeholder: tokenPlaceholder,
      }),
    );
  }

  return {
    ...draft,
    agentId: "claude",
    env: nextEnv,
  };
}

export function setProfileEnvRowValue(
  draft: ProfileFormDraft,
  rowId: string,
  value: string,
): ProfileFormDraft {
  return {
    ...draft,
    env: draft.env.map(row =>
      row.rowId === rowId
        ? { ...row, value, userEditedValue: value.length > 0 }
        : row,
    ),
  };
}

export function setProfileEnvRowKey(
  draft: ProfileFormDraft,
  rowId: string,
  key: string,
): ProfileFormDraft {
  return {
    ...draft,
    env: draft.env.map(row =>
      row.rowId === rowId
        ? {
            ...row,
            key,
            ...(key.trim() === "ANTHROPIC_BASE_URL"
              ? { placeholder: ANTHROPIC_BASE_URL_PLACEHOLDER }
              : {}),
          }
        : row,
    ),
  };
}

export function setProfileEnvRowSecret(
  draft: ProfileFormDraft,
  rowId: string,
  secret: boolean,
): ProfileFormDraft {
  return {
    ...draft,
    env: draft.env.map(row => {
      if (row.rowId !== rowId) return row;
      if (secret) {
        return {
          ...row,
          secret: true,
          userEditedValue: row.value.length > 0 && row.value !== SECRET_MASK,
        };
      }
      return {
        ...row,
        secret: false,
        hasStoredValue: false,
        value: row.value === SECRET_MASK ? "" : row.value,
        userEditedValue: false,
      };
    }),
  };
}

export function validateProfileDraft(
  draft: ProfileFormDraft,
  agents: readonly AgentCatalogEntry[],
  locale?: UiLocale,
): readonly string[] {
  const v = getStrings(locale).profiles.validation;
  const errors: string[] = [];

  if (!draft.name.trim()) {
    errors.push(v.nameRequired);
  }

  if (!draft.agentId.trim()) {
    errors.push(v.agentRequired);
  } else if (agents.length > 0) {
    const agent = agents.find(entry => entry.id === draft.agentId);
    if (!agent) {
      errors.push(v.unknownAgent(draft.agentId));
    } else if (!agent.available) {
      errors.push(v.agentUnavailable(agent.name, agent.reason));
    }
  }

  const seenKeys = new Set<string>();
  for (let i = 0; i < draft.env.length; i += 1) {
    const row = draft.env[i];
    if (!row) continue;
    const key = row.key.trim();
    if (!key) {
      errors.push(v.missingEnvKey(i + 1));
      continue;
    }
    if (/[=\0]/.test(key)) {
      errors.push(v.invalidEnvKey(key));
    }
    if (seenKeys.has(key)) {
      errors.push(v.duplicateEnvKey(key));
    }
    seenKeys.add(key);

    if (row.value.includes("\0")) {
      errors.push(v.invalidEnvValue(key));
    }
  }

  return errors;
}

function serializeEnvRows(
  rows: readonly ProfileEnvDraft[],
): CreateProfileRequest["env"] {
  return rows.map(row => {
    const key = row.key.trim();
    if (row.secret) {
      // Never include a secret value unless the user explicitly typed one,
      // and never echo the display mask back to the server.
      if (row.userEditedValue && row.value.length > 0 && row.value !== SECRET_MASK) {
        return { key, secret: true, value: row.value };
      }
      return { key, secret: true };
    }
    return { key, secret: false, value: row.value };
  });
}

export function buildCreateProfilePayload(draft: ProfileFormDraft): CreateProfileRequest {
  const model = draft.model.trim();
  const defaultMode = draft.defaultMode.trim();
  return {
    name: draft.name.trim(),
    agentId: draft.agentId,
    ...(model ? { model } : {}),
    ...(defaultMode ? { defaultMode } : {}),
    env: serializeEnvRows(draft.env),
  };
}

export function buildUpdateProfilePayload(
  draft: ProfileFormDraft,
  original?: Profile | PublicProfile,
): UpdateProfileRequest {
  const model = draft.model.trim();
  const payload: UpdateProfileRequest = {
    name: draft.name.trim(),
    agentId: draft.agentId,
    env: serializeEnvRows(draft.env),
  };
  if (model) {
    payload.model = model;
  } else if (original?.model) {
    payload.model = "";
  }
  const defaultMode = draft.defaultMode.trim();
  if (defaultMode || original?.defaultMode) payload.defaultMode = defaultMode;
  return payload;
}
