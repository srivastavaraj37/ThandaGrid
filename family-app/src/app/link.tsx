import { useState } from 'react';
import { router } from 'expo-router';
import { ChevronLeft, CircleCheck } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { QrScanner } from '@/components/setup/QrScanner';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { puckOf } from '@/lib/rooms';
import { linkBrowser, type LinkResult } from '@/services/browserLink';
import { useApp } from '@/state/AppProvider';
import { spacing, useColors } from '@/theme';

const SAY: Record<Exclude<LinkResult, 'done'>, TranslationKey> = {
  notCode: 'link.notCode',
  noKey: 'link.noKey',
  otherAccount: 'link.otherAccount',
  network: 'link.network',
};

/** Use on a computer: scans the code the website shows, once. After that the browser controls the AC like this phone. */
export default function LinkScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const { devices, settings } = useApp();
  const [state, setState] = useState<'scan' | 'sending' | 'done'>('scan');
  const [error, setError] = useState<string | null>(null);

  const scanned = (text: string) => {
    if (!text.startsWith('thandagrid://link?')) {
      setError(t('link.notCode'));
      return false;
    }
    setError(null);
    setState('sending');
    void linkBrowser(text, settings.mockMode ? [] : devices.map(puckOf)).then((result) => {
      if (result === 'done') {
        haptic.confirm();
        setState('done');
      } else {
        setError(t(SAY[result]));
        setState('scan');
      }
    });
    return true;
  };

  return (
    <Screen tabBar={false}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={8} style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.ink} />
        <T variant="body">{t('common.back')}</T>
      </Pressable>
      <View style={styles.title}>
        <T variant="title">{t('link.title')}</T>
        {state === 'done' ? null : (
          <T variant="body" tone="muted">
            {t('link.body')}
          </T>
        )}
      </View>

      {state === 'done' ? (
        <View style={styles.done} accessibilityLiveRegion="polite">
          <CircleCheck size={56} strokeWidth={1.5} color={colors.blueDeep} />
          <T variant="section" style={styles.center}>
            {t('link.done')}
          </T>
        </View>
      ) : state === 'sending' ? (
        <View style={styles.done}>
          <T variant="body" tone="muted" accessibilityLiveRegion="polite">
            {t('link.sending')}
          </T>
        </View>
      ) : (
        <QrScanner onScanned={scanned} onError={(kind) => setError(t(kind === 'camera' ? 'setup.scanDenied' : 'setup.scanError'))} />
      )}

      <View style={styles.footer}>
        {error ? (
          <T variant="body" tone="peach" accessibilityLiveRegion="polite">
            {error}
          </T>
        ) : null}
        {state === 'done' ? <Button label={t('common.close')} variant="blue" fullWidth onPress={() => router.back()} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44, alignSelf: 'flex-start' },
  title: { gap: spacing.xs, marginBottom: spacing.lg },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  center: { textAlign: 'center' },
  footer: { minHeight: 64, paddingTop: spacing.md, justifyContent: 'center' },
});
