import type { CoordinatorConfigurationChange } from "@ygg/protocol";

/** What a variable is for: where the context goes, on whose account, through which proxy, or anything else. */
export type VariableKind = Extract<CoordinatorConfigurationChange, { name: string }>["kind"];
type VariableNames = Partial<Record<VariableKind, string>>;

// Both spellings are read. Claude Code prefers the lower case, Codex the upper.
const proxy = `
  HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy
`;

// The AWS SDK reads these for Bedrock in both agents.
const aws: VariableNames = {
  account: `
    AWS_BEARER_TOKEN_BEDROCK AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
    AWS_PROFILE AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE
    AWS_ROLE_ARN AWS_WEB_IDENTITY_TOKEN_FILE
    AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_CREDENTIALS_RELATIVE_URI
    AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE
  `,
  address: `
    AWS_EC2_METADATA_SERVICE_ENDPOINT
    AWS_ENDPOINT_URL AWS_ENDPOINT_URL_BEDROCK AWS_ENDPOINT_URL_BEDROCK_RUNTIME
    AWS_ENDPOINT_URL_STS AWS_ENDPOINT_URL_SSO AWS_ENDPOINT_URL_SSO_OIDC AWS_ENDPOINT_URL_SIGNIN
  `,
  setting: "AWS_REGION AWS_DEFAULT_REGION",
};

function kinds(...groups: VariableNames[]): ReadonlyMap<string, VariableKind> {
  return new Map(groups.flatMap(group => Object.entries(group).flatMap(([kind, list]) =>
    list.trim().split(/\s+/).map(name => [name, kind as VariableKind] as const))));
}

type ProviderVariables = { names: ReadonlyMap<string, VariableKind>; settingPrefixes?: readonly string[] };

/**
 * The inherited variables that decide where an agent sends the context and on whose account. Variables that only
 * tune behaviour stay out, and so do those of a terminal session, such as CLAUDE_CODE_MESSAGING_TOKEN.
 * Sources: https://code.claude.com/docs/en/env-vars with its provider pages, https://developers.openai.com/codex/environment-variables,
 * the pinned adapters, and the Claude Code and Codex versions they install.
 */
const known: Readonly<Record<string, ProviderVariables>> = {
  claude: {
    settingPrefixes: ["VERTEX_REGION_CLAUDE_"],
    names: kinds({ proxy }, aws, {
      account: `
        HOME XDG_CONFIG_HOME CLAUDE_CONFIG_DIR CLAUDE_SECURESTORAGE_CONFIG_DIR ANTHROPIC_CONFIG_DIR

        ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_CUSTOM_HEADERS ANTHROPIC_PROFILE
        ANTHROPIC_ORGANIZATION_ID ANTHROPIC_WORKSPACE_ID ANTHROPIC_SERVICE_ACCOUNT_ID
        ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE
        CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CODE_OAUTH_REFRESH_TOKEN CLAUDE_CODE_OAUTH_CLIENT_ID
        CLAUDE_CODE_CLIENT_CERT CLAUDE_CODE_CLIENT_KEY CLAUDE_CODE_CLIENT_KEY_PASSPHRASE

        ANTHROPIC_AWS_API_KEY ANTHROPIC_AWS_WORKSPACE_ID

        ANTHROPIC_VERTEX_PROJECT_ID ANTHROPIC_GOOGLE_CLOUD_PROJECT ANTHROPIC_GOOGLE_CLOUD_WORKSPACE_ID
        GOOGLE_APPLICATION_CREDENTIALS GOOGLE_CLOUD_PROJECT GCLOUD_PROJECT GOOGLE_CLOUD_QUOTA_PROJECT CLOUDSDK_CONFIG

        ANTHROPIC_FOUNDRY_API_KEY ANTHROPIC_FOUNDRY_AUTH_TOKEN
        AZURE_TOKEN_CREDENTIALS AZURE_TENANT_ID AZURE_CLIENT_ID AZURE_CLIENT_SECRET
        AZURE_CLIENT_CERTIFICATE_PATH AZURE_CLIENT_CERTIFICATE_PASSWORD AZURE_FEDERATED_TOKEN_FILE
        AZURE_USERNAME AZURE_PASSWORD AZURE_CONFIG_DIR IDENTITY_HEADER MSI_SECRET
      `,
      address: `
        ANTHROPIC_BASE_URL ANTHROPIC_UNIX_SOCKET CLAUDE_CODE_API_BASE_URL CLAUDE_CODE_CUSTOM_OAUTH_URL
        ANTHROPIC_BEDROCK_BASE_URL ANTHROPIC_BEDROCK_MANTLE_BASE_URL ANTHROPIC_AWS_BASE_URL
        ANTHROPIC_VERTEX_BASE_URL ANTHROPIC_GOOGLE_CLOUD_BASE_URL GCE_METADATA_HOST GCE_METADATA_IP GCE_METADATA_ROOT
        ANTHROPIC_FOUNDRY_BASE_URL ANTHROPIC_FOUNDRY_RESOURCE AZURE_AUTHORITY_HOST IDENTITY_ENDPOINT MSI_ENDPOINT
      `,
      setting: `
        CLAUDE_CODE_EXECUTABLE CLAUDE_CODE_USE_GATEWAY CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST

        CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_SKIP_BEDROCK_AUTH
        ANTHROPIC_BEDROCK_REGION_PREFIX ANTHROPIC_SMALL_FAST_MODEL_AWS_REGION
        CLAUDE_CODE_USE_MANTLE CLAUDE_CODE_SKIP_MANTLE_AUTH
        CLAUDE_CODE_USE_ANTHROPIC_AWS CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH

        CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_SKIP_VERTEX_AUTH CLOUD_ML_REGION
        CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH ANTHROPIC_GOOGLE_CLOUD_LOCATION

        CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_SKIP_FOUNDRY_AUTH
      `,
    }),
  },
  codex: {
    names: kinds({ proxy }, aws, {
      account: `
        HOME CODEX_HOME DEFAULT_AUTH_REQUEST

        OPENAI_API_KEY CODEX_API_KEY CODEX_ACCESS_TOKEN OPENAI_ORGANIZATION OPENAI_PROJECT
        OPENAI_FEDERATION_RULE_ID OPENAI_IDENTITY_TOKEN_SOURCE OPENAI_IDENTITY_TOKEN_FILE
        OPENAI_SPIFFE_ID OPENAI_SPIFFE_AUDIENCE SPIFFE_ENDPOINT_SOCKET
        CODEX_CONNECTORS_TOKEN CODEX_GUARDIAN_DECISIONS_API_KEY CODEX_APP_SERVER_LOGIN_CLIENT_ID

        GOOGLE_APPLICATION_CREDENTIALS GOOGLE_CLOUD_PROJECT
      `,
      address: `
        OPENAI_BASE_URL CODEX_OSS_BASE_URL CODEX_OSS_PORT CODEX_AUTHAPI_BASE_URL
        CODEX_AGENT_IDENTITY_AUTHAPI_BASE_URL CODEX_AGENT_IDENTITY_JWKS_BASE_URL
        CODEX_REFRESH_TOKEN_URL_OVERRIDE CODEX_REVOKE_TOKEN_URL_OVERRIDE CODEX_APP_SERVER_LOGIN_ISSUER
      `,
      setting: "CODEX_PATH CODEX_CONFIG MODEL_PROVIDER GOOGLE_CLOUD_LOCATION",
    }),
  },
};

