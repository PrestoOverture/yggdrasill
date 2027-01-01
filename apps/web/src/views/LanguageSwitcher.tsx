import { useSyncExternalStore } from "react";
import {
  chooseUiLocale,
  getUiLocale,
  subscribeUiLocale,
  type LocaleStorage,
  type UiLocale,
} from "../state/locale.js";
import { STRINGS } from "../i18n/strings.js";

export function useUiLocale(): UiLocale {
  return useSyncExternalStore(subscribeUiLocale, getUiLocale, getUiLocale);
}

export function LanguageSwitcher({ storage }: { storage?: LocaleStorage }) {
  const locale = useUiLocale();

  return (
    <div
      className="m8-language-switcher"
      role="group"
      aria-label={STRINGS.settings.languageLabel}
      title={STRINGS.settings.languageHint}
      data-language-switcher={locale}
    >
      <span className="m8-language-label" aria-hidden="true">
        {STRINGS.settings.languageLabel}
      </span>
      <div className="m8-language-buttons">
        <button
          type="button"
          className={`m8-language-btn ${locale === "en" ? "is-active" : ""}`}
          aria-pressed={locale === "en"}
          data-locale-option="en"
          onClick={() => chooseUiLocale("en", storage)}
        >
          English
        </button>
        <button
          type="button"
          className={`m8-language-btn ${locale === "zh" ? "is-active" : ""}`}
          aria-pressed={locale === "zh"}
          data-locale-option="zh"
          onClick={() => chooseUiLocale("zh", storage)}
        >
          中文
        </button>
      </div>
    </div>
  );
}
