import { enUS, type TranslationDictionary, type TranslationKey } from "./locales/en-us";

export type SupportedLocale = "en-US";
export type LanguagePreference = "auto" | SupportedLocale;

const LOCALES: Record<SupportedLocale, TranslationDictionary> = {
  "en-US": enUS,
};

let activeLocale: SupportedLocale = "en-US";

/**
 * Normalizes a raw locale tag (e.g. "en", "en_US", "en-us") to a supported locale.
 * Defaults to "en-US" when no exact or base match is registered.
 */
export function resolveLocale(rawLocale?: string | null): SupportedLocale {
  if (!rawLocale) {
    return "en-US";
  }

  const normalized = rawLocale.replace("_", "-").toLowerCase();
  for (const key of Object.keys(LOCALES) as SupportedLocale[]) {
    if (key.toLowerCase() === normalized) {
      return key;
    }
  }

  const base = normalized.split("-")[0];
  for (const key of Object.keys(LOCALES) as SupportedLocale[]) {
    if (key.toLowerCase().split("-")[0] === base) {
      return key;
    }
  }

  return "en-US";
}

/**
 * Detects the active UI language from an explicit Obsidian locale or browser navigator.
 */
export function detectObsidianLocale(obsidianLocale?: string | null): SupportedLocale {
  if (obsidianLocale) {
    return resolveLocale(obsidianLocale);
  }
  try {
    if (typeof navigator !== "undefined" && navigator.language) {
      return resolveLocale(navigator.language);
    }
  } catch {
    // Ignore navigator access errors in restricted environments.
  }
  return "en-US";
}

export function setLocale(
  preference: LanguagePreference,
  obsidianLocale?: string | null
): SupportedLocale {
  activeLocale =
    preference === "auto"
      ? detectObsidianLocale(obsidianLocale)
      : resolveLocale(preference);
  return activeLocale;
}

export function getLocale(): SupportedLocale {
  return activeLocale;
}

export function getSupportedLocales(): SupportedLocale[] {
  return Object.keys(LOCALES) as SupportedLocale[];
}

/**
 * Translates a key using the active locale with fallback to en-US,
 * interpolating {{param}} placeholders when provided.
 */
export function t(
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dictionary = LOCALES[activeLocale] ?? enUS;
  let template: string = dictionary[key] ?? enUS[key] ?? key;

  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replaceAll(`{{${paramKey}}}`, String(value));
    }
  }

  return template;
}

export type { TranslationKey, TranslationDictionary };