const proxyNames = kinds({ proxy });

const endpointName = /(?:ENDPOINT|BASE_URL|API_URL|PROVIDER|_HOST)/i;
const credentialName = /(?:^|_)(?:API_KEY|ACCESS_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|PRIVATE_KEY)(?:_|$)/i;

export const looksLikeCredential = (name: string) => credentialName.test(name);
/** The values to hide from output. A switch or a small number in such a variable would garble every text that contains it. */
export const credentialValues = (env: NodeJS.ProcessEnv): string[] => Object.entries(env).flatMap(([name, value]) =>
  value && looksLikeCredential(name) && value.length >= 4 && !/^(?:true|false|\d{1,7})$/i.test(value) ? [value] : []);
export const looksLikeProviderSetting = (name: string) => looksLikeCredential(name) || endpointName.test(name);

const listFor = (agentId: string) => Object.hasOwn(known, agentId) ? known[agentId] : undefined;
const listedKind = ({ names, settingPrefixes }: ProviderVariables, name: string): VariableKind | undefined =>
  names.get(name) ?? (settingPrefixes?.some(prefix => name.startsWith(prefix)) ? "setting" : undefined);

/** Whether an agent started with its built-in command reads this variable to reach its provider. Without a list, any likely name counts. */
export function isProviderVariable(agentId: string, name: string) {
  const list = listFor(agentId);
  return list ? listedKind(list, name) !== undefined : looksLikeProviderSetting(name);
}

/** The kind that the agent's list gives, or else the one the name suggests. */
export function variableKind(agentId: string, name: string): VariableKind {
  const list = listFor(agentId);
  return (list && listedKind(list, name)) ?? proxyNames.get(name) ??
    (looksLikeCredential(name) ? "account" : endpointName.test(name) ? "address" : "setting");
}

/** One keyed hash for each part of a provider configuration. It stays on the server: it could confirm a guessed value. */
export type ProviderParts = { agent: string; command: string; variables: Record<string, string> };

const kindOrder: readonly CoordinatorConfigurationChange["kind"][] = ["agent", "command", "address", "account", "proxy", "setting"];

/** The differences by kind and name, the ones that decide where the context goes first. */
export function configurationChanges(agentId: string, before: ProviderParts, after: ProviderParts): CoordinatorConfigurationChange[] {
  const changes: CoordinatorConfigurationChange[] = [];
  for (const kind of ["agent", "command"] as const) if (before[kind] !== after[kind]) changes.push({ kind });
  const [old, current] = [new Map(Object.entries(before.variables)), new Map(Object.entries(after.variables))];
  for (const name of [...new Set([...old.keys(), ...current.keys()])].sort()) {
    if (old.get(name) === current.get(name)) continue;
    const change = !old.has(name) ? "added" : current.has(name) ? "changed" : "removed";
    changes.push({ kind: variableKind(agentId, name), name, change });
  }
  return changes.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind));
}
