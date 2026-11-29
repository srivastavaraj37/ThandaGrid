import { useCallback } from 'react';
import { useApp } from '@/state/AppProvider';
import { translate, type Language, type TranslationKey } from './translate';

export { translate, type Language, type TranslationKey };

export function useTranslation() {
  const { settings } = useApp();
  const language = settings.language;

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(language, key, params),
    [language],
  );

  return { t, language };
}
