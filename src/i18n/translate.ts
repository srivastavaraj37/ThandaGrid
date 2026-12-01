import { en } from './en';
import { hi } from './hi';
import { ta } from './ta';

export type Language = 'english' | 'hindi' | 'tamil';

/** BCP 47 tags for dates, numbers and speech. */
export const LOCALES: Record<Language, string> = { english: 'en-IN', hindi: 'hi-IN', tamil: 'ta-IN' };

type Join<K, P> = K extends string
  ? P extends string
    ? `${K}.${P}`
    : never
  : never;

type Paths<T> = {
  [K in keyof T]: T[K] extends string ? K : Join<K, Paths<T[K]>>;
}[keyof T];

export type TranslationKey = Paths<typeof en>;

const dictionaries = {
  english: en,
  hindi: hi,
  tamil: ta,
} as const;

function lookup(dict: Record<string, unknown>, key: string): string {
  const parts = key.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  return typeof current === 'string' ? current : key;
}

export function translate(
  language: Language,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = dictionaries[language] ?? dictionaries.english;
  let text = lookup(dict as Record<string, unknown>, key);
  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{\\{${paramKey}\\}\\}`, 'g'), String(paramValue));
    }
  }
  return text;
}
