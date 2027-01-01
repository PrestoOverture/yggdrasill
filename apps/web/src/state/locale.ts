export type UiLocale = "en" | "zh";

export const LOCALE_STORAGE_KEY = "yggdrasill.web.locale";

export type LocaleStorage = Pick<Storage, "getItem" | "setItem">;

export type LocaleEnv = {
  search?: string;
  storage?: LocaleStorage;
  languages?: readonly string[];
  language?: string;
};

export function parseUiLocale(value: string | null | undefined): UiLocale {
  if (!value) return "en";
  return /^zh(?:[-_]|$)/i.test(value.trim()) ? "zh" : "en";
}

export function parseQueryLocale(search: string | undefined): UiLocale | null {
  if (!search) return null;
  try {
    const raw = new URLSearchParams(search).get("lang")?.trim();
    if (!raw) return null;
    return parseUiLocale(raw);
  } catch {
    return null;
  }
}

export function readSavedUiLocale(storage: LocaleStorage | undefined): UiLocale | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LOCALE_STORAGE_KEY);
    return raw === "en" || raw === "zh" ? raw : null;
  } catch {
    return null;
  }
}

export function writeSavedUiLocale(storage: LocaleStorage | undefined, locale: UiLocale): void {
  if (!storage) return;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore private-mode or storage quota errors.
  }
}

export function detectBrowserLocale(
  languages?: readonly string[],
  language?: string,
): UiLocale {
  const primary = languages?.find(entry => entry.trim().length > 0) ?? language;
  return parseUiLocale(primary);
}

/**
 * Precedence: `?lang=` query parameter for this page > Settings choice saved in this browser >
 * browser language (Chinese for any Chinese variant, English otherwise).
 */
export function resolveUiLocale(env: LocaleEnv): UiLocale {
  const fromQuery = parseQueryLocale(env.search);
  if (fromQuery) return fromQuery;
  const saved = readSavedUiLocale(env.storage);
  if (saved) return saved;
  return detectBrowserLocale(env.languages, env.language);
}

export function browserLocaleEnv(): LocaleEnv {
  let search: string | undefined;
  let storage: LocaleStorage | undefined;
  let languages: readonly string[] | undefined;
  let language: string | undefined;
  if (typeof window !== "undefined") {
    try {
      search = window.location.search;
    } catch {
      search = undefined;
    }
    try {
      storage = window.localStorage;
    } catch {
      storage = undefined;
    }
  }
  if (typeof navigator !== "undefined") {
    try {
      languages = navigator.languages;
      language = navigator.language;
    } catch {
      languages = undefined;
      language = undefined;
    }
  }
  return { search, storage, languages, language };
}

function syncDocumentLang(locale: UiLocale): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  }
}

const listeners = new Set<() => void>();
let currentLocale: UiLocale = resolveUiLocale(browserLocaleEnv());
syncDocumentLang(currentLocale);

export function getUiLocale(): UiLocale {
  return currentLocale;
}

export function setUiLocale(locale: UiLocale): void {
  const changed = currentLocale !== locale;
  currentLocale = locale;
  syncDocumentLang(locale);
  if (changed) {
    for (const listener of listeners) {
      listener();
    }
  }
}

export function subscribeUiLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Saves the person's Settings choice for this browser and applies it immediately. */
export function chooseUiLocale(locale: UiLocale, storage?: LocaleStorage): void {
  writeSavedUiLocale(storage ?? browserLocaleEnv().storage, locale);
  setUiLocale(locale);
}
