import { randomUUID } from "node:crypto";
import {
  chmodSync, closeSync, constants, fchmodSync, fstatSync, openSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  type CreateProfileRequest, type Profile, type PublicProfile, type UpdateProfileRequest,
} from "@ygg/protocol";
import { validModel, type AgentRegistry } from "../agents/registry.js";
import type { Store } from "../store/index.js";
import { ApiError } from "../http/errors.js";

const secretMask = "••••";
type Secrets = Record<string, Record<string, string>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createProfiles(store: Store, registry: AgentRegistry, dataDir: string) {
  const changes = new Set<(id: string) => void>();
  const file = join(dataDir, "secrets.json");

  function readSecrets(): Secrets {
    let fd: number | undefined;
    try {
      fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
      const info = fstatSync(fd);
      if (!info.isFile()) throw new Error("Expected a regular file");
      if ((info.mode & 0o777) !== 0o600) fchmodSync(fd, 0o600);
      const parsed: unknown = JSON.parse(readFileSync(fd, "utf8"));
      if (!isRecord(parsed) || !Object.values(parsed).every(
        values => isRecord(values) && Object.values(values).every(value => typeof value === "string"),
      )) throw new Error("Invalid secrets file");
      return parsed as Secrets;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw new Error("Could not read secrets.json");
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  function writeSecrets(secrets: Secrets): void {
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
      chmodSync(temp, 0o600);
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  }

  function defaults(): Profile[] {
    return registry.list().filter(agent => agent.available).map(agent => ({
      id: `default:${agent.id}`, agentId: agent.id, name: `${agent.name} · default`, env: [],
    }));
  }

  function get(id: string): Profile {
    const profile = store.getProfile(id) ?? defaults().find(profile => profile.id === id);
    if (!profile) throw new ApiError(404, "Profile not found");
    return profile;
  }

  function publicProfile(profile: Profile, secrets: Secrets): PublicProfile {
    return {
      ...profile,
      ...(profile.ownSignIn && { signedIn: !!profile.signedIn }),
      env: profile.env.map(entry => entry.secret
        ? { key: entry.key, secret: true, value: secretMask, hasValue: Object.hasOwn(secrets[profile.id] ?? {}, entry.key) }
        : { ...entry, secret: false }),
    };
  }

  function updateSecrets(id: string, env: Profile["env"], save: () => void): Secrets {
    const before = readSecrets();
    const existing = before[id] ?? {};
    const values = Object.fromEntries(env.flatMap(({ key, secret, value }) => {
      if (!secret) return [];
      if (value !== undefined && value !== secretMask) return [[key, value]];
      return Object.hasOwn(existing, key) ? [[key, existing[key]]] : [];
    }));
    const after = { ...before };
    if (Object.keys(values).length) after[id] = values;
    else delete after[id];

    const changed = JSON.stringify(existing) !== JSON.stringify(values);
    if (changed) writeSecrets(after);
    try {
      save();
    } catch (error) {
      if (changed) writeSecrets(before);
      throw error;
    }
    return after;
  }

  function save(id: string, input: CreateProfileRequest, account?: Pick<Profile, "ownSignIn" | "signedIn">): PublicProfile {
    if (!registry.get(input.agentId)) throw new ApiError(400, "Unknown agent");
    if (input.ownSignIn && input.agentId !== "antigravity") {
      throw new ApiError(400, "Only Antigravity profiles can have their own sign-in", undefined, "sign_in_unsupported");
    }
    if (input.model && !validModel(input.model)) throw new ApiError(400, "Invalid model ID");
    if (!input.name.trim()) throw new ApiError(400, "Profile name is required");

    const keys = new Set<string>();
    for (const { key, value } of input.env) {
      if (!key || /[=\0]/.test(key) || value?.includes("\0") || keys.has(key)) {
        throw new ApiError(400, "Environment entries must have unique, valid keys and values");
      }
      keys.add(key);
    }
    const { ownSignIn: _, ...fields } = input;
    const profile: Profile = {
      ...fields, ...account, id,
      model: input.model || undefined,
      defaultMode: input.defaultMode || undefined,
      env: input.env.map(({ key, value, secret }) => secret ? { key, secret } : { key, value, secret }),
    };
    const secrets = updateSecrets(id, input.env, () => store.saveProfile(profile));
    for (const notify of changes) notify(id);
    return publicProfile(profile, secrets);
  }

  function editable(id: string): Profile {
    const profile = get(id);
    if (id.startsWith("default:")) throw new ApiError(409, "Default profiles are managed by the registry");
    return profile;
  }

  // Enforce private permissions on a pre-existing secrets file at startup.
  readSecrets();

  return {
    onChange(callback: (id: string) => void) { changes.add(callback); },
    secretValues: () => Object.values(readSecrets()).flatMap(values => Object.values(values)),
    list(): PublicProfile[] {
      const secrets = readSecrets();
      return [...defaults(), ...store.listProfiles()].map(profile => publicProfile(profile, secrets));
    },
    get(id: string): PublicProfile {
      return publicProfile(get(id), readSecrets());
    },
    create: (input: CreateProfileRequest) =>
      save(randomUUID(), input, input.ownSignIn ? { ownSignIn: true, signedIn: false } : undefined),
    update(id: string, input: UpdateProfileRequest): PublicProfile {
      const { id: _, ownSignIn, signedIn, ...profile } = editable(id);
      return save(id, { ...profile, ...input, ownSignIn }, ownSignIn ? { ownSignIn, signedIn } : undefined);
    },
    /** Records what a sign-in, sign-out or check found. It changes nothing a session launches with. */
    setSignedIn(id: string, signedIn: boolean): void {
      const profile = store.getProfile(id);
      if (profile?.ownSignIn && !!profile.signedIn !== signedIn) store.saveProfile({ ...profile, signedIn });
    },
    delete(id: string): void {
      editable(id);
      updateSecrets(id, [], () => store.deleteProfile(id));
      for (const notify of changes) notify(id);
    },
    launch(id: string) {
      const profile = get(id);
      const secrets = readSecrets()[id] ?? {};
      const env = Object.fromEntries(profile.env.flatMap(({ key, value, secret }) => {
        const resolved = secret && Object.hasOwn(secrets, key) ? secrets[key] : value;
        return resolved === undefined ? [] : [[key, resolved]];
      }));
      return { profile, env, secretValues: Object.values(secrets) };
    },
  };
}

export type Profiles = ReturnType<typeof createProfiles>;
